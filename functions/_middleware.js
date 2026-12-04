/* =====================================================================
   O domínio de cada farmácia
   =====================================================================

   Cada loja da plataforma ganha o endereço dela:

       maisbarato.drogalink.com.br
       carioca.drogalink.com.br

   É o que se vende. O cliente da farmácia nunca vê o nome da
   plataforma, e a farmácia tem um endereço para pôr na sacola, no
   carimbo e no Instagram. E é degrau de upgrade: quando ela quiser
   comprar o domínio próprio dela, o site já está pronto para receber.

   Na plataforma os mesmos endereços continuam existindo:

       drogalink.com.br/loja/maisbarato

   POR QUE ISTO É UM MIDDLEWARE, E NÃO UMA ROTA

   No subdomínio da farmácia, a vitrine dela tem de responder na RAIZ. E
   a raiz é um arquivo estático (index.html), que não passa por função
   nenhuma. Middleware é o único lugar da Pages que vê toda requisição
   antes de o arquivo ser servido.

   Por isso ele é escrito para sair do caminho rápido: lê o Host, e se
   não for subdomínio de loja — que é o caso de 100% do tráfego da
   plataforma e do site de hoje — chama next() na primeira linha útil.

   NÃO EXISTE DOMÍNIO CURINGA NA PAGES

   Conferido na documentação: `*.drogalink.com.br` não é aceito como
   domínio de projeto. Cada subdomínio novo precisa ser adicionado à mão
   em Custom Domains — o que é aceitável, porque cadastrar uma filial já
   tem outros dois passos manuais na Cloudflare (criar o banco D1 e ligar
   o binding). Vira o terceiro, e está documentado no CADASTRAR-FILIAL.

   A alternativa seria um Worker na frente da Pages, cobrado por
   requisição, para economizar dois cliques por cliente. Não paga.
   ===================================================================== */

import { montarVitrine } from "./_vitrine.js";
import { montarPaginaProduto, dadosDaLoja, porteiro } from "./_paginaProduto.js";

/* O domínio da plataforma. Configurável porque o endereço de teste, o de
   produção e o do dia em que a marca mudar não são o mesmo. */
function dominioDaPlataforma(env) {
    return String((env && env.DOMINIO_PLATAFORMA) || "drogalink.com.br")
        .toLowerCase().replace(/^\.+|\.+$/g, "");
}

/* Subdomínios que NÃO são farmácia.

   Sem esta lista, o dia em que alguém criar painel.drogalink.com.br o
   middleware trataria "painel" como slug de loja e mostraria a vitrine
   de uma farmácia que não existe no lugar do painel. */
const RESERVADOS = new Set([
    "www", "painel", "app", "api", "admin", "assets", "cdn", "mail", "blog", "docs"
]);

/* O que vem antes do domínio da plataforma, seja farmácia ou não. */
function prefixoDoEndereco(request, env) {
    const host = new URL(request.url).hostname.toLowerCase();
    const base = dominioDaPlataforma(env);

    if (!host.endsWith("." + base)) return "";

    const prefixo = host.slice(0, -(base.length + 1));

    /* Só um nível. "a.b.drogalink.com.br" não é loja — e aceitar isso
       abriria o site a um número infinito de endereços equivalentes, que
       é confusão para o Google e superfície para quem quer brincar. */
    if (!prefixo || prefixo.includes(".")) return "";
    if (!/^[a-z0-9-]+$/.test(prefixo)) return "";

    return prefixo;
}

/* A farmácia dona deste endereço, ou "" quando é a plataforma. */
function lojaDoEndereco(request, env) {
    const prefixo = prefixoDoEndereco(request, env);
    if (prefixo === "mb-prudente") return "prudente-01";
    return RESERVADOS.has(prefixo) ? "" : prefixo;
}

