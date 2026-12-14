/* O estoque das três unidades da rede, por EAN, num arquivo leve.

   O site único mostra o catálogo da principal (Oliveira), e com ele o
   estoque DELA. Medido no dia em que isto foi escrito: dos 12.087
   produtos da principal, 5.093 estavam zerados lá — e 4.305 desses tinham
   estoque na Prudente ou na Jardim Silvina. O cliente via "esgotado" num
   produto que a rede tinha na prateleira.

   Somar no navegador exigiria baixar os três catálogos (≈15 MB). Somar
   numa função da Pages estoura o limite de CPU. Então soma aqui, na CPU
   do GitHub, e publica só o que importa: o estoque de cada unidade, por
   EAN, dos produtos que têm estoque em alguma unidade além da principal.

   Formato (dados/estoque-rede.json):
     {
       "atualizado": "2026-12-11T15:00:00.000Z",
       "unidades": ["mais-barato", "prudente-01", "mb-jdsilvina"],
       "nomes":    { "mais-barato": "Parque São Bernardo", ... },
       "estoque":  { "7891106000888": [40, 3, 0], ... }   // na ordem de "unidades"
       "precos":   { "7897595631770": [[6.99, 0], [37.99, 0], null], ... }
     }

   PREÇOS: o preço devia ser igual nas três, mas o cadastro diverge — a
   Oliveira com R$ 6,70 o que a Prudente vende a R$ 19,99, ou R$ 0,01
   num item de R$ 39,99. O site cobra o MAIOR preço da rede, menos quando
   a principal tem promoção no Farmax: aí fica a promoção dela (ver
   aplicarPrecoDaRede em public/script.js). "precos" traz [venda, promoção]
   de cada unidade (null onde ela não tem o produto), só dos produtos em
   que alguma unidade diverge da principal: o resto, o catálogo já diz.

   Os catálogos vêm do endereço que o cadastro de cada loja informa (a
   mesma fonte que o site usa); se o cadastro não responder, o nome
   padrão no repositório Produtos.

   Uso: node scripts/gerar-estoque-rede.mjs
*/

import { mkdir, readFile, writeFile } from "node:fs/promises";

const PROXY = (process.env.PEDIDOS_PROXY_URL || "https://farmatech-pedidos-proxy.zaureliojr.workers.dev").replace(/\/$/, "");
const BASE_CATALOGO = process.env.BASE_CATALOGO || "https://raw.githubusercontent.com/zaureliojr-bit/Produtos/refs/heads/main/";

/* A principal primeiro: é o catálogo dela que o site mostra. Mesma lista
   de functions/_rede.js. */
const UNIDADES = [
    { slug: "mais-barato",  arquivo: "produtos.json",              apelido: "Parque São Bernardo" },
    { slug: "prudente-01",  arquivo: "produtos-prudente-01.json",  apelido: "Prudente" },
    { slug: "mb-jdsilvina", arquivo: "produtos-mb-jdsilvina.json", apelido: "Jardim Silvina" }
];

