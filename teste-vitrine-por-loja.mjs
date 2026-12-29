/* Cada loja com a sua vitrine, no site único da rede.

   Banners, encarte e promoções vêm da UNIDADE que atende (não mais da
   principal), e trocam quando o CEP troca a unidade. O "Trabalhe
   conosco" manda a candidatura para o WhatsApp de vagas da unidade
   escolhida. As chamadas ao worker são interceptadas: o teste não
   depende de rede.

   Uso: precisa do site servido como endereço da rede, por exemplo
     npx wrangler@3 pages dev public --port 8822 --binding REDE_HOSTS=127.0.0.1
     BASE=http://127.0.0.1:8822 node teste-vitrine-por-loja.mjs */
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8822";
let falhas = 0;
const conferir = (d, c, det = "") => {
    if (c) console.log(`  ok   ${d}`);
    else { console.log(`  FALHA ${d}${det ? "  → " + det : ""}`); falhas++; }
};

const LOJAS = {
    "mais-barato":  { nome: "Mais Barato Principal", whatsapp: "11900000001", lat: -23.70, lng: -46.55 },
    "prudente-01":  { nome: "Mais Barato Prudente",  whatsapp: "11900000003", lat: -23.71, lng: -46.48 },
    "mb-jdsilvina": { nome: "Mais Barato Silvina",   whatsapp: "11900000002", lat: -23.67, lng: -46.52 }
};
const VAGAS = { "prudente-01": { whatsapp: "11977776666", vagas: ["Entregador(a)", "Caixa"] } };

const navegador = await chromium.launch();
const pedidos = [];

async function abrir(caminho) {
    const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
    const pagina = await contexto.newPage();
    await pagina.route(/workers\.dev\//, async (rota) => {
        const url = new URL(rota.request().url());
        const loja = url.searchParams.get("loja") || "mais-barato";
        pedidos.push(url.pathname + "?loja=" + loja);
        const json = (corpo) => rota.fulfill({ status: 200, contentType: "application/json",
                                                headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(corpo) });
        if (url.pathname === "/banners") {
            return json({ banners: [{ id: 1, imagem: `${BASE}/logo.png?${loja}`, alt: "Banner " + loja, link: "" },
                                    { id: 2, imagem: `${BASE}/logo.png?${loja}-2`, alt: "Segundo " + loja, link: "" }] });
        }
        if (url.pathname === "/encarte") {
            return json({ encarte: loja === "prudente-01" ? { id: 1, titulo: "Encarte da Prudente", paginas: [`${BASE}/logo.png`] } : null });
        }
        if (url.pathname === "/promocoes") return json({ promocoes: [], quantidade: [] });
        if (url.pathname === "/loja") {
            const l = LOJAS[loja];
            return json({ loja: { slug: loja, nome: l.nome, whatsapp: l.whatsapp, latitude: l.lat, longitude: l.lng, ativo: 1 },
                          horario: [], visual: null, catalogo: "", vagas: VAGAS[loja] || { whatsapp: "", vagas: [] } });
        }
        return json({ ok: true });
    });
    await pagina.goto(BASE + caminho, { waitUntil: "domcontentloaded" });
    return { pagina, contexto };
}

console.log("\n1. home: os banners são da unidade que atende");
{
    const { pagina, contexto } = await abrir("/");
    await pagina.evaluate(() => localStorage.clear());
    await pagina.reload({ waitUntil: "domcontentloaded" });
    await pagina.waitForSelector("#promos .promo-item img", { timeout: 15000 }).catch(() => {});
    const alts = () => pagina.$$eval("#promos .promo-item img", (i) => i.map((x) => x.alt));
    conferir("sem CEP: banners da principal", (await alts()).join() === "Banner mais-barato,Segundo mais-barato", (await alts()).join());
    conferir("pedido de banners carimbado com a principal", pedidos.some((p) => p === "/banners?loja=mais-barato"));

    await pagina.waitForFunction(() => typeof produtos !== "undefined" && produtos.length > 0, null, { timeout: 20000 }).catch(() => {});
    pedidos.length = 0;
    await pagina.evaluate(() => LojaAtual.trocarUnidade("prudente-01"));
    await pagina.waitForFunction(() => [...document.querySelectorAll("#promos .promo-item img")].some((i) => /prudente/.test(i.alt)),
        null, { timeout: 8000 }).catch(() => {});
    conferir("trocou a unidade: banners da Prudente", (await alts()).join() === "Banner prudente-01,Segundo prudente-01", (await alts()).join());
    conferir("uma moldura e uma fileira de pontinhos só (sem duplicar)",
        await pagina.$$eval(".promos-moldura", (m) => m.length) === 1 && await pagina.$$eval(".promos-pontos", (m) => m.length) === 1);
    await pagina.waitForTimeout(500);
    conferir("promoções pedidas à Prudente", pedidos.includes("/promocoes?loja=prudente-01"), pedidos.join(" "));
    await pagina.waitForFunction(() => !document.getElementById("chamadaEncarte")?.hidden, null, { timeout: 5000 }).catch(() => {});
    conferir("chamada do encarte da Prudente aparece", await pagina.evaluate(() => !document.getElementById("chamadaEncarte")?.hidden));

    await pagina.evaluate(() => LojaAtual.trocarUnidade("mb-jdsilvina"));
    await pagina.waitForFunction(() => [...document.querySelectorAll("#promos .promo-item img")].some((i) => /silvina/.test(i.alt)),
        null, { timeout: 8000 }).catch(() => {});
    conferir("e a Silvina mostra os dela", (await alts()).join() === "Banner mb-jdsilvina,Segundo mb-jdsilvina", (await alts()).join());
    await pagina.waitForTimeout(800);
    conferir("Silvina sem encarte: a chamada some", await pagina.evaluate(() => document.getElementById("chamadaEncarte")?.hidden !== false));
    await contexto.close();
}

