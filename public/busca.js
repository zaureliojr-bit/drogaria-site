/* Motor de busca DrogaLink: uma mesma regra para a grade e sugestões. */
(function (raiz) {
    function semAcento(texto) {
        return String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    }
    const MINIMO_DE_LETRAS = 2;
    const LIGACAO = new Set(["de","da","do","das","dos","com","para","e","a","o","em","no","na","que","ao"]);
    const indiceCache = new WeakMap();

    /* ASSOCIAÇÕES (remédio com mais de um princípio ativo).

       O catálogo escreve a mesma associação de muitos jeitos:
       "Losartana + Hidroclorotiazida", "Benicar Hct", "Amox+Clav",
       "Beta+Genta+Tolnaf+Clioq", "Vitamina B12". E o cliente digita
       "losartana hctz" ou "b12". Isto NÃO é vocabulário de balcão (esse
       continua vindo da loja, pelo painel): são abreviações de bula,
       iguais em qualquer farmácia. Por isso moram aqui.

       Vitaminas do complexo B viram uma palavra só ("b12" → "vitbdoze"):
       sem isso o "12" vira um número solto e a busca não acha nada. */
    const VITAMINAS_B = {"1":"vitbum","2":"vitbdois","3":"vitbtres","5":"vitbcinco","6":"vitbseis","7":"vitbsete","9":"vitbnove","12":"vitbdoze"};

    /* Abreviação → princípio ativo. Vale para o que o CLIENTE digita
       (sempre) e para o NOME do produto só quando a abreviação está
       ligada por "+" ("Beta+Genta"), para "Beta Caroteno" não virar
       betametasona. Só entra o que não seria achado pelo começo da
       palavra — "amox" já acha "amoxicilina" sozinho na busca. */
    const ABREVIACOES = {
        hctz: ["hidroclorotiazida"], hct: ["hidroclorotiazida"], hidro: ["hidroclorotiazida"],
        amox: ["amoxicilina"], clav: ["clavulanato"],
        beta: ["betametasona"], genta: ["gentamicina"], neo: ["neomicina"],
        tolnaf: ["tolnaftato"], clioq: ["clioquinol"], dexa: ["dexametasona"],
        etinil: ["etinilestradiol"], drosp: ["drospirenona"], ciprot: ["ciproterona"],
        desog: ["desogestrel"], levon: ["levonorgestrel"], anlo: ["anlodipino"],
        smx: ["sulfametoxazol"], tmp: ["trimetoprima"],
        aas: ["acetilsalicilico"],
        vitbum: ["tiamina"], vitbdois: ["riboflavina"], vitbtres: ["niacina","nicotinamida"],
        vitbcinco: ["pantotenico","pantotenato"], vitbseis: ["piridoxina"], vitbsete: ["biotina"],
        vitbnove: ["folico"], vitbdoze: ["cianocobalamina","mecobalamina","metilcobalamina","hidroxocobalamina"]
    };
    /* O caminho de volta: quem digita "piridoxina" também acha "Vitamina B6". */
    const POR_EXTENSO = {};
    for (const [abrev, lista] of Object.entries(ABREVIACOES))
        if (abrev.startsWith("vitb")) for (const nome of lista) (POR_EXTENSO[nome] ||= []).push(abrev);

    function tokens(texto) {
        return semAcento(texto)
            .replace(/(^|[^a-z0-9])b\s?-?(12|[1235679])(?![\d.,]?\d)/g, (_, antes, n) => antes + " " + VITAMINAS_B[n] + " ")
            .replace(/(\d)[,.](\d)/g, "$1.$2")
            .replace(/(\d)(?=[a-z])/g, "$1 ")
            .replace(/([a-z])(?=\d)/g, "$1 ")
            .match(/[a-z]+|\d+(?:\.\d+)?/g) || [];
    }
    /* Marca escrita com hífen ou apóstrofo vira também uma palavra só:
       "L'Oréal" → "loreal", "Oral-B" → "oralb", "Band-Aid" → "bandaid".
       É assim que o cliente digita no celular, sem a pontuação. */
    function colados(texto) {
        return (semAcento(texto).match(/[a-z0-9]+(?:['’`\-][a-z0-9]+)+/g) || [])
            .map(t => t.replace(/['’`\-]/g, ""));
    }
    /* Sinônimos de perfumaria que valem em qualquer farmácia (os de
       balcão continuam vindo da loja, pelo painel). Ida e volta. */
    const SINONIMOS_FIXOS = {
        perfume: ["colonia","parfum","fragrancia","splash"], colonia: ["perfume","parfum"],
        parfum: ["perfume","colonia"], xampu: ["shampoo"], shampu: ["shampoo"], xampoo: ["shampoo"],
        desodorante: ["antitranspirante","desod"], antitranspirante: ["desodorante"],
        hidratante: ["hidrat"]
    };
    function palavras(termo) {
        const todas = tokens(String(termo ?? "").slice(0, 160));
        const uteis = todas.filter(t => !LIGACAO.has(t));
        return (uteis.length ? uteis : todas).slice(0, 16);
    }
    function indexar(p) {
        if (indiceCache.has(p)) return indiceCache.get(p);
        /* O nome arrumado e o do cadastro: quem digita "desod" acha o
           "Desodorante", e quem digita "desodorante" também. */
        const textoNome = [p.nome || p.descricao || "", p.nomeOriginal && p.nomeOriginal !== p.nome ? p.nomeOriginal : ""]
            .filter(Boolean).join(" ");
        const nome = tokens(textoNome);
        /* A frase, que dá o bônus de "o nome começa com o que foi
           digitado", é só a do nome mostrado. */
        const frase = tokens(p.nome || p.descricao || "").join(" ");
        nome.push(...colados(textoNome));
        const textoMarca = [p.marca,p.laboratorio].filter(Boolean).join(" ");
        const marca = [...tokens(textoMarca), ...colados(textoMarca)];
        const outros = tokens([p.busca,p.familiaNome,p.categoria,p.subcategoria].filter(Boolean).join(" "));
        /* "Amox+Clav", "Beta+Genta+Neo": a abreviação colada no "+" vale
           o princípio ativo por extenso, com o peso de nome. */
        const expandidos = [];
        const pedacos = semAcento(textoNome).split("+");
        if (pedacos.length > 1) pedacos.forEach((pedaco, i) => {
            const t = tokens(pedaco);
            const vizinhos = [i > 0 ? t[0] : null, i < pedacos.length - 1 ? t[t.length - 1] : null];
            for (const v of vizinhos) if (v && ABREVIACOES[v] && !v.startsWith("vitb")) expandidos.push(...ABREVIACOES[v]);
        });
        for (const t of nome) if (t.startsWith("vitb") && ABREVIACOES[t]) expandidos.push(...ABREVIACOES[t]);
        if (nome.includes("hct")) expandidos.push("hidroclorotiazida"); // "Benicar Hct", "Brasart Hct"
        /* Cada princípio ativo da associação, separado (a CMED usa ";").
           Serve para dizer se o produto é EXATAMENTE a associação pedida
           ou uma com remédio a mais. */
        const componentes = String(p.substancia || "").split(/[;+]/).map(c => {
            const t = tokens(c);
            for (const x of [...t]) if (POR_EXTENSO[x]) t.push(...POR_EXTENSO[x]);
            return t;
        }).filter(t => t.length);
        const substancia = [...new Set(componentes.flat())];
        /* "Desodorante sem Perfume": a palavra que vem depois do "sem" está
           no nome, mas o produto é o contrário do que quem busca "perfume" quer. */
        const palavrasFrase = frase.split(" ");
        const negados = palavrasFrase.filter((t, i) => i > 0 && palavrasFrase[i - 1] === "sem");
        /* O tipo do produto: a categoria (já roteada) e a primeira palavra
           do nome ("Perfume ...", "Batom ..."). Quem busca "perfume" quer
           primeiro os perfumes, e só depois o hidratante "com perfume de bebê". */
        const tipo = [...tokens(p.categoria || ""), palavrasFrase[0]].filter(Boolean);
        const d = {nome:[...new Set([...nome, ...expandidos])], marca:[...new Set(marca)], substancia, outros:[...new Set(outros)], componentes, frase, negados, tipo};
        indiceCache.set(p,d);
        return d;
    }
    function casa(token, termo) {
        if (token === termo) return 2;
        // Número/dosagem nunca usa aproximação ou prefixo.
        return /^[a-z]+$/.test(termo) && termo.length >= 3 && token.startsWith(termo) ? 1 : 0;
    }
    function formas(termo, sinonimos, consulta) {
        const list = Array.isArray(sinonimos?.[termo]) ? sinonimos[termo] : [];
        const plurais = {fraldas:"fralda",cremes:"creme",shampoos:"shampoo",absorventes:"absorvente",sabonetes:"sabonete",desodorantes:"desodorante",vitaminas:"vitamina",escovas:"escova",condicionadores:"condicionador",
            esmaltes:"esmalte",perfumes:"perfume",batons:"batom",batoms:"batom",mascaras:"mascara",tinturas:"tintura",coloracoes:"coloracao",hidratantes:"hidratante",colonias:"colonia",protetores:"protetor",oleos:"oleo",maquiagens:"maquiagem",lencos:"lenco",perfumarias:"perfumaria",chupetas:"chupeta",mamadeiras:"mamadeira",locoes:"locao",tintas:"tinta"};
        const equivalentes = consulta.includes("fralda") || consulta.includes("fraldas")
            ? ({ geriatrica:["adulta","adulto","geriatricas","adultas"], geriatricas:["geriatrica","adulta","adulto","adultas"], adulta:["geriatrica","geriatricas","adulto"], adulto:["geriatrica","geriatricas","adulta"] }[termo] || [])
            : [];
        return [...new Set([termo, ...(plurais[termo]?[plurais[termo]]:[]), ...list.flatMap(v => { const t=tokens(v); return t.length===1?t:[]; }), ...equivalentes,
            ...(ABREVIACOES[termo]||[]), ...(POR_EXTENSO[termo]||[]), ...(SINONIMOS_FIXOS[termo]||[]), ...(SINONIMOS_FIXOS[plurais[termo]]||[])])];
    }
    // Uma edição ou uma troca de letras vizinhas; nunca aplicado a números.
    function erroDeUmaLetra(a,b) {
        if (a===b || a.length<5 || b.length<5 || !/^[a-z]+$/.test(a+b) || Math.abs(a.length-b.length)>1) return false;
        if (a.length===b.length) {
            const dif=[];
            for(let i=0;i<a.length;i++) if(a[i]!==b[i]) dif.push(i);
            return dif.length===1 || (dif.length===2 && dif[1]===dif[0]+1 && a[dif[0]]===b[dif[1]] && a[dif[1]]===b[dif[0]]);
        }
        const [curto,longo]=a.length<b.length?[a,b]:[b,a];
        let i=0,j=0,erros=0;
        while(i<curto.length && j<longo.length) {
            if(curto[i]===longo[j]) {i++;j++;} else {j++;if(++erros>1)return false;}
        }
        return true;
    }
    function pontuar(p, consulta, formasConsulta, aproximar) {
        const d=indexar(p);
        let total=0, corrigidos=0;
        for (let k=0;k<consulta.length;k++) {
            const termo=consulta[k], opcoes=formasConsulta[k];
            let melhor=0;
            for (const [i,forma] of opcoes.entries()) {
                for (const [lista,peso] of [[d.nome,12],[d.marca,7],[d.substancia,5],[d.outros,3]]) {
                    for(const palavra of lista) {
                        const match=casa(palavra,forma);
                        if(match) melhor=Math.max(melhor,peso+match*2-(i?2:0));
                    }
                }
            }
            if(!melhor && aproximar && corrigidos===0 &&
                [...d.nome,...d.marca].some(t=>erroDeUmaLetra(termo,t))) { melhor=1; corrigidos++; }
            if(!melhor) return null;
            total+=melhor;
        }
        for (const opcoes of formasConsulta) {
            if (d.negados.some(t => opcoes.some(f => casa(t, f)))) total -= 15;
            else if (d.tipo.some(t => opcoes.some(f => casa(t, f)))) total += 8;
        }
        total+=encaixeDaAssociacao(d,formasConsulta);
        const frase=consulta.join(" ");
        if(d.frase===frase) total+=40;
        else if(d.frase.startsWith(frase+" ")) total+=18;
        /* Palavra ainda pela metade ("dip"): o nome que COMEÇA com ela
           vem antes do que só a tem no meio ("Adesivo Dipirona"). */
        else if(/[a-z]$/.test(frase) && d.frase.startsWith(frase)) total+=12;
        else if((" "+d.frase+" ").includes(" "+frase+" ")) total+=9;
        return {total,corrigidos};
    }
    /* Quanto o produto é a associação que o cliente pediu.
       "paracetamol cafeina" acha o Tylenol DC (paracetamol + cafeína) e
       também o Mioflex A (com mais carisoprodol e diclofenaco): os dois
       casam, mas o primeiro é o que ele quer. E "amoxicilina" sozinha
       põe a amoxicilina pura antes da amoxicilina + clavulanato.
       Só pesa quando a busca é por princípio ativo: buscar "dorflex"
       não liga para quantos remédios há dentro. */
    function encaixeDaAssociacao(d, formasConsulta) {
        if (!d.componentes.length) return 0;
        let pedidos = 0;
        const usados = new Set();
        for (const opcoes of formasConsulta) {
            let achou = false;
            d.componentes.forEach((comp, i) => {
                if (comp.some(t => opcoes.some(f => casa(t, f)))) { usados.add(i); achou = true; }
            });
            if (achou) pedidos++;
        }
        if (!pedidos) return 0;
        const sobrando = d.componentes.length - usados.size;
        return sobrando === 0 ? 10 : -4 * sobrando;
    }
    let ultimaBusca = null;
    function buscar(produtos, termo, opcoes={}) {
        const chave=semAcento(termo);
        if(ultimaBusca && ultimaBusca.produtos===produtos && ultimaBusca.chave===chave && ultimaBusca.sinonimos===opcoes.sinonimos) return ultimaBusca.resultado;
        const resultado=buscarSemCache(produtos,termo,opcoes);
        ultimaBusca={produtos,chave,sinonimos:opcoes.sinonimos,resultado};
        return resultado;
    }
    function buscarSemCache(produtos, termo, opcoes={}) {
        const raw=semAcento(termo);
        const consulta=palavras(raw);
        if(!Array.isArray(produtos)) return {lista:[],aproximada:false};
        if(!consulta.length) return {lista:[...produtos],aproximada:false};
        const codigo=raw.replace(/[\s.-]/g,"");
        if(/^\d+$/.test(raw) || (/^[\d\s.-]+$/.test(raw) && codigo.length>=8 && /^\d+$/.test(codigo))) {
            const exatos=produtos.filter(p=>p && (String(p.codigo??"").trim()===codigo || String(p.ean??"").trim()===codigo));
            if(exatos.length) return {lista:exatos.sort((a,b)=>Number(a.temEstoque===false)-Number(b.temEstoque===false)),aproximada:false};
            // Códigos longos inexistentes não viram buscas aproximadas.
            if(codigo.length>=8 && !/\s/.test(raw)) return {lista:[],aproximada:false};
        }
        const formasConsulta=consulta.map(t=>formas(t,opcoes.sinonimos,consulta));
        function selecionar(aproximar) {
            const achados=[];
            for(const p of produtos) {
                if(!p || !p.nome) continue;
                const score=pontuar(p,consulta,formasConsulta,aproximar);
                if(score && (!aproximar || score.corrigidos)) achados.push({p,score:score.total});
            }
            achados.sort((a,b)=>Number(a.p.temEstoque===false)-Number(b.p.temEstoque===false) ||
                b.score-a.score || a.p.nome.length-b.p.nome.length || a.p.nome.localeCompare(b.p.nome,"pt-BR"));
            return achados.map(x=>x.p);
        }
        let lista=selecionar(false);
        if(lista.length || !consulta.some(t=>t.length>=5 && /^[a-z]+$/.test(t))) return {lista,aproximada:false};
        lista=selecionar(true);
        return {lista,aproximada:lista.length>0};
    }
    function sugestoes(produtos, termo, opcoes={}) {
        if(semAcento(termo).length<MINIMO_DE_LETRAS) return {lista:[],aproximada:false};
        const {lista,aproximada}=buscar(produtos,termo,opcoes);
        const vistos=new Set(), resultado=[];
        for(const p of lista) {
            const chave=semAcento(p.nome);
            if(vistos.has(chave)) continue;
            vistos.add(chave); resultado.push(p);
            if(resultado.length>=(opcoes.limite||6)) break;
        }
        return {lista:resultado,aproximada};
    }
    function sugerir(produtos, termo, opcoes={}) { return sugestoes(produtos,termo,opcoes).lista; }

    /* A mesma limpeza, mas LETRA POR LETRA, para a posição encontrada
       valer no texto original.

       O semAcento acima serve para comparar; para recortar não serve:
       ele apara as pontas (muda o começo) e, num texto que já venha
       decomposto, "á" ocupa dois caracteres e vira um — a partir dali
       todo índice anda, e o destaque sai deslocado no meio da palavra.
       Aqui cada caractere de entrada produz exatamente um de saída. */
    function limpoCaractereACaractere(texto) {

        let saida = "";

        for (const letra of String(texto || "")) {
            const limpo = letra.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            saida += limpo.length ? limpo[0] : letra.toLowerCase();
        }

        return saida;

    }

    /* Onde o trecho digitado aparece no nome — para a tela poder
       destacá-lo. Devolve as três partes em vez de HTML pronto: quem
       monta HTML é a página, que sabe escapar o que veio do catálogo. */
    function partesDoDestaque(nome, termo) {

        const texto = String(nome || "");
        const procurado = semAcento(termo);

        if (!procurado) return { antes: texto, meio: "", depois: "" };

        const onde = limpoCaractereACaractere(texto).indexOf(procurado);

        if (onde < 0) return { antes: texto, meio: "", depois: "" };

        return {
            antes: texto.slice(0, onde),
            meio: texto.slice(onde, onde + procurado.length),
            depois: texto.slice(onde + procurado.length)
        };

    }

    raiz.Busca = { buscar, sugerir, sugestoes, partesDoDestaque, MINIMO_DE_LETRAS };

})(typeof globalThis !== "undefined" ? globalThis : window);
