/* =====================================================================
   Site único da rede: qual unidade atende este cliente
   =====================================================================

   Só faz alguma coisa no endereço da rede (a página traz
   <meta name="rede">, escrita pelo servidor — ver functions/_rede.js).
   Em qualquer outro endereço este arquivo não muda nada.

   A REGRA, decidida pelo dono:

     1. O cliente informa o CEP (faixa da home) ou o endereço (carrinho).
     2. Atende a unidade MAIS PRÓXIMA que entrega ali — a distância de
        cada uma comparada com o raio de entrega DELA.
     3. Se nenhuma entrega ali, fica a mais próxima: é onde ele retiraria.
     4. O cliente pode trocar a unidade na mão. Trocou, vale a dele até
        informar outro CEP.

   Enquanto não há CEP, atende a principal (ou a do endereço antigo por
   onde ele entrou: mb-prudente.drogalink.com.br chega com ?unidade=).

   O QUE TROCAR DE UNIDADE MUDA: para onde vai o pedido (o banco D1 dela),
   o cupom, o WhatsApp, o endereço e o horário no rodapé, o farmacêutico
   responsável e de onde se mede o frete. O QUE NÃO MUDA: catálogo, preço,
   promoções, banners e encarte — são da rede.
   ===================================================================== */

(function (raiz) {

    "use strict";

    function ativa() {
        return typeof LojaAtual !== "undefined" && !!(LojaAtual.rede && LojaAtual.rede());
    }

    if (!ativa()) {
        raiz.Rede = { ativa: function () { return false; } };
        return;
    }

    var CACHE = "rede-cadastros-v1";
    var VALIDADE = 60 * 60 * 1000;

    function base() {
        if (typeof API_PEDIDOS_D1 !== "undefined" && API_PEDIDOS_D1) return API_PEDIDOS_D1;
        if (typeof API_LOJA_SEM_SCRIPT !== "undefined") return API_LOJA_SEM_SCRIPT;
        return "";
    }

    function numeroOuNulo(v) {
        var n = Number(v);
        return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
    }

    /* O cadastro das unidades, só o que a escolha precisa. Pedido ao
       worker uma vez por hora e guardado na sessão. */
    var emVoo = null;

    function cadastros() {
        if (emVoo) return emVoo;

        try {
            var bruto = JSON.parse(sessionStorage.getItem(CACHE) || "null");
            if (bruto && Date.now() - bruto.quando < VALIDADE && Array.isArray(bruto.unidades)) {
                return (emVoo = Promise.resolve(bruto.unidades));
            }
        } catch (e) {}

        var slugs = LojaAtual.rede();
        emVoo = Promise.all(slugs.map(function (slug) {
            var endereco = String(base()).replace(/\/+$/, "") + "/loja?loja=" + encodeURIComponent(slug);
            return fetch(endereco, { cache: "no-cache" })
                .then(function (r) { return r.ok ? r.json() : null; })
                .catch(function () { return null; })
                .then(function (d) {
                    var l = (d && d.loja) || {};
                    var lat = numeroOuNulo(l.latitude), lng = numeroOuNulo(l.longitude);
                    /* 0/0 não é coordenada: é onde vão parar valores
                       perdidos (ver loja.js). Unidade sem coordenada não
                       concorre na escolha por distância. */
                    if (lat === 0 && lng === 0) { lat = null; lng = null; }
                    return {
                        slug: slug,
                        nome: l.nome || "",
                        bairro: l.bairro || "",
                        cidade: l.cidade || "",
                        endereco: [[l.logradouro, l.numero].filter(Boolean).join(", "), l.bairro]
                            .filter(Boolean).join(" — "),
                        lat: lat,
                        lng: lng,
                        raio: numeroOuNulo(l.raio_entrega_km) || 8,
                        ok: !!d
                    };
                });
        })).then(function (unidades) {
            /* Só guarda quando todas responderam: guardar uma lista com
               buraco faria a unidade que falhou sumir por uma hora. */
            if (unidades.every(function (u) { return u.ok; })) {
                try { sessionStorage.setItem(CACHE, JSON.stringify({ quando: Date.now(), unidades: unidades })); } catch (e) {}
            } else {
                emVoo = null;
            }
            return unidades;
        });

        return emVoo;
    }

    function km(a, b, c, d) {
        var R = 6371, r = Math.PI / 180;
        var dLat = (c - a) * r, dLng = (d - b) * r;
        var x = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(a * r) * Math.cos(c * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * R * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
    }

    /* A regra 2 e 3, sem efeito colateral: devolve a unidade e a
       distância, e se ela entrega ali. É o que o teste exercita. */
    function maisProximaDe(unidades, lat, lng) {
        var medidas = unidades
            .filter(function (u) { return u.lat !== null && u.lng !== null; })
            .map(function (u) { return { unidade: u, km: km(u.lat, u.lng, lat, lng) }; });
        if (!medidas.length) return null;

        var dentro = medidas.filter(function (m) { return m.km <= m.unidade.raio; });
        var lista = dentro.length ? dentro : medidas;
        /* sort estável: empate fica com a que vem antes na lista da rede */
        lista.sort(function (x, y) { return x.km - y.km; });
        return { unidade: lista[0].unidade, km: lista[0].km, entrega: dentro.length > 0 };
    }

    var MOTIVO = "unidade-rede-motivo";

    /* Escolhe pela coordenada do cliente e troca a unidade. Devolve o
       que escolheu (com lat/lng/raio, para o frete medir já da unidade
       nova sem esperar o cadastro dela carregar). */
    async function escolherPorCoordenada(coords) {
        if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) return null;
        var unidades = await cadastros();
        var achada = maisProximaDe(unidades, coords.lat, coords.lng);
        if (!achada) return null;
        LojaAtual.trocarUnidade(achada.unidade.slug);
        try { localStorage.setItem(MOTIVO, "cep"); } catch (e) {}
        pintarSelo();
        return achada;
    }

    function trocarNaMao(slug) {
        if (LojaAtual.trocarUnidade(slug)) {
            try { localStorage.setItem(MOTIVO, "cliente"); } catch (e) {}
        }
        pintarSelo();
    }

    function rotulo(u) {
        if (!u) return "";
        return u.bairro ? "Unidade " + u.bairro : (u.nome || u.slug);
    }

    function esc(v) {
        return String(v == null ? "" : v)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    /* ---------- o selo "Atendimento: unidade X · trocar" ----------

       Uma linha só, logo abaixo da faixa de CEP (home) ou no topo do
       formulário de entrega (carrinho). O cliente precisa saber QUEM vai
       atender: é o WhatsApp que vai responder e o balcão onde retira. */
    var selo = null;

    function lugarDoSelo() {
        var faixa = document.querySelector(".recado-loja");
        if (faixa) return { depois: faixa };
        var tipo = document.getElementById("tipoEntrega");
        if (tipo) return { antes: tipo.closest("label, .campo, div") || tipo };
        return null;
    }

    async function pintarSelo() {
        if (!selo) {
            var lugar = lugarDoSelo();
            if (!lugar) return;
            selo = document.createElement("p");
            selo.className = "rede-selo";
            selo.setAttribute("role", "status");
            if (lugar.depois) lugar.depois.insertAdjacentElement("afterend", selo);
            else lugar.antes.insertAdjacentElement("beforebegin", selo);
        }
        var unidades = await cadastros();
        var atual = unidades.find(function (u) { return u.slug === LojaAtual.slug(); }) || unidades[0];
        selo.innerHTML = 'Atendimento: <strong>' + esc(rotulo(atual)) + '</strong> ' +
            '<button type="button" class="rede-trocar" id="trocarUnidade">trocar unidade</button>';
    }

    var folha = null;

    function fechar() {
        if (!folha) return;
        folha.remove();
        folha = null;
        document.body.classList.remove("com-folha");
    }

    async function abrirSeletor() {
        fechar();
        var unidades = await cadastros();
        var atual = LojaAtual.slug();
        folha = document.createElement("div");
        folha.className = "cep-folha rede-folha";
        folha.innerHTML =
            '<div class="cat-fundo" data-fechar></div>' +
            '<div class="cat-painel" role="dialog" aria-modal="true" aria-labelledby="redeTitulo">' +
            '<div class="cat-topo"><strong id="redeTitulo">Escolha a unidade</strong>' +
            '<button type="button" class="cat-x" data-fechar aria-label="Fechar">&times;</button></div>' +
            '<div class="cep-corpo">' +
            unidades.map(function (u) {
                return '<button type="button" class="rede-opcao' + (u.slug === atual ? ' rede-atual' : '') +
                    '" data-unidade="' + esc(u.slug) + '"><strong>' + esc(rotulo(u)) + '</strong>' +
                    (u.endereco ? '<span>' + esc(u.endereco) + (u.cidade ? ", " + esc(u.cidade) : "") + '</span>' : '') +
                    '</button>';
            }).join("") +
            '<p class="cep-nota">Preços iguais em todas as unidades. A unidade escolhida recebe ' +
            'o seu pedido, faz a entrega ou separa para retirada.</p>' +
            '</div></div>';
        document.body.appendChild(folha);
        document.body.classList.add("com-folha");
        folha.addEventListener("click", function (ev) {
            if (ev.target.closest("[data-fechar]")) { fechar(); return; }
            var b = ev.target.closest("[data-unidade]");
            if (b) { trocarNaMao(b.getAttribute("data-unidade")); fechar(); }
        });
    }

    document.addEventListener("click", function (ev) {
        if (ev.target.closest("#trocarUnidade")) { ev.preventDefault(); abrirSeletor(); }
    });
    document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") fechar(); });
    document.addEventListener("unidadeTrocada", pintarSelo);

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pintarSelo);
    else pintarSelo();

    raiz.Rede = {
        ativa: ativa,
        cadastros: cadastros,
        maisProximaDe: maisProximaDe,
        escolherPorCoordenada: escolherPorCoordenada,
        trocar: trocarNaMao,
        abrirSeletor: abrirSeletor
    };

})(typeof globalThis !== "undefined" ? globalThis : window);
