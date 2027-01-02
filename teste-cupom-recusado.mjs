/* Cupom recusado pelo servidor e preço para conferir no balcão.

   Casos da caça-bugs (jan/2027):
     - o cupom passava no carrinho, vencia ou esgotava antes de o pedido
       chegar, e o servidor gravava sem desconto. A mensagem do WhatsApp
       mostrava o total com desconto e ninguém avisava a cliente;
     - o servidor passou a marcar item vendido bem abaixo do preço do
       sistema (conferir_preco, na /fila); o balcão tem de mostrar.

   Uso: igual ao teste-carrinho-por-loja.mjs.
*/
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";
let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else { console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`); falhas++; }
}
const CATALOGO = { produtos: [{ codigo: "1", ean: "7891106000001", descricao: "Protetor Solar FPS 50", precoVenda: "80.00", categoria: "HIGIENE", estoque: 10 }] };
const navegador = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});

async function fechar(respostaDoPedido) {
    const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 } });
    const pagina = await contexto.newPage();
    await pagina.addInitScript(() => localStorage.setItem("carrinho", JSON.stringify([{ codigo: "1", ean: "7891106000001", nome: "Protetor Solar FPS 50", preco: 80, qtd: 1 }])));
    await pagina.route(/raw\.githubusercontent/, (r) => r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(CATALOGO) }));
    await pagina.route("**/farmatech-pedidos-proxy*/**", (r) => {
        const rota = new URL(r.request().url()).pathname;
        const corpo = rota === "/cupom/validar" ? { valido: true, codigo: "BEMVINDO10", tipo: "valor", desconto: 10 }
            : rota === "/pedidos" ? respostaDoPedido : {};
        return r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(corpo) });
    });
    await pagina.route(/script\.google\.com|imagens-proxy|googletagmanager|cloudflareinsights/, (r) => r.fulfill({ status: 204, body: "" }));
    await pagina.goto(BASE + "/carrinho.html", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(3000);
    await pagina.fill("#cupom", "BEMVINDO10");
    await pagina.click("#aplicarCupom");
    await pagina.waitForTimeout(600);
    await pagina.fill("#nome", "Maria");
    await pagina.fill("#telefone", "11954664429");
    await pagina.selectOption("#pagamento", "Cartão Débito");
    await pagina.evaluate(() => { window.open = () => ({ closed: false, focus() {} }); });
    await pagina.click(".btn-finalizar");
    await pagina.waitForTimeout(1500);
    const aviso = await pagina.evaluate(() => [...document.querySelectorAll("[role=alert]")].map((a) => a.textContent).join(" | "));
    await contexto.close();
    return aviso;
}

console.log("\n1. o servidor recusou o cupom");
{
    const aviso = await fechar({ sucesso: true, cupom: null, desconto: 0, total: 80, cupom_recusado: "Este cupom já expirou." });
    conferir("a cliente vê que o cupom não entrou", /BEMVINDO10 não foi aplicado: Este cupom já expirou\./.test(aviso), aviso);
    conferir("e o total que fica", /R\$\s?80,00/.test(aviso), aviso);
}

console.log("\n2. o servidor aceitou o cupom");
{
    const aviso = await fechar({ sucesso: true, cupom: "BEMVINDO10", desconto: 10, total: 70 });
    conferir("nenhum aviso", !/não foi aplicado/.test(aviso), aviso);
}

console.log("\n3. o balcão mostra o preço para conferir");
{
    const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
    const pagina = await contexto.newPage();
    await pagina.addInitScript(() => { localStorage.setItem("balcaoKey", "x"); localStorage.setItem("balcaoLoja", "mais-barato"); });
    const base = { entrega: "Entrega", endereco: "Rua A, 10", pagamento: "Pix", etapas: {}, status: "novo", criado_em: Date.now() };
    await pagina.route("**/farmatech-pedidos-proxy*/**", (r) => {
        const rota = new URL(r.request().url()).pathname;
        const corpo = rota === "/sessao" ? { loja: { slug: "mais-barato", nome: "Drogaria Mais Barato" } }
            : rota === "/fila" ? { pedidos: [
                { ...base, ref: "MB-1", cliente: "Forjado", total: 3.01, itens: [{ qtd: 1, descricao: "Fralda", preco_unit: 0.01 }],
                  conferir_preco: [{ descricao: "Fralda", ean: "789", preco: 0.01, sistema: 68.99 }] },
                { ...base, ref: "MB-2", cliente: "Normal", total: 71.99, itens: [{ qtd: 1, descricao: "Fralda", preco_unit: 68.99 }], conferir_preco: [] }] }
            : {};
        return r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(corpo) });
    });
    await pagina.goto(BASE + "/pedidos", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(3000);
    const selos = await pagina.evaluate(() => Object.fromEntries([...document.querySelectorAll(".cartao")].map((c) => [c.dataset.ref,
        [...c.querySelectorAll(".selo")].map((s) => s.textContent).join(" | ")])));
    conferir("o pedido forjado vem com 'Conferir preço' e os dois valores",
        /Conferir preço · Fralda R\$\s?0,01 \(sistema R\$\s?68,99\)/.test(selos["MB-1"] || ""), JSON.stringify(selos));
    conferir("o pedido normal não", !/Conferir preço/.test(selos["MB-2"] || ""), JSON.stringify(selos));
    await contexto.close();
}

await navegador.close();
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exitCode = falhas ? 1 : 0;
