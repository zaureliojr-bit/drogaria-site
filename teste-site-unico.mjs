/* Site único da rede: um endereço, três unidades (functions/_rede.js)

   O que está sendo provado:

   SERVIDOR (cabeçalho e HTML, sem navegador)
     1. a plataforma e as outras farmácias não mudam;
     2. o endereço da rede serve a vitrine com as TRÊS unidades no dado
        estruturado e a <meta name="rede"> — inclusive no carrinho, que é
        estático, porque é de lá que o pedido sai;
     3. os subdomínios antigos redirecionam (301) para a rede levando a
        unidade junto, e o PAINEL deles não redireciona;
     4. /loja/<unidade>/produto/... encurta no endereço da rede sem
        perder a unidade.

   NAVEGADOR
     5. sem CEP, atende a principal;
     6. o CEP escolhe a unidade mais próxima, e o WhatsApp vira o DELA;
     7. promoções e banners vêm da unidade que atende (cada loja monta a sua vitrine),
        assim como o cadastro (WhatsApp, endereço, horário);
     8. ?unidade= e a troca na mão funcionam.

   Uso:
     node stub-porteiro.mjs &
     npx wrangler pages dev public --port 8821 \
       --binding PEDIDOS_PROXY_URL=http://127.0.0.1:8899 \
       --binding DOMINIO_PLATAFORMA=teste.local \
       --binding REDE_HOSTS=maisbarato.teste.local,www.maisbarato.teste.local,maisbarato-antigo.teste.local \
       --binding REDE_REDIRECIONAR=1
     BASE=http://127.0.0.1:8821 node teste-site-unico.mjs
*/

import http from "node:http";
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";
const STUB = process.env.STUB || "http://127.0.0.1:8899";
const REDE = "maisbarato.teste.local";

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else { console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`); falhas++; }
}

/* node:http, e não fetch: Host é cabeçalho proibido no fetch do Node e
   sumiria em silêncio (ver teste-subdominio.mjs). */
function buscar(caminho, host) {
    const u = new URL(BASE + caminho);
    return new Promise((ok, erro) => {
        const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search,
            headers: host ? { Host: host } : {} }, (r) => {
            let corpo = "";
            r.on("data", (c) => (corpo += c));
            r.on("end", () => ok({ status: r.statusCode, headers: r.headers, corpo }));
        });
        req.on("error", erro);
        req.end();
    });
}

console.log("\nservidor");

const plataforma = await buscar("/");
conferir("plataforma sem meta da rede", !/<meta name="rede"/.test(plataforma.corpo));

const centro = await buscar("/", "farma-centro.teste.local");
conferir("outra farmácia continua na vitrine dela", centro.status === 200 && !/<meta name="rede"/.test(centro.corpo),
    String(centro.status));

const raiz = await buscar("/", REDE);
conferir("rede: vitrine 200", raiz.status === 200, String(raiz.status));
conferir("rede: meta com as três unidades, principal primeiro",
    raiz.corpo.includes('<meta name="rede" content="mais-barato,prudente-01,mb-jdsilvina">'));
const farmacias = (raiz.corpo.match(/"@type":"Pharmacy"/g) || []).length;
conferir("rede: três Pharmacy no dado estruturado", farmacias === 3, String(farmacias));
conferir("rede: canônico no endereço da rede",
    raiz.corpo.includes(`<link rel="canonical" href="http://${REDE}/">`) ||
    raiz.corpo.includes(`<link rel="canonical" href="https://${REDE}/">`));

const carrinho = await buscar("/carrinho", REDE);
conferir("rede: carrinho estático também recebe a meta", /<meta name="rede"/.test(carrinho.corpo), String(carrinho.status));

const curto = await buscar("/loja/prudente-01/produto/dipirona-7891106000888", REDE);
conferir("rede: /loja/<unidade>/produto encurta com a unidade",
    curto.status === 301 && /\/produto\/dipirona-7891106000888\?unidade=prudente-01$/.test(curto.headers.location || ""),
    `${curto.status} ${curto.headers.location}`);

const alheia = await buscar("/loja/farma-centro", REDE);
conferir("rede: vitrine de outra farmácia não é servida", alheia.status === 301 && !/unidade=/.test(alheia.headers.location || ""),
    `${alheia.status} ${alheia.headers.location}`);

const robots = await buscar("/robots.txt", REDE);
conferir("rede: robots aponta o sitemap da rede", robots.corpo.includes(`Sitemap: http://${REDE}/sitemap.xml`) ||
    robots.corpo.includes(`Sitemap: https://${REDE}/sitemap.xml`), robots.corpo);