/* "19,99", 19.99, "" e lixo: devolve número ≥ 0 (0 = sem preço). */
function valor(v) {
    const n = Number(String(v ?? "").replace(",", "."));
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

/* O que a unidade cobra: a promoção, quando é promoção de verdade. */
const cobrado = ([venda, promo]) => (promo > 0 && promo < venda ? promo : venda);

/* "12", 12, "12,00" e lixo: devolve número ou null (não sei ≠ zero). */
function quantidade(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(String(v).replace(",", "."));
    return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : null;
}

async function cadastro(slug) {
    try {
        const r = await fetch(`${PROXY}/loja?slug=${encodeURIComponent(slug)}`);
        if (!r.ok) return null;
        return await r.json();
    } catch { return null; }
}

async function catalogoDe(u) {
    const dados = await cadastro(u.slug);
    const url = dados && /^https:\/\/raw\.githubusercontent\.com\//.test(dados.catalogo || "")
        ? dados.catalogo
        : BASE_CATALOGO + u.arquivo;
    const r = await fetch(url, { headers: { "Cache-Control": "no-cache" } });
    if (!r.ok) throw new Error(`${u.slug}: catálogo HTTP ${r.status}`);
    const json = await r.json();
    const produtos = Array.isArray(json) ? json : json.produtos;
    if (!Array.isArray(produtos) || !produtos.length) throw new Error(`${u.slug}: catálogo vazio`);
    const nome = (dados && dados.loja && dados.loja.bairro) || u.apelido;
    return { produtos, nome };
}

const catalogos = [];
for (const u of UNIDADES) {
    /* Unidade que falhou derruba a geração inteira, de propósito: um
       arquivo sem a Prudente diria "esgotado" para tudo que só ela tem,
       e o arquivo anterior (mais velho, mas inteiro) é melhor que esse. */
    catalogos.push(await catalogoDe(u));
}

const porEan = new Map();
const precoPorEan = new Map();
catalogos.forEach(({ produtos }, i) => {
    for (const p of produtos) {
        const ean = String(p.ean || "").replace(/\D/g, "");
        if (!/^\d{8,14}$/.test(ean)) continue;
        const par = [valor(p.precoVenda), valor(p.precoPromocao)];
        if (par[0] > 0) {
            if (!precoPorEan.has(ean)) precoPorEan.set(ean, UNIDADES.map(() => null));
            /* EAN repetido no mesmo catálogo: fica o mais caro, pela
               mesma regra do resto. */
            const atual = precoPorEan.get(ean)[i];
            if (!atual || cobrado(par) > cobrado(atual)) precoPorEan.get(ean)[i] = par;
        }
        const q = quantidade(p.estoque);
        if (q === null) continue;
        if (!porEan.has(ean)) porEan.set(ean, UNIDADES.map(() => 0));
        /* EAN repetido no mesmo catálogo: soma, porque são lotes/cadastros
           do mesmo produto naquela loja. */
        porEan.get(ean)[i] += q;
    }
});

const estoque = {};
let resgatados = 0;
for (const [ean, qtds] of [...porEan.entries()].sort()) {
    const foraDaPrincipal = qtds.slice(1).some((q) => q > 0);
    if (!foraDaPrincipal) continue;          // a principal já está no catálogo
    estoque[ean] = qtds;
    if (qtds[0] === 0) resgatados++;
}

/* Só onde alguma unidade cobra diferente da principal — para mais OU
   para menos: se a principal baixar o preço depois desta geração, o
   site ainda sabe que a outra cobra mais. */
const precos = {};
const maisCaros = [];
for (const [ean, pares] of [...precoPorEan.entries()].sort()) {
    const base = pares[0] ? cobrado(pares[0]) : 0;
    const diverge = pares.slice(1).some((par) => par && Math.abs(cobrado(par) - base) >= 0.01);
    if (!pares[0] || !diverge) continue;
    precos[ean] = pares;
    const maior = Math.max(...pares.filter(Boolean).map(cobrado));
    const promoNaPrincipal = pares[0][1] > 0 && pares[0][1] < pares[0][0];
    if (maior > base && !promoNaPrincipal) maisCaros.push({ ean, base, maior });
}

const saida = {
    atualizado: new Date().toISOString(),
    unidades: UNIDADES.map((u) => u.slug),
    nomes: Object.fromEntries(UNIDADES.map((u, i) => [u.slug, catalogos[i].nome])),
    estoque,
    precos
};

/* Só regrava se o ESTOQUE mudou — ou se a data passou de 12 h: o site
   ignora arquivo com mais de 26 h, e num feriado sem venda o estoque
   fica igual o dia todo sem estar errado. */
const pasta = new URL("../dados/", import.meta.url);
const arquivo = new URL("estoque-rede.json", pasta);
await mkdir(pasta, { recursive: true });
const anterior = await readFile(arquivo, "utf8").then(JSON.parse).catch(() => null);
const igual = anterior && JSON.stringify(anterior.estoque) === JSON.stringify(estoque)
    && JSON.stringify(anterior.nomes) === JSON.stringify(saida.nomes)
    && JSON.stringify(anterior.precos) === JSON.stringify(precos)
    && Date.now() - Date.parse(anterior.atualizado) < 12 * 60 * 60 * 1000;
if (!igual) await writeFile(arquivo, JSON.stringify(saida) + "\n");

console.log(`${Object.keys(estoque).length} produtos com estoque fora da principal; ` +
    `${resgatados} zerados na principal e disponíveis em outra unidade` + (igual ? " (sem mudança)" : ""));

/* Para quem olha o log do GitHub: onde a diferença é grande, o erro pode
   estar no preço MAIOR (um 199,90 no lugar de 19,99) — e é ele que o site
   cobra. Vale conferir no Farmax. */
maisCaros.sort((a, b) => b.maior / b.base - a.maior / a.base);
console.log(`${maisCaros.length} produtos mais caros em outra unidade que na principal; o site cobra o maior.`);
for (const m of maisCaros.filter((m) => m.maior >= 2 * m.base).slice(0, 30)) {
    console.log(`  ${m.ean}  principal ${m.base.toFixed(2)}  →  maior ${m.maior.toFixed(2)}`);
}
