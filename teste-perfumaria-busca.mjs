/* Perfumaria em primeiro, nomes normalizados e busca de perfumaria.

   Roda só no Node, sem navegador nem servidor: carrega os mesmos
   scripts que a vitrine usa (nomes.js, roteamento.js, familias.js,
   busca.js) e confere o comportamento contra o catálogo real.

   Uso:
     node teste-perfumaria-busca.mjs [caminho/do/produtos.json]
*/
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";

const ctx = vm.createContext({ console });
for (const f of ["nomes.js", "roteamento.js", "familias.js", "busca.js"])
  vm.runInContext(readFileSync(new URL("./public/" + f, import.meta.url), "utf8")
    + (f === "familias.js" ? "\nglobalThis.FAMILIAS = FAMILIAS; globalThis.familiaDe = familiaDe;" : ""), ctx);
const { Nomes, Roteamento, Busca, FAMILIAS, familiaDe } = ctx;

let falhas = 0, ok = 0;
const conferir = (cond, msg) => { if (cond) ok++; else { falhas++; console.log("FALHOU:", msg); } };

/* 1. Nomes */
const casos = [
  ["Esm Impala Primor", "Esmalte Impala Primor"],
  ["Sh Seda Ceramidas 325ml", null, n => /^Shampoo /.test(n)],
  ["Kit Eico Sh 800ml+Cond 450ml", null, n => n.includes("Shampoo") && n.includes("Condicionador")],
  ["Desod Aerosol Rexona 150ml", null, n => /^Desodorante /.test(n)],
  ["Torval Cr 300mg C/30", null, n => n.includes("Cr 300mg") && n.includes("com 30")],
  ["Castanha Do Pará", "Castanha do Pará"],
];
for (const [cru, esperado, teste] of casos) {
  const n = Nomes.normalizar(cru);
  conferir(esperado ? n === esperado : teste(n), `normalizar("${cru}") = "${n}"`);
}

/* 2. Roteamento: perfumaria da gaveta vai para a categoria certa */
conferir(Roteamento.categoriaDaVitrine("PERFUMARIA", "Desod Roll On Nivea 50ml") === "DESODORANTE", "desodorante roteado");
conferir(Roteamento.categoriaDaVitrine("PERFUMARIA", "Esm Risque Vermelho") === "ESMALTES", "esmalte roteado");
conferir(Roteamento.categoriaDaVitrine("GENERICO", "DIPIRONA 500MG") === "GENERICO", "remédio não é tocado");

/* 3. Famílias: perfumaria primeiro e a gaveta PERFUMARIA não cai em Outros */
conferir(FAMILIAS[0].id === "perfumaria", "perfumaria é a primeira família");
conferir(FAMILIAS.slice(0, 4).map(f => f.id).join() === "perfumaria,beleza,cabelo,pele", "beleza logo depois");
conferir(familiaDe("PERFUMARIA").id === "perfumaria", "gaveta PERFUMARIA -> perfumaria");

/* 4. Busca */
const prod = (codigo, nome, marca = "") => ({ codigo, nome, nomeOriginal: nome, marca, familia: "perfumaria", temEstoque: true });
const base = [
  prod(1, "Colônia Johnson's Baby 200ml", "JOHNSON'S"),
  prod(2, "Batom Ruby Rose Matte", "RUBY ROSE"),
  prod(3, "Escova Dental Oral-B Indicator", "ORAL-B"),
  prod(4, "Shampoo L'Oréal Elseve 400ml", "L'OREAL"),
  prod(5, "Esmalte Risqué Vermelho", "RISQUE"),
  prod(6, "Dipirona 500mg com 10 Comprimidos", "EMS"),
  prod(7, "Desodorante Antitranspirante Rexona Aerosol", "REXONA"),
];
base.push(prod(8, "Desodorante Rexona 50ml Rollon sem Perfume", "UNILEVER"),
  prod(10, "Hidratante Hidramais 200ml Perfume de Bebê", "HIDRAMAIS"));
base[0].categoria = "PERFUME";
const achou = (termo, codigo) => Busca.buscar(base, termo).lista.some(p => p.codigo === codigo);
conferir(achou("oralb", 3), "oralb acha Oral-B");
conferir(achou("loreal", 4), "loreal acha L'Oréal");
conferir(achou("batons", 2), "batons acha batom");
conferir(achou("esmaltes", 5), "esmaltes acha esmalte");
conferir(achou("perfume", 1), "perfume acha colônia");
conferir(achou("xampu", 4), "xampu acha shampoo");
conferir(achou("antitranspirante", 7) && achou("desodorantes", 7), "desodorante e antitranspirante");
conferir(Busca.buscar(base, "dipirona").lista.map(p => p.codigo).join() === "6", "dipirona continua só dipirona");

{
  const ordem = Busca.buscar(base, "perfumes").lista.map(p => p.codigo);
  conferir(ordem[0] === 1, "perfume de verdade vem primeiro: " + ordem.join());
  conferir(ordem.indexOf(8) > ordem.indexOf(10), "sem perfume vem por último: " + ordem.join());
}

/* Nome original também é achado (quem digita como está na nota) */
const abreviado = [{ codigo: 9, nome: Nomes.normalizar("Esm Impala Primor"), nomeOriginal: "Esm Impala Primor", temEstoque: true }];
conferir(Busca.buscar(abreviado, "esm impala").lista.length === 1, "abreviação antiga ainda acha");

/* 5. Catálogo real, se disponível */
const cam = process.argv[2] || "/home/user/zaureliojr-bit/produtos/produtos.json";
if (existsSync(cam)) {
  const cat = JSON.parse(readFileSync(cam, "utf8"));
  const lista = Array.isArray(cat) ? cat : cat.produtos || [];
  Nomes.prepararVocabulario(lista.map(p => p.nome || p.descricao));
  const nomes = lista.map(p => Nomes.normalizar(p.nome || p.descricao || ""));
  const comLosango = nomes.filter(n => n.includes("�")).length;
  const antes = lista.filter(p => (p.nome || p.descricao || "").includes("�")).length;
  console.log(`catálogo: ${lista.length} produtos, "�" ${antes} -> ${comLosango}`);
  conferir(comLosango < antes / 4, "consertou a maioria dos caracteres quebrados");
  const outros = lista.filter(p => familiaDe(Roteamento.categoriaDaVitrine(p.categoria, p.descricao || p.nome)).id === "outros").length;
  console.log(`catálogo: ${outros} produtos em Outros`);
  conferir(outros < 200, "quase nada sobra em Outros");
}

console.log(`${ok}/${ok + falhas} ok`);
process.exit(falhas ? 1 : 0);
