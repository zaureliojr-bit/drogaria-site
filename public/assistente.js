/* Botão "Ajuda para achar". Só aparece se o servidor disser que está ativo. */
(async () => {
  const ativo = await fetch("/api/assistente").then(r => r.json()).then(d => d.ativo).catch(() => false);
  if (!ativo) return;

  document.head.insertAdjacentHTML("beforeend", `<style>
    #iaAbrir{position:fixed;left:16px;bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:900;border:0;border-radius:24px;padding:12px 16px;background:var(--marca);color:#fff;font:600 14px Inter,sans-serif}
    #iaCaixa{margin:auto;width:min(92vw,380px);border:0;border-radius:14px;padding:18px;font:15px/1.5 Inter,sans-serif}
    #iaCaixa p{margin:0 0 12px}
    #iaResposta:empty{display:none}
    #iaPergunta{margin-bottom:12px}
    #iaCaixa input{box-sizing:border-box;width:100%;padding:12px;font-size:16px;border:1px solid #bbb;border-radius:8px}
    #iaCaixa button{margin-top:10px;margin-right:8px;padding:10px 14px;border:1px solid var(--marca);border-radius:8px;background:#fff;color:var(--marca);font-weight:600}
  </style>`);
  document.body.insertAdjacentHTML("beforeend", `
    <button id="iaAbrir" type="button">Ajuda para achar</button>
    <dialog id="iaCaixa" aria-label="Ajuda para achar produtos">
      <p><strong>O que você procura?</strong><br><small>Assistente automático. Não indica remédios nem doses. Não escreva dados pessoais. <a href="/politicas#privacidade">Privacidade</a></small></p>
      <input id="iaPergunta" maxlength="200" placeholder="Ex.: protetor solar infantil">
      <p id="iaResposta" role="status"></p>
      <p id="iaSocorro"><small><strong>Emergência:</strong> SAMU <a href="tel:192">192</a> · Intoxicação <a href="tel:08007226001">0800 722 6001</a> · Apoio emocional, CVV <a href="tel:188">188</a></small></p>
      <button id="iaEnviar" type="button">Procurar</button>
      <button id="iaZap" type="button" hidden>Falar com o farmacêutico</button>
      <button id="iaFechar" type="button">Fechar</button>
    </dialog>`);

  const $ = id => document.getElementById(id);
  const responder = (texto, zap) => { $("iaResposta").textContent = texto; $("iaZap").hidden = !zap; };

  async function enviar() {
    const pergunta = $("iaPergunta").value.trim();
    if (!pergunta) return;
    $("iaEnviar").disabled = true;
    responder("Procurando…");
    const d = await fetch("/api/assistente", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pergunta })
    }).then(r => r.json()).catch(() => ({}));
    $("iaEnviar").disabled = false;

    if (d.tipo === "busca") {
      $("iaCaixa").close();
      responder("");
      $("busca").value = d.termos;
      buscar();
    } else if (d.tipo === "urgencia") {
      responder("Isso pode ser urgente. Ligue agora para o SAMU (192). Em caso de intoxicação: 0800 722 6001. Se pensa em se machucar, ligue também para o CVV (188).");
    } else {
      responder("Essa pergunta é para o farmacêutico. Fale com a gente pelo WhatsApp. Se for urgente, não espere a resposta: ligue para o SAMU (192).", true);
    }
  }

  $("iaAbrir").onclick = () => $("iaCaixa").showModal();
  $("iaFechar").onclick = () => $("iaCaixa").close();
  $("iaEnviar").onclick = enviar;
  $("iaPergunta").onkeydown = e => { if (e.key === "Enter") enviar(); };
  $("iaZap").onclick = () => abrirWhatsApp("Olá! Tenho uma dúvida para o farmacêutico.");
})();
