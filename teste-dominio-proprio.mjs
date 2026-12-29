/* Domínio próprio de farmácia cliente (DOMINIOS_PROPRIOS, _dominios.js).

   Uso:
     node stub-porteiro.mjs &
     npx wrangler@3 pages dev public --port 8823 \
       --binding PEDIDOS_PROXY_URL=http://127.0.0.1:8899 \
       --binding DOMINIO_PLATAFORMA=teste.local \
       --binding "DOMINIOS_PROPRIOS=farmaciadocentro.com.br=farma-centro"
     BASE=http://127.0.0.1:8823 node teste-dominio-proprio.mjs */
import http from "node:http";

const BASE = process.env.BASE || "http://127.0.0.1:8823";
let falhas = 0;
const conferir = (d, c, det = "") => {
    if (c) console.log(`  ok   ${d}`);
    else { console.log(`  FALHA ${d}${det ? "  → " + det : ""}`); falhas++; }
};
function pedir(caminho, host) {
    const e = new URL(BASE + caminho);
    return new Promise((ok, erro) => {
        http.request({ host: e.hostname, port: e.port, path: e.pathname + e.search, headers: { Host: host } }, (r) => {
            const p = []; r.on("data", (x) => p.push(x));
            r.on("end", () => ok({ status: r.statusCode, local: r.headers.location || "", corpo: Buffer.concat(p).toString("utf8") }));
        }).on("error", erro).end();
    });
}
const H = "farmaciadocentro.com.br";
const metaLoja = (html) => [...html.matchAll(/<meta name="loja" content="([^"]*)">/g)].map((m) => m[1]);

console.log("\ndomínio próprio");
let r = await pedir("/", H);
conferir("raiz é a vitrine dela", r.status === 200 && r.corpo.includes("Farmácia do Centro"), r.status);
conferir("uma meta loja só, a dela", metaLoja(r.corpo).join() === "farma-centro", metaLoja(r.corpo).join());
conferir("canônico no domínio dela", /<link rel="canonical" href="http:\/\/farmaciadocentro\.com\.br\/?"/.test(r.corpo));

for (const pagina of ["/carrinho.html", "/encarte.html", "/trabalhe-conosco.html"]) {
    r = await pedir(pagina, H);
    const final = r.status >= 300 && r.status < 400 ? await pedir(new URL(r.local, "http://x").pathname, H) : r;
    conferir(`${pagina}: diz que é dela`, metaLoja(final.corpo).join() === "farma-centro", final.status + " " + metaLoja(final.corpo).join());
}

r = await pedir("/loja/farma-centro/produto/x-7891234567895?busca=a", H);
conferir("/loja/<dela>/... encurta", r.status === 301 && r.local.endsWith("/produto/x-7891234567895?busca=a"), r.status + " " + r.local);
r = await pedir("/loja/mais-barato/", H);
conferir("vitrine de outra farmácia não é servida", r.status === 302, r.status + " " + r.local);

r = await pedir("/carrinho.html?x=1", "www." + H);
conferir("www: 301 para o sem www, mesmo caminho", r.status === 301 && r.local === "https://farmaciadocentro.com.br/carrinho.html?x=1", r.status + " " + r.local);
r = await pedir("/painel", "www." + H);
conferir("painel no www não é redirecionado", r.status !== 301, r.status + " " + r.local);
r = await pedir("/robots.txt", H);
conferir("robots com o sitemap dela", r.corpo.includes("Sitemap: http://farmaciadocentro.com.br/sitemap.xml"), r.corpo.slice(0, 120));

console.log("\no resto não muda");
r = await pedir("/", "outrodominio.com.br");
conferir("domínio não cadastrado: index de sempre", r.status === 200 && metaLoja(r.corpo).join() === "mais-barato", metaLoja(r.corpo).join());
r = await pedir("/", "farma-centro.teste.local");
conferir("subdomínio continua funcionando", r.status === 200 && r.corpo.includes("Farmácia do Centro"));

console.log(falhas === 0 ? "\nTudo certo.\n" : `\n${falhas} falha(s).\n`);
process.exit(falhas ? 1 : 0);
