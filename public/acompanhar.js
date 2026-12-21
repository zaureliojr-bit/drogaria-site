/* Acompanhe seu pedido.

   Lê o código do link (?c=) e a farmácia (?loja=), pergunta ao worker
   em que etapa o pedido está e se atualiza sozinha enquanto ele não
   termina. Não carrega o script.js da vitrine: seria baixar o catálogo
   inteiro para mostrar uma linha do tempo.

   A resposta do worker não traz nome, telefone, endereço nem forma de
   pagamento — o link pode ser encaminhado, e esta página não pode
   virar o endereço de alguém exposto. */
(function () {
  "use strict";

  var API = "https://farmatech-pedidos-proxy.zaureliojr.workers.dev";
  var INTERVALO = 30000;
  var params = new URLSearchParams(location.search);
  var codigo = (params.get("c") || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
  var loja = (params.get("loja") || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 60);
  var alvo = document.getElementById("acompanhar");
  var relogio = null;

  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dinheiro(v) { return Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
  function hora(ms) {
    if (!ms) return "";
    var d = new Date(Number(ms));
    var hoje = new Date().toDateString() === d.toDateString();
    return hoje ? "hoje, " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
                : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  /* As etapas, na ordem em que o cliente vive o pedido. A receita só
     aparece para quem mandou receita; "saiu" só para entrega. */
  function etapasDo(p) {
    var lista = [{ chave: "novo", nome: "Pedido recebido" }, { chave: "separando", nome: "Em separação" }];
    if (p.tem_receita) lista.push({ chave: "receita-ok", nome: "Receita conferida" });
    if (p.entrega === "Entrega") {
      lista.push({ chave: "pronto", nome: "Pedido pronto" });
      lista.push({ chave: "saiu", nome: "Saiu para entrega" });
      lista.push({ chave: "entregue", nome: "Entregue" });
    } else {
      lista.push({ chave: "pronto", nome: "Pronto para retirada" });
      lista.push({ chave: "entregue", nome: "Retirado" });
    }
    return lista;
  }

  var FRASES = {
    novo: ["Recebemos seu pedido", "A farmácia já foi avisada e vai começar a separar em instantes."],
    separando: ["Separando seus produtos", "A equipe está conferindo e separando os itens do seu pedido."],
    "receita-ok": ["Receita conferida", "A farmacêutica conferiu sua receita. Agora é só finalizar."],
    pronto: ["Pedido pronto", "Seu pedido está separado e conferido."],
    saiu: ["Saiu para entrega", "O entregador já está a caminho do seu endereço."],
    entregue: ["Pedido concluído", "Obrigado pela preferência! Qualquer dúvida, fale com a gente."],
    cancelado: ["Pedido cancelado", "Este pedido foi cancelado. Se não foi você quem pediu, fale com a farmácia."]
  };

  function desenhar(p) {
    var final = p.status === "entregue" || p.status === "cancelado";
    var frase = FRASES[p.status] || FRASES.novo;
    var titulo = frase[0], texto = frase[1];
    if (p.status === "pronto") {
      texto = p.entrega === "Entrega" ? "Seu pedido está pronto e sai para entrega em breve."
                                      : "Pode vir buscar! Seu pedido está separado esperando por você no balcão.";
      if (p.entrega !== "Entrega") titulo = "Pronto para retirada";
    }
    if (p.status === "separando" && p.tem_receita) {
      texto += " Se ainda não mandou a foto da receita na conversa do WhatsApp, mande agora — o pedido só segue depois que ela for conferida.";
    }

    var etapas = etapasDo(p);
    var atual = -1;
    for (var i = 0; i < etapas.length; i++) if (etapas[i].chave === p.status) atual = i;
    /* Etapa que o balcão pulou (ex.: concluiu direto de "separando")
       aparece como feita, sem hora: ela passou, só não foi marcada. */
    var linha = p.status === "cancelado" ? "" : etapas.map(function (e, i) {
      var classe = i < atual || (i === atual && final) ? "feito" : i === atual ? "atual" : "";
      var quando = p.etapas && p.etapas[e.chave] && i <= atual ? hora(p.etapas[e.chave]) : "";
      return '<li class="' + classe + '"><b>' + esc(e.nome) + "</b>" + (quando ? "<small>" + esc(quando) + "</small>" : "") + "</li>";
    }).join("");

    var itens = (p.itens || []).map(function (i) {
      return "<li><span>" + esc(i.qtd) + "x</span>" + esc(i.descricao) + "</li>";
    }).join("");

    var whats = p.farmacia && p.farmacia.whatsapp ? String(p.farmacia.whatsapp).replace(/\D/g, "") : "";
    if (whats && whats.indexOf("55") !== 0) whats = "55" + whats;

    alvo.innerHTML =
      '<div class="acomp-cartao' + (p.status === "cancelado" ? " acomp-cancelado" : "") + '">' +
        '<p class="acomp-ref">Pedido <strong>' + esc(p.ref) + "</strong>" + (p.farmacia && p.farmacia.nome ? " · " + esc(p.farmacia.nome) : "") + "</p>" +
        '<h1 class="acomp-agora">' + esc(titulo) + "</h1>" +
        '<p class="acomp-explica">' + esc(texto) + "</p>" +
        (linha ? '<ol class="acomp-linha">' + linha + "</ol>" : "") +
        '<div class="acomp-acoes">' +
          (whats ? '<a class="btn-finalizar" href="https://wa.me/' + esc(whats) + '" target="_blank" rel="noopener">Falar com a farmácia</a>' : "") +
          '<a class="pedido-enviado-voltar" href="/">Voltar para a loja</a>' +
        "</div>" +
      "</div>" +
      '<div class="acomp-cartao">' +
        "<b>Itens do pedido</b>" +
        '<ul class="acomp-itens">' + itens + "</ul>" +
        '<div class="acomp-total"><span>Total</span><span>' + dinheiro(p.total) + "</span></div>" +
      "</div>" +
      '<p class="acomp-rodape">' + (final ? "Pedido de " + esc(hora(p.criado_em)) + "."
        : "Esta página se atualiza sozinha. Pedido feito " + esc(hora(p.criado_em)) + ".") + "</p>";

    document.title = titulo + " · Pedido " + p.ref;
    return final;
  }

  function erro(titulo, texto) {
    alvo.innerHTML = '<div class="acomp-cartao"><h1 class="acomp-agora">' + esc(titulo) + '</h1><p class="acomp-explica">' + esc(texto) + "</p>" +
      '<div class="acomp-acoes"><a class="btn-finalizar" href="/">Voltar para a loja</a></div></div>';
  }

  function agendar() {
    clearTimeout(relogio);
    relogio = setTimeout(carregar, INTERVALO);
  }

  function carregar() {
    if (document.hidden) return; // volta quando a aba aparecer de novo
    var url = API + "/acompanhar?c=" + encodeURIComponent(codigo) + (loja ? "&loja=" + encodeURIComponent(loja) : "");
    fetch(url, { cache: "no-store" }).then(function (r) {
      if (r.status === 404) { erro("Pedido não encontrado", "Confira se abriu o link inteiro que veio na conversa do WhatsApp. Pedidos recém-enviados podem levar alguns segundos para aparecer."); agendar(); return null; }
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (p) {
      if (!p) return;
      if (!desenhar(p)) agendar();
    }).catch(function () {
      /* Sem rede por um instante: mantém o que já está na tela e tenta de novo. */
      if (!alvo.querySelector(".acomp-agora")) erro("Não consegui carregar agora", "Verifique sua internet. Vamos tentar de novo em instantes.");
      agendar();
    });
  }

  document.addEventListener("visibilitychange", function () { if (!document.hidden) carregar(); });

  if (!codigo) erro("Link incompleto", "Abra o link de acompanhamento que veio na conversa do WhatsApp com a farmácia.");
  else carregar();
})();
