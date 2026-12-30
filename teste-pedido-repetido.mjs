/* O mesmo pedido tocado de novo não vira outro pedido.

   Caso real: o WhatsApp não abriu (navegador do Instagram bloqueia a
   janela), o carrinho ficou cheio, a cliente tocou em "Finalizar" de
   novo — e a loja recebeu o mesmo pedido cinco vezes, cada um com um
   número. Agora o número se repete, e o worker descarta a repetição.

   Uso:
     npx wrangler pages dev public --port 8821
     BASE=http://127.0.0.1:8821 node teste-pedido-repetido.mjs
*/
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";
let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else { console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`); falhas++; }
}

const CATALOGO = { produtos: [
    { codigo: "43378", ean: "7896061996627", descricao: "Fralda Babysec Ultra Sec Hiper Xg 56un",
      precoVenda: "68.99", categoria: "HIGIENE", estoque: 10 }
] };

const navegador = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}
);
const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 } });
const pagina = await contexto.newPage();
const chamadas = [];

await pagina.addInitScript(() => {
    if (!sessionStorage.getItem("semeado")) {
        sessionStorage.setItem("semeado", "1");
        localStorage.setItem("carrinho", JSON.stringify([{ codigo: "43378", ean: "7896061996627",
            nome: "Fralda Babysec Ultra Sec Hiper Xg 56un", preco: 68.99, qtd: 1 }]));
    }
    /* O navegador que bloqueia a janela do WhatsApp. */
    window.open = () => null;
});
await pagina.route(/raw\.githubusercontent/, (r) => r.fulfill({ status: 200,
    contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" },
    body: JSON.stringify(CATALOGO) }));
await pagina.route("**/farmatech-pedidos-proxy*/**", (r) => {
    const rota = new URL(r.request().url()).pathname;
    const corpo = r.request().postData();
    if (rota === "/pedidos") chamadas.push(JSON.parse(corpo));
    return r.fulfill({ status: 200, contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify(rota === "/pedidos" ? { sucesso: true } : {}) });
});
await pagina.route(/script\.google\.com|imagens-proxy|googletagmanager|cloudflareinsights/, (r) => r.fulfill({ status: 204, body: "" }));

/* Bloqueada a janela, o site troca a própria aba pelo WhatsApp; a
   cliente volta e o carrinho segue cheio. Cada tentativa é isso. */
await pagina.route(/api\.whatsapp\.com|wa\.me/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>WhatsApp</p>" }));

async function tentar(telefone = "11962705877") {
    await pagina.goto(BASE + "/carrinho.html", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(2500);
    await pagina.fill("#nome", "Isabelly");
    await pagina.fill("#telefone", telefone);
    await pagina.selectOption("#pagamento", "Cartão Débito");
    await pagina.click(".btn-finalizar");
    await pagina.waitForTimeout(1500);
}

console.log("\n1. WhatsApp bloqueado, a cliente volta e toca de novo");
await tentar(); await tentar(); await tentar();
const refs = chamadas.map((c) => c.ref);
conferir("três tentativas, um número só", refs.length === 3 && new Set(refs).size === 1, JSON.stringify(refs));
conferir("e o mesmo link de acompanhar", new Set(chamadas.map((c) => c.acompanhar)).size === 1);

console.log("\n2. mudou o carrinho: aí é outro pedido");
await pagina.evaluate(() => {
    const c = JSON.parse(localStorage.getItem("carrinho")); c[0].qtd = 2;
    localStorage.setItem("carrinho", JSON.stringify(c));
});
await tentar();
conferir("duas fraldas ganham número novo", chamadas.at(-1).ref !== refs[0], chamadas.at(-1).ref);

console.log("\n3. outro telefone: outro pedido");
const antes = chamadas.at(-1).ref;
await tentar("11954664429");
conferir("número novo", chamadas.at(-1).ref !== antes, chamadas.at(-1).ref);

console.log("\n4. passados 30 minutos, o mesmo carrinho é pedido novo");
await pagina.evaluate(() => {
    const u = JSON.parse(localStorage.getItem("ultimoPedido")); u.quando -= 31 * 60 * 1000;
    localStorage.setItem("ultimoPedido", JSON.stringify(u));
});
const antes2 = chamadas.at(-1).ref;
await tentar("11954664429");
conferir("número novo", chamadas.at(-1).ref !== antes2, chamadas.at(-1).ref);

await navegador.close();
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exitCode = falhas ? 1 : 0;
