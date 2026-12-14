/* Cupom pelo link: site/?cupom=BEMVINDO10 (anotarCupomDoEndereco e
   aplicarCupomGuardado, script.js).

   O que está sendo provado:
     1. quem chega pelo link vê o aviso, o código sai da barra de
        endereço e fica guardado;
     2. no carrinho o cupom entra sozinho, já escrito no campo, com o
        desconto que o SERVIDOR mandou;
     3. abaixo do mínimo ele não entra, mas fica guardado — e entra
        sozinho quando o carrinho cresce;
     4. apagar o campo e apertar Aplicar esquece o cupom do link;
     5. cupom que o servidor diz já usado é esquecido.

   Uso:
     npx wrangler pages dev public --port 8821
     BASE=http://127.0.0.1:8821 node teste-cupom-link.mjs
*/

import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else { console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`); falhas++; }
}

const CATALOGO = {
    produtos: [
        { codigo: "1", ean: "7891106000001", descricao: "Dipirona 500mg C/10",
          precoVenda: "30.00", categoria: "GENERICO", estoque: 10 },
        { codigo: "2", ean: "7891106000002", descricao: "Protetor Solar FPS 50",
          precoVenda: "40.00", categoria: "HIGIENE", estoque: 10 }
    ]
};
const DIPIRONA = { codigo: "1", ean: "7891106000001", nome: "Dipirona 500mg C/10", preco: 30, qtd: 1 };
const PROTETOR = { codigo: "2", ean: "7891106000002", nome: "Protetor Solar FPS 50", preco: 40, qtd: 1 };

const navegador = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}
);

/* BEMVINDO10: R$ 10 acima de R$ 50. JAUSADO: o servidor diz que o
   telefone já usou. */
async function novoContexto(carrinho) {
    const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 } });
    await contexto.addInitScript((itens) => {
        if (itens && !sessionStorage.getItem("teste-carrinho-posto")) {
            localStorage.setItem("carrinho", JSON.stringify(itens));
            sessionStorage.setItem("teste-carrinho-posto", "1");
        }
    }, carrinho);
    await contexto.route(/produtos.*\.json|raw\.githubusercontent/, (r) => r.fulfill({
        status: 200, contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(CATALOGO)
    }));
    await contexto.route("**/farmatech-pedidos-proxy*/**", async (rota) => {
        const url = new URL(rota.request().url());
        const responder = (dados) => rota.fulfill({ status: 200, contentType: "application/json",
            headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(dados) });
        if (url.pathname === "/cupom/validar") {
            const pedido = JSON.parse(rota.request().postData() || "{}");
            const codigo = String(pedido.codigo).toUpperCase();
            if (codigo === "JAUSADO") return responder({ valido: false, motivo: "Você já usou este cupom." });
            if (codigo !== "BEMVINDO10") return responder({ valido: false, motivo: "Cupom não encontrado." });
            if (Number(pedido.subtotal) < 50) {
                return responder({ valido: false, motivo: "Este cupom vale em pedidos a partir de R$ 50,00." });
            }
            return responder({ valido: true, codigo: "BEMVINDO10", tipo: "valor", desconto: 10 });
        }
        return responder({ ok: true });
    });
    return contexto;
}

const texto = (pagina, sel) => pagina.textContent(sel).then((t) => (t || "").replace(/\s+/g, " ").trim());
const guardado = (pagina) => pagina.evaluate(() => localStorage.getItem("cupom-do-link"));

async function irAoCarrinho(pagina) {
    await pagina.goto(BASE + "/carrinho.html", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(3000);
}

console.log("\n1. chegou pelo link");
{
    const contexto = await novoContexto([DIPIRONA, PROTETOR]);
    const pagina = await contexto.newPage();
    await pagina.goto(BASE + "/?cupom=bemvindo10&busca=dipirona", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(1500);

    conferir("o aviso diz que o cupom foi ativado",
        /BEMVINDO10 ativado/.test(await texto(pagina, "#toast")), await texto(pagina, "#toast"));
    conferir("o código sai da barra de endereço (e o resto fica)",
        !/cupom=/.test(pagina.url()) && /busca=dipirona/.test(pagina.url()), pagina.url());
    conferir("e fica guardado", /BEMVINDO10/.test(await guardado(pagina) || ""), await guardado(pagina));

    console.log("\n2. no carrinho, entra sozinho");
    await irAoCarrinho(pagina);
    conferir("o campo já vem com o código", (await pagina.inputValue("#cupom")) === "BEMVINDO10",
        await pagina.inputValue("#cupom"));
    conferir("o desconto aparece", await pagina.locator("#linhaDesconto").isVisible());
    conferir("e o total desceu (70 − 10)", /60,00/.test(await texto(pagina, "#resumoTotal")),
        await texto(pagina, "#resumoTotal"));

    console.log("\n4. apagar o campo esquece o cupom do link");
    await pagina.fill("#cupom", "");
    await pagina.click("#aplicarCupom");
    await pagina.waitForTimeout(600);
    conferir("o desconto sai", await pagina.locator("#linhaDesconto").isHidden());
    conferir("e não fica guardado", (await guardado(pagina)) === null, await guardado(pagina));
    await irAoCarrinho(pagina);
    conferir("nem volta ao recarregar", await pagina.locator("#linhaDesconto").isHidden());
    await contexto.close();
}

console.log("\n3. abaixo do mínimo");
{
    const contexto = await novoContexto([DIPIRONA]);
    const pagina = await contexto.newPage();
    await pagina.goto(BASE + "/?cupom=BEMVINDO10", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(800);
    await irAoCarrinho(pagina);

    conferir("com R$ 30 não entra", await pagina.locator("#linhaDesconto").isHidden());
    conferir("e a tela diz o mínimo", /a partir de/i.test(await texto(pagina, "#cupomRecado")),
        await texto(pagina, "#cupomRecado"));
    conferir("mas continua guardado", /BEMVINDO10/.test(await guardado(pagina) || ""));

    await pagina.click('.item [data-acao="mais"]');
    await pagina.waitForTimeout(1200);
    conferir("com 2 caixas (R$ 60) entra sozinho", await pagina.locator("#linhaDesconto").isVisible(),
        await texto(pagina, "#cupomRecado"));
    conferir("total 60 − 10", /50,00/.test(await texto(pagina, "#resumoTotal")),
        await texto(pagina, "#resumoTotal"));
    await contexto.close();
}

console.log("\n5. cupom já usado");
{
    const contexto = await novoContexto([DIPIRONA, PROTETOR]);
    const pagina = await contexto.newPage();
    await pagina.goto(BASE + "/?cupom=JAUSADO", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(800);
    await irAoCarrinho(pagina);
    conferir("a tela diz que já foi usado", /já usou/i.test(await texto(pagina, "#cupomRecado")),
        await texto(pagina, "#cupomRecado"));
    conferir("e o link é esquecido", (await guardado(pagina)) === null, await guardado(pagina));
    await contexto.close();
}

console.log("\n6. lixo no link");
{
    const contexto = await novoContexto(null);
    const pagina = await contexto.newPage();
    await pagina.goto(BASE + "/?cupom=%3Cscript%3E", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(800);
    conferir("código fora do formato não é guardado", (await guardado(pagina)) === null);
    await contexto.close();
}

await navegador.close();
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exitCode = falhas ? 1 : 0;
