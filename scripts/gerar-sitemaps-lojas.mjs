import { mkdir, writeFile, readFile } from "node:fs/promises";
const proxy = (process.env.PEDIDOS_PROXY_URL || "https://farmatech-pedidos-proxy.zaureliojr.workers.dev").replace(/\/$/, "");
const lojas = JSON.parse(process.env.SEO_LOJAS || '{"mais-barato":"mais-barato.drogalink.com.br","prudente-01":"mb-prudente.drogalink.com.br"}');
const slugificar = texto => String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,120);
const pasta = new URL("../public/seo/", import.meta.url);
await mkdir(pasta,{recursive:true});
let falhas = 0;
for (const [slug,host] of Object.entries(lojas)) {
  try {
    if (!/^[a-z0-9-]+$/.test(slug) || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) throw Error("Cadastro inválido");
    const cadastro = await fetch(proxy + "/loja?slug=" + encodeURIComponent(slug));
    if (!cadastro.ok) throw Error("Cadastro HTTP " + cadastro.status);
    const dados = await cadastro.json();
    if (!dados.loja || !/^https:\/\/raw\.githubusercontent\.com\//.test(dados.catalogo || "")) throw Error("Catálogo próprio ausente");
    const resposta = await fetch(dados.catalogo);
    if (!resposta.ok) throw Error("Catálogo HTTP " + resposta.status);
    const catalogo = await resposta.json();
    if (!Array.isArray(catalogo.produtos) || !catalogo.produtos.length) throw Error("Catálogo vazio");
    const vistos = new Set(), urls = [];
    for (const p of catalogo.produtos) {
      const ean = String(p.ean || "").replace(/\D/g,"");
      if (!/^\d{8,14}$/.test(ean) || !p.descricao || vistos.has(ean)) continue;
      vistos.add(ean);
      const nome = slugificar(p.descricao);
      urls.push("https://" + host + "/produto/" + (nome ? nome + "-" : "") + ean);
      if (urls.length >= 50000) break;
    }
    if (!urls.length) throw Error("Nenhum produto válido");
    const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map(u=>"<url><loc>"+u+"</loc></url>").join("\n") + "\n</urlset>\n";
    const arquivo = new URL(slug + ".xml",pasta);
    if (await readFile(arquivo,"utf8").catch(()=>"") !== xml) await writeFile(arquivo,xml);
    console.log(slug,urls.length);
  } catch (e) { console.error(slug,e.message); falhas++; }
}
if (falhas) process.exitCode = 1;
