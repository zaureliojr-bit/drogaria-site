/* O assistente "Ajuda para achar": urgência, limite de uso e privacidade.

   Três defeitos achados antes de ele entrar no ar:
   1. com a IA fora, "tomei 20 comprimidos" e "quero morrer" recebiam só
      "fale com o farmacêutico", sem telefone de emergência nenhum;
   2. cada pergunta era uma chamada paga, sem limite;
   3. a política de privacidade não dizia que o texto vai para fora.

   Não usa internet, chave nem navegador: a IA e o banco são de mentira.

   Uso: node teste-assistente.mjs
*/

import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else {
        console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`);
        falhas++;
    }
}

const fonte = readFileSync("functions/api/assistente.js", "utf8");
const { onRequestGet, onRequestPost } = await import(
    "data:text/javascript;base64," + Buffer.from(fonte).toString("base64"));

/* O mínimo do D1 por cima do sqlite do Node. */
function banco() {
    const db = new DatabaseSync(":memory:");
    const comando = (sql, valores = []) => ({
        bind: (...v) => comando(sql, v),
        first: async () => db.prepare(sql).get(...valores) ?? null,
        run: async () => db.prepare(sql).run(...valores)
    });
    return {
        prepare: (sql) => comando(sql),
        batch: async (lista) => { for (const c of lista) await c.run(); },
        linhas: () => db.prepare("SELECT * FROM assistente_uso").all()
    };
}

let chamadas = 0;
let ia = () => { throw new Error("fora do ar"); };
globalThis.fetch = async (...a) => { chamadas++; return ia(...a); };
console.error = () => {};
const resposta = (input, extra = {}) => () => Response.json({
    stop_reason: "tool_use", content: [{ type: "tool_use", input }], ...extra });

const ambiente = (extra = {}) => ({ ANTHROPIC_API_KEY: "de-mentira", IA_DB: banco(), ...extra });
const pedir = async (pergunta, env, ip = "203.0.113.7", origem = "https://loja.test") =>
    onRequestPost({ env, request: new Request("https://loja.test/api/assistente", {
        method: "POST",
        headers: { Origin: origem, "CF-Connecting-IP": ip },
        body: JSON.stringify({ pergunta })
    }) });
const tipo = async (pergunta, env, ip) => (await (await pedir(pergunta, env, ip)).json()).tipo;

console.log("\n1. urgência, com a IA fora do ar");
for (const frase of [
    "não consigo respirar", "não tô conseguindo respirar", "falta de ar", "dor forte no peito",
    "tomei 20 comprimidos de uma vez", "meu filho tomou 10 comprimidos", "tomei a cartela inteira",
    "overdose", "bebê engasgado", "minha filha engoliu uma pilha", "bebeu água sanitária",
    "acho que é derrame", "AVC", "infarto", "está sangrando muito", "não acorda", "desmaiou",
    "reação alérgica garganta fechando", "picada de escorpião",
    "quero morrer", "não quero mais viver", "quero me matar", "acabar com a minha vida", "suicídio"
]) conferir(frase, await tipo(frase, ambiente()) === "urgencia");

console.log("\n2. o que é compra comum não vira urgência");
for (const frase of [
    "shampoo", "água sanitária", "vitamina c 30 comprimidos", "remédio para matar piolho",
    "dipirona 20 comprimidos", "protetor solar infantil", "tomada", "fralda tamanho g", "peito de pé creme"
]) conferir(frase, await tipo(frase, ambiente()) !== "urgencia");

console.log("\n3. limite de uso");
ia = resposta({ tipo: "busca", termos: "dipirona" });
{
    const env = ambiente();
    chamadas = 0;
    const tipos = [];
    for (let i = 0; i < 200; i++) tipos.push(await tipo("dipirona", env));
    conferir("200 perguntas do mesmo endereço não viram 200 chamadas", chamadas <= 20, `${chamadas} chamadas`);
    conferir("as primeiras funcionam", tipos[0] === "busca");
    conferir("passou do limite, manda para o farmacêutico", tipos[199] === "farmaceutico", tipos[199]);
    conferir("passou do limite, a urgência continua respondendo", await tipo("infarto", env) === "urgencia");
    conferir("outro cliente não é afetado", await tipo("dipirona", env, "198.51.100.4") === "busca");
    conferir("o endereço de internet não fica guardado",
        env.IA_DB.linhas().length > 0 && !JSON.stringify(env.IA_DB.linhas()).includes("203.0.113.7"));
}
{
    const env = ambiente({ IA_LIMITE_DIA: "30" });
    chamadas = 0;
    for (let i = 0; i < 100; i++) await tipo("dipirona", env, `198.51.100.${i}`);
    conferir("o teto do dia vale para todos somados", chamadas === 30, `${chamadas} chamadas`);
}
{
    const env = ambiente();
    chamadas = 0;
    for (let i = 0; i < 60; i++) await tipo("dipirona", env, `2001:db8:1:2::${i.toString(16)}`);
    conferir("trocar o fim do IPv6 não fura o limite", chamadas <= 20, `${chamadas} chamadas`);
}
{
    chamadas = 0;
    const quebrado = { prepare() { throw new Error("banco fora"); } };
    conferir("banco fora: farmacêutico", await tipo("dipirona", ambiente({ IA_DB: quebrado })) === "farmaceutico");
    conferir("sem banco: farmacêutico", await tipo("dipirona", ambiente({ IA_DB: undefined })) === "farmaceutico");
    conferir("nos dois casos, nenhuma chamada paga", chamadas === 0, `${chamadas} chamadas`);
}

console.log("\n4. liga e desliga");
const ativo = async (env) => (await (await onRequestGet({ env })).json()).ativo;
conferir("chave e banco: ligado", await ativo(ambiente()) === true);
conferir("só a chave: desligado", await ativo(ambiente({ IA_DB: undefined })) === false);
conferir("só o banco: desligado", await ativo(ambiente({ ANTHROPIC_API_KEY: undefined })) === false);

console.log("\n5. respostas da IA");
ia = resposta({ tipo: "urgencia" });
conferir("urgência vista pela IA", await tipo("ele está estranho", ambiente()) === "urgencia");
ia = resposta({ tipo: "busca", termos: "  " });
conferir("busca sem palavras: farmacêutico", await tipo("quero aquilo", ambiente()) === "farmaceutico");
ia = () => Response.json({ stop_reason: "refusal", content: [] });
conferir("IA recusou: farmacêutico", await tipo("dipirona", ambiente()) === "farmaceutico");
ia = () => new Response("", { status: 500 });
conferir("IA com erro: farmacêutico", await tipo("dipirona", ambiente()) === "farmaceutico");
conferir("outro site não usa o nosso",
    (await pedir("dipirona", ambiente(), undefined, "https://outro.test")).status === 403);

console.log("\n6. tela e política");
{
    const tela = readFileSync("public/assistente.js", "utf8");
    const caixa = tela.slice(tela.indexOf("<dialog"), tela.indexOf("</dialog>"));
    for (const numero of ["192", "0800 722 6001", "188"])
        conferir(`a caixa mostra sempre o ${numero}`, caixa.includes(numero));
    conferir("a caixa leva para a política", caixa.includes("/politicas#privacidade"));
    conferir("a vitrine carrega o assistente",
        readFileSync("public/index.html", "utf8").includes('<script src="/assistente.js" defer></script>'));
    const politica = readFileSync("public/politicas.html", "utf8");
    conferir("a política cita a Anthropic", politica.includes("Anthropic"));
    conferir("a política cita o assistente", politica.includes("Ajuda para achar"));
    conferir("o aplicativo não guarda a resposta da API",
        /NUNCA_GUARDAR = \[[^\]]*"\/api\/"/.test(readFileSync("public/sw.js", "utf8")));
}

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
