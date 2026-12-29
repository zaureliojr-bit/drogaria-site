/* =====================================================================
   Domínio próprio de cada farmácia cliente
   =====================================================================

   Uma farmácia que já tem o endereço dela (ex.: maisofertatijuca.com.br)
   aponta o domínio para a Pages e ganha a vitrine dela na raiz, como no
   subdomínio <slug>.drogalink.com.br.

   Cadastro numa variável da Pages, DOMINIOS_PROPRIOS, para que cliente
   novo não precise de mudança no código:

       maisofertatijuca.com.br=mais-oferta-tijuca
       outrafarmacia.com.br=outra-farmacia

   Um par por linha (vírgula e espaço também separam). O www de cada
   domínio é aceito sozinho e leva com 301 para o endereço sem www: um
   endereço só para o Google.

   A rede Mais Barato (site único) NÃO entra aqui: ela tem regra própria,
   em _rede.js, e vem antes no middleware. */

const HOST_VALIDO = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const SLUG_VALIDO = /^[a-z0-9-]{1,60}$/;

/* { "maisofertatijuca.com.br": "mais-oferta-tijuca", ... } */
export function dominiosProprios(env) {
    const mapa = {};
    String((env && env.DOMINIOS_PROPRIOS) || "")
        .toLowerCase()
        .split(/[\s,;]+/)
        .forEach((par) => {
            const [hostCru, slugCru] = par.split("=");
            const host = String(hostCru || "").replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
            const slug = String(slugCru || "").trim();
            if (HOST_VALIDO.test(host) && SLUG_VALIDO.test(slug)) mapa[host] = slug;
        });
    return mapa;
}

/* A farmácia dona deste Host, ou null. `oficial` é o endereço sem www;
   `www` diz se quem chegou usou o www (o middleware redireciona). */
export function lojaDoDominioProprio(request, env) {
    const host = new URL(request.url).hostname.toLowerCase();
    const mapa = dominiosProprios(env);
    const semWww = host.replace(/^www\./, "");
    const slug = mapa[semWww];
    if (!slug) return null;
    return { slug, oficial: semWww, www: host !== semWww };
}

/* Toda página HTML no domínio próprio diz de quem é. As estáticas
   (carrinho, encarte, oferta, trabalhe conosco) não passam pela
   vitrine; sem esta meta o navegador não saberia a loja, e o PEDIDO
   iria para a farmácia principal da plataforma. */
export function comMetaDaLoja(resposta, slug) {
    const tipo = resposta.headers.get("Content-Type") || "";
    if (!/text\/html/i.test(tipo)) return resposta;
    return new HTMLRewriter()
        .on('meta[name="loja"]', { element: (e) => e.remove() })
        .on("head", { element: (e) => e.prepend(`<meta name="loja" content="${slug}">`, { html: true }) })
        .transform(resposta);
}
