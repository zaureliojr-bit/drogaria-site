/* O carrossel de banners da home: setas para pular, arrastar com o
   mouse e o encaixe exato em cada banner (sem o vizinho aparecendo na
   borda).

   Uso:
     BASE=http://127.0.0.1:8821 node teste-banner-setas.mjs
*/
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else {
        console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`);
        falhas++;
    }
}

const CATALOGO = {
    produtos: Array.from({ length: 30 }, (_, i) => ({
        codigo: String(i + 1), ean: "789110600" + String(1000 + i),
        descricao: `Produto de Teste ${i + 1} 500mg`, precoVenda: "20.00",
        categoria: i % 2 ? "GENERICO" : "HIGIENE", estoque: 10
    }))
};

const svg = (cor) => "data:image/svg+xml;base64," + Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><rect width="1200" height="400" fill="${cor}"/></svg>`
).toString("base64");
const BANNERS = [
    { imagem: svg("#1565c0"), link: "https://exemplo.test/parceiro", alt: "Um" },
    { imagem: svg("#2e7d32"), alt: "Dois" },
    { imagem: svg("#c62828"), alt: "Três" }
];

const navegador = await chromium.launch({ executablePath: process.env.CHROME_PATH });

for (const [nome, largura, altura] of [["computador", 1440, 900], ["celular", 390, 844]]) {
    console.log(`\n${nome} (${largura}px)`);
    const contexto = await navegador.newContext({ viewport: { width: largura, height: altura } });
    const pagina = await contexto.newPage();
    const erros = [];
    pagina.on("pageerror", (e) => erros.push(e.message));
    await pagina.addInitScript(() => { try { localStorage.setItem("entrada-vista", "1"); } catch (e) {} });
    await pagina.route(/produtos.*\.json|raw\.githubusercontent/, (r) => r.fulfill({
        status: 200, contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(CATALOGO)
    }));
    await pagina.route(/farmatech-pedidos-proxy/, (r) => r.fulfill({
        status: 200, contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ ok: true, loja: null, encarte: null, banners: BANNERS })
    }));
    await pagina.goto(BASE + "/loja/mais-barato", { waitUntil: "domcontentloaded" });
    const temSetas = await pagina.waitForSelector(".promos-seta-prox", { timeout: 20000 }).then(() => true, () => false);
    conferir("com três banners aparecem as setas", temSetas);
    if (!temSetas) { await contexto.close(); continue; }
    await pagina.locator("#promos").scrollIntoViewIfNeeded();

    const estado = () => pagina.evaluate(() => {
        const caixa = document.getElementById("promos");
        const borda = caixa.getBoundingClientRect().left;
        const itens = [...caixa.querySelectorAll(".promo-item")];
        return {
            encaixado: itens.findIndex((i) => Math.abs(i.getBoundingClientRect().left - borda) < 2),
            ponto: [...document.querySelectorAll(".promo-ponto")].findIndex((p) => p.classList.contains("ativo"))
        };
    });
    const esperar = () => pagina.waitForTimeout(900);

    conferir("começa no primeiro, encaixado", (await estado()).encaixado === 0, JSON.stringify(await estado()));
    await pagina.click(".promos-seta-prox"); await esperar();
    let e = await estado();
    conferir("a seta pula para o próximo banner, encaixado e com o pontinho certo",
        e.encaixado === 1 && e.ponto === 1, JSON.stringify(e));
    await pagina.click(".promos-seta-prox"); await esperar();
    await pagina.click(".promos-seta-prox"); await esperar();
    e = await estado();
    conferir("do último, o próximo volta ao primeiro", e.encaixado === 0 && e.ponto === 0, JSON.stringify(e));
    await pagina.click(".promos-seta-ant"); await esperar();
    e = await estado();
    conferir("do primeiro, o anterior vai ao último", e.encaixado === 2 && e.ponto === 2, JSON.stringify(e));

    if (largura > 600) {
        await pagina.click(".promos-seta-prox"); await esperar();
        const r = await pagina.locator("#promos").boundingBox();
        const y = r.y + r.height / 2;
        await pagina.mouse.move(r.x + r.width * 0.7, y);
        await pagina.mouse.down();
        for (let k = 1; k <= 10; k++) await pagina.mouse.move(r.x + r.width * 0.7 - k * 25, y);
        await pagina.mouse.up(); await esperar();
        e = await estado();
        conferir("arrastar com o mouse leva ao próximo", e.encaixado === 1, JSON.stringify(e));
        conferir("e o arrasto não abre o link do banner",
            !pagina.url().includes("exemplo.test") && contexto.pages().length === 1, pagina.url());
    }

    conferir("nenhum erro de script", erros.length === 0, erros.join(" | "));
    await contexto.close();
}

await navegador.close();
console.log(falhas === 0 ? "\nTudo certo.\n" : `\n${falhas} falha(s).\n`);
process.exit(falhas === 0 ? 0 : 1);
