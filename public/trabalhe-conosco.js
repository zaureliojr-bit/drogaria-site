/* =====================================================================
   Trabalhe conosco: loja a loja
   =====================================================================

   O site não guarda nada do candidato. O formulário só escreve a
   mensagem; quem envia (e anexa o currículo) é a própria pessoa, no
   WhatsApp dela. Sem servidor, sem banco, sem dado pessoal parado.

   CADA UNIDADE RECEBE AS SUAS CANDIDATURAS

   A pessoa escolhe a unidade (já vem marcada a que atende o endereço
   dela) e a mensagem vai para o WhatsApp de vagas DAQUELA loja, com as
   vagas que ELA abriu. Os dois vêm do cadastro da loja (/loja), e quem
   preenche é o painel, em Filiais → editar → Trabalhe conosco.

   Loja sem WhatsApp de vagas cadastrado: vai para o WhatsApp de
   atendimento dela. Loja sem vagas cadastradas: vale a lista padrão
   que já está no HTML. */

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
  const campoUnidade = document.getElementById("vagasUnidade");
  const campoVaga = document.getElementById("vagasVaga");

  /* A lista que veio escrita no HTML: é o padrão de quem não cadastrou. */
  const VAGAS_PADRAO = [...campoVaga.options].map((o) => o.textContent).filter((t, i) => i > 0);

  const base = (typeof API_LOJA_SEM_SCRIPT !== "undefined" && API_LOJA_SEM_SCRIPT) || "";
  const unidades = new Map();   // slug -> { nome, whatsapp, vagas }

  function comDDI(numero) {
    const d = String(numero || "").replace(/\D/g, "");
    if (d.length === 10 || d.length === 11) return "55" + d;
    return d.length >= 12 ? d : "";
  }

  function whatsDaPagina() {
    const link = document.querySelector('a[data-loja="whatsapp"]');
    const m = link && String(link.getAttribute("href") || "").match(/wa\.me\/(\d{10,15})/);
    return m ? m[1] : "";
  }

  function avisar(texto, campo) {
    erro.textContent = texto;
    erro.hidden = !texto;
    if (campo) campo.focus();
  }

  function opcao(valor, texto) {
    const o = document.createElement("option");
    o.value = valor;
    o.textContent = texto;
    return o;
  }

  function pintarVagas() {
    const u = unidades.get(campoUnidade.value);
    const lista = u && u.vagas.length ? u.vagas : VAGAS_PADRAO;
    const antes = campoVaga.value;
    campoVaga.replaceChildren(opcao("", "Escolha uma vaga"), ...lista.map((v) => opcao(v, v)));
    if (lista.includes(antes)) campoVaga.value = antes;
  }

  async function lerUnidade(slug) {
    const url = base.replace(/\/+$/, "") + "/loja" + (slug ? "?loja=" + encodeURIComponent(slug) : "");
    const r = await fetch(url);
    if (!r.ok) throw new Error("HTTP " + r.status);
    const dados = await r.json();
    const l = dados.loja || {};
    const v = dados.vagas || {};
    return {
      nome: l.nome || slug,
      whatsapp: comDDI(v.whatsapp) || comDDI(l.whatsapp),
      vagas: Array.isArray(v.vagas) ? v.vagas : []
    };
  }

  async function montarUnidades() {
    const atual = (typeof LojaAtual !== "undefined" && LojaAtual.slug()) || "";
    const daRede = (typeof LojaAtual !== "undefined" && LojaAtual.rede && LojaAtual.rede()) || null;
    const slugs = daRede && daRede.length ? daRede : [atual];

    const lidas = await Promise.all(slugs.map((s) => lerUnidade(s).then((u) => [s, u]).catch(() => null)));
    lidas.filter(Boolean).forEach(([s, u]) => unidades.set(s, u));

    if (!unidades.size) {
      /* Sem cadastro (worker fora do ar): uma opção só, a da página,
         com o WhatsApp de atendimento que o loja.js preencheu. */
      campoUnidade.replaceChildren(opcao("", "Esta unidade"));
      campoUnidade.required = false;
      return;
    }

    campoUnidade.replaceChildren(
      ...(unidades.size > 1 ? [opcao("", "Escolha a unidade")] : []),
      ...[...unidades].map(([s, u]) => opcao(s, u.nome))
    );
    if (unidades.has(atual)) campoUnidade.value = atual;
    else if (unidades.size === 1) campoUnidade.value = [...unidades.keys()][0];
    pintarVagas();
  }

  campoUnidade.addEventListener("change", pintarVagas);
  montarUnidades();

  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const d = Object.fromEntries(new FormData(form).entries());
    const nome = String(d.nome || "").trim();
    const telefone = String(d.telefone || "").replace(/\D/g, "");

    if (nome.length < 3) return avisar("Escreva o seu nome.", form.nome);
    if (telefone.length < 10 || telefone.length > 13) return avisar("Confira o seu WhatsApp, com DDD.", form.telefone);
    if (campoUnidade.required && !d.unidade) return avisar("Escolha a unidade.", campoUnidade);
    if (!d.vaga) return avisar("Escolha a vaga de interesse.", campoVaga);

    const unidade = unidades.get(d.unidade);
    const destino = (unidade && unidade.whatsapp) || whatsDaPagina();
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
      `Unidade: ${unidade ? unidade.nome : "esta unidade"}`
    ];
    const mensagem = String(d.mensagem || "").trim();
    if (mensagem) linhas.push("", mensagem);
    linhas.push("", "Vou anexar meu curriculo nesta conversa.");

    const url = `https://wa.me/${destino}?text=${encodeURIComponent(linhas.join("\n"))}`;
    window.open(url, "_blank", "noopener");
  });
})();
