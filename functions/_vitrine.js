/* A vitrine de uma farmácia.

   É a página que responde pela busca que vale dinheiro para farmácia de
   bairro: "farmácia perto de mim", "farmácia aberta agora em São
   Bernardo". Quem responde por ela não é a página de um remédio — é a
   página do lugar, com endereço, horário e telefone em dado estruturado.

   DOIS ENDEREÇOS CHEGAM AQUI

     /loja/<slug>                      na plataforma
     <slug>.drogalink.com.br/          no domínio da própria farmácia

   O segundo é o que se vende: a farmácia tem o endereço dela, e o cliente
   dela nunca vê o nome da plataforma. O primeiro continua existindo para
   a plataforma mostrar as lojas e para quem ainda não tem subdomínio.

   Serve o mesmo index.html da home. O que muda é a cabeça: título,
   descrição, canônico, a marca (logotipo e cor) e, principalmente, o
   bloco de `Pharmacy` — que no HTML está escrito com os dados da primeira
   farmácia e aqui é substituído pelos da loja certa. Sem essa
   substituição, a segunda farmácia publicaria o endereço e o CRF da
   primeira, o que não é bug de software, é problema sanitário. */

import { escapar, TrocarTexto, ParaRaiz, porteiro } from "./_paginaProduto.js";

const DIAS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/* `proprio` diz que a página está sendo servida no domínio DA FARMÁCIA.

   Muda o canônico: no domínio dela, as páginas dela apontam para elas
   mesmas. Apontar para a plataforma empurraria para o nosso domínio tudo
   que a farmácia construir no Google — que é exatamente o contrário de
   dar um endereço a ela. */
