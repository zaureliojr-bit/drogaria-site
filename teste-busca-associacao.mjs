/* Busca por ASSOCIAÇÃO — remédio com mais de um princípio ativo.

   O catálogo escreve a mesma associação de vários jeitos ("Losartana +
   Hidroclorotiazida", "Benicar Hct", "Amox+Clav", "Beta+Genta") e o
   cliente digita do jeito dele ("losartana hctz", "b12"). Antes:

     - "losartana + hctz" dava ZERO;
     - "b12" virava a letra "b" e o número 12 — nada achado;
     - "paracetamol cafeina" mostrava primeiro os relaxantes com 4
       remédios dentro, e o Tylenol DC (exatamente paracetamol +
       cafeína) ficava lá embaixo.

   Produtos reais do catálogo, com a "substancia" como a CMED manda
   (princípios separados por ";").

   Uso: node teste-busca-associacao.mjs
*/

await import("./public/busca.js");
const { buscar } = globalThis.Busca;

let falhas = 0;
function conferir(descricao, condicao, detalhe = "") {
    if (condicao) console.log(`  ok   ${descricao}`);
    else {
        console.log(`  FALHA ${descricao}${detalhe ? "  → " + detalhe : ""}`);
        falhas++;
    }
}

const p = (nome, substancia = "", extra = {}) => ({ nome, substancia, temEstoque: true, ...extra });

const CATALOGO = [
    p("Losartana + Hidroclorotiazida 50/12,5mg C/30 Comprimidos Eur", "LOSARTANA POTÁSSICA;HIDROCLOROTIAZIDA"),
    p("Hyzaar 50mg/12,5mg C/30 Comprimidos", "LOSARTANA POTÁSSICA;HIDROCLOROTIAZIDA"),
    p("Losartana Potassica 50mg C/30 Comprimidos", "LOSARTANA POTÁSSICA"),
    p("Benicar Hct 20/12,5mg C/30 Comprimidos Revestidos"),
    p("Tylenol Dc 500mg + 65mg Caixa 10 Comprimidos Revestidos", "PARACETAMOL;CAFEÍNA"),
    p("Mioflex A C/12 Comprimidos", "CARISOPRODOL;CAFEÍNA ANIDRA;PARACETAMOL;DICLOFENACO SÓDICO"),
    p("Doril Enxaqueca C/18 Comprimidos Rev", "CAFEÍNA ANIDRA;ÁCIDO ACETILSALICÍLICO;PARACETAMOL"),
    p("Paracetamol 750mg C/20 Comprimidos", "PARACETAMOL"),
    p("Amoxicilina 500mg Com/21 Cápsulas", "AMOXICILINA TRIHIDRATADA"),
    p("Clavulin 500mg C/21 Comprimidos", "CLAVULANATO DE POTÁSSIO;AMOXICILINA TRI-HIDRATADA"),
    p("Amox+Clav 875+125mg Com/14 Comprimidos"), // sem substância: só o nome abreviado
    p("Beta+Genta 0.64+1mg Crm 30g"),
    p("Beta Caroteno Pele 30 Cápsulas"),
    p("Vitamina B12 Gotas Kids 20ml"),
    p("Citoneurin 5.000mcg Caixa 30 Comprimidos", "NITRATO DE TIAMINA;CIANOCOBALAMINA;CLORIDRATO DE PIRIDOXINA"),
    p("Def B 1000mcg C/30 Subl", "MECOBALAMINA"),
    p("Dorflex C/24 Comprimidos", "CITRATO DE ORFENADRINA;CAFEÍNA ANIDRA;DIPIRONA MONOIDRATADA"),
    p("Dorflex Uno 1g C/10 Comprimidos", "DIPIRONA MONOIDRATADA")
];

const nomes = (termo) => buscar(CATALOGO, termo).lista.map((x) => x.nome);
const tem = (lista, pedaco) => lista.some((n) => n.includes(pedaco));
const posicao = (lista, pedaco) => lista.findIndex((n) => n.includes(pedaco));

console.log("\n1. abreviação digitada pelo cliente");
{
    const r = nomes("losartana + hctz");
    conferir("\"losartana + hctz\" acha a associação genérica", tem(r, "Losartana + Hidroclorotiazida"), JSON.stringify(r));
    conferir("e o Hyzaar, pela substância", tem(r, "Hyzaar"), JSON.stringify(r));
    conferir("mas não a losartana sozinha", !tem(r, "Losartana Potassica 50mg"), JSON.stringify(r));
    const hct = nomes("hidroclorotiazida");
    conferir("\"hidroclorotiazida\" acha o Benicar Hct (abreviado no nome)", tem(hct, "Benicar Hct"), JSON.stringify(hct));
}

console.log("\n2. abreviação no NOME do produto, colada no \"+\"");
{
    const r = nomes("amoxicilina clavulanato");
    conferir("\"Amox+Clav\" (sem substância) aparece", tem(r, "Amox+Clav"), JSON.stringify(r));
    const g = nomes("betametasona gentamicina");
    conferir("\"Beta+Genta\" aparece em betametasona gentamicina", tem(g, "Beta+Genta"), JSON.stringify(g));
    const b = nomes("betametasona");
    conferir("\"Beta Caroteno\" (sem +) NÃO vira betametasona", !tem(b, "Beta Caroteno"), JSON.stringify(b));
}

console.log("\n3. vitaminas do complexo B");
{
    const r = nomes("b12");
    conferir("\"b12\" acha a Vitamina B12", tem(r, "Vitamina B12"), JSON.stringify(r));
    conferir("e a cianocobalamina do Citoneurin", tem(r, "Citoneurin"), JSON.stringify(r));
    conferir("e a mecobalamina", tem(r, "Def B"), JSON.stringify(r));
    const tres = nomes("b1 b6 b12");
    conferir("\"b1 b6 b12\" acha o Citoneurin", tem(tres, "Citoneurin"), JSON.stringify(tres));
    const ext = nomes("cianocobalamina");
    conferir("\"cianocobalamina\" acha a \"Vitamina B12\"", tem(ext, "Vitamina B12"), JSON.stringify(ext));
    const def = nomes("def b");
    conferir("\"Def B 1000mcg\" não vira B1", tem(def, "Def B") && !tem(nomes("b1"), "Def B"), JSON.stringify(def));
}

console.log("\n4. a associação EXATA vem antes da que tem remédio a mais");
{
    const r = nomes("paracetamol cafeina");
    conferir("Tylenol DC (paracetamol + cafeína) em primeiro", posicao(r, "Tylenol") === 0, JSON.stringify(r));
    conferir("Doril (3 princípios) antes do Mioflex A (4)", posicao(r, "Doril") < posicao(r, "Mioflex"), JSON.stringify(r));
    const a = nomes("amoxicilina");
    conferir("\"amoxicilina\" põe a pura antes do Clavulin", posicao(a, "Amoxicilina 500mg") < posicao(a, "Clavulin"), JSON.stringify(a));
}

console.log("\n5. o que não pode regredir");
{
    const r = nomes("dorflex");
    conferir("\"dorflex\" acha os dois Dorflex", r.length === 2, JSON.stringify(r));
    const d = nomes("dipirona");
    conferir("\"dipirona\" acha Dorflex Uno e Dorflex", tem(d, "Dorflex Uno") && tem(d, "Dorflex C/24"), JSON.stringify(d));
}

console.log(falhas ? `\n${falhas} falha(s).` : "\nTudo certo.");
process.exit(falhas ? 1 : 0);