export async function onRequest(contexto) {
    const { request, env, next } = contexto;

    const url = new URL(request.url);
    const caminho = url.pathname.replace(/\/+$/, "") || "/";

    /* painel.drogalink.com.br: a raiz é o PAINEL.

       O painel mora em /painel, porque ele é uma página do mesmo
       projeto da loja. Sem esta linha, quem digita o endereço do painel
       cai na vitrine da farmácia — que foi exatamente o que aconteceu
       no primeiro teste do domínio.

       Redirecionamento, e não servir a página aqui: assim o endereço na
       barra vira /painel, que é onde o _headers aplica a CSP folgada
       que o quadro do padronizador precisa. Servida na raiz, a página
       receberia a CSS restrita da vitrine e o padronizador não
       carregaria — um jeito pior de errar, porque a tela abre. */
    if (prefixoDoEndereco(request, env) === "painel" && caminho === "/") {
        return Response.redirect(url.origin + "/painel", 302);
    }

    const loja = lojaDoEndereco(request, env);

    /* O caminho de 100% do tráfego de hoje: não é subdomínio de loja,
       segue para o arquivo ou para a rota de sempre. */
    if (!loja) return next();

    if (loja === "prudente-01" && prefixoDoEndereco(request, env) === "mb-prudente"
        && (caminho === "/painel" || caminho === "/painel.html") && !url.searchParams.has("filial")) {
        url.searchParams.set("filial", loja);
        return Response.redirect(url.href, 302);
    }

    /* SEO por domínio: nunca anunciar o catálogo de outra farmácia.
       O sitemap de produtos por loja será publicado separadamente após
       geração fora do limite de CPU da Pages. */
    if (caminho === "/robots.txt") {
        return new Response(
            "User-agent: *\nAllow: /\nDisallow: /painel\nDisallow: /painel.html\n" +
            "Sitemap: " + url.origin + "/sitemap.xml\n",
            { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=300" } }
        );
    }
    if (caminho === "/sitemap.xml" || caminho === "/sitemap-paginas.xml" || caminho === "/sitemap-produtos.xml") {
        const cadastro = await fetch(`${porteiro(env)}/loja?slug=${encodeURIComponent(loja)}`,
            { cf: { cacheTtl: 300, cacheEverything: true } }).catch(() => null);
        if (!cadastro || !cadastro.ok) return new Response("Sitemap indisponível", {
            status: cadastro?.status === 404 ? 404 : 503
        });
        const arquivo = await env.ASSETS.fetch(new Request(url.origin + "/seo/" + loja + ".xml"));
        const publicado = arquivo.ok && /xml/i.test(arquivo.headers.get("Content-Type") || "");
        if (caminho === "/sitemap-produtos.xml") {
            if (!publicado) return new Response("Sitemap de produtos ainda não publicado", { status: 404 });
            return new Response(arquivo.body, { headers: {
                "Content-Type": "application/xml; charset=utf-8",
                "Cache-Control": "public, max-age=300"
            } });
        }
        if (caminho === "/sitemap.xml" && publicado) {
            return new Response('<?xml version="1.0" encoding="UTF-8"?>' +
                '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
                '<sitemap><loc>' + url.origin + '/sitemap-paginas.xml</loc></sitemap>' +
                '<sitemap><loc>' + url.origin + '/sitemap-produtos.xml</loc></sitemap></sitemapindex>',
                { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
        }
        const xml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
            '<url><loc>' + url.origin + '/</loc></url></urlset>';
        return new Response(xml, { headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=300"
        } });
    }

    /* A raiz do domínio dela é a vitrine dela. */
    if (caminho === "/") {
        return montarVitrine({ request, env, slug: loja, proprio: true });
    }

    /* /produto/<nome>-<ean> no domínio da farmácia é a página de compra
       DELA — com o preço dela e o catálogo dela.

       E canônica de si mesma. Apontar para a plataforma empurraria para
       o nosso domínio tudo que a farmácia construir no Google, que é o
       contrário de dar um endereço a ela. */
    const produto = caminho.match(/^\/produto\/(.+)$/);
    if (produto) {
        const { nome, catalogo } = await dadosDaLoja(loja, env);
        return montarPaginaProduto({
            request, env,
            rota: produto[1],
            slugLoja: loja,
            nomeLoja: nome,
            catalogo,
            proprio: true
        });
    }

    /* /loja/<slug>/... dentro do domínio de uma farmácia.

       Esta regra nasceu para um caso só — não servir a vitrine de uma
       CONCORRENTE no endereço dela — e engolia junto o endereço da
       própria loja. Como todo card do site aponta para
       /loja/<slug>/produto/<nome>-<ean>, clicar num produto no domínio
       da farmácia voltava para a home. Quebrado desde que o subdomínio
       entrou no ar, e sem erro nenhum: só um redirecionamento.

       Agora o slug é lido. Dela, é a página dela, no endereço curto;
       de outra, vai para a raiz como antes. */
    const dentroDeLoja = caminho.match(/^\/loja\/([a-z0-9-]+)(\/.*)?$/);

    if (dentroDeLoja) {

        const slugPedido = dentroDeLoja[1];
        const resto = dentroDeLoja[2] || "";

        if (slugPedido !== loja) {
            return Response.redirect(url.origin + "/", 302);
        }

        /* 301, e não 302: o endereço com /loja/ no meio é o da
           plataforma, e no domínio dela o certo é o curto. Dizer ao
           Google que a mudança é definitiva é o que evita as duas
           versões disputando a mesma página.

           A busca vai junto — um link compartilhado com ?busca= não
           pode perder o que a pessoa procurou no caminho. */
        const destinoProprio = resto && resto !== "/" ? resto : "/";
        return Response.redirect(url.origin + destinoProprio + url.search, 301);

    }

    /* Carrinho, encarte, oferta, CSS, imagens: tudo igual. O que muda
       entre as farmácias é o que a vitrine e a página de produto
       carregam — e isso elas já resolvem sozinhas. */
    return next();
}
