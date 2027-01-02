/* Tela de pedidos do balcão (/pedidos).

   Substitui o link do painel que ia dentro de cada mensagem do
   WhatsApp: os pedidos chegam aqui sozinhos, tocando, e andam por
   colunas — Novos, Em separação, Prontos, Em entrega — com um botão por
   pedido que diz por extenso a próxima etapa.

   Fala com o mesmo worker e a mesma senha do painel (/fila e /status).
   Quem manda nas regras é o servidor: pedido com receita não fica
   pronto antes de a receita ser conferida, retirada não "sai para
   entrega". Esta tela só não oferece o botão errado.

   Cada mudança de etapa aparece para o cliente na página "Acompanhe seu
   pedido", que ele recebe no link da conversa. */
(function () {
  "use strict";

  var API = "https://farmatech-pedidos-proxy.zaureliojr.workers.dev";
  var ATUALIZAR_A_CADA = 15000;
  var TOCAR_A_CADA = 4000;

  /* Etapa do servidor -> coluna da tela. "receita-ok" fica na coluna de
     separação: a receita foi conferida, mas o pedido ainda não está
     pronto. */
  var COLUNA = { novo: "novo", separando: "separando", "receita-ok": "separando", pronto: "pronto", saiu: "saiu" };

  /* Minutos parado na etapa a partir dos quais o tempo fica vermelho. */
  var ATRASO = { novo: 5, separando: 20, "receita-ok": 20, pronto: 30, saiu: 60 };

  var $ = function (id) { return document.getElementById(id); };
  var senha = "", loja = "", pedidos = [], expandidos = {}, ocupado = {};
  var relogioFila = null, relogioToque = null, ultimoOk = 0, somLigado = true, audio = null;
  var imprimirAoAceitar = false, papel = "80";

  /* Os papéis que o balcão usa. Na bobina, a largura útil é o papel
     menos a margem dos dois lados; a altura sai da medida da folha. */
  var PAPEIS = {
    "80": { nome: "bobina 80 mm", largura: 80, margem: 4 },
    "58": { nome: "bobina 58 mm", largura: 58, margem: 3 },
    "a4": { nome: "A4", largura: 210, margem: 12 }
  };
  var ORDEM_PAPEIS = ["80", "58", "a4"];

  /* ---------- guardar a entrada ----------
     A mesma chave do painel (sessionStorage), para quem já entrou lá
     não digitar de novo. E, se marcado, também no aparelho
     (localStorage): o tablet do balcão é ligado de manhã e não pode
     pedir senha a cada vez que alguém fecha a aba. */
  function lerEntrada() {
    try {
      senha = localStorage.getItem("balcaoKey") || sessionStorage.getItem("painelKey") || "";
      loja = localStorage.getItem("balcaoKey") ? (localStorage.getItem("balcaoLoja") || "") : (sessionStorage.getItem("painelLoja") || "");
    } catch (e) { senha = ""; loja = ""; }
    try { somLigado = localStorage.getItem("balcaoSom") !== "0"; } catch (e) {}
    try { imprimirAoAceitar = localStorage.getItem("balcaoImprimir") === "1"; } catch (e) {}
    try { var pp = localStorage.getItem("balcaoPapel"); if (PAPEIS[pp]) papel = pp; } catch (e) {}
  }
  function gravarEntrada(lembrar) {
    try {
      sessionStorage.setItem("painelKey", senha);
      if (loja) sessionStorage.setItem("painelLoja", loja); else sessionStorage.removeItem("painelLoja");
      if (lembrar) { localStorage.setItem("balcaoKey", senha); localStorage.setItem("balcaoLoja", loja); }
      else { localStorage.removeItem("balcaoKey"); localStorage.removeItem("balcaoLoja"); }
    } catch (e) {}
  }
  function esquecerEntrada() {
    try {
      localStorage.removeItem("balcaoKey"); localStorage.removeItem("balcaoLoja");
      sessionStorage.removeItem("painelKey"); sessionStorage.removeItem("painelLoja");
    } catch (e) {}
    senha = ""; loja = "";
  }

  /* ---------- servidor ---------- */
  /* O e-mail digitado vai só na primeira chamada (/sessao): ela devolve
     o apelido da loja, que é o que vale dali em diante. */
  var emailEntrada = "";
  function cabecalhos(extra) {
    var h = { "X-Painel-Key": senha };
    if (loja) h["X-Painel-Loja"] = loja;
    else if (emailEntrada) h["X-Painel-Email"] = emailEntrada;
    for (var k in extra || {}) h[k] = extra[k];
    return h;
  }
  function api(rota, opcoes) {
    opcoes = opcoes || {};
    return fetch(API + rota, {
      method: opcoes.metodo || "GET",
      headers: cabecalhos(opcoes.corpo ? { "Content-Type": "application/json" } : {}),
      body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
      cache: "no-store"
    }).then(function (r) {
      if (r.status === 401) { var e = new Error("SENHA"); e.senha = true; throw e; }
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) throw new Error(d.erro || ("HTTP " + r.status));
        return d;
      });
    });
  }

  /* ---------- texto ---------- */
  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dinheiro(v) { return Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
  function minutos(ms) { return Math.max(0, Math.floor((Date.now() - Number(ms)) / 60000)); }
  function duracao(min) {
    if (min < 1) return "agora";
    if (min < 60) return min + " min";
    return Math.floor(min / 60) + "h" + String(min % 60).padStart(2, "0");
  }
  function primeiroNome(n) { return String(n || "").trim().split(/\s+/)[0] || "cliente"; }

  function toast(msg, erro) {
    var t = document.createElement("div");
    t.className = "toast" + (erro ? " erro" : "");
    t.setAttribute("role", erro ? "alert" : "status");
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, erro ? 6000 : 3000);
  }

  /* ---------- a próxima etapa de cada pedido ---------- */
  function proxima(p) {
    var entrega = p.entrega === "Entrega";
    if (p.status === "novo") return { status: "separando", rotulo: "Aceitar e separar" };
    if (p.status === "separando" && p.tem_receita) return { status: "receita-ok", rotulo: "Receita conferida" };
    if (p.status === "separando" || p.status === "receita-ok") return { status: "pronto", rotulo: entrega ? "Pedido pronto" : "Pronto p/ retirada" };
    if (p.status === "pronto") return entrega ? { status: "saiu", rotulo: "Saiu para entrega" } : { status: "entregue", rotulo: "Cliente retirou" };
    if (p.status === "saiu") return { status: "entregue", rotulo: "Entregue" };
    return null;
  }

  /* A mensagem pronta para avisar o cliente da etapa em que o pedido
     está. Sem emoji de 4 bytes: pelo WhatsApp do computador eles
     chegavam como "?". */
  function mensagemDaEtapa(p) {
    var nome = primeiroNome(p.cliente), ref = p.ref;
    var entrega = p.entrega === "Entrega";
    switch (p.status) {
      case "novo": return "Olá, " + nome + "! Recebemos seu pedido " + ref + ". Já vamos separar.";
      case "separando": return "Olá, " + nome + "! Estamos separando seu pedido " + ref + "." + (p.tem_receita ? " Para seguir, precisamos da foto da receita aqui na conversa." : "");
      case "receita-ok": return "Olá, " + nome + "! Conferimos sua receita do pedido " + ref + ". Estamos finalizando.";
      case "pronto": return entrega ? "Olá, " + nome + "! Seu pedido " + ref + " está pronto e sai para entrega em breve."
                                    : "Olá, " + nome + "! Seu pedido " + ref + " está pronto para retirada. Te esperamos no balcão!";
      case "saiu": return "Olá, " + nome + "! Seu pedido " + ref + " saiu para entrega e chega em breve.";
      default: return "Olá, " + nome + "! Sobre o seu pedido " + ref + ":";
    }
  }
  function linkWhats(p) {
    var tel = String(p.telefone || "").replace(/\D/g, "").replace(/^55/, "");
    return "https://wa.me/55" + tel + "?text=" + encodeURIComponent(mensagemDaEtapa(p));
  }

  /* ---------- desenhar ---------- */
  function cartao(p) {
    var desde = (p.etapas && p.etapas[p.status]) || p.criado_em;
    var min = minutos(desde);
    var atrasado = min >= (ATRASO[p.status] || 999);
    var entrega = p.entrega === "Entrega";
    var prox = proxima(p);
    var itens = p.itens || [];

    var selos = '<span class="selo ' + (entrega ? "entrega" : "retirada") + '">' + (entrega ? "Entrega" : "Retirada") + "</span>";
    if (p.tem_receita) selos += p.status === "receita-ok" || p.status === "pronto" || p.status === "saiu"
      ? '<span class="selo receita ok">Receita conferida</span>' : '<span class="selo receita">Receita pendente</span>';
    /* O servidor compara cada item com o preço do sistema da farmácia
       (ver precosParaConferir no worker). Preço abaixo da metade, sem
       promoção que explique: a atendente confere antes de cobrar. */
    var conferir = p.conferir_preco || [];
    if (conferir.length) selos += '<span class="selo receita" title="' + esc(conferir.map(function (c) {
      return c.descricao + ": site " + dinheiro(c.preco) + " · sistema " + dinheiro(c.sistema);
    }).join(" | ")) + '">Conferir preço · ' + esc(conferir.map(function (c) {
      return c.descricao + " " + dinheiro(c.preco) + " (sistema " + dinheiro(c.sistema) + ")";
    }).join(", ")) + "</span>";
    var fora = foraDoHorario(p);
    if (fora) selos += '<span class="selo agendado" title="Pedido feito com a loja fechada">Fora do horário · ' +
      (entrega ? "entregar " : "retirada ") + "a partir de " + esc(fora.curto) + "</span>";
    if (p.pagamento) selos += '<span class="selo">' + esc(p.pagamento) + "</span>";
    if (p.cupom) selos += '<span class="selo">Cupom ' + esc(p.cupom) + "</span>";

    var lista = itens.map(function (i) { return "<li><b>" + esc(i.qtd) + "x</b><span>" + esc(i.descricao) + "</span></li>"; }).join("");
    var muitos = itens.length > 4;

    return '<article class="cartao' + (p.status === "novo" ? " chegou" : "") + '" data-ref="' + esc(p.ref) + '">' +
      '<div class="c-cab"><span class="c-ref">' + esc(p.ref) + '</span>' +
        '<span class="c-tempo' + (atrasado ? " atraso" : "") + '" title="Tempo nesta etapa">' + duracao(min) + "</span></div>" +
      '<div class="c-cliente">' + esc(p.cliente || "(sem nome)") + "</div>" +
      '<div class="c-selos">' + selos + "</div>" +
      (entrega && p.endereco ? '<div class="c-end">' + esc(p.endereco) + "</div>" : "") +
      '<ul class="c-itens' + (muitos && !expandidos[p.ref] ? " recolhido" : "") + '">' + lista + "</ul>" +
      (muitos ? '<button type="button" class="c-mais" data-expandir="' + esc(p.ref) + '">' + (expandidos[p.ref] ? "Mostrar menos" : "Ver os " + itens.length + " itens") + "</button>" : "") +
      '<div class="c-total"><span>' + itens.length + " ite" + (itens.length === 1 ? "m" : "ns") +
        (Number(p.desconto) > 0 ? " · desconto " + dinheiro(p.desconto) : "") + "</span><strong>" + dinheiro(p.total) + "</strong></div>" +
      '<div class="c-acoes">' +
        (prox ? '<button type="button" class="avancar" data-ref="' + esc(p.ref) + '" data-para="' + prox.status + '"' + (ocupado[p.ref] ? " disabled" : "") + ">" + esc(prox.rotulo) + "</button>" : "<span></span>") +
        '<a href="' + esc(linkWhats(p)) + '" target="_blank" rel="noopener" title="Avisar o cliente no WhatsApp">WhatsApp</a>' +
        '<button type="button" class="cancelar" data-cancelar="' + esc(p.ref) + '" title="Cancelar pedido">Cancelar</button>' +
        '<button type="button" class="imprimir" data-imprimir="' + esc(p.ref) + '">🖨️ Imprimir folha de separação</button>' +
      "</div></article>";
  }

  function desenhar() {
    var grupos = { novo: [], separando: [], pronto: [], saiu: [] };
    pedidos.forEach(function (p) { var c = COLUNA[p.status]; if (c) grupos[c].push(p); });
    Object.keys(grupos).forEach(function (c) {
      /* Mais antigo em cima em todas as colunas: é o próximo a resolver. */
      var lista = grupos[c].sort(function (a, b) { return a.criado_em - b.criado_em; });
      var alvo = document.querySelector('[data-coluna="' + c + '"] .lista');
      alvo.innerHTML = lista.length ? lista.map(cartao).join("") : '<div class="coluna-vazia">Nenhum pedido aqui.</div>';
      document.querySelectorAll('[data-conta="' + c + '"]').forEach(function (n) { n.textContent = lista.length; });
    });
    var novos = grupos.novo.length;
    document.title = novos ? "(" + novos + ") Pedidos novos" : "Pedidos · DrogaLink";
    mostrarEstado();
  }

  function mostrarEstado() {
    var e = $("estado");
    if (!ultimoOk) { e.textContent = "conectando…"; return; }
    var seg = Math.round((Date.now() - ultimoOk) / 1000);
    var ruim = seg > ATUALIZAR_A_CADA / 1000 * 3;
    e.className = "estado" + (ruim ? " ruim" : "");
    e.textContent = ruim ? "sem conexão há " + duracao(Math.floor(seg / 60)) : "atualizado " +
      new Date(ultimoOk).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }

  /* ---------- folha de separação ----------
     Número do pedido grande em cima (é o que se escreve na sacola),
     depois um item por linha: quantidade, descrição, código interno e
     EAN escritos. Endereço só na entrega, que é
     quando a folha acompanha o pedido até a porta do cliente. */
  function folhaDoPedido(p) {
    var entrega = p.entrega === "Entrega";
    var quando = new Date(Number(p.criado_em)).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    var unidades = 0;
    var linhas = (p.itens || []).map(function (i) {
      unidades += Number(i.qtd) || 0;
      return "<tr>" +
        '<td><span class="f-check"></span></td>' +
        '<td class="f-qtd">' + esc(i.qtd) + "x</td>" +
        '<td><div class="f-desc">' + esc(i.descricao) + "</div>" +
          '<div class="f-cod">' + (i.codigo ? "Cód. interno: <b>" + esc(i.codigo) + "</b>" : "") +
            (i.codigo && i.ean ? " · " : "") + (i.ean ? "EAN " + esc(i.ean) : "") + "</div>" +
        "</td></tr>";
    }).join("");
    return '<div class="f-origem">Pedido Site</div>' +
      '<div class="f-num">' + esc(p.ref) + "</div>" +
      '<div class="f-tipo">' + (entrega ? "Entrega" : "Retirada no balcão") + "</div>" +
      '<div class="f-linha"><span>' + esc(quando) + "</span><span>" + esc($("nomeLoja").textContent) + "</span></div>" +
      '<div class="f-bloco"><b>' + esc(p.cliente || "(sem nome)") + "</b>" +
        (entrega && p.endereco ? "<div>" + esc(p.endereco) + "</div>" : "") + "</div>" +
      (p.tem_receita ? '<div class="f-receita">COM RECEITA — conferir antes de liberar</div>' : "") +
      ((p.conferir_preco || []).length ? '<div class="f-receita">CONFERIR PREÇO — ' + esc(p.conferir_preco.map(function (c) {
        return c.descricao + ": site " + dinheiro(c.preco) + ", sistema " + dinheiro(c.sistema);
      }).join("; ")) + "</div>" : "") +
      (foraDoHorario(p) ? '<div class="f-receita">FORA DO HORÁRIO — ' + (entrega ? "entregar" : "retirada") + " a partir de " + esc(foraDoHorario(p).curto) + "</div>" : "") +
      '<table class="f-itens">' + linhas + "</table>" +
      '<div class="f-bloco f-linha"><span>' + (p.itens || []).length + " ite" + ((p.itens || []).length === 1 ? "m" : "ns") + " · " + unidades + " unidade" + (unidades === 1 ? "" : "s") + "</span>" +
        '<span class="f-total">' + dinheiro(p.total) + "</span></div>" +
      '<div class="f-linha"><span>Pagamento: ' + esc(p.pagamento || "—") + "</span>" +
        (Number(p.desconto) > 0 ? "<span>Desconto " + dinheiro(p.desconto) + (p.cupom ? " (" + esc(p.cupom) + ")" : "") + "</span>" : "") + "</div>" +
      '<div class="f-assina">Separado por</div>';
  }
  function imprimir(ref) {
    var p = pedidos.filter(function (x) { return x.ref === ref; })[0];
    if (!p) return;
    var folha = $("folha"), conf = PAPEIS[papel];
    var util = conf.largura - conf.margem * 2;
    folha.className = papel === "58" ? "papel-58" : "";
    folha.style.width = papel === "a4" ? "120mm" : util + "mm";
    folha.innerHTML = folhaDoPedido(p);

    /* Na bobina, a página tem a altura da folha (medida aqui, na mesma
       largura em que vai sair) e mais nada: o corte vem logo depois de
       "Separado por". 1 mm de folga para arredondamento. No A4, a
       página é a A4 de sempre. */
    var regra;
    if (papel === "a4") {
      regra = "@page { size: A4; margin: " + conf.margem + "mm; }";
    } else {
      var alturaMm = Math.ceil(folha.getBoundingClientRect().height * 25.4 / 96) + 1;
      regra = "@page { size: " + conf.largura + "mm " + (alturaMm + conf.margem * 2) + "mm; margin: " + conf.margem + "mm; }";
    }
    var estilo = $("paginaFolha");
    if (!estilo) { estilo = document.createElement("style"); estilo.id = "paginaFolha"; document.head.appendChild(estilo); }
    estilo.textContent = regra;

    /* O print() bloqueia a página no Chrome; o pequeno atraso deixa o
       cartão terminar de se mover antes da janela de impressão abrir. */
    setTimeout(function () { window.print(); }, 150);
  }
  function mostrarBotaoPapel() {
    $("btnPapel").textContent = "🧾 Papel: " + PAPEIS[papel].nome;
  }
  function mostrarBotaoImprimir() {
    var b = $("btnAutoImprimir");
    b.textContent = "🖨️ Imprimir ao aceitar: " + (imprimirAoAceitar ? "sim" : "não");
    b.setAttribute("aria-pressed", String(imprimirAoAceitar));
  }

  /* ---------- buscar ---------- */
  function buscar() {
    clearTimeout(relogioFila);
    return api("/fila").then(function (d) {
      pedidos = d.pedidos || [];
      ultimoOk = Date.now();
      desenhar();
    }).catch(function (e) {
      if (e.senha) { esquecerEntrada(); mostrarEntrar("A senha não vale mais. Entre de novo."); return; }
      mostrarEstado();
    }).then(function () {
      if (senha) relogioFila = setTimeout(buscar, ATUALIZAR_A_CADA);
    });
  }

  function mudar(ref, status) {
    ocupado[ref] = true;
    desenhar();
    return api("/status", { metodo: "POST", corpo: { ref: ref, status: status } })
      .then(function () {
        /* Já move o cartão, sem esperar a próxima atualização. */
        pedidos = pedidos.map(function (p) {
          if (p.ref !== ref) return p;
          var etapas = Object.assign({}, p.etapas); etapas[status] = Date.now();
          return Object.assign({}, p, { status: status, etapas: etapas });
        }).filter(function (p) { return COLUNA[p.status]; });
        if (status === "separando" && imprimirAoAceitar) imprimir(ref);
        if (status === "entregue") toast("Pedido " + ref + " concluído.");
        if (status === "cancelado") toast("Pedido " + ref + " cancelado.");
      })
      .catch(function (e) {
        if (e.senha) { esquecerEntrada(); mostrarEntrar("A senha não vale mais. Entre de novo."); return; }
        toast(e.message, true);
      })
      .then(function () { delete ocupado[ref]; desenhar(); buscar(); });
  }

  /* ---------- som ----------
     O mesmo toque do painel — campainha de telefone de disco —, para
     quem já trabalha com o painel reconhecer o som. Toca a cada 4 s
     enquanto houver pedido novo não aceito. */
  function prepararSom() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx && !audio) audio = new Ctx();
      if (audio && audio.state === "suspended") audio.resume();
    } catch (e) {}
    setTimeout(mostrarAvisoSom, 300);
  }
  function mostrarAvisoSom() {
    $("avisoSom").hidden = !somLigado || (audio && audio.state === "running");
  }
  function apitar() {
    if (!somLigado || !audio || audio.state !== "running") return;
    try {
      var agora = audio.currentTime, fim = agora + 1.3;
      var lim = audio.createDynamicsCompressor();
      lim.threshold.value = -10; lim.ratio.value = 12; lim.attack.value = 0.003;
      lim.connect(audio.destination);
      var mestre = audio.createGain();
      mestre.gain.setValueAtTime(0.0001, agora);
      mestre.gain.exponentialRampToValueAtTime(0.85, agora + 0.012);
      mestre.gain.setValueAtTime(0.85, fim - 0.08);
      mestre.gain.exponentialRampToValueAtTime(0.0001, fim);
      mestre.connect(lim);
      var martelo = audio.createOscillator();
      martelo.type = "square"; martelo.frequency.value = 22;
      var paraA = audio.createGain(); paraA.gain.value = 0.5;
      var paraB = audio.createGain(); paraB.gain.value = -0.5;
      martelo.connect(paraA); martelo.connect(paraB);
      var oscs = [martelo];
      [[1180, paraA], [980, paraB]].forEach(function (par) {
        var c = audio.createOscillator(); c.type = "triangle"; c.frequency.value = par[0];
        var v = audio.createGain(); v.gain.value = 0.5;
        par[1].connect(v.gain); c.connect(v); v.connect(mestre); oscs.push(c);
      });
      oscs.forEach(function (o) { o.start(agora); o.stop(fim + 0.02); });
    } catch (e) {}
  }
  function cicloDoToque() {
    if (pedidos.some(function (p) { return p.status === "novo"; })) apitar();
    relogioToque = setTimeout(cicloDoToque, TOCAR_A_CADA);
  }
  function mostrarBotaoSom() {
    var b = $("btnSom");
    b.textContent = somLigado ? "🔔 Som ligado" : "🔕 Som desligado";
    b.classList.toggle("som-off", !somLigado);
    b.setAttribute("aria-pressed", String(somLigado));
    mostrarAvisoSom();
  }

  /* ---------- telas ---------- */
  function mostrarEntrar(msg) {
    clearTimeout(relogioFila);
    $("tela").hidden = true;
    $("entrar").hidden = false;
    $("erroEntrar").textContent = msg || "";
    $("filial").value = loja || new URLSearchParams(location.search).get("filial") || "";
    ($("filial").value ? $("senha") : $("filial")).focus();
  }
  /* ---------- fora do horário ----------
     O site aceita pedido 24 horas. O pedido feito com a loja fechada
     ganha um selo com QUANDO ele sai (o começo do próximo horário), para
     a equipe da manhã não tratá-lo como atrasado nem como urgente. O
     horário é o mesmo que o site mostra: GET /loja (público). */
  var horarioLoja = null, fusoLoja = "America/Sao_Paulo";
  function carregarHorario() {
    if (!loja || typeof Horario === "undefined") return;
    fetch(API + "/loja?loja=" + encodeURIComponent(loja), { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d || !Array.isArray(d.horario) || !d.horario.length) return;
        horarioLoja = d.horario;
        if (d.loja && d.loja.fuso) fusoLoja = d.loja.fuso;
        if (pedidos.length) desenhar();
      })
      .catch(function () {});
  }
  function foraDoHorario(p) {
    if (!horarioLoja || typeof Horario === "undefined" || !p.criado_em) return null;
    return Horario.proximaAbertura(horarioLoja, fusoLoja, new Date(Number(p.criado_em)));
  }

  function abrirTela(nome) {
    $("entrar").hidden = true;
    $("tela").hidden = false;
    $("nomeLoja").textContent = nome || "";
    carregarHorario();
    mostrarBotaoSom();
    mostrarBotaoImprimir();
    mostrarBotaoPapel();
    buscar();
  }

  function entrar(lembrar) {
    return api("/sessao").then(function (s) {
      if (s && s.loja && s.loja.slug) loja = s.loja.slug;
      emailEntrada = "";
      gravarEntrada(lembrar);
      abrirTela(s && s.loja && s.loja.nome);
    });
  }

  /* ---------- eventos ---------- */
  $("formEntrar").addEventListener("submit", function (ev) {
    ev.preventDefault();
    senha = $("senha").value.trim();
    var digitado = $("filial").value.trim().toLowerCase();
    if (digitado.indexOf("@") >= 0) { emailEntrada = digitado; loja = ""; }
    else { emailEntrada = ""; loja = digitado.replace(/[^a-z0-9-]/g, ""); }
    if (!senha) return;
    prepararSom(); // o clique em Entrar é o gesto que o navegador exige para liberar o som
    $("erroEntrar").textContent = "Entrando…";
    entrar($("lembrar").checked).catch(function (e) {
      $("erroEntrar").textContent = e.senha ? "E-mail ou senha não conferem." : "Não consegui falar com o servidor (" + e.message + ").";
    });
  });

  $("quadro").addEventListener("click", function (ev) {
    var av = ev.target.closest("[data-para]");
    if (av && !av.disabled) { mudar(av.dataset.ref, av.dataset.para); return; }
    var ca = ev.target.closest("[data-cancelar]");
    if (ca) {
      var ref = ca.dataset.cancelar;
      if (window.confirm("Cancelar o pedido " + ref + "? O cliente vê o cancelamento na página de acompanhamento.")) mudar(ref, "cancelado");
      return;
    }
    var im = ev.target.closest("[data-imprimir]");
    if (im) { imprimir(im.dataset.imprimir); return; }
    var ex = ev.target.closest("[data-expandir]");
    if (ex) { expandidos[ex.dataset.expandir] = !expandidos[ex.dataset.expandir]; desenhar(); }
  });

  $("abas").addEventListener("click", function (ev) {
    var b = ev.target.closest("[data-aba]");
    if (!b) return;
    document.querySelectorAll("#abas [data-aba]").forEach(function (x) { x.classList.toggle("ativo", x === b); });
    document.querySelectorAll(".coluna").forEach(function (c) { c.classList.toggle("ativa", c.dataset.coluna === b.dataset.aba); });
    window.scrollTo(0, 0);
  });

  $("btnSom").addEventListener("click", function () {
    somLigado = !somLigado;
    try { localStorage.setItem("balcaoSom", somLigado ? "1" : "0"); } catch (e) {}
    prepararSom();
    mostrarBotaoSom();
  });
  $("btnPapel").addEventListener("click", function () {
    papel = ORDEM_PAPEIS[(ORDEM_PAPEIS.indexOf(papel) + 1) % ORDEM_PAPEIS.length];
    try { localStorage.setItem("balcaoPapel", papel); } catch (e) {}
    mostrarBotaoPapel();
  });
  $("btnAutoImprimir").addEventListener("click", function () {
    imprimirAoAceitar = !imprimirAoAceitar;
    try { localStorage.setItem("balcaoImprimir", imprimirAoAceitar ? "1" : "0"); } catch (e) {}
    mostrarBotaoImprimir();
  });
  $("liberarSom").addEventListener("click", function () { prepararSom(); apitar(); });
  $("btnSair").addEventListener("click", function () {
    if (!window.confirm("Sair desta tela? Pedidos novos deixam de tocar neste aparelho.")) return;
    esquecerEntrada();
    mostrarEntrar("");
  });
  ["click", "keydown", "touchstart"].forEach(function (t) { document.addEventListener(t, prepararSom, { once: true }); });

  /* Volta a buscar na hora quando a tela acorda (tablet que apagou). */
  document.addEventListener("visibilitychange", function () { if (!document.hidden && senha) buscar(); });
  /* O tempo de cada cartão anda mesmo sem pedido novo. */
  setInterval(function () { if (senha && !$("tela").hidden) desenhar(); }, 30000);

  /* A casca da tela fica guardada pelo mesmo service worker da loja:
     é o que permite instalar como aplicativo no balcão e abrir mesmo
     quando a internet pisca. Os pedidos vêm sempre do servidor. */
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("sw.js").catch(function () {}); });
  }

  /* ---------- começar ---------- */
  lerEntrada();
  cicloDoToque();
  if (!senha) { mostrarEntrar(""); return; }
  var lembrado = false;
  try { lembrado = !!localStorage.getItem("balcaoKey"); } catch (e) {}
  entrar(lembrado).catch(function (e) {
    if (e.senha) { esquecerEntrada(); mostrarEntrar("Entre com a senha da farmácia."); }
    else { abrirTela(""); }
  });
})();
