/* =====================================================================
   O NOME DO PRODUTO COMO O CLIENTE LÊ
   =====================================================================

   O nome vem do cadastro do Farmax, que é escrito para caber na
   etiqueta do caixa: "Esm Impala Primor", "Desod Nivea 200ml Aero",
   "Kolene 500ml Crm De Pentear", "Máscara Capilar Salon Line 0300g". E
   uma parte do catálogo chega com letra quebrada na conversão de
   caracteres: "Nutri��O", "�Leo De Am�Ndoa" — 383 produtos, quase
   todos de perfumaria.

   Aqui o nome é arrumado só para MOSTRAR. Três cuidados:

   - O cadastro não muda. O nome original continua no produto
     (nomeOriginal) e é dele que sai o endereço da página do produto:
     mudar o nome não pode mudar a URL que o Google já conhece.
   - A busca indexa os dois, o original e o arrumado: quem digita
     "desod" acha, quem digita "desodorante" também.
   - Sigla que pode ser duas coisas só é expandida com o sinal certo do
     lado. "Cr" é creme em "Cr Pent", mas é liberação controlada em
     "Torval Cr 300mg"; "Masc" é máscara em "Masc Trat", e perfume
     masculino em "Asadiyy Masc 15ml". Na dúvida fica como está:
     feio é melhor que errado.
   ===================================================================== */