const antigo = await buscar("/produto/x-7891106000888?b=1", "mb-prudente.teste.local");
conferir("subdomínio antigo: 301 para a rede com a unidade",
    antigo.status === 301 && antigo.headers.location === `https://${REDE}/produto/x-7891106000888?b=1&unidade=prudente-01`,
    `${antigo.status} ${antigo.headers.location}`);

const antigoPainel = await buscar("/painel", "mb-jdsilvina.teste.local");
conferir("subdomínio antigo: painel NÃO redireciona para a rede",
    !(antigoPainel.status === 301 && (antigoPainel.headers.location || "").includes(REDE)),
    `${antigoPainel.status} ${antigoPainel.headers.location}`);

const principalAntiga = await buscar("/", "mais-barato.teste.local");
conferir("subdomínio da principal também redireciona",
    principalAntiga.status === 301 && principalAntiga.headers.location === `https://${REDE}/?unidade=mais-barato`,
    `${principalAntiga.status} ${principalAntiga.headers.location}`);

const centroSemRedirecionar = await buscar("/produto/x-7891106000888", "farma-centro.teste.local");
conferir("farmácia de outro dono não é redirecionada", centroSemRedirecionar.status !== 301,
    String(centroSemRedirecionar.status));

const secundario = await buscar("/produto/x-7891106000888?unidade=mb-jdsilvina", "maisbarato-antigo.teste.local");
conferir("outro endereço da rede: 301 para o oficial, mesmo caminho",
    secundario.status === 301 && secundario.headers.location === `https://${REDE}/produto/x-7891106000888?unidade=mb-jdsilvina`,
    `${secundario.status} ${secundario.headers.location}`);

const www = await buscar("/", "www.maisbarato.teste.local");
conferir("www: 301 para o oficial", www.status === 301 && www.headers.location === `https://${REDE}/`,
    `${www.status} ${www.headers.location}`);

const secundarioPainel = await buscar("/painel", "maisbarato-antigo.teste.local");
conferir("outro endereço da rede: painel NÃO redireciona", secundarioPainel.status !== 301,
    `${secundarioPainel.status} ${secundarioPainel.headers.location}`);

const oficialSemVolta = await buscar("/", REDE);
conferir("endereço oficial não redireciona", oficialSemVolta.status === 200, String(oficialSemVolta.status));

console.log("\nnavegador");

const porta = new URL(BASE).port;
const navegador = await chromium.launch({
    args: [`--host-resolver-rules=MAP ${REDE} 127.0.0.1`]
});

/* Catálogo mínimo: o de verdade mora no GitHub e não é o assunto. */
const CATALOGO = JSON.stringify({ produtos: [
    { codigo: "1", ean: "7891106000888", descricao: "DIPIRONA 500MG 10 COMP", preco: 5.9, estoque: 10 }
] });

async function abrir(caminho) {
    const pagina = await navegador.newPage();
    const pedidos = [];
    await pagina.route("**/*", async (rota) => {
        const u = new URL(rota.request().url());
        if (u.hostname === "farmatech-pedidos-proxy.zaureliojr.workers.dev") {
            pedidos.push(u.pathname + u.search);
            if (u.pathname === "/loja") {
                const r = await fetch(STUB + "/loja" + u.search).catch(() => null);
                return rota.fulfill({ status: r ? r.status : 503, contentType: "application/json",
                    headers: { "Access-Control-Allow-Origin": "*" }, body: r ? await r.text() : "{}" });
            }
            return rota.fulfill({ status: 200, contentType: "application/json",
                headers: { "Access-Control-Allow-Origin": "*" }, body: "[]" });
        }
        if (u.hostname === "raw.githubusercontent.com") {
            return rota.fulfill({ status: 200, contentType: "application/json",
                headers: { "Access-Control-Allow-Origin": "*" }, body: CATALOGO });
        }
        if (u.hostname === "viacep.com.br") {
            return rota.fulfill({ status: 200, contentType: "application/json",
                headers: { "Access-Control-Allow-Origin": "*" },
                body: JSON.stringify({ logradouro: "Rua do Teste", bairro: "Jardim Silvina", localidade: "São Bernardo do Campo", uf: "SP" }) });
        }
        if (u.hostname === "nominatim.openstreetmap.org") {
            /* ~0,5 km da Jardim Silvina, ~5 km da principal */
            return rota.fulfill({ status: 200, contentType: "application/json",
                headers: { "Access-Control-Allow-Origin": "*" },
                body: JSON.stringify([{ lat: "-23.6680", lon: "-46.5240" }]) });
        }
        if (u.hostname === REDE || u.hostname === "127.0.0.1") return rota.continue();
        return rota.fulfill({ status: 204, body: "" });
    });
    await pagina.goto(`http://${REDE}:${porta}${caminho}`, { waitUntil: "domcontentloaded" });
    await pagina.waitForFunction(() => typeof Rede !== "undefined" && typeof LOJA !== "undefined");
    return { pagina, pedidos };
}

