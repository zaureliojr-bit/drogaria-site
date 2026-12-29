/* Painel: entrar com o e-mail da loja, ver só o que é dela e a marca dela.

   O worker é interceptado. Uso:
     BASE=http://127.0.0.1:8821 node teste-painel-email.mjs */
import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const LOGO = "https://farmatech-pedidos-proxy.zaureliojr.workers.dev/arquivos/prudente-01/marca/logo-1.png";

const BASE = process.env.BASE || "http://127.0.0.1:8821";
let falhas = 0;
const conferir = (d, c, det = "") => {
    if (c) console.log(`  ok   ${d}`);
    else { console.log(`  FALHA ${d}${det ? "  → " + det : ""}`); falhas++; }
};

const navegador = await chromium.launch();
const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
const pagina = await contexto.newPage();
const vistos = [];

await pagina.route(/workers\.dev\//, async (rota) => {
    const req = rota.request();
    const url = new URL(req.url());
    const h = req.headers();
    if (!/farmatech-pedidos-proxy/.test(url.host)) return rota.fulfill({ status: 404, body: "" });
    vistos.push({ rota: url.pathname, email: h["x-painel-email"] || "", loja: h["x-painel-loja"] || "" });
    const json = (corpo, status = 200) => rota.fulfill({ status, contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(corpo) });
    if (req.method() === "OPTIONS") return rota.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } });
    if (url.pathname.startsWith("/arquivos/")) return rota.fulfill({ status: 200, contentType: "image/png",
        body: readFileSync(new URL("./public/logo.png", import.meta.url)) });
    if (url.pathname === "/loja") return json({ loja: { slug: "prudente-01", nome: "Mais Barato Prudente" }, visual: { logo: LOGO }, horario: [] });
    const quem = h["x-painel-loja"] || (h["x-painel-email"] === "prudente@exemplo.com" ? "prudente-01" : "");
    if (!quem || h["x-painel-key"] !== "senha-certa") return json({ erro: "Não autorizado." }, 401);
    if (url.pathname === "/sessao") return json({ dono: false, loja: { slug: quem, nome: "Mais Barato Prudente", temSenhaPropria: true } });
    if (url.pathname === "/fila") return json({ pedidos: [], abertos: [] });
    return json({});
});

await pagina.goto(BASE + "/painel.html", { waitUntil: "domcontentloaded" });
await pagina.waitForSelector("#lojaLogin", { state: "visible" });
conferir("o login pede o e-mail da loja", (await pagina.getAttribute("#lojaLogin", "placeholder")) === "E-mail da loja");

await pagina.fill("#lojaLogin", "Prudente@Exemplo.com");
await pagina.fill("#senha", "senha-errada");
await pagina.click("#btnEntrar");
await pagina.waitForFunction(() => /incorret/i.test(document.getElementById("erroLogin")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
conferir("senha errada: recado de e-mail ou senha", /E-mail ou senha incorretos/.test(await pagina.textContent("#erroLogin")), await pagina.textContent("#erroLogin"));

vistos.length = 0;
await pagina.fill("#lojaLogin", "Prudente@Exemplo.com");
await pagina.fill("#senha", "senha-certa");
await pagina.click("#btnEntrar");
await pagina.waitForSelector("#conteudo", { state: "visible", timeout: 10000 }).catch(() => {});
await pagina.waitForTimeout(1500);

const sessao = vistos.find((v) => v.rota === "/sessao");
conferir("a sessão vai com o e-mail (em minúsculas)", sessao && sessao.email === "prudente@exemplo.com", JSON.stringify(sessao));
const doPainel = vistos.filter((v) => v.rota !== "/loja" && !v.rota.startsWith("/arquivos/"));
conferir("toda chamada diz a loja (pelo e-mail ou pelo apelido)", doPainel.every((v) => v.email || v.loja), JSON.stringify(doPainel.filter((v) => !v.email && !v.loja)));
vistos.length = 0;
await pagina.evaluate(() => carregarFila && carregarFila());
await pagina.waitForTimeout(800);
const depois = vistos.filter((v) => v.rota !== "/loja" && !v.rota.startsWith("/arquivos/"));
conferir("depois da sessão, as chamadas levam o apelido da loja", depois.length > 0 && depois.every((v) => v.loja === "prudente-01" && !v.email), JSON.stringify(depois.slice(0, 3)));
conferir("o e-mail sai do aparelho depois de entrar", await pagina.evaluate(() => !sessionStorage.getItem("painelEmail") && sessionStorage.getItem("painelLoja") === "prudente-01"));

conferir("a aba Banners aparece para a loja", await pagina.isVisible('#abas [data-aba="banners"]') || await pagina.evaluate(() => !document.querySelector('#abas [data-aba="banners"]').hidden));
conferir("a aba Encarte aparece para a loja", await pagina.evaluate(() => !document.querySelector('#abas [data-aba="encarte"]').hidden));
conferir("Cupons continua escondido", await pagina.evaluate(() => document.querySelector('#abas [data-aba="cupons"]').hidden));
conferir("sem seletor de filial", await pagina.evaluate(() => document.getElementById("seletorFilialTopo").hidden));
conferir("topo com o nome da loja", (await pagina.textContent("#marcaTopoNome")) === "Mais Barato Prudente", await pagina.textContent("#marcaTopoNome"));
await pagina.waitForFunction(() => /logo-1\.png/.test(document.getElementById("marcaTopoLogo").src), null, { timeout: 5000 }).catch(() => {});
conferir("topo com o logotipo da loja", /logo-1\.png/.test(await pagina.getAttribute("#marcaTopoLogo", "src")));
await pagina.screenshot({ path: process.env.FOTO || "/tmp/painel-email.png" });

await navegador.close();
console.log(falhas === 0 ? "\nTudo certo.\n" : `\n${falhas} falha(s).\n`);
process.exit(falhas === 0 ? 0 : 1);
