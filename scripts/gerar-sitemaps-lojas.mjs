import { mkdir, writeFile, readFile } from "node:fs/promises";
const proxy = (process.env.PEDIDOS_PROXY_URL || "https://farmatech-pedidos-proxy.zaureliojr.workers.dev").replace(/\/$/, "");
const lojas = JSON.parse(process.env.SEO_LOJAS || '{"mais-barato":"mais-barato.drogalink.com.br","prudente-01":"mb-prudente.drogalink.com.br"}');
/* Site único da rede (functions/_rede.js): um sitemap só, com o catálogo
   da unidade principal no endereço oficial da rede, gravado em
   seo/rede.xml. SEO_REDE_HOST = o PRIMEIRO host de REDE_HOSTS. Vazio,
   nada muda. A entrada "rede" é tratada como a loja principal. */
const REDE_PRINCIPAL = process.env.SEO_REDE_PRINCIPAL || "mais-barato";
const hostRede = String(process.env.SEO_REDE_HOST || "").trim().toLowerCase();
if (hostRede) lojas["rede"] = hostRede;
const slugificar = texto => String(texto || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,120);
const pasta = new URL("../public/seo/", import.meta.url);
await mkdir(pasta,{recursive:true});
let falhas = 0;
for (const [slug,host] of Object.entries(lojas)) {
  try {
    if (!/^[a-z0-9-]+$/.test(slug) || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) throw Error("Cadastro inválido");
    const slugCadastro = slug === "rede" ? REDE_PRINCIPAL : slug;
    const cadastro = await fetch(proxy + "/loja?slug=" + encodeURIComponent(slugCadastro));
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
