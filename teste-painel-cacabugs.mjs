/* Os defeitos achados na revisão do painel de janeiro de 2027. Cada
   bloco conta a história do defeito e falha se ele voltar.

   Uso:
     npx wrangler pages dev public --port 8821
     BASE=http://127.0.0.1:8821 CHROME_PATH=... node teste-painel-cacabugs.mjs
*/

import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8821";
const CATALOGO = "https://raw.githubusercontent.com/zaureliojr-bit/Produtos/refs/heads/main/produtos-teste.json";

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else { console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`); falhas++; }
}

const navegador = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}
);

const PRODUTOS = [
    { codigo: "1", ean: "7890000000017", nome: "Sabonete", descricao: "Sabonete 90g", precoVenda: "50,00", estoque: "50", categoria: "HIGIENE" },
    { codigo: "2", ean: "7890000000024", nome: "Shampoo", descricao: "Shampoo 200ml", precoVenda: "20,00", estoque: "50", categoria: "HIGIENE" }
];

const RESUMO = {
    dias: 30, hoje: { pedidos: 0, faturamento: 0 },
    periodo: { pedidos: 1, faturamento: 1, ticket: 1 },
    porDia: [], topProdutos: [], recentes: [], aguardandoReceita: 0,
    maisProcurados: [], naoEncontrados: []
};

/* `rotas` troca a resposta de um caminho: (url, pedido) => [dados, status]. */
async function abrir({ rotas = {}, contexto, loja = { slug: "farma-a", nome: "Farma A" }, dono = false,
                       catalogo = PRODUTOS, relogio = false } = {}) {
    contexto ||= await navegador.newContext({ viewport: { width: 1280, height: 900 } });
    const pagina = await contexto.newPage();
    if (relogio) await pagina.clock.install();
    await pagina.addInitScript(() => { try { localStorage.setItem("drogalinkMenuGrupos",
        JSON.stringify(["admin", "comercial", "gestao", "marketing", "produtos"])); } catch { /* quadro isolado */ } });
    const chamadas = [];

    await pagina.route(/drogalink\.com\.br/, (rota) => rota.abort("namenotresolved"));
    await pagina.route("**/raw.githubusercontent.com/**", async (rota) => {
        const dados = typeof catalogo === "function" ? await catalogo(rota.request().url()) : catalogo;
        return rota.fulfill({ status: dados ? 200 : 500, contentType: "application/json",
            headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify({ produtos: dados || [] }) });
    });
    await pagina.route("**/farmatech-pedidos-proxy*/**", async (rota) => {
        const pedido = rota.request();
        const url = new URL(pedido.url());
        chamadas.push({ caminho: url.pathname, metodo: pedido.method(), corpo: pedido.postData() || "" });
        const padrao = {
            "/sessao": { dono, loja: { ...loja, temSenhaPropria: true } },
            "/loja": { loja, catalogo: CATALOGO, horario: [] },
            "/lojas": { lojas: [{ ...loja, ativo: 1 }, { slug: "farma-b", nome: "Farma B", ativo: 1 }] },
            "/fila": { pedidos: [], abertos: ["novo"] },
            "/resumo": RESUMO, "/clientes": { clientes: [] },
            "/banners/todos": { banners: [], podeEnviarArquivo: true },
            "/promocoes/todas": { promocoes: [], lotes: [] },
            "/encartes": { encartes: [], podeEnviarArquivo: true },
            "/campanhas": { campanhas: [] }
        };
        const r = rotas[url.pathname] ? await rotas[url.pathname](url, pedido)
            : padrao[url.pathname] ? [padrao[url.pathname]] : [{ erro: "Rota não encontrada." }, 404];
        if (r === "rede") return rota.abort("internetdisconnected");
        return rota.fulfill({ status: r[1] || 200, contentType: "application/json",
            headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(r[0]) });
    });

    await pagina.goto(BASE + "/painel", { waitUntil: "domcontentloaded" });
    await pagina.fill("#senha", "senha");
    await pagina.click("#btnEntrar");
    await pagina.waitForSelector("#conteudo:not([style*='display: none'])", { timeout: 20000 });
    return { pagina, contexto, chamadas };
}

const aba = (pagina, nome) => pagina.click(`#abas [data-aba="${nome}"]`);
const visivel = (pagina, id) => pagina.isVisible(id);

/* Um bloco que quebra não pode esconder os seguintes. */
async function bloco(nome, teste) {
    console.log("\n" + nome);
    try { await teste(); } catch (e) { conferir("o bloco roda até o fim", false, e.message.split("\n")[0]); }
}

await bloco("internet fora: a tela avisa, e para de avisar quando volta", async () => {
    let fora = false;
    const { pagina, contexto } = await abrir({ relogio: true, rotas: {
        "/fila": () => fora ? "rede" : [{ pedidos: [], abertos: ["novo"] }] } });
    fora = true;
    await pagina.clock.runFor(31000); await pagina.waitForTimeout(300);
    conferir("uma falha só não assusta ninguém", !(await visivel(pagina, "#semConexao")));
    await pagina.clock.runFor(31000); await pagina.waitForTimeout(300);
    conferir("na segunda, aviso vermelho", await visivel(pagina, "#semConexao"));
    await aba(pagina, "promocoes");
    conferir("que aparece em qualquer aba", await visivel(pagina, "#semConexao"));
    fora = false;
    await pagina.clock.runFor(31000); await pagina.waitForTimeout(300);
    conferir("voltou, o aviso some", !(await visivel(pagina, "#semConexao")));
    await contexto.close();
});

await bloco("senha trocada: para de tentar antes do bloqueio do worker", async () => {
    let recusa = false;
    const { pagina, contexto, chamadas } = await abrir({ relogio: true, rotas: {
        "/fila": () => recusa ? [{ erro: "Senha" }, 401] : [{ pedidos: [], abertos: ["novo"] }] } });
    recusa = true;
    const antes = chamadas.length;
    for (let i = 0; i < 25; i++) { await pagina.clock.runFor(31000); await pagina.waitForTimeout(40); }
    const n = chamadas.length - antes;
    conferir(`em 12 minutos, menos de 5 tentativas — ${n}`, n < 5, String(n));
    conferir("e a tela pede a senha", await visivel(pagina, "#login") && /não vale mais/.test(await pagina.textContent("#erroLogin")));
    recusa = false;
    await pagina.clock.resume();
    await pagina.fill("#senha", "senha-nova");
    await pagina.click("#btnEntrar");
    await pagina.waitForSelector("#conteudo:not([style*='display: none'])", { timeout: 15000 });
    conferir("com a senha nova, a mesma loja abre de novo", await pagina.evaluate(() => senha + "|" + lojaAtual) === "senha-nova|farma-a",
        await pagina.evaluate(() => lojaAtual));
    await contexto.close();
});

await bloco("reativação: a lista de uma loja não aparece na outra", async () => {
    const a = await abrir();
    await aba(a.pagina, "reativacao");
    const texto = await a.pagina.inputValue("#reaModelo");
    conferir("a mensagem leva o nome desta farmácia", /Farma A/.test(texto) && !/Mais Barato|mais-barato/.test(texto), texto.slice(0, 60));
    await a.pagina.evaluate(() => reaCarregar(
        [{ nome: "Maria da Silva", telefone: "65999990000", dias: 90 }], "teste"));
    const naA = await a.pagina.evaluate(() => reaRegistros.length);
    conferir("a lista entrou na loja A", naA === 1, String(naA));

    const b = await abrir({ contexto: a.contexto, loja: { slug: "farma-b", nome: "Farma B" } });
    await aba(b.pagina, "reativacao");
    conferir("e não está na B", await b.pagina.evaluate(() => reaRegistros.length) === 0);

    const a2 = await abrir({ contexto: a.contexto });
    await aba(a2.pagina, "reativacao");
    conferir("voltando à A, continua lá", await a2.pagina.evaluate(() => reaRegistros.length) === 1);

    /* Lista guardada pela versão anterior: pergunta de quem é. */
    await a2.pagina.evaluate(() => localStorage.setItem("painelReativacao", JSON.stringify({ registros: reaRegistros })));
    const b2 = await abrir({ contexto: a.contexto, loja: { slug: "farma-b", nome: "Farma B" } });
    b2.pagina.once("dialog", (d) => d.dismiss());
    await aba(b2.pagina, "reativacao");
    conferir("lista antiga recusada não entra", await b2.pagina.evaluate(() => reaRegistros.length) === 0);
    conferir("e não se perde", await b2.pagina.evaluate(() => !!localStorage.getItem("painelReativacao")));
    await a.contexto.close();
});

await bloco("promoção nunca usa o catálogo de outra farmácia", async () => {
    const pedidos = [];
    let ruim = true;
    const { pagina, contexto } = await abrir({
        rotas: { "/loja": () => ruim ? [{ erro: "Loja não encontrada." }, 404] : [{ loja: {}, catalogo: CATALOGO }] },
        catalogo: (url) => { pedidos.push(url); return PRODUTOS; } });
    await aba(pagina, "promocoes"); await pagina.waitForTimeout(500);
    conferir("nenhum catálogo foi baixado", !pedidos.some((u) => /\/Produtos\//.test(u) && /produtos[^/]*\.json/.test(u)), pedidos.join(" "));
    conferir("a tela diz que não carregou", /Não consegui carregar as promoções.*desligada/.test(await pagina.textContent("#abaPromocoes")));
    conferir("e não há produto para marcar", await pagina.locator("#promoCorpo input[type=checkbox]").count() === 0);
    ruim = false;
    await aba(pagina, "fila"); await aba(pagina, "promocoes"); await pagina.waitForTimeout(500);
    conferir("reabrindo a aba depois, carrega", await pagina.locator("#promoCorpo input[type=checkbox]").count() === 2);
    await contexto.close();
});

await bloco("catálogo lento: abrir Promoções logo após entrar espera por ele", async () => {
    const { pagina, contexto } = await abrir({ catalogo: async () => {
        await new Promise((r) => setTimeout(r, 1500)); return PRODUTOS; } });
    await aba(pagina, "promocoes"); await pagina.waitForTimeout(2500);
    conferir("os produtos aparecem", await pagina.locator("#promoCorpo input[type=checkbox]").count() === 2);
    await contexto.close();
});

await bloco("filial que fecha para o almoço, e a marca de cada uma", async () => {
    const edicoes = [], cores = [];
    const horario = [1, 2].flatMap((dia) => [
        { dia, abre: "08:00", fecha: "12:00" }, { dia, abre: "13:30", fecha: "19:00" }]);
    const umaLoja = (slug) => (url, pedido) => {
        if (pedido.method() === "GET") return [{ loja: { slug, nome: slug }, horario }];
        edicoes.push(JSON.parse(pedido.postData())); return [{ sucesso: true, slug }];
    };
    const cor = (url, pedido) => { cores.push(url.pathname); return [{ sucesso: true }]; };
    const { pagina, contexto } = await abrir({ dono: true, rotas: {
        "/lojas/farma-a": umaLoja("farma-a"), "/lojas/farma-b": umaLoja("farma-b"),
        "/lojas/farma-a/cor": cor, "/lojas/farma-b/cor": cor } });
    await aba(pagina, "lojas");
    const escolher = async (slug) => {
        await pagina.waitForSelector(`#filialAlvo option[value="${slug}"]`, { state: "attached" });
        await pagina.selectOption("#filialAlvo", slug);
        await pagina.waitForFunction((s) => document.querySelector("#novaSlug").value === s, slug);
    };
    await escolher("farma-b");
    await pagina.fill("#novaCorTexto", "#ff0000");
    await pagina.evaluate(() => { el("novaCor").dataset.escolhida = "1"; });
    await pagina.setInputFiles("#novaLogo", { name: "b.png", mimeType: "image/png", buffer: Buffer.from("x") });
    await escolher("farma-a");
    conferir("a cor da B saiu do formulário", await pagina.inputValue("#novaCorTexto") === "");
    conferir("o logotipo também", await pagina.evaluate(() => el("novaLogo").files.length) === 0);
    await pagina.click("#btnCriarFilial"); await pagina.waitForTimeout(600);
    conferir("nenhuma cor foi para a A", cores.length === 0, cores.join());
    conferir("as duas faixas do dia sobrevivem ao salvar",
        JSON.stringify(edicoes[0]?.horario) === JSON.stringify(horario), JSON.stringify(edicoes[0]?.horario));

    const r = await pagina.evaluate(() => {
        montarLinhasDeHorario([{ dia: 3, abre: "08:00", fecha: "18:00" }]);
        const linha = document.querySelector('.horario-linha[data-dia="3"]');
        linha.querySelector("[data-mais-faixa]").click();
        const campos = linha.querySelectorAll("input[type=time]");
        campos[2].value = "19:00";
        let erro = ""; try { horarioDoFormulario(); } catch (e) { erro = e.message; }
        campos[3].value = "22:00";
        const duas = horarioDoFormulario().length;
        linha.querySelector("[data-tirar-faixa]").click();
        return { erro, duas, uma: horarioDoFormulario().length };
    });
    conferir("dá para acrescentar e tirar um horário", r.duas === 2 && r.uma === 1, JSON.stringify(r));
    conferir("horário pela metade é avisado, não apagado", /complete o horário/.test(r.erro), r.erro);
    await contexto.close();
});

await bloco("o PDF de um encarte não vai para outro", async () => {
    const { pagina, contexto } = await abrir({ dono: true });
    const n = await pagina.evaluate(() => {
        abrirFormularioEncarte();
        const dt = new DataTransfer(); dt.items.add(new File(["x"], "a.pdf", { type: "application/pdf" }));
        el("encarteArquivoPdf").files = dt.files;
        const antes = el("encarteArquivoPdf").files.length;
        abrirFormularioEncarte({ id: 2, titulo: "Outro", paginas: [] });
        return [antes, el("encarteArquivoPdf").files.length];
    });
    conferir("abrir outro encarte esvazia o arquivo", n[0] === 1 && n[1] === 0, n.join());
    await contexto.close();
});

await bloco("relatório que falha diz que falhou, e o último clique vence", async () => {
    let ruim = true;
    const { pagina, contexto } = await abrir({ rotas: { "/resumo": async (url) => {
        if (ruim) return [{ erro: "x" }, 500];
        const d = Number(url.searchParams.get("dias"));
        if (d === 7) await new Promise((r) => setTimeout(r, 1200));
        return [{ ...RESUMO, dias: d, periodo: { pedidos: d, faturamento: d * 1000, ticket: 1 } }];
    } } });
    await aba(pagina, "relatorios"); await pagina.waitForTimeout(500);
    conferir("avisa na própria aba", /Não consegui carregar os relatórios/.test(await pagina.textContent("#avisoRelatorios")));
    conferir("sem sair do painel nem perder a senha", await visivel(pagina, "#abaRelatorios")
        && await pagina.evaluate(() => !!senha));
    ruim = false;
    await pagina.click('#periodo [data-dias="7"]'); await pagina.click('#periodo [data-dias="90"]');
    await pagina.waitForTimeout(1800);
    const numeros = await pagina.textContent("#numeros");
    conferir("os números são os de 90 dias", /90\.000/.test(numeros), numeros.replace(/\s+/g, " ").slice(0, 160));
    await contexto.close();
});

await bloco("marketing: produto parado e link da campanha", async () => {
    const { pagina, contexto } = await abrir({ dono: true, rotas: { "/estoque/analise": () => [{
        periodo: { parado: 90 },
        parados: [{ codigo: "1", ean: "7890000000017", descricao: "Sabonete", dinheiro_parado: 250 }] }] } });
    await aba(pagina, "marketing"); await pagina.waitForTimeout(900);
    const lista = await pagina.textContent("#anunciarLista");
    conferir("o produto parado é sugerido, com o dinheiro certo",
        /parado há mais de 90 dias, com R\$ 250,00/.test(lista), lista.replace(/\s+/g, " ").slice(0, 200));
    const links = await pagina.evaluate(() => {
        localStorage.setItem('marketing-ofertas:["https://velho.test","farma-a","natal"]', '["1","2"]');
        const velho = linkDaCampanha("natal");
        guardarSelecaoDaCampanha("pascoa", ["2"]);
        el("verSite").href = "https://outro-endereco.test/";
        selecoesDasCampanhas.clear();
        return [velho, linkDaCampanha("pascoa")];
    });
    conferir("seleção guardada antes do conserto ainda vale", /oferta/.test(links[0]), links[0]);
    conferir("e mudar o endereço do site não a perde", /oferta/.test(links[1]), links[1]);
    await contexto.close();
});

await bloco("prazos: promoção vencida e a virada do dia às 21h", async () => {
    const { pagina, contexto } = await abrir({ rotas: { "/promocoes/todas": () => [{
        promocoes: [{ codigo: "1", preco: 40, ativo: 1, fim: "2020-01-31" }], lotes: [],
        quantidade: [{ codigo: "2", tipo: "leve_pague", leve: 3, pague: 2, ativo: 1, fim: "2020-01-31" }] }] } });
    await aba(pagina, "promocoes"); await pagina.waitForTimeout(600);
    const corpo = await pagina.textContent("#promoCorpo");
    conferir("promoção e oferta vencidas dizem que venceram", (corpo.match(/venceu em 31\/01/g) || []).length === 2,
        corpo.replace(/\s+/g, " ").slice(0, 250));
    conferir("e o preço que vale é o normal", await pagina.evaluate(() => precoValendo(catalogo.get("1"))) === null);

    /* 22h do dia 10 em São Paulo já é dia 11 em UTC. */
    const e = await pagina.evaluate(() => {
        const real = Date.now; Date.now = () => Date.UTC(2027, 0, 11, 1, 0);
        const r = [estadoDoBanner({ ativo: 1, fim: "2027-01-10" }).chave, estadoDoBanner({ ativo: 1, inicio: "2027-01-11" }).chave,
                   estadoDoEncarte({ ativo: 1, fim: "2027-01-10" }).chave];
        Date.now = real; return r;
    });
    conferir("às 22h o banner de hoje segue no ar", e[0] === "no-ar", e[0]);
    conferir("o de amanhã ainda não começou", e[1] === "agendado", e[1]);
    conferir("e o encarte de hoje também", e[2] === "no-ar", e[2]);
    await contexto.close();
});

await bloco("publicar em várias lojas: a falha aparece como falha", async () => {
    const { pagina, contexto } = await abrir({ dono: true });
    await pagina.evaluate(() => {
        window.recados = [];
        const botao = document.createElement("button"); botao.type = "button"; botao.textContent = "Publicar";
        const form = document.createElement("form"); form.append(botao); document.body.append(form);
        window.publicou = publicarLote(botao, async (slug) => {
            if (slug === "farma-b") throw new Error("caiu"); return {};
        }, (msg, falhou) => window.recados.push([msg, !!falhou]));
    });
    await pagina.waitForSelector("dialog .publicacao-lojas-lista input");
    for (const c of await pagina.locator("dialog .publicacao-lojas-lista input").all()) await c.check();
    await pagina.click('dialog [value="publicar"]');
    await pagina.evaluate(() => window.publicou);
    const r = await pagina.evaluate(() => window.recados.at(-1));
    conferir("o recado diz qual falhou e vai como erro", /Farma B — falhou/.test(r[0]) && r[1], JSON.stringify(r));
    await contexto.close();
});

await bloco("rótulos da rede", async () => {
    const { pagina, contexto } = await abrir({ dono: true });
    const r = await pagina.evaluate(() => [redeRotulosStatus.pronto, redeRotulosStatus.saiu]);
    conferir("pronto e saiu têm nome de gente", r[0] === "Pronto" && r[1] === "Saiu para entrega", r.join());
    await contexto.close();
});

await navegador.close();
console.log(falhas ? `\n${falhas} falha(s)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