(function (raiz) {
    "use strict";

    const QUEBRADO = "�";

    function semAcento(texto) {
        return String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    }

    /* ---------- 1. letra quebrada ----------

       Cada "�" é UMA letra acentuada que se perdeu ("Nutri��O" =
       nutri + ç + ã + o). A palavra certa é procurada num vocabulário:
       as palavras acentuadas do próprio catálogo (o mesmo produto quase
       sempre aparece escrito direito em outro lugar) e a lista abaixo,
       das que mais aparecem quebradas. Mais de uma candidata, vence a
       mais usada no catálogo. */
    const VOCABULARIO_BASE = (
        "óleo óleos loção loções nutrição hidratação amêndoa amêndoas lenço lenços força colágeno " +
        "reconstrução avelã álcool reparação água maçã bebê proteção limão hialurônico carvão algodão " +
        "máscara máscaras café ação reforçada reforçado tônico depilatória depilatórias depilatório pós " +
        "desembaraçante açúcar ácido fixação sérum romã árabe maracujá açaí acessórios heróis justiça " +
        "química balança restauração cauterização cálcio prebióticos fascinação rícino ultrassônico " +
        "guaraná presença grão postiça postiças cabeça alívio anticáries máxima sachê refeição térmico " +
        "pinça aminoácido adoçante depilação definição mão mãos colônia aplicação benzalcônio inalação " +
        "coloração aço mãozinha pó pé pés memória mágica mágico solução suspensão sabão pêssego " +
        "cítrico cítricos hortelã própolis camomila erva-doce vitamínico pomadas higiênico higiênica " +
        "pediátrico pediátrica íntimo íntima líquido líquida espuma condição relaxamento revitalização " +
        "nutritivo crescimento hidratante família proteínas proteína queratina antiqueda calêndula " +
        "prestígio hidróxido cerâmica clássica clássico extraordinário cilíndrica cônico cônica bebês " +
        "paçoquita móvel fragrância língua ypê"
    ).split(" ");

    let vocabulario = null;

    function prepararVocabulario(nomes) {
        const contagem = new Map();
        const somar = (palavra, peso) => {
            const chave = palavra.toLowerCase();
            if (chave.includes(QUEBRADO) || !/[^\x00-\x7f]/.test(chave)) return;
            contagem.set(chave, (contagem.get(chave) || 0) + peso);
        };
        VOCABULARIO_BASE.forEach((p) => somar(p, 1));
        (nomes || []).forEach((nome) => {
            for (const palavra of String(nome || "").match(/[\p{L}-]+/gu) || []) somar(palavra, 1);
        });
        vocabulario = contagem;
    }

    function escaparRegex(texto) {
        return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    function capitalizar(palavra) {
        return palavra ? palavra[0].toUpperCase() + palavra.slice(1) : palavra;
    }

    const FINAIS = [[/��o$/i, "ção"], [/��es$/i, "ções"], [/�o$/i, "ão"], [/�es$/i, "ões"]];

    function consertarPalavra(palavra) {
        if (!vocabulario) prepararVocabulario([]);
        const molde = new RegExp("^" + palavra.split(QUEBRADO).map(escaparRegex).join("[^\\x00-\\x7f]") + "$", "i");
        let melhor = null, vezes = 0;
        for (const [candidata, n] of vocabulario) {
            if (candidata.length === palavra.length && molde.test(candidata) && n > vezes) {
                melhor = candidata; vezes = n;
            }
        }
        if (!melhor) {
            for (const [fim, troca] of FINAIS) {
                if (fim.test(palavra)) { melhor = palavra.toLowerCase().replace(fim, troca); break; }
            }
        }
        if (!melhor || melhor.includes(QUEBRADO)) return palavra;
        return capitalizar(melhor);
    }

    function consertarCaracteres(texto) {
        if (!texto.includes(QUEBRADO)) return texto;
        return texto.replace(/[\p{L}�]*�[\p{L}�]*/gu, consertarPalavra);
    }

    /* ---------- 2. siglas do caixa ----------

       Só as que querem dizer uma coisa só. A comparação é sem acento e
       em minúscula, palavra inteira. */
    const SIGLAS = {
        esm: "Esmalte", desod: "Desodorante", sh: "Shampoo", cond: "Condicionador",
        crm: "Creme", crem: "Creme", tint: "Tintura", sab: "Sabonete",
        hidrat: "Hidratante", preserv: "Preservativo", pom: "Pomada", xpe: "Xarope",
        gts: "Gotas", susp: "Suspensão", liq: "Líquido", trat: "Tratamento",
        corp: "Corporal", prot: "Protetor",
        und: "Unidades", unid: "Unidades", unids: "Unidades", unds: "Unidades"
    };

    /* As que dependem da palavra seguinte: [sigla, próxima palavra
       (sem acento), como fica]. */
    const SIGLAS_COM_VIZINHA = [
        ["cr", /^(trat|tratamento)$/, "Creme de"],
        ["masc", /^(trat|tratamento)$/, "Máscara de"],
        ["cr", /^(pent|pentear|de|hid|hidratante)$/, "Creme"],
        ["cr", /^(d|dent|dental)$/, "Creme"],
        ["masc", /^(trat|tratamento|cap|capilar|facial|de|ped|cilios|hidrat|nutri)/, "Máscara"],
        ["esc", /^(dent|dental|cab|cabelo|cap|capilar)$/, "Escova"],
        ["amp", /^(trat|tratamento|cap|capilar)$/, "Ampola"],
        ["pent", null, "Pentear", /^(creme|cr|crm|crem)$/],
        ["dent", null, "Dental", /^(creme|cr|crm|crem|escova|esc|fio)$/],
        ["d", null, "Dental", /^(creme|cr|crm|crem)$/],
        ["hid", null, "Hidratante", /^(locao|loção|creme|oleo|óleo)$/]
    ];

    /* ---------- 3. acentos que o caixa não escreve ---------- */
    const ACENTOS = {
        colonia: "Colônia", colonias: "Colônias", fragrancia: "Fragrância", oleo: "Óleo", oleos: "Óleos", locao: "Loção", solucao: "Solução", suspensao: "Suspensão",
        agua: "Água", acido: "Ácido", acucar: "Açúcar", limao: "Limão", hidratacao: "Hidratação",
        protecao: "Proteção", colageno: "Colágeno", mascara: "Máscara", capsulas: "Cápsulas",
        capsula: "Cápsula", pediatrico: "Pediátrico", pediatrica: "Pediátrica",
        depilatorio: "Depilatório", depilatoria: "Depilatória", algodao: "Algodão", sabao: "Sabão",
        termometro: "Termômetro", alcool: "Álcool", nutricao: "Nutrição", reconstrucao: "Reconstrução",
        coloracao: "Coloração", definicao: "Definição", fixacao: "Fixação", po: "Pó",
        cafe: "Café", facil: "Fácil", liquido: "Líquido", liquida: "Líquida", sache: "Sachê",
        amendoa: "Amêndoa", amendoas: "Amêndoas", avela: "Avelã", calcio: "Cálcio",
        eletronico: "Eletrônico", maos: "Mãos", pes: "Pés", intima: "Íntima", intimo: "Íntimo",
        higienico: "Higiênico", higienica: "Higiênica", oleosa: "Oleosa", serum: "Sérum",
        protetor: "Protetor", tonico: "Tônico", unico: "Único", proteina: "Proteína",
        queratina: "Queratina", cha: "Chá", acai: "Açaí", maracuja: "Maracujá", roma: "Romã"
    };

    const LIGACAO = new Set(["de", "da", "do", "das", "dos", "e", "em", "com", "para", "sem", "ao", "no", "na"]);

    function arrumarPalavras(texto) {
        /* "+" separa como espaço: "Sh 800ml+Cond 450ml" é um kit. */
        const pedacos = texto.split(/(\s+|\+)/);
        const palavras = pedacos.filter((_, i) => i % 2 === 0);
        const chave = (p) => semAcento(p).replace(/[^a-z0-9]/g, "");

        const saida = palavras.map((palavra, i) => {
            const k = chave(palavra);
            if (!k || /[^\p{L}.]/u.test(palavra.replace(/\.$/, ""))) return palavra;
            const proxima = chave(palavras[i + 1] || "");
            const anterior = chave(palavras[i - 1] || "");

            for (const [sigla, depois, vira, antes] of SIGLAS_COM_VIZINHA) {
                if (k !== sigla) continue;
                if (depois && depois.test(proxima)) return vira;
                if (antes && antes.test(anterior)) return vira;
            }
            if (SIGLAS[k] && palavra.replace(/\.$/, "").length <= 7) return SIGLAS[k];
            /* Só palavra escrita sem acento: "Pará" não é "para". */
            const crua = palavra.toLowerCase() === k;
            if (ACENTOS[k] && crua) return ACENTOS[k];
            /* Palavra de ligação no meio do nome fica minúscula:
               "Sabonete de Coco", não "Sabonete De Coco". */
            if (i > 0 && LIGACAO.has(k) && crua) return k;
            return palavra;
        });

        return pedacos.map((p, i) => (i % 2 === 0 ? saida[i / 2] : p)).join("");
    }

    /* ---------- 4. números e quantidades ---------- */
    function arrumarNumeros(texto) {
        return texto
            /* "0300g", "050ml": o zero da frente é do campo de tamanho
               fixo do cadastro. "0,5mg" e "0.9%" ficam. */
            .replace(/(^|[^\d.,])0+(?=[1-9]\d*(?:[.,]\d+)?\s?(?:ml|g|gr|kg|l|mg|un)\b)/gi, "$1")
            /* "C/30", "Com/10", "Com/ 60" → "com 30" */
            .replace(/(^|\s)(?:c|com)\s*\/\s*0*(?=\d)/gi, "$1com ")
            /* "Com/ Avelã" → "com Avelã" */
            .replace(/(^|\s)com\s*\/\s*(?=\p{L})/giu, "$1com ")
            /* "Touca P/ Banho" → "Touca para Banho" */
            .replace(/(^|\s)p\s*\/\s*(?=\p{L})/giu, "$1para ")
            .replace(/\s{2,}/g, " ")
            .replace(/\s*\$+\s*$/, "")
            .trim();
    }

    function normalizar(nome) {
        const original = String(nome || "").trim();
        if (!original) return original;
        let texto = consertarCaracteres(original);
        texto = arrumarNumeros(texto);
        texto = arrumarPalavras(texto);
        return texto;
    }

    raiz.Nomes = { normalizar, prepararVocabulario, consertarCaracteres };

})(typeof globalThis !== "undefined" ? globalThis : window);
