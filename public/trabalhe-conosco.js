/* =====================================================================
   Trabalhe conosco: monta a mensagem e abre o WhatsApp
   =====================================================================

   O site não guarda nada do candidato. O formulário só escreve a
   mensagem; quem envia (e anexa o currículo) é a própria pessoa, no
   WhatsApp dela. Sem servidor, sem banco, sem dado pessoal parado.

   PARA ONDE VAI: WHATSAPP_VAGAS, com DDI e DDD, só números
   (ex.: "5511999999999"). Vazio, vai para o WhatsApp de atendimento da
   unidade (o link data-loja="whatsapp" que o loja.js preenche). */
const WHATSAPP_VAGAS = "5511992801856"; // +55 11 99280-1856

(function () {
  /* Vagas da Rede Mais Barato. Outra farmácia da plataforma (rede
     independente) não tem esta página: volta para a vitrine dela. */
  if (typeof LojaAtual !== "undefined" && LojaAtual.daRedeMaisBarato && !LojaAtual.daRedeMaisBarato()) {
    location.replace("/");
    return;
  }
  const form = document.getElementById("formVagas");
  if (!form) return;
  const erro = document.getElementById("vagasErro");

  function numeroDestino() {
    const proprio = String(WHATSAPP_VAGAS).replace(/\D/g, "");
    if (proprio.length >= 12) return proprio;
    const link = document.querySelector('a[data-loja="whatsapp"]');
    const m = link && String(link.getAttribute("href") || "").match(/wa\.me\/(\d{10,15})/);
    return m ? m[1] : "";
  }

  function avisar(texto, campo) {
    erro.textContent = texto;
    erro.hidden = !texto;
    if (campo) campo.focus();
  }

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(form).entries());
    const nome = String(d.nome || "").trim();
    const telefone = String(d.telefone || "").replace(/\D/g, "");

    if (nome.length < 3) return avisar("Escreva o seu nome.", form.nome);
    if (telefone.length < 10 || telefone.length > 13) return avisar("Confira o seu WhatsApp, com DDD.", form.telefone);
    if (!d.vaga) return avisar("Escolha a vaga de interesse.", form.vaga);

    const destino = numeroDestino();
    if (!destino) return avisar("Não foi possível abrir o WhatsApp agora. Tente de novo em instantes.");
    avisar("");

    /* Sem emoji de quatro bytes: alguns WhatsApp trocam por "?" quando
       a mensagem chega pelo link (ver o pedido no script.js). */
    const linhas = [
      "*Trabalhe conosco - candidatura pelo site*",
      "",
      `Nome: ${nome}`,
      `WhatsApp: ${String(d.telefone).trim()}`,
      `Vaga: ${d.vaga}`,
      `Unidade: ${d.unidade || "Qualquer unidade"}`
    ];
    const mensagem = String(d.mensagem || "").trim();
    if (mensagem) linhas.push("", mensagem);
    linhas.push("", "Vou anexar meu curriculo nesta conversa.");

    const url = `https://wa.me/${destino}?text=${encodeURIComponent(linhas.join("\n"))}`;
    window.open(url, "_blank", "noopener");
  });
})();