{
    const { pagina, pedidos } = await abrir("/");
    await pagina.evaluate(() => localStorage.clear());
    await pagina.reload({ waitUntil: "domcontentloaded" });
    await pagina.waitForSelector(".rede-selo strong");

    conferir("sem CEP atende a principal", await pagina.evaluate(() => LojaAtual.slug()) === "mais-barato");
    conferir("selo mostra a unidade", (await pagina.textContent(".rede-selo")).includes("Parque São Bernardo"),
        await pagina.textContent(".rede-selo"));

    const escolha = await pagina.evaluate(async () => {
        const u = await Rede.cadastros();
        return {
            silvina: Rede.maisProximaDe(u, -23.668, -46.524)?.unidade.slug,
            leste: Rede.maisProximaDe(u, -23.709, -46.480)?.unidade.slug,
            longe: Rede.maisProximaDe(u, -23.0, -46.0)
        };
    });
    conferir("regra: perto da Jardim Silvina → Jardim Silvina", escolha.silvina === "mb-jdsilvina", escolha.silvina);
    conferir("regra: a leste → Prudente", escolha.leste === "prudente-01", escolha.leste);
    conferir("regra: ninguém entrega → a mais próxima, marcada fora", escolha.longe && escolha.longe.entrega === false);

    /* O CEP pela faixa da home, como o cliente faz. */
    pedidos.length = 0;
    await pagina.click("#definirCep");
    await pagina.fill("#cepEntrega", "09780-000");
    await pagina.click("#cepConfirmar");
    await pagina.waitForFunction(() => LojaAtual.slug() === "mb-jdsilvina", null, { timeout: 8000 }).catch(() => {});
    conferir("CEP escolheu a Jardim Silvina", await pagina.evaluate(() => LojaAtual.slug()) === "mb-jdsilvina",
        await pagina.evaluate(() => LojaAtual.slug()));
    await pagina.waitForFunction(() => WHATS_LOJA === "5511900000002", null, { timeout: 8000 }).catch(() => {});
    conferir("WhatsApp virou o da unidade", await pagina.evaluate(() => WHATS_LOJA) === "5511900000002",
        await pagina.evaluate(() => WHATS_LOJA));
    conferir("faixa responde pela unidade nova (dentro do raio)",
        /Entregamos aqui/.test(await pagina.textContent(".recado-loja")), await pagina.textContent(".recado-loja"));
    conferir("cadastro pedido à unidade", pedidos.some((p) => p.startsWith("/loja?") && p.includes("loja=mb-jdsilvina")),
        pedidos.join(" "));

    /* Recarregar: a unidade fica, e a vitrine (banner, promoção) é a dela. */
    pedidos.length = 0;
    await pagina.reload({ waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(1500);
    conferir("unidade lembrada depois de recarregar", await pagina.evaluate(() => LojaAtual.slug()) === "mb-jdsilvina");
    const promo = pedidos.filter((p) => /^\/(promocoes|banners)/.test(p));
    conferir("promoções e banners vêm da unidade que atende", promo.length > 0 && promo.every((p) => p.includes("loja=mb-jdsilvina")),
        promo.join(" "));
    conferir("endereço do cliente não some ao trocar de unidade",
        await pagina.evaluate(() => !!localStorage.getItem("entrega:rede")));

    /* Troca na mão. */
    await pagina.click("#trocarUnidade");
    await pagina.click('[data-unidade="prudente-01"]');
    conferir("troca manual vale", await pagina.evaluate(() => LojaAtual.slug()) === "prudente-01");
    await pagina.close();
}

{
    const { pagina } = await abrir("/carrinho.html?unidade=prudente-01");
    conferir("?unidade= escolhe a unidade no carrinho", await pagina.evaluate(() => LojaAtual.slug()) === "prudente-01");
    conferir("carrinho tem o selo da unidade", await pagina.$(".rede-selo") !== null);
    await pagina.close();
}

await navegador.close();

console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo certo");
process.exitCode = falhas ? 1 : 0;
