/* A aba Rádio, dentro do painel.

   O painel da Rádio Indoor (outro sistema, repositório radio-indoor)
   aparece num quadro, como o padronizador. O que está sendo provado:

     1. o dono vê a aba, e ela abre o painel da rádio DE VERDADE: o
        quadro não é bloqueado nem pelo frame-src do painel (_headers)
        nem pelo frame-ancestors da rádio. Um dos dois esquecido e a aba
        fica em branco, sem erro nenhum na tela;
     2. dá para entrar na rádio dentro do quadro;
     3. quem entra como loja NÃO vê a aba e o quadro nem carrega: a rádio
        é da rede Mais Barato, não de toda farmácia da plataforma.

   Os dois endereços são os de produção (painel.drogalink.com.br e
   radio.drogalink.com.br), servidos daqui pelo page.route. Assim os
   cabeçalhos de segurança dos dois lados valem como valeriam no ar.

   Uso:
     npx wrangler pages dev public --port 8821
     (na pasta do radio-indoor) ADMIN_SENHA=senha-teste-123 PORT=3013 node server.js
     BASE=http://127.0.0.1:8821 RADIO=http://127.0.0.1:3013 node teste-painel-radio.mjs
*/

import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";
const RADIO = process.env.RADIO || "http://127.0.0.1:3013";
const SENHA_RADIO = process.env.SENHA_RADIO || "senha-teste-123";

let falhas = 0;

function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else {
        console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`);
        falhas++;
    }
}

const navegador = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}
);

async function abrirPainel(dono) {

    const contexto = await navegador.newContext();
    const pagina = await contexto.newPage();
    /* O menu abre recolhido; aqui os grupos já começam abertos. */
    await pagina.addInitScript(() => { try { localStorage.setItem("drogalinkMenuGrupos",
        JSON.stringify(["admin", "comercial", "gestao", "marketing", "produtos"])); } catch { /* quadro isolado */ } });
    const erros = [];
    const pedidosRadio = [];
    pagina.on("pageerror", (e) => erros.push(e.message));
    pagina.on("console", (m) => { if (/Content Security Policy|frame-ancestors|Refused to frame/i.test(m.text())) erros.push(m.text()); });

    /* produção → local, mantendo os cabeçalhos que cada servidor manda */
    const servir = (origem, destino) => contexto.route(origem + "/**", async (rota) => {
        const url = new URL(rota.request().url());
        if (origem.includes("radio")) pedidosRadio.push(url.pathname);
        const resposta = await rota.fetch({ url: destino + url.pathname + url.search, maxRedirects: 0 });
        await rota.fulfill({ response: resposta });
    });
    await servir("https://painel.drogalink.com.br", BASE);
    await servir("https://radio.drogalink.com.br", RADIO);

    await contexto.route("**/farmatech-pedidos-proxy*/**", (rota) => {
        const caminho = new URL(rota.request().url()).pathname;
        const responder = (dados, status = 200) => rota.fulfill({
            status, contentType: "application/json",
            headers: { "Access-Control-Allow-Origin": "*" },
            body: JSON.stringify(dados)
        });
        if (caminho === "/sessao") {
            return responder({ dono, loja: { slug: "mais-barato", nome: "Mais Barato", temSenhaPropria: true } });
        }
        if (caminho === "/fila") return responder({ pedidos: [], abertos: ["novo"] });
        if (caminho === "/lojas") return responder({ lojas: [] });
        if (caminho === "/rede/pedidos") return responder({ lojas: [], pedidos: [] });
        return responder({}, 200);
    });

    await pagina.goto("https://painel.drogalink.com.br/painel", { waitUntil: "domcontentloaded" });
    await pagina.fill("#senha", "qualquer");
    await pagina.click("#btnEntrar");
    await pagina.waitForSelector("#conteudo:not([style*='display: none'])", { timeout: 20000 });
    await pagina.waitForTimeout(800);

    return { contexto, pagina, erros, pedidosRadio };

}

/* O grupo Marketing começa fechado (ou nem aparece para a loja). */
async function abrirMarketing(pagina) {
    const toggle = pagina.locator('[data-menu-grupo="marketing"] .menu-grupo-toggle');
    if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
}

/* ---- 1 e 2. dono ---------------------------------------------------- */
console.log("\n1. o dono vê a aba e o painel da rádio abre no quadro");
{
    const { contexto, pagina, erros } = await abrirPainel(true);

    await abrirMarketing(pagina);
    conferir("a aba Rádio aparece no grupo Marketing", await pagina.isVisible('[data-aba="radio"]'));

    await pagina.click('[data-aba="radio"]');
    await pagina.waitForTimeout(300);
    conferir("e ela abre", await pagina.isVisible("#abaRadio"));
    conferir("o título vira Rádio", (await pagina.textContent("#painelSecaoTitulo")).trim() === "Rádio");

    const quadro = pagina.frameLocator("#iframeRadio");
    let carregou = true;
    try { await quadro.locator("#login input[type=password], input[type=password]").first().waitFor({ timeout: 10000 }); }
    catch { carregou = false; }
    conferir("a tela de entrada da rádio aparece dentro do quadro", carregou, erros.join(" | "));

    console.log("\n2. entrar na rádio dentro do quadro");
    if (carregou) {
        await quadro.locator("input[type=password]").first().fill(SENHA_RADIO);
        await quadro.locator("input[type=password]").first().press("Enter");
        let entrou = true;
        try { await quadro.locator("#btnLink").waitFor({ state: "visible", timeout: 10000 }); }
        catch { entrou = false; }
        conferir("o painel da rádio abre depois da senha", entrou);
    }

    conferir("nenhum bloqueio de quadro nem erro de página", erros.length === 0, erros.join(" | "));
    await contexto.close();
}

/* ---- 3. loja -------------------------------------------------------- */
console.log("\n3. quem entra como loja não vê a rádio");
{
    const { contexto, pagina, pedidosRadio } = await abrirPainel(false);
    await abrirMarketing(pagina);
    conferir("a aba Rádio não aparece", !(await pagina.isVisible('[data-aba="radio"]')));
    await pagina.evaluate(() => document.querySelector('[data-aba="radio"]').click());
    await pagina.waitForTimeout(500);
    conferir("nem forçando o clique", !(await pagina.isVisible("#abaRadio")));
    conferir("e o painel da rádio nem é baixado", pedidosRadio.length === 0, pedidosRadio.join(" | "));
    await contexto.close();
}

await navegador.close();
console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo passou");
process.exit(falhas ? 1 : 0);