console.log("\n2. promoção de uma loja não vai para a outra");
{
    const { pagina, contexto } = await abrir("/");
    await pagina.waitForFunction(() => typeof produtos !== "undefined" && produtos.length > 0, null, { timeout: 20000 }).catch(() => {});
    const r = await pagina.evaluate(() => {
        const p = produtos.find((x) => x.preco > 5 && !x.emOferta);
        if (!p) return null;
        const antes = p.preco;
        p._semPainel = { preco: p.preco, emOferta: p.emOferta, desconto: p.desconto, descontoSuspeito: p.descontoSuspeito };
        p.preco = 1; p.emOferta = true; p.promocaoDoPainel = true;
        desfazerPromocoesDoPainel();
        return { antes, depois: p.preco, emOferta: p.emOferta, marcada: !!p.promocaoDoPainel };
    });
    conferir("desfazer volta ao preço de antes", r && r.depois === r.antes && !r.emOferta && !r.marcada, JSON.stringify(r));
    await contexto.close();
}

console.log("\n3. trabalhe conosco: loja a loja");
{
    const { pagina, contexto } = await abrir("/trabalhe-conosco");
    await pagina.evaluate(() => localStorage.setItem("unidade-rede", "prudente-01"));
    await pagina.reload({ waitUntil: "domcontentloaded" });
    await pagina.waitForFunction(() => document.querySelectorAll("#vagasUnidade option").length >= 3, null, { timeout: 10000 }).catch(() => {});
    const unidades = await pagina.$$eval("#vagasUnidade option", (o) => o.map((x) => x.value).filter(Boolean));
    conferir("as três unidades na lista", unidades.join() === "mais-barato,prudente-01,mb-jdsilvina", unidades.join());
    conferir("já vem marcada a unidade que atende", await pagina.$eval("#vagasUnidade", (s) => s.value) === "prudente-01");
    const vagas = await pagina.$$eval("#vagasVaga option", (o) => o.map((x) => x.value).filter(Boolean));
    conferir("vagas são as da Prudente", vagas.join() === "Entregador(a),Caixa", vagas.join());

    await pagina.selectOption("#vagasUnidade", "mb-jdsilvina");
    const padrao = await pagina.$$eval("#vagasVaga option", (o) => o.map((x) => x.value).filter(Boolean));
    conferir("Silvina sem vagas cadastradas: lista padrão", padrao.length >= 5 && padrao.includes("Farmacêutico(a)"), padrao.join());

    const destino = async () => {
        await pagina.evaluate(() => { window.__aberto = ""; window.open = (u) => { window.__aberto = u; }; });
        await pagina.fill('input[name="nome"]', "Candidata Teste");
        await pagina.fill('input[name="telefone"]', "11912345678");
        await pagina.selectOption("#vagasVaga", { index: 1 });
        await pagina.click(".btn-vagas");
        return pagina.evaluate(() => window.__aberto);
    };
    const paraSilvina = await destino();
    conferir("Silvina sem WhatsApp de vagas: vai para o atendimento dela", paraSilvina.startsWith("https://wa.me/5511900000002?"), paraSilvina.slice(0, 40));
    conferir("e a mensagem diz a unidade", decodeURIComponent(paraSilvina).includes("Unidade: Mais Barato Silvina"));

    await pagina.selectOption("#vagasUnidade", "prudente-01");
    const paraPrudente = await destino();
    conferir("Prudente: vai para o WhatsApp de vagas dela", paraPrudente.startsWith("https://wa.me/5511977776666?"), paraPrudente.slice(0, 40));
    await contexto.close();
}

await navegador.close();
console.log(falhas === 0 ? "\nTudo certo.\n" : `\n${falhas} falha(s).\n`);
process.exit(falhas === 0 ? 0 : 1);
