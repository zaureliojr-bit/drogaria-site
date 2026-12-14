/* A capa da vitrine: cabeçalho com busca larga que fica branco ao
   rolar, banner de ponta a ponta, menu com ícones e cartões com o nome
   centralizado.

   Uso:
     BASE=http://127.0.0.1:8821 node teste-vitrine-capa.mjs
*/
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else {
        console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`);
        falhas++;
    }
}

const CATALOGO = {
    produtos: Array.from({ length: 60 }, (_, i) => ({
        codigo: String(i + 1),
        ean: "789110600" + String(1000 + i),
        descricao: `Produto de Teste ${i + 1} 500mg`,
        precoVenda: "20.00",
        precoPromocao: i % 3 === 0 ? "16.00" : "",
        categoria: ["GENERICO", "HIGIENE", "PERFUMARIA"][i % 3],
        estoque: 10
    }))
};

const navegador = await chromium.launch({ executablePath: process.env.CHROME_PATH });

async function abrir(largura, altura) {
    const contexto = await navegador.newContext({ viewport: { width: largura, height: altura } });
    const pagina = await contexto.newPage();
    const erros = [];
    pagina.on("pageerror", (e) => erros.push(e.message));
    await pagina.addInitScript(() => { try { localStorage.setItem("entrada-vista", "1"); } catch (e) {} });
    await pagina.route(/produtos.*\.json|raw\.githubusercontent/, (r) => r.fulfill({
        status: 200, contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify(CATALOGO)
    }));
    await pagina.route(/farmatech-pedidos-proxy/, (r) => r.fulfill({
        status: 200, contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: JSON.stringify({ ok: true, loja: null, encarte: null, banners: [] })
    }));
    await pagina.goto(BASE + "/loja/mais-barato", { waitUntil: "domcontentloaded" });
    await pagina.waitForFunction(() => typeof produtos !== "undefined" && produtos.length > 0, null, { timeout: 30000 });
    await pagina.waitForTimeout(800);
    return { pagina, contexto, erros };
}

const fundoDoCabecalho = (pagina) =>
    pagina.evaluate(() => getComputedStyle(document.querySelector("header.header")).backgroundColor);

for (const [nome, largura, altura] of [["computador", 1440, 900], ["celular", 390, 844]]) {
    console.log(`\n${nome} (${largura}px)`);
    const { pagina, contexto, erros } = await abrir(largura, altura);

    conferir("a saudação do banner é a da rede",
        (await pagina.textContent("#vitrine-titulo")).trim() === "Pensando sempre em VOCÊ!" &&
        /Quem conhece sabe!/.test(await pagina.textContent(".vitrine-subtitulo")));

    conferir("a busca está dentro do cabeçalho",
        await pagina.locator("header.header .busca-container #busca").count() === 1);

    const noTopo = await fundoDoCabecalho(pagina);
    conferir(`no alto da home o cabeçalho tem a cor do banner — ${noTopo}`,
        noTopo !== "rgb(255, 255, 255)" && noTopo !== "rgba(0, 0, 0, 0)", noTopo);

    const banner = await pagina.evaluate(() => {
        const r = document.querySelector(".vitrine-apresentacao").getBoundingClientRect();
        return { esquerda: Math.round(r.left), largura: Math.round(r.width), tela: innerWidth };
    });
    conferir("o banner vai de ponta a ponta",
        banner.esquerda === 0 && banner.largura >= banner.tela - 20, JSON.stringify(banner));

    const itens = await pagina.locator(".menu-icones .menu-icone:visible").allTextContents();
    const rotulos = itens.map((t) => t.trim());
    for (const r of ["Ofertas", "Encarte", "Categorias", "Quem somos", "Contato"]) {
        conferir(`o menu com ícones tem "${r}"`, rotulos.includes(r), rotulos.join(", "));
    }

    await pagina.mouse.wheel(0, 500);
    await pagina.waitForTimeout(500);
    const rolado = await fundoDoCabecalho(pagina);
    conferir("rolou: o cabeçalho fica branco", rolado === "rgb(255, 255, 255)", rolado);
    conferir("e continua grudado no topo",
        await pagina.evaluate(() => Math.round(document.querySelector("header.header").getBoundingClientRect().top)) === 0);
    await pagina.mouse.wheel(0, 2000);
    await pagina.waitForTimeout(500);
    const botaoTopo = pagina.locator(".topo-flutuante");
    conferir("rolou mais de uma tela: aparece o botão de voltar ao topo", await botaoTopo.isVisible());
    await botaoTopo.click();
    await pagina.waitForFunction(() => scrollY === 0, null, { timeout: 5000 }).catch(() => {});
    conferir("e ele leva de volta ao topo", await pagina.evaluate(() => scrollY) === 0,
        String(await pagina.evaluate(() => scrollY)));
    await pagina.waitForTimeout(400);
    conferir("no topo o botão some", !(await botaoTopo.isVisible()));

    const card = await pagina.evaluate(() => {
        const c = document.querySelector(".mais-vendidos .card-mini");
        return c && {
            alinhamento: getComputedStyle(c.querySelector(".produto-nome-link")).textAlign,
            preco: !!c.querySelector(".preco"),
            botao: !!c.querySelector(".btn-add")
        };
    });
    conferir("o cartão tem o nome centralizado", card && card.alinhamento === "center", JSON.stringify(card));
    conferir("e mantém o preço e o Adicionar", card && card.preco && card.botao, JSON.stringify(card));

    await pagina.click('.menu-icone[data-abrir="categorias"]');
    await pagina.waitForTimeout(300);
    conferir("Categorias abre a folha das categorias",
        await pagina.locator(".cat-painel .cat-linha:visible").count() > 1);
    await pagina.keyboard.press("Escape");

    await pagina.click('.menu-icone[data-acao="ofertas"]');
    await pagina.waitForTimeout(400);
    conferir("Ofertas abre a lista de ofertas",
        (await pagina.textContent("#resultadoTitulo")) === "Ofertas");
    const naLista = await fundoDoCabecalho(pagina);
    conferir("e fora da vitrine o cabeçalho é branco", naLista === "rgb(255, 255, 255)", naLista);

    await pagina.click('[data-acao="voltar-vitrine"]');
    await pagina.waitForTimeout(400);
    await pagina.click('.menu-icone[href="#quem-somos"]');
    await pagina.waitForTimeout(3000);
    const topo = await pagina.evaluate(() => Math.round(document.getElementById("quem-somos").getBoundingClientRect().top));
    conferir(`Quem somos leva até a seção — ${topo}px do topo`, topo >= 0 && topo < 200, String(topo));

    conferir("nenhum erro de script", erros.length === 0, erros.join(" | "));
    await contexto.close();
}

/* Outra farmácia da plataforma usa o mesmo index.html: para ela a
   saudação volta a ser a neutra, sem o nome da Rede Mais Barato. */
console.log("\noutra farmácia da plataforma");
{
    const contexto = await navegador.newContext({ viewport: { width: 1440, height: 900 } });
    const pagina = await contexto.newPage();
    await pagina.route(/produtos.*\.json|raw\.githubusercontent/, (r) => r.fulfill({
        status: 200, contentType: "application/json",
        headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(CATALOGO)
    }));
    await pagina.route(/\/loja\/mais-barato$/, async (r) => {
        const resposta = await r.fetch();
        const html = (await resposta.text()).replace(/<meta name="loja" content="[^"]*">/, '<meta name="loja" content="outra-farmacia">');
        r.fulfill({ response: resposta, body: html });
    });
    await pagina.goto(BASE + "/loja/mais-barato", { waitUntil: "domcontentloaded" });
    await pagina.waitForTimeout(1500);
    const saudacao = await pagina.evaluate(() => [
        document.getElementById("vitrine-titulo").textContent,
        document.querySelector(".vitrine-subtitulo").textContent,
        document.querySelector(".vitrine-sobretitulo").hidden
    ]);
    conferir("a saudação é a neutra", saudacao[0] === "Sua saúde em boas mãos" && !/Mais Barato/.test(saudacao[1]) && saudacao[2],
        JSON.stringify(saudacao));
    await contexto.close();
}

await navegador.close();
console.log(falhas === 0 ? "\nTudo certo.\n" : `\n${falhas} falha(s).\n`);
process.exit(falhas === 0 ? 0 : 1);
