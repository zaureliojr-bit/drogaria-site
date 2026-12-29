/* =====================================================================
   O site único da rede: um endereço, três unidades
   =====================================================================

   Até aqui cada unidade da Drogaria Mais Barato tinha o seu site:

       mais-barato.drogalink.com.br    (Parque São Bernardo — Farmax filial 3, "Oliveira")
       mb-prudente.drogalink.com.br    (Prudente            — Farmax filial 1)
       mb-jdsilvina.drogalink.com.br   (Jardim Silvina      — Farmax filial 2, "Menezes")

   Três endereços para o cliente decorar, três sitemaps disputando o
   mesmo remédio no Google, três vitrines para manter. O site único
   troca isso por UM endereço, e quem decide qual unidade atende é o
   CEP do cliente — a mais próxima que entrega ali.

   O QUE É DA REDE E O QUE É DA UNIDADE

   Decisão do dono: o preço de tabela é igual nas três. Então:

     da REDE (loja principal)   catálogo e preço de tabela
     da UNIDADE (escolhida)     pedido, cupom, WhatsApp, endereço, horário,
                                farmacêutico responsável, frete — e, desde
                                29/12/2026, banners, encarte, promoções e
                                o "Trabalhe conosco" (cada loja monta a
                                própria vitrine no painel dela)

   A fronteira é essa porque o pedido TEM de cair no banco de quem vai
   separar e entregar — é o banco D1 próprio de cada filial, que já
   existe —, enquanto preço e vitrine são um só.

   NADA LIGA SOZINHO

   O site único só responde nos endereços de REDE_HOSTS (variável da
   Pages, separada por vírgula; sem ela, vale HOSTS_PADRAO abaixo). Só
   chega requisição nesses endereços depois de o domínio ser adicionado
   em Custom domains. E os três subdomínios antigos só passam a
   redirecionar para o endereço novo quando REDE_REDIRECIONAR=1 — o
   último passo, depois de conferir o endereço novo funcionando.

   O DOMÍNIO PRÓPRIO, DEPOIS

   Desde 11/12/2026: drogariamaisbaratosp.com.br, com o www e o
   subdomínio drogalink.com.br de antes levando para ele. O primeiro da
   lista (REDE_HOSTS, ou HOSTS_PADRAO sem ela) é o oficial: destino dos
   redirecionamentos. Ver SITE-UNICO-REDE.md.
   ===================================================================== */

export const REDE = {
    nome: "Drogaria Mais Barato",

    /* A unidade de referência: o catálogo e o preço da rede são os dela,
       e é ela quem atende enquanto o cliente não informou CEP. */
    principal: "mais-barato",

    /* `slug` é o do cadastro (tabela lojas); `subdominio` é o endereço
       antigo dela; `filial` é o número no Farmax. A ordem é a de
       desempate: duas unidades à mesma distância, ganha a primeira. */
    unidades: [
        { slug: "mais-barato",  subdominio: "mais-barato",  filial: 3, apelido: "Parque São Bernardo" },
        { slug: "prudente-01",  subdominio: "mb-prudente",  filial: 1, apelido: "Prudente" },
        { slug: "mb-jdsilvina", subdominio: "mb-jdsilvina", filial: 2, apelido: "Jardim Silvina" }
    ]
};

const HOST_VALIDO = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;

/* O endereço da rede enquanto não há domínio próprio. Escrito aqui, e
   não só na variável, para que ligar o site único seja UM passo na
   Cloudflare: adicionar este domínio em Custom domains. Antes disso,
   nenhuma requisição chega com este Host — o padrão não muda nada no ar.
   REDE_HOSTS, quando existe, substitui o padrão (é por ela que entra o
   domínio próprio, ver SITE-UNICO-REDE.md). */
const HOSTS_PADRAO = "drogariamaisbaratosp.com.br,www.drogariamaisbaratosp.com.br,drogariamaisbaratosp.drogalink.com.br";

/* Os endereços do site único, na ordem em que foram escritos. O
   primeiro é o "oficial": destino dos redirecionamentos e do sitemap. */
export function hostsDaRede(env) {
    return String((env && env.REDE_HOSTS) || HOSTS_PADRAO)
        .toLowerCase()
        .split(/[\s,]+/)
        .map((h) => h.replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
        .filter((h) => HOST_VALIDO.test(h));
}

export function ehHostDaRede(request, env) {
    const host = new URL(request.url).hostname.toLowerCase();
    return hostsDaRede(env).includes(host);
}

export function slugsDaRede() {
    return REDE.unidades.map((u) => u.slug);
}

export function ehUnidade(slug) {
    return slugsDaRede().includes(slug);
}

/* Subdomínio antigo → unidade. Só vale para as três desta rede: uma
   farmácia de outro dono na mesma plataforma nunca é redirecionada. */
export function unidadeDoSubdominio(prefixo) {
    const u = REDE.unidades.find((x) => x.subdominio === prefixo || x.slug === prefixo);
    return u ? u.slug : "";
}

export function redirecionamentoLigado(env) {
    return String((env && env.REDE_REDIRECIONAR) || "") === "1" && hostsDaRede(env).length > 0;
}

/* A <meta> que conta ao navegador que esta página é do site único, e
   quais unidades existem. A principal vem primeiro. O lojaAtual.js lê. */
export function metaDaRede() {
    const slugs = [REDE.principal, ...slugsDaRede().filter((s) => s !== REDE.principal)];
    return `<meta name="rede" content="${slugs.join(",")}">`;
}

/* Põe a <meta name="rede"> em toda página HTML servida no site único,
   inclusive carrinho, encarte e oferta, que são estáticas: é o que faz
   o pedido feito nelas ir para a unidade escolhida, e não para a
   principal. */
export function comMetaDaRede(resposta) {
    const tipo = resposta.headers.get("Content-Type") || "";
    if (!/text\/html/i.test(tipo)) return resposta;
    return new HTMLRewriter()
        .on("head", { element: (e) => e.prepend(metaDaRede(), { html: true }) })
        .transform(resposta);
}