export async function montarVitrine({ request, env, slug: slugPedido, proprio = false, rede = null }) {
    const url = new URL(request.url);
    const origem = url.origin;

    const slug = String(slugPedido || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 60);

    /* Sem slug no domínio próprio não há para onde redirecionar que não
       seja aqui mesmo. Serve a casca, pelo mesmo motivo do catch abaixo. */
    if (!slug) {
        return proprio
            ? env.ASSETS.fetch(new Request(origem + "/index.html", { redirect: "follow" }))
            : Response.redirect(origem + "/", 302);
    }

    /* A loja vem do worker, com cache de 5 minutos na borda. Aqui, ao
       contrário da página de produto, a consulta é obrigatória: a página
       inteira fala de uma farmácia específica, e servi-la com os dados de
       outra é pior do que não servi-la. */
    let loja;
    let horario = [];
    let visual = null;
    let catalogo = "";
    try {
        const resposta = await fetch(`${porteiro(env)}/loja?slug=${encodeURIComponent(slug)}`, {
            cf: { cacheTtl: 300, cacheEverything: true }
        });
        if (resposta.status === 404) {
            /* Subdomínio apontado para uma farmácia que não existe (ou
               que foi desligada). Acontece quando alguém cria o domínio
               antes do cadastro, ou escreve o apelido errado no DNS. O
               recado diz o que conferir, em vez de só "não encontrada". */
            return new Response(
                `Nenhuma farmácia cadastrada com o apelido "${slug}".\n\n` +
                "Se este endereço acabou de ser criado, confira se o apelido do " +
                "domínio é o mesmo do cadastro, e se a filial já foi ligada.\n",
                { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } }
            );
        }
        if (!resposta.ok) throw new Error("HTTP " + resposta.status);

        const dados = await resposta.json();
        loja = dados.loja;
        horario = dados.horario || [];
        visual = dados.visual || null;
        catalogo = dados.catalogo || "";
        if (!loja) throw new Error("resposta sem loja");

    } catch (erro) {
        console.error("vitrine:", erro);

        /* Cadastro fora do ar.

           Na plataforma, manda para a home: ela funciona sem o cadastro
           e é melhor que uma página de erro.

           No domínio DA FARMÁCIA isso seria um laço infinito — a home
           dela É esta página. Então serve o index.html como está, com a
           marca da casa: o cliente vê a loja funcionando, compra, e o
           único prejuízo é o endereço no rodapé estar genérico até o
           cadastro voltar. Muito melhor que um navegador girando. */
        if (proprio) {
            return env.ASSETS.fetch(new Request(origem + "/index.html", { redirect: "follow" }));
        }

        return Response.redirect(origem + "/", 302);
    }

    const pagina = await env.ASSETS.fetch(new Request(origem + "/index.html", { redirect: "follow" }));
    if (!pagina.ok) return pagina;

    const endereco = [
        [loja.logradouro, loja.numero].filter(Boolean).join(", "),
        loja.complemento
    ].filter(Boolean).join(" - ");

    /* No domínio da farmácia, a vitrine dela é a raiz. Na plataforma, é
       /loja/<slug>. O canônico segue o endereço de verdade — duas
       páginas iguais em domínios diferentes, ambas se dizendo canônicas
       do mesmo lugar, é como se perde as duas. */
    const canonico = proprio ? origem + "/" : `${origem}/loja/${slug}`;

    /* O logotipo da filial, ou o da marca quando ela ainda não mandou o
       dela. Vale para a prévia do link e para o dado estruturado. */
    const logoDaLoja = (visual && visual.logo) || `${origem}/logo.png`;
    let titulo = `${loja.nome} — ${loja.cidade}/${loja.uf}`;
    let descricao =
        `${loja.nome} em ${loja.cidade}. ${endereco}. Medicamentos, perfumaria e higiene ` +
        `com entrega rápida. Veja preços e peça pelo site.`;

    /* Uma OpeningHoursSpecification por faixa de horário. Agrupar dias
       iguais deixaria o JSON menor, mas a conta de agrupar é onde entra
       erro, e o Google aceita a lista solta sem reclamar. */
    const aberturas = horario.map((h) => ({
        "@type": "OpeningHoursSpecification",
        dayOfWeek: DIAS[Number(h.dia)] || "Monday",
        opens: h.abre,
        closes: h.fecha
    }));

    const farmacia = {
        "@context": "https://schema.org",
        "@type": "Pharmacy",
        name: loja.nome,
        url: canonico,
        image: logoDaLoja,
        telephone: loja.telefone || undefined,
        priceRange: "$",
        currenciesAccepted: "BRL",
        address: {
            "@type": "PostalAddress",
            streetAddress: endereco,
            addressLocality: loja.cidade,
            addressRegion: loja.uf,
            postalCode: loja.cep,
            addressCountry: "BR"
        },
        geo: Number.isFinite(loja.latitude) && Number.isFinite(loja.longitude)
            ? { "@type": "GeoCoordinates", latitude: loja.latitude, longitude: loja.longitude }
            : undefined,
        openingHoursSpecification: aberturas.length ? aberturas : undefined,
        areaServed: loja.cidade ? { "@type": "City", name: loja.cidade } : undefined
    };

    /* No site único da rede, a página é das TRÊS unidades.

       Um bloco de Pharmacy por unidade, cada um com o endereço, o horário
       e a coordenada dela: é o que deixa cada loja ter a sua entidade
       local no Google ("farmácia perto de mim") mesmo morando todas no
       mesmo endereço de site. Unidade cujo cadastro não respondeu fica
       de fora — publicar o endereço de uma com os dados de outra é o
       erro que este arquivo existe para não cometer. */
    let dadoEstruturado = farmacia;
    if (rede && Array.isArray(rede.unidades)) {
        const outras = await Promise.all(rede.unidades
            .filter((u) => u.slug !== slug)
            .map((u) => fetch(`${porteiro(env)}/loja?slug=${encodeURIComponent(u.slug)}`, {
                cf: { cacheTtl: 300, cacheEverything: true }
            }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
        const blocos = [farmacia];
        for (const d of outras) {
            const l = d && d.loja;
            if (!l) continue;
            const end = [[l.logradouro, l.numero].filter(Boolean).join(", "), l.complemento]
                .filter(Boolean).join(" - ");
            blocos.push({
                "@context": "https://schema.org",
                "@type": "Pharmacy",
                name: l.nome + (l.bairro ? " — " + l.bairro : ""),
                url: canonico,
                image: logoDaLoja,
                telephone: l.telefone || undefined,
                priceRange: "$",
                currenciesAccepted: "BRL",
                address: {
                    "@type": "PostalAddress",
                    streetAddress: end,
                    addressLocality: l.cidade,
                    addressRegion: l.uf,
                    postalCode: l.cep,
                    addressCountry: "BR"
                },
                geo: Number.isFinite(l.latitude) && Number.isFinite(l.longitude)
                    ? { "@type": "GeoCoordinates", latitude: l.latitude, longitude: l.longitude }
                    : undefined,
                openingHoursSpecification: (d.horario || []).length ? d.horario.map((h) => ({
                    "@type": "OpeningHoursSpecification",
                    dayOfWeek: DIAS[Number(h.dia)] || "Monday",
                    opens: h.abre,
                    closes: h.fecha
                })) : undefined
            });
        }
        if (loja.bairro) farmacia.name = loja.nome + " — " + loja.bairro;
        dadoEstruturado = blocos;
        const n = blocos.length;
        titulo = `${rede.nome || loja.nome} — ${n > 1 ? n + " unidades" : loja.cidade + "/" + loja.uf}`;
        descricao =
            `${rede.nome || loja.nome}: ${n > 1 ? n + " unidades" : endereco}. Medicamentos, perfumaria ` +
            `e higiene com entrega pela unidade mais próxima de você. Veja preços e peça pelo site.`;
    }

    /* A marca da farmácia, escrita no servidor.

       O loja.js também faz isto, lendo a mesma API — mas ele roda depois
       da primeira pintura. Sem a versão do servidor, quem abre a vitrine
       de uma filial vê, por um instante, o logotipo e a cor da outra
       farmácia. Num site que existe para a marca do cliente, esse
       instante é o problema inteiro.

       Uma cor só, e as variações derivadas por color-mix com proporção
       fixa: a clara sempre quase branca, a escura sempre mais escura que
       a principal. O contraste fica garantido por construção, em vez de
       depender de quem preencheu o formulário.

       A validação do formato é repetida aqui de propósito. O worker já
       valida na gravação; isto é o que impede um dado estragado no banco
       de virar CSS arbitrário numa página do nosso domínio. */
    const corValida = visual && typeof visual.cor === "string" && /^#[0-9a-f]{6}$/i.test(visual.cor)
        ? visual.cor
        : "";

    const marca = corValida ? `
  <style>:root{
    --marca: ${corValida};
    --marca-escura: color-mix(in srgb, ${corValida} 70%, #000);
    --marca-clara: color-mix(in srgb, ${corValida} 12%, #fff);
    --marca-xclara: color-mix(in srgb, ${corValida} 5%, #fff);
  }</style>` : "";

    /* Qual catálogo esta vitrine lê.

       Cada farmácia publica o seu arquivo, e o script.js precisa do
       endereço na primeira pintura — ele baixa 2,6 MB e não pode esperar
       o cadastro responder. Por isso vem aqui, no HTML, e não da API.

       Sem a <meta>, o script.js usa o da farmácia original. É o que
       mantém a home e a página canônica de produto funcionando sem
       mudança nenhuma. */
    const metaCatalogo = /^https:\/\/raw\.githubusercontent\.com\//.test(catalogo)
        ? `\n  <meta name="catalogo" content="${escapar(catalogo)}">`
        : "";

    /* No domínio da própria farmácia, o card do produto aponta direto
       para /produto/<nome>-<ean>, sem o /loja/<slug> no meio.

       Sem esta marca o link saía no formato da plataforma e o
       middleware o encurtava com um 301 — funciona, mas é uma ida e
       volta ao servidor a cada clique em produto, num site que se usa
       no celular e na rua. */
    const metaPropria = proprio
        ? `\n  <meta name="loja-propria" content="${escapar(slug)}">`
        : "";

    const cabeca = `${marca}${metaCatalogo}${metaPropria}
  <link rel="canonical" href="${escapar(canonico)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${escapar(loja.nome)}">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:title" content="${escapar(titulo)}">
  <meta property="og:description" content="${escapar(descricao)}">
  <meta property="og:url" content="${escapar(canonico)}">
  <meta property="og:image" content="${escapar(logoDaLoja)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapar(titulo)}">
  <meta name="twitter:description" content="${escapar(descricao)}">
`;

    const reescrito = new HTMLRewriter()
        .on("title", new TrocarTexto(titulo))
        .on('meta[name="description"]', { element: (e) => e.setAttribute("content", descricao) })
        /* O index.html já traz canônico, og: e twitter: — todos da home e
           da Mais Barato. Acrescentar os desta loja por cima deixaria DOIS
           canônicos na mesma página, e duas instruções contraditórias é o
           mesmo que nenhuma: o Google ignora as duas. Então os antigos
           saem antes de os novos entrarem. */
        /* A vitrine vive em /loja/<slug>, duas barras fundo, e o
           index.html é escrito como se estivesse na raiz (href="style.css",
           src="logo.png"). Sem isto o navegador pede /loja/style.css e a
           página da farmácia abre sem CSS e sem JavaScript. Foi o teste
           de navegador que pegou: no servidor, a página respondia 200 e
           parecia perfeita. */
        .on("link[href]", new ParaRaiz("href"))
        .on("script[src]", new ParaRaiz("src"))
        .on("img[src]", new ParaRaiz("src"))
        .on("a[href]", new ParaRaiz("href"))
        /* De qual farmácia é esta página, para o JavaScript do site.

           O index.html traz `mais-barato` escrito, que é a loja da raiz
           da plataforma. Servindo OUTRA farmácia por cima dele, esta
           meta tem de virar a dela — senão o site da filial pede os
           banners, o encarte e o WhatsApp "da loja da página" e recebe
           os da Mais Barato. Pior: manda o PEDIDO para a fila dela. */
        .on('meta[name="loja"]', {
            element: (e) => e.setAttribute("content", slug)
        })
        .on('link[rel="canonical"]', { element: (e) => e.remove() })
        .on('meta[property^="og:"]', { element: (e) => e.remove() })
        .on('meta[name^="twitter:"]', { element: (e) => e.remove() })
        /* O Pharmacy do HTML é o da Mais Barato. Aqui ele é trocado pelo
           da loja do caminho — o atributo data-loja-jsonld no index.html
           existe só para este seletor poder achá-lo sem confundir com o
           bloco de WebSite, que fica ao lado. */
        .on("script[data-loja-jsonld]", {
            element: (e) => e.setInnerContent(JSON.stringify(dadoEstruturado), { html: true })
        })
        /* O logotipo no cabeçalho da página. Trocado no servidor pelo
           mesmo motivo da cor: o loja.js chega depois da primeira
           pintura, e a filial não pode aparecer, nem por um instante,
           com a marca da outra farmácia. */
        .on('img[data-loja="logo"]', {
            element: (e) => { if (visual && visual.logo) e.setAttribute("src", visual.logo); }
        })
        .on('meta[name="theme-color"]', {
            element: (e) => { if (corValida) e.setAttribute("content", corValida); }
        })
        .on("head", { element: (e) => e.append(cabeca, { html: true }) })
        .transform(pagina);

    const cabecalhos = new Headers(reescrito.headers);
    cabecalhos.set("Content-Type", "text/html; charset=utf-8");
    cabecalhos.set("Cache-Control", "public, max-age=60, s-maxage=300");

    return new Response(reescrito.body, { status: 200, headers: cabecalhos });
}
