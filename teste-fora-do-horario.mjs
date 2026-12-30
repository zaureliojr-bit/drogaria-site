/* Pedido fora do horário: o site fica no ar 24 horas.

   O pedido feito com a loja fechada é aceito e sai no começo do próximo
   horário de atendimento. O que está sendo provado:

     1. a conta de QUANDO a loja abre de novo (horario.js): hoje, amanhã,
        depois do fim de semana, com almoço e com expediente que passa
        da meia-noite;
     2. no carrinho, de madrugada, o aviso diz quando a entrega sai (e,
        na retirada, a partir de quando dá para retirar);
     3. o pedido do WhatsApp leva a data escrita para a equipe;
     4. com a loja aberta, nada disso aparece.

   Uso:
     npx wrangler pages dev public --port 8821
     BASE=http://127.0.0.1:8821 node teste-fora-do-horario.mjs
*/

import { chromium } from "playwright";

await import("./public/horario.js");
const H = globalThis.Horario;

const BASE = process.env.BASE || "http://127.0.0.1:8821";

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else { console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`); falhas++; }
}

/* O horário padrão da loja: domingo 8h–19h30, os outros dias 7h–21h30. */
const HORARIO = [{ dia: 0, abre: "08:00", fecha: "19:30" },
    ...[1, 2, 3, 4, 5, 6].map((dia) => ({ dia, abre: "07:00", fecha: "21:30" }))];
const SP = "America/Sao_Paulo";
const prox = (iso, h = HORARIO) => H.proximaAbertura(h, SP, new Date(iso));

console.log("\n1. quando a loja abre de novo");
{
    /* 2026-12-30 é uma quarta. Horários em UTC (São Paulo = UTC-3). */
    const noite = prox("2026-12-31T02:40:00Z");            // qua 23h40
    conferir("quarta 23h40: amanhã às 7h", noite && noite.texto === "amanhã às 7h", JSON.stringify(noite));
    conferir("com a data escrita para a equipe", noite && noite.completo === "amanhã, qui 31/12, às 7h", JSON.stringify(noite));
    const madrugada = prox("2026-12-31T06:00:00Z");        // qui 3h
    conferir("quinta 3h da manhã: hoje às 7h", madrugada && madrugada.texto === "hoje às 7h", JSON.stringify(madrugada));
    conferir("quinta 10h: aberta (nada a avisar)", prox("2026-12-31T13:00:00Z") === null);
    const sabado = prox("2027-01-03T01:00:00Z");           // sáb 22h
    conferir("sábado 22h: domingo abre às 8h", sabado && sabado.texto === "amanhã às 8h", JSON.stringify(sabado));
    const almoco = prox("2026-12-31T15:30:00Z",
        [{ dia: 4, abre: "08:00", fecha: "12:00" }, { dia: 4, abre: "13:00", fecha: "18:00" }]);
    conferir("fechada no almoço: hoje às 13h", almoco && almoco.texto === "hoje às 13h", JSON.stringify(almoco));
    const semana = prox("2027-01-01T13:00:00Z", [{ dia: 4, abre: "08:00", fecha: "18:00" }]);
    conferir("só abre na quinta: o dia da semana e a data", semana && semana.texto === "quinta (07/01) às 8h", JSON.stringify(semana));
    conferir("expediente que passa da meia-noite: 1h da manhã ainda é aberto",
        prox("2027-01-02T04:00:00Z", [{ dia: 5, abre: "18:00", fecha: "02:00" }]) === null);
    conferir("sem horário cadastrado: não promete hora", H.proximaAbertura([], SP) === null);
}

const CATALOGO = { produtos: [
    { codigo: "1", ean: "7891106000001", descricao: "Protetor Solar FPS 50",
      precoVenda: "120.00", categoria: "HIGIENE", estoque: 10 }
] };

const navegador = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}
);

async function abrirCarrinho(agora) {
    const contexto = await navegador.newContext({ viewport: { width: 390, height: 844 } });
    const pagina = await contexto.newPage();
    await pagina.clock.setFixedTime(new Date(agora));
    await pagina.addInitScript(() => {
        localStorage.setItem("carrinho", JSON.stringify([{ codigo: "1", ean: "7891106000001",
            nome: "Protetor Solar FPS 50", preco: 120, qtd: 1 }]));
    });
    await pagina.route(/raw\.githubusercontent/, (r) => r.fulfill({ status: 200,
        contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify(CATALOGO) }));
    await pagina.route("**/farmatech-pedidos-proxy*/**", (r) => {
        const rota = new URL(r.request().url()).pathname;
        const corpo = rota === "/loja"
            ? { loja: { slug: "mais-barato", nome: "Drogaria Mais Barato", fuso: SP, whatsapp: "5511925190101" }, horario: HORARIO }
            : rota === "/pedidos" ? { sucesso: true } : {};
        return r.fulfill({ status: 200, contentType: "application/json",
            headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(corpo) });
    });
    await pagina.route(/imagens-proxy|googletagmanager|cloudflareinsights/, (r) => r.fulfill({ status: 204, body: "" }));
    await pagina.goto(BASE + "/carrinho.html", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(3000);
    return { pagina, contexto };
}

const aviso = (pagina) => pagina.evaluate(() => {
    const a = document.getElementById("avisoEntregaForaExpediente");
    return { visivel: !!a && !a.hidden, texto: a ? a.textContent.replace(/\s+/g, " ").trim() : "" };
});

console.log("\n2. no carrinho, de madrugada");
{
    const { pagina, contexto } = await abrirCarrinho("2026-12-31T02:40:00Z");   // qua 23h40
    let a = await aviso(pagina);
    conferir("retirada: avisa a partir de quando dá para retirar",
        a.visivel && /retirado a partir de amanhã às 7h/.test(a.texto), JSON.stringify(a));
    await pagina.selectOption("#tipoEntrega", "Entrega");
    a = await aviso(pagina);
    conferir("entrega: avisa quando a entrega sai",
        a.visivel && /a entrega sai amanhã às 7h/.test(a.texto), JSON.stringify(a));

    console.log("\n3. o pedido do WhatsApp");
    await pagina.selectOption("#tipoEntrega", "Retirada");
    await pagina.fill("#nome", "Maria Gorete");
    await pagina.fill("#telefone", "11954664429");
    /* Cartão: o Pix abre a cobrança antes do WhatsApp, e aqui só
       interessa a mensagem. */
    await pagina.selectOption("#pagamento", "Cartão Débito");
    await pagina.evaluate(() => { window.__whats = null;
        window.open = (u) => { window.__whats = u; return { closed: false, focus() {} }; }; });
    await pagina.click(".btn-finalizar");
    await pagina.waitForTimeout(1500);
    const msg = decodeURIComponent(String(await pagina.evaluate(() => window.__whats) || "").replace(/^.*text=/, ""));
    conferir("diz que foi feito fora do horário, com a data",
        /Pedido feito fora do horario\.\* Retirada a partir de amanhã, qui 31\/12, às 7h/.test(msg), msg.slice(-300));
    await contexto.close();
}

console.log("\n4. com a loja aberta");
{
    const { pagina, contexto } = await abrirCarrinho("2026-12-31T13:00:00Z");   // qui 10h
    await pagina.selectOption("#tipoEntrega", "Entrega");
    const a = await aviso(pagina);
    conferir("nenhum aviso de fora do horário", !a.visivel, JSON.stringify(a));
    await contexto.close();
}

await navegador.close();
console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exitCode = falhas ? 1 : 0;
