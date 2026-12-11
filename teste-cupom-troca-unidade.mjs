/* Site único: o cupom é reconferido quando o CEP troca a unidade.

   Cupom criado só numa unidade não pode seguir "aplicado" na tela
   depois que outra unidade passa a atender — o servidor tiraria o
   desconto do pedido sem avisar ninguém.

   Uso:
     node stub-porteiro.mjs &
     npx wrangler pages dev public --port 8821 \
       --binding PEDIDOS_PROXY_URL=http://127.0.0.1:8899 \
       --binding DOMINIO_PLATAFORMA=teste.local \
       --binding REDE_HOSTS=maisbarato.teste.local
     BASE=http://127.0.0.1:8821 node teste-cupom-troca-unidade.mjs
*/

import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";
const porta = new URL(BASE).port;
const REDE = "maisbarato.teste.local";

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else { console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`); falhas++; }
}

/* Onde cada cupom vale. */
const VALE_EM = { SOPRINCIPAL: ["mais-barato"], REDE10: ["mais-barato", "prudente-01", "mb-jdsilvina"] };

const navegador = await chromium.launch({ args: [`--host-resolver-rules=MAP ${REDE} 127.0.0.1`] });

async function abrir() {
    const pagina = await navegador.newPage();
    const consultas = [];
    await pagina.route("**/*", async (rota) => {
        const u = new URL(rota.request().url());
        const cors = { "Access-Control-Allow-Origin": "*" };
        if (u.hostname === "farmatech-pedidos-proxy.zaureliojr.workers.dev") {
            if (u.pathname === "/loja") {
                const r = await fetch("http://127.0.0.1:8899/loja" + u.search).catch(() => null);
                return rota.fulfill({ status: r ? r.status : 503, contentType: "application/json", headers: cors,
                    body: r ? await r.text() : "{}" });
            }
            if (u.pathname === "/cupom/validar") {
                const loja = u.searchParams.get("loja") || "mais-barato";
                const { codigo } = JSON.parse(rota.request().postData() || "{}");
                consultas.push(`${codigo}@${loja}`);
                const vale = (VALE_EM[codigo] || []).includes(loja);
                return rota.fulfill({ status: 200, contentType: "application/json", headers: cors,
                    body: JSON.stringify(vale ? { valido: true, codigo, desconto: 10, tipo: "valor" }
                        : { valido: false, motivo: "Cupom não encontrado." }) });
            }
            return rota.fulfill({ status: 200, contentType: "application/json", headers: cors, body: "[]" });
        }
        if (u.hostname === "raw.githubusercontent.com") {
            return rota.fulfill({ status: 200, contentType: "application/json", headers: cors,
                body: JSON.stringify({ produtos: [{ codigo: "1", ean: "7891106000888", descricao: "DIPIRONA 500MG", precoVenda: 30, estoque: 10 }] }) });
        }
        if (u.hostname === REDE || u.hostname === "127.0.0.1") return rota.continue();
        return rota.fulfill({ status: 204, body: "" });
    });
    await pagina.addInitScript(() => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} });
    await pagina.goto(`http://${REDE}:${porta}/carrinho`, { waitUntil: "domcontentloaded" });
    await pagina.waitForFunction(() => typeof aplicarCupom === "function" && typeof LojaAtual !== "undefined");
    return { pagina, consultas };
}

const estado = (pagina) => pagina.evaluate(() => ({
    aplicado: cupomAplicado && cupomAplicado.codigo,
    recado: (document.getElementById("cupomRecado") || document.querySelector("[data-tipo]"))?.textContent || "",
    unidade: LojaAtual.slug()
}));

console.log("1. cupom só da principal, CEP leva para a Prudente");
{
    const { pagina, consultas } = await abrir();
    await pagina.evaluate(() => aplicarCupom("SOPRINCIPAL"));
    let e = await estado(pagina);
    conferir("aplicado na principal", e.aplicado === "SOPRINCIPAL" && e.unidade === "mais-barato", JSON.stringify(e));

    await pagina.evaluate(() => LojaAtual.trocarUnidade("prudente-01"));
    await pagina.waitForFunction(() => /não vale na unidade/.test(document.getElementById("cupomRecado")?.textContent || ""),
        null, { timeout: 5000 }).catch(() => {});
    e = await estado(pagina);
    conferir("reconferido na unidade nova", consultas.includes("SOPRINCIPAL@prudente-01"), consultas.join(", "));
    conferir("sai do carrinho", e.aplicado === null, JSON.stringify(e));
    const recado = await pagina.evaluate(() => document.getElementById("cupomRecado")?.textContent || "");
    conferir("e o cliente fica sabendo", /O cupom SOPRINCIPAL não vale na unidade que vai atender seu endereço/.test(recado));
    await pagina.close();
}

console.log("\n2. cupom da rede, CEP leva para a Prudente");
{
    const { pagina, consultas } = await abrir();
    await pagina.evaluate(() => aplicarCupom("REDE10"));
    await pagina.evaluate(() => LojaAtual.trocarUnidade("prudente-01"));
    await pagina.waitForFunction(() => document.body.innerText.includes("REDE10"), null, { timeout: 5000 }).catch(() => {});
    await pagina.waitForTimeout(500);
    const e = await estado(pagina);
    conferir("reconferido na unidade nova", consultas.includes("REDE10@prudente-01"), consultas.join(", "));
    conferir("continua aplicado", e.aplicado === "REDE10", JSON.stringify(e));
    await pagina.close();
}

console.log("\n3. sem cupom, trocar de unidade não consulta nada");
{
    const { pagina, consultas } = await abrir();
    await pagina.evaluate(() => LojaAtual.trocarUnidade("mb-jdsilvina"));
    await pagina.waitForTimeout(500);
    conferir("nenhuma consulta de cupom", consultas.length === 0, consultas.join(", "));
    await pagina.close();
}

await navegador.close();
console.log(falhas ? `\n${falhas} falha(s)` : "\nTudo certo.");
process.exitCode = falhas ? 1 : 0;
