/* O carrinho de uma farmácia não passa para a outra.

   Caso real (caça-bugs, jan/2027): no endereço da plataforma as
   farmácias dividem o mesmo endereço (/loja/<slug>), e o carrinho era
   guardado com uma chave só. Cada farmácia tem os códigos do próprio
   sistema: a Fralda Babysec de R$ 68,99 de uma virou o Shampoo de
   R$ 9,90 da outra, com o aviso "1 preço atualizado".

   Uso:
     node stub-porteiro.mjs &
     npx wrangler pages dev public --port 8821 --binding PEDIDOS_PROXY_URL=http://127.0.0.1:8899 \
       --binding DOMINIO_PLATAFORMA=teste.local --binding REDE_HOSTS=maisbarato.teste.local
     BASE=http://127.0.0.1:8821 node teste-carrinho-por-loja.mjs
*/
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";
let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else { console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`); falhas++; }
}

/* O mesmo código interno, produtos diferentes: é o que acontece entre
   dois sistemas de farmácia. */
const A = { produtos: [{ codigo: "43378", ean: "7896061996627", descricao: "Fralda Babysec Ultra Sec Hiper Xg 56un", precoVenda: "68.99", categoria: "HIGIENE", estoque: 10 }] };
const B = { produtos: [{ codigo: "43378", ean: "7891000000001", descricao: "Shampoo Anticaspa 200ml", precoVenda: "9.90", categoria: "HIGIENE", estoque: 10 }] };

const navegador = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const pagina = await (await navegador.newContext({ viewport: { width: 390, height: 844 } })).newPage();
await pagina.route(/raw\.githubusercontent/, (r) => r.fulfill({ status: 200, contentType: "application/json",
    headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(/farma-centro/.test(r.request().url()) ? B : A) }));
await pagina.route("**/farmatech-pedidos-proxy*/**", (r) => {
    const u = new URL(r.request().url());
    const slug = u.searchParams.get("loja") || "mais-barato";
    const corpo = u.pathname === "/loja" ? { loja: { slug, nome: slug, whatsapp: "5511925190101", fuso: "America/Sao_Paulo" }, horario: [],
        catalogo: "https://raw.githubusercontent.com/x/y/main/" + (slug === "farma-centro" ? "produtos-farma-centro.json" : "produtos.json") } : {};
    return r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(corpo) });
});
await pagina.route(/imagens-proxy|googletagmanager|cloudflareinsights|exemplo\.test/, (r) => r.fulfill({ status: 204, body: "" }));

const itens = () => pagina.evaluate(() => JSON.parse(localStorage.getItem("carrinho") || "[]").map((i) => i.nome));
const abrir = async (slug) => { await pagina.goto(`${BASE}/loja/${slug}`, { waitUntil: "domcontentloaded" }); await pagina.waitForTimeout(3500); };

console.log("\n1. cada farmácia com o seu carrinho");
await abrir("mais-barato");
await pagina.evaluate(() => { carrinho = [{ codigo: "43378", ean: "7896061996627", nome: "Fralda Babysec Ultra Sec Hiper Xg 56un", preco: 68.99, qtd: 1 }]; salvar(); });
await abrir("farma-centro");
const naOutra = await itens();
conferir("a outra farmácia abre com o carrinho vazio", naOutra.length === 0, JSON.stringify(naOutra));
conferir("e não aparece o Shampoo no lugar da Fralda", !naOutra.includes("Shampoo Anticaspa 200ml"), JSON.stringify(naOutra));

console.log("\n2. voltando, o carrinho da primeira está lá");
await abrir("mais-barato");
const deVolta = await itens();
conferir("a Fralda voltou", deVolta.length === 1 && deVolta[0] === "Fralda Babysec Ultra Sec Hiper Xg 56un", JSON.stringify(deVolta));

console.log("\n3. carrinho antigo, sem dono, é adotado");
await pagina.evaluate(() => { localStorage.removeItem("carrinhoLoja"); });
await abrir("mais-barato");
conferir("o carrinho de antes continua", (await itens()).length === 1);

console.log("\n4. mesmo código, outro código de barras, não troca de produto");
await pagina.evaluate(() => { localStorage.setItem("carrinhoLoja", "farma-centro");
    localStorage.setItem("carrinho", JSON.stringify([{ codigo: "43378", ean: "7896061996627", nome: "Fralda Babysec Ultra Sec Hiper Xg 56un", preco: 68.99, qtd: 1 }])); });
await abrir("farma-centro");
const trocado = await itens();
conferir("o item sai, em vez de virar Shampoo", trocado.length === 0, JSON.stringify(trocado));

await navegador.close();
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exitCode = falhas ? 1 : 0;
