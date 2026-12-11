/* Estoque somado da rede no site único (aplicarEstoqueDaRede, script.js)

   O que está sendo provado:
     1. no endereço da rede, produto zerado na principal e com estoque em
        outra unidade aparece DISPONÍVEL, com o estoque somado;
     2. a mensagem do pedido diz à equipe de onde buscar o item que a
        unidade que atende não tem — e não diz nada quando ela tem;
     3. fora do site único (o site de cada farmácia) nada muda;
     4. arquivo de estoque velho (mais de um dia) é ignorado.

   Usa o catálogo de verdade (CATALOGO=produtos.json do repositório
   Produtos) e o dados/estoque-rede.json gerado por
   scripts/gerar-estoque-rede.mjs.

   Uso:
     node stub-porteiro.mjs &
     npx wrangler pages dev public --port 8821 \
       --binding PEDIDOS_PROXY_URL=http://127.0.0.1:8899 \
       --binding DOMINIO_PLATAFORMA=teste.local \
       --binding REDE_HOSTS=maisbarato.teste.local
     CATALOGO=/caminho/produtos.json BASE=http://127.0.0.1:8821 node teste-estoque-rede.mjs
*/

import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";
const porta = new URL(BASE).port;
const REDE = "maisbarato.teste.local";
const CATALOGO = readFileSync(process.env.CATALOGO, "utf8");
const ESTOQUE = JSON.parse(readFileSync(new URL("./dados/estoque-rede.json", import.meta.url), "utf8"));

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else { console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`); falhas++; }
}

/* Um produto do catálogo real: zerado na principal, com estoque nas
   outras duas. */
const catalogo = JSON.parse(CATALOGO).produtos;
const naPrincipal = new Map(catalogo.map((p) => [String(p.ean), p]));
const [eanResgatado, qtds] = Object.entries(ESTOQUE.estoque)
    .find(([ean, q]) => q[0] === 0 && q[1] > 0 && q[2] > 0 && naPrincipal.has(ean)
        && Number(naPrincipal.get(ean).estoque) === 0);
console.log(`produto de prova: ${eanResgatado} ${naPrincipal.get(eanResgatado).descricao} ${JSON.stringify(qtds)}`);

const navegador = await chromium.launch({ args: [`--host-resolver-rules=MAP ${REDE} 127.0.0.1`] });

async function abrir(origem, estoque = ESTOQUE, preparar = null) {
    const contexto = await navegador.newContext();
    const pagina = await contexto.newPage();
    await pagina.route("**/*", async (rota) => {
        const u = new URL(rota.request().url());
        const cors = { "Access-Control-Allow-Origin": "*" };
        if (u.hostname === "raw.githubusercontent.com") {
            const corpo = u.pathname.endsWith("/dados/estoque-rede.json") ? JSON.stringify(estoque) : CATALOGO;
            return rota.fulfill({ status: 200, contentType: "application/json", headers: cors, body: corpo });
        }
        if (u.hostname === "farmatech-pedidos-proxy.zaureliojr.workers.dev") {
            if (u.pathname === "/loja") {
                const r = await fetch("http://127.0.0.1:8899/loja" + u.search).catch(() => null);
                return rota.fulfill({ status: r ? r.status : 503, contentType: "application/json", headers: cors,
                    body: r ? await r.text() : "{}" });
            }
            return rota.fulfill({ status: 200, contentType: "application/json", headers: cors, body: "[]" });
        }
        if (u.hostname === REDE || u.hostname === "127.0.0.1") return rota.continue();
        return rota.fulfill({ status: 204, body: "" });
    });
    if (preparar) await pagina.addInitScript(preparar);
    await pagina.goto(origem + "/", { waitUntil: "domcontentloaded" });
    await pagina.waitForFunction(() => typeof produtos !== "undefined" && produtos.length > 0, null, { timeout: 30000 });
    return { pagina, contexto };
}

const ler = (pagina, ean) => pagina.evaluate((ean) => {
    const p = produtos.find((x) => String(x.ean) === ean);
    return p && { estoque: p.estoque, temEstoque: p.temEstoque, por: p.estoquePorUnidade || null };
}, ean);

console.log("\n1. site único");
{
    const { pagina, contexto } = await abrir(`http://${REDE}:${porta}`);
    const p = await ler(pagina, eanResgatado);
    conferir("produto zerado na principal aparece disponível", p && p.temEstoque === true, JSON.stringify(p));
    conferir("com o estoque somado das unidades", p && p.estoque === qtds[1] + qtds[2], JSON.stringify(p));
    conferir("e o estoque de cada unidade guardado",
        p && p.por && p.por["prudente-01"] === qtds[1] && p.por["mb-jdsilvina"] === qtds[2], JSON.stringify(p));

    const msg = await pagina.evaluate((ean) => {
        const item = { ean, qtd: 1 };
        const comoPrincipal = ondeBuscarNaRede(item);
        LojaAtual.trocarUnidade("prudente-01");
        const comoPrudente = ondeBuscarNaRede(item);
        return { comoPrincipal, comoPrudente };
    }, eanResgatado);
    conferir("pedido atendido pela principal diz onde buscar",
        /^Buscar na unidade: Prudente \(\d+\), Jardim Silvina \(\d+\)$/.test(msg.comoPrincipal), msg.comoPrincipal);
    conferir("pedido atendido por quem tem: sem aviso", msg.comoPrudente === "", msg.comoPrudente);

    const semMudanca = await pagina.evaluate(() => {
        const p = produtos.find((x) => !x.estoquePorUnidade && x.temEstoque);
        return p ? ondeBuscarNaRede({ ean: p.ean, qtd: 1 }) : "sem produto";
    });
    conferir("produto que só a principal tem: sem aviso", semMudanca === "", semMudanca);
    await contexto.close();
}

console.log("\n2. fora do site único");
{
    const { pagina, contexto } = await abrir(BASE);
    const p = await ler(pagina, eanResgatado);
    conferir("site da farmácia continua com o estoque dela (esgotado)",
        p && p.temEstoque === false && p.por === null, JSON.stringify(p));
    await contexto.close();
}

console.log("\n3. arquivo velho");
{
    const velho = { ...ESTOQUE, atualizado: new Date(Date.now() - 3 * 86400000).toISOString() };
    const { pagina, contexto } = await abrir(`http://${REDE}:${porta}`, velho,
        () => { try { localStorage.clear(); sessionStorage.clear(); } catch (e) {} });
    const p = await ler(pagina, eanResgatado);
    conferir("estoque de três dias atrás é ignorado", p && p.temEstoque === false, JSON.stringify(p));
    await contexto.close();
}

await navegador.close();
console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo certo");
process.exitCode = falhas ? 1 : 0;
