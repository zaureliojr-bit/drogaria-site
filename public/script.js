/* =========================
⚙️ CONFIG
========================= */
/* O catálogo desta farmácia.

   Cada loja da plataforma tem o seu arquivo publicado, e quem diz qual é
   o desta página é a própria página: a função da Pages escreve o endereço
   numa <meta> ao servir /loja/<slug>. O valor abaixo é o da farmácia
   original, e vale quando não há <meta> — na home, na página canônica de
   produto e em qualquer instalação de uma loja só.

   Vem de <meta>, e não da API: o catálogo é pedido na primeira pintura,
   antes de o cadastro da loja responder. Esperar a API para só então
   baixar 2,6 MB somaria uma ida à rede ao tempo até o cliente ver preço. */
const API_PRODUTOS =
  document.querySelector('meta[name="catalogo"]')?.content
  || "https://raw.githubusercontent.com/zaureliojr-bit/Produtos/refs/heads/main/produtos.json";

const API_PEDIDOS =
"https://script.google.com/macros/s/AKfycbxkYaQekyFpkptlBPxz5CoyR50sJU_gzLC8tVuW6rWTSJejk0_BRQGaSRkapnMUhWszLw/exec";

/* Histórico de pedidos no D1 (ver pedidos-proxy, no repositório do
   padronizador). Aqui os itens vão como lista, e não como uma linha de
   texto — é isso que permite o painel somar produtos vendidos.

   A planilha continua recebendo em paralelo. Enquanto esta constante
   estiver vazia o site nem tenta enviar para cá, então dá para publicar
   antes de o worker existir. Cole a URL do worker quando ele estiver no
   ar, algo como https://farmatech-pedidos-proxy.SEU-SUBDOMINIO.workers.dev */
const API_PEDIDOS_D1 = "https://farmatech-pedidos-proxy.zaureliojr.workers.dev";

/* `let`, e não `const`, porque o loja.js sobrescreve com o que vem da
   tabela `lojas` no D1. O valor aqui é o da Drogaria Mais Barato e
   continua valendo enquanto a API não responde — e se ela nunca
   responder. */
let WHATS_LOJA = "5511925190101";
const POR_PAGINA = 12;

/* Produtos das listas A/B da Portaria 344 (retenção de receita sempre
   presencial) não entram no carrinho: em vez de "Adicionar", o cliente é
   levado ao WhatsApp para falar com a farmacêutica. Se a Dra. Laís
   definir outro fluxo, mude para false. */
const BLOQUEAR_CONTROLADOS = true;

/* A trava de retenção de receita no fechamento do pedido.
   =======================================================

   Com ela ligada, o pedido que leva um item de receita retida só é
   enviado depois de o cliente marcar que vai mandar a foto da receita.

   DESLIGADA a pedido da loja, até a marcação no catálogo ficar
   confiável. O que foi encontrado:

   dos 472 produtos marcados, 59 são de VENDA LIVRE — pastilha de
   garganta (Flogoral, Ciflogex), Canesten, clotrimazol creme, neomicina
   pomada. O padronizador reconhece a substância antimicrobiana e marca
   retenção sem olhar que o produto é tarja livre. Era isso que travava
   "remédio comum" no carrinho.

   Os outros 413 estão certos: antimicrobiano de tarja vermelha tem
   retenção exigida pela RDC 20/2011, e é por isso que esta linha é um
   interruptor e não uma remoção. Enquanto estiver false, a farmácia
   assume conferir a receita no balcão e na entrega.

   O QUE NÃO MUDA COM ISTO

   As listas A/B da Portaria 344 (BLOQUEAR_CONTROLADOS, acima) continuam
   fora do carrinho. São outra coisa: exigem dispensação presencial, e
   isso não é escolha da loja. */
const TRAVA_RECEITA = false;

/* Pedido mínimo, em produtos.
   =========================

   Medido sobre o SUBTOTAL, sem a taxa de entrega — é o que a loja
   pediu: "o mínimo é 19,99 mais a taxa". Somar a taxa ao mínimo deixaria
   o cliente de bairro distante alcançá-lo com menos remédio que o
   cliente da esquina, pelo mesmo trabalho de separar e entregar.

   SÓ PARA ENTREGA, de propósito. O mínimo existe porque sair para
   entregar custa; quem vem buscar no balcão não dá esse custo, e
   recusar uma retirada de dez reais é perder venda sem motivo. Para
   valer também na retirada, troque a linha abaixo para false. */
const PEDIDO_MINIMO = 19.99;
const MINIMO_SO_PARA_ENTREGA = true;

/* Desconto grande demais para ser verdade.
   =========================

   O "de" de alguns produtos não é um preço que esta loja praticou:
   parece ser o preço de referência da marca que veio junto no cadastro.
   Rivaroxabana "de R$ 227,50 por R$ 34,99", clopidogrel "de R$ 194,20
   por R$ 24,99", anlodipino "de R$ 49,53 por R$ 6,99" — e R$ 6,99 é o
   preço normal de um anlodipino genérico em qualquer farmácia.

   São 38 produtos no catálogo de hoje, de quase sete mil. O problema
   não era o tamanho deles, era o LUGAR: o carrossel da home ordena por
   maior desconto, então justamente esses 38 ocupavam as primeiras
   posições da primeira tela do site. O cliente confere o preço em outra
   farmácia, acha o mesmo valor, e conclui que a loja mente — que é um
   estrago maior que a venda daquele item. Em medicamento ainda há a RDC
   96/2008 e o art. 37 do CDC por cima.

   O que esta linha faz é tirar a AFIRMAÇÃO, não o produto: o preço
   continua o mesmo, o item continua na vitrine e na busca, só não
   aparece mais o "de R$ 227,50" nem o "−85%", e ele não lidera a home.
   Vender a R$ 34,99 é um fato; dizer que isso é 85% de desconto é uma
   afirmação que a loja não tem como sustentar.

   Mesmo número que a página de oferta já usava pelo mesmo motivo (ver
   oferta.js) — agora é um só, aqui, para os dois não divergirem.

   O conserto de verdade é no cadastro: quando o precoVenda desses itens
   estiver certo, esta trava para de pegar qualquer coisa, e tudo bem. */
const DESCONTO_IMPLAUSIVEL = 70;

function minimoVale() {
  if (!PEDIDO_MINIMO) return false;
  if (!MINIMO_SO_PARA_ENTREGA) return true;
  return el("tipoEntrega")?.value === "Entrega";
}

/* Quanto falta para o pedido poder ser enviado. Zero quando já dá.

   Devolve o número, e não um texto pronto, porque três lugares
   perguntam a mesma coisa e cada um mostra de um jeito: o resumo, o
   botão e a validação do envio. */
function faltaParaOMinimo() {
  if (!minimoVale()) return 0;
  const falta = PEDIDO_MINIMO - subtotalCarrinho();
  /* Centavo de arredondamento não pode barrar um pedido: 19,989999 é
     dezenove e noventa e nove para quem está olhando a tela. */
  return falta > 0.005 ? falta : 0;
}

/* Tabela de tarja da CMED (ANVISA), por EAN — usada só como informação
   (rótulo "venda sob prescrição" no card/detalhe). Quem manda no
   carrinho é bloqueioPresencial/receitaRemota, calculados pelo
   padronizador a partir da Portaria 344: tarja vermelha sozinha
   (antibiótico comum, anticoncepcional) NÃO bloqueia mais — só quem
   está de fato nas listas A/B (bloqueio total) ou C (entrega remota
   com receita) da Portaria.

   Se o arquivo não carregar, a tarja simplesmente não aparece — não
   afeta o carrinho. Para atualizar, baixe a lista nova em
   gov.br/anvisa/pt-br/assuntos/medicamentos/cmed/precos e gere o
   arquivo de novo. */
const API_TARJAS = "/tarjas.json";

/* Frete grátis a partir de: use 0 para desativar.
   Enquanto for 0, o banner NÃO deve prometer frete grátis. */
let FRETE_GRATIS_ACIMA_DE = 0;

/* Quantas seções de categoria já vêm montadas na home. As demais
   são montadas conforme o cliente rola (IntersectionObserver). */
const SECOES_INICIAIS = 4;

/* Validade do catálogo guardado no navegador (evita rebaixar 3 MB
   ao navegar entre a home e a página de produto). */
/* v12: fenobarbital (Gardenal) passou de bloqueio presencial a receita
   branca retida (ver receita.js) — o cache v11 manteria o bloqueio.
   v6: exigeReceita deixou de bloquear por tarja sozinha e passou a
   bloquear pela Portaria 344 (bloqueioPresencial/receitaRemota) — um
   cache v5 traria de volta o bloqueio antigo (e incorreto) até expirar. */
/* ATENÇÃO: o cache guarda o produto JÁ MAPEADO, não o JSON cru. Campo
   novo no mapearProduto = chave nova aqui, sem exceção.
   Foi exatamente o que faltou quando temEstoque entrou: quem tinha a aba
   aberta continuou lendo produtos mapeados pelo código anterior, sem o
   campo, e a vitrine inteira apareceu como "Indisponível no momento". */
/* A chave do cache leva o nome do arquivo dentro.

   Sem isso, trocar de filial no mesmo navegador mostraria o catálogo da
   anterior: o cache é por aba, e a aba é a mesma. O preço errado
   apareceria com cara de certo, que é o pior jeito de errar preço. */
const CACHE_CHAVE = "catalogo_v13_" + (API_PRODUTOS.split("/").pop() || "");
const CACHE_MINUTOS = 30;

/* =========================
🖼️ IMAGEM DE "PRODUTO SEM FOTO"
Arte da própria loja (caixa genérica, com o aviso da RDC 71/2009).
Fica hospedada junto do site, e não num serviço externo: hoje todo o
catálogo cai neste arquivo, então se o host sair do ar a vitrine
inteira vai junto.
========================= */
const IMAGEM_SEM_FOTO = "/sem-imagem.webp";              // com o selo "Medicamento Genérico"
const IMAGEM_SEM_FOTO_NEUTRA = "/sem-imagem-neutra.webp"; // mesma caixa, sem o selo

/* Só estas classes podem exibir a caixa com o selo "Medicamento Genérico".
   Um ETICO é medicamento de referência, não genérico — para ele e para os
   demais medicamentos entra a caixa neutra, que mantém a marca e o aviso
   de prescrição, mas sem o selo. */
const CATS_COM_SELO_GENERICO = ["GENERICO", "SIMILAR", "GENER/SIMILAR S/GT"];

/* As duas caixas dizem "VENDA SOB PRESCRIÇÃO MÉDICA", então nenhuma delas
   entra fora de medicamento: perfume, shampoo e mamadeira seguem com a
   ilustração neutra em SVG. Mude para true para usar em todo o catálogo. */
const IMAGEM_SEM_FOTO_EM_TUDO = false;

/* =========================
🛡️ ESCAPE
Descrições do FarmaxPDV contêm aspas e & — ex.: AGULHA DESC. ... ( 22G1 1/4" ).
Sem escapar, elas quebram o atributo e o navegador inventa tags.
========================= */
function esc(v) {
  return String(v == null ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* texto sem acento e em minúsculas, para busca */
function normalizar(v) {
  return String(v == null ? "" : v)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/* =========================
🖼️ IMAGENS FICTÍCIAS (fallback)
Quando o produto não tem foto real, usamos uma ilustração genérica que
varia pelo tipo do produto, pra não ficar tudo com a mesma imagem vazia.
========================= */
function _svgDataUri(miolo, escala = 1.35) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
    <rect width="100" height="100" rx="14" fill="#F1F2F5"/>
    <g transform="translate(50 50) scale(${escala}) translate(-50 -50)">
      ${miolo}
    </g>
  </svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

const PLACEHOLDERS = {
  comprimido: _svgDataUri(`
    <rect x="26" y="24" width="48" height="52" rx="8" fill="none" stroke="#767F92" stroke-width="3"/>
    <circle cx="38" cy="38" r="5" fill="#767F92"/>
    <circle cx="62" cy="38" r="5" fill="#767F92"/>
    <circle cx="38" cy="56" r="5" fill="#FFD400"/>
    <circle cx="62" cy="56" r="5" fill="#767F92"/>
    <circle cx="38" cy="68" r="5" fill="#767F92"/>
    <circle cx="62" cy="68" r="5" fill="#767F92"/>
  `),
  xarope: _svgDataUri(`
    <rect x="40" y="20" width="20" height="10" rx="2" fill="#767F92"/>
    <path d="M38 30 h24 v10 l6 8 v28 a4 4 0 0 1 -4 4 H36 a4 4 0 0 1 -4 -4 V48 l6 -8 Z"
      fill="none" stroke="#767F92" stroke-width="3" stroke-linejoin="round"/>
    <path d="M34 58 h32 v14 a4 4 0 0 1 -4 4 H38 a4 4 0 0 1 -4 -4 Z" fill="#FFD400" opacity="0.55"/>
    <line x1="40" y1="46" x2="60" y2="46" stroke="#767F92" stroke-width="2"/>
  `),
  pomada: _svgDataUri(`
    <path d="M42 22 h16 v10 l6 6 v30 a10 10 0 0 1 -10 10 h-8 a10 10 0 0 1 -10 -10 V38 l6 -6 Z"
      fill="none" stroke="#767F92" stroke-width="3" stroke-linejoin="round"/>
    <rect x="42" y="20" width="16" height="6" rx="1.5" fill="#767F92"/>
    <line x1="38" y1="50" x2="62" y2="50" stroke="#FFD400" stroke-width="4"/>
    <line x1="38" y1="60" x2="62" y2="60" stroke="#767F92" stroke-width="2" opacity="0.5"/>
  `),
  spray: _svgDataUri(`
    <rect x="40" y="42" width="20" height="34" rx="5" fill="none" stroke="#767F92" stroke-width="3"/>
    <rect x="45" y="30" width="10" height="12" fill="#767F92"/>
    <path d="M55 26 h10 v6 h-10 Z" fill="#FFD400"/>
    <line x1="65" y1="24" x2="72" y2="20" stroke="#767F92" stroke-width="3" stroke-linecap="round"/>
    <line x1="44" y1="54" x2="56" y2="54" stroke="#767F92" stroke-width="2" opacity="0.5"/>
    <line x1="44" y1="62" x2="56" y2="62" stroke="#767F92" stroke-width="2" opacity="0.5"/>
  `),
  cosmetico: _svgDataUri(`
    <rect x="43" y="22" width="14" height="8" rx="2" fill="#767F92"/>
    <path d="M38 30 h24 a4 4 0 0 1 4 4 v34 a8 8 0 0 1 -8 8 H42 a8 8 0 0 1 -8 -8 V34 a4 4 0 0 1 4 -4 Z"
      fill="none" stroke="#767F92" stroke-width="3"/>
    <circle cx="50" cy="54" r="9" fill="#FFD400" opacity="0.6"/>
  `),
  cabelo: _svgDataUri(`
    <rect x="41" y="18" width="18" height="8" rx="2" fill="#767F92"/>
    <path d="M38 26 h24 a5 5 0 0 1 5 5 v39 a6 6 0 0 1 -6 6 H39 a6 6 0 0 1 -6 -6 V31 a5 5 0 0 1 5 -5 Z"
      fill="none" stroke="#767F92" stroke-width="3"/>
    <rect x="38" y="44" width="24" height="14" rx="3" fill="#FFD400" opacity="0.55"/>
  `),
  generico: _svgDataUri(`
    <rect x="28" y="30" width="44" height="40" rx="6" fill="none" stroke="#767F92" stroke-width="3"/>
    <rect x="26" y="24" width="48" height="10" rx="3" fill="#767F92"/>
    <line x1="50" y1="42" x2="50" y2="58" stroke="#FFD400" stroke-width="5" stroke-linecap="round"/>
    <line x1="42" y1="50" x2="58" y2="50" stroke="#FFD400" stroke-width="5" stroke-linecap="round"/>
  `)
};

/* detecta o "tipo" do produto pelo nome (abreviações do FarmaxPDV) e pela categoria */
function tipoImagemProduto(nome, categoria) {
  const n = (nome || "").toUpperCase();
  const c = (categoria || "").toUpperCase();

  if (/\b(XPE|XAROPE|SUSP|SOLUC?AO|GTS|GOTAS?)\b/.test(n)) return "xarope";
  if (/\b(CREM|POMADA|GEL|LOCAO|LOÇÃO)\b/.test(n)) return "pomada";
  if (/\b(SPRAY|AEROSOL|NASAL|SPR)\b/.test(n)) return "spray";
  if (/\b(COMP|CAPS|DRG|CPR|COM\.)\b/.test(n)) return "comprimido";

  if (/SHAMPOO|CONDICIONADOR|TINT|CABELO|CACHO/.test(c + " " + n)) return "cabelo";
  if (c.includes("PERFUM") || c.includes("COSMET") || c.includes("HIGIENE")) return "cosmetico";

  return "generico";
}

function placeholderProduto(nome, categoria) {
  return PLACEHOLDERS[tipoImagemProduto(nome, categoria)] || PLACEHOLDERS.generico;
}

/* O produto guarda só o TIPO do ícone ("comprimido", "xarope"...), não a
   imagem inteira: cada data-URI tem ~700 bytes e, multiplicado por 5 mil
   produtos, estourava o cache do navegador sozinho. */
function svgDe(p) {
  return PLACEHOLDERS[p.tipoImg] || PLACEHOLDERS.generico;
}

/* O que aparece quando o produto não tem foto própria:
   genérico/similar -> caixa com o selo · demais medicamentos -> caixa neutra
   · resto do catálogo -> ilustração em SVG. */
function fallbackDe(p) {
  if (IMAGEM_SEM_FOTO_EM_TUDO || p.ehMedicamento) {
    return p.temSeloGenerico ? IMAGEM_SEM_FOTO : IMAGEM_SEM_FOTO_NEUTRA;
  }
  return svgDe(p);
}

function imagemDe(p) {
  return p.imagem || fallbackDe(p);
}

/* FRETE — faixas fixas por distância */
let LOJA_LAT = -23.7092450;
let LOJA_LNG = -46.5251954;
let RAIO_MAX_KM = 8;

/* "Esta farmácia tem coordenada própria?"

   As três constantes acima são as da PRIMEIRA farmácia, escritas aqui
   porque este arquivo nasceu numa instalação de uma loja só. O loja.js
   as sobrescreve com as da loja da página — quando ela tem.

   Quando NÃO tem, elas ficam como estão. E aí a conta da taxa de
   entrega de uma farmácia em Diadema é feita a partir do endereço de
   outra, em São Bernardo, sem erro nenhum na tela: o cliente vê uma
   distância, uma taxa e um "dentro da área de entrega" calculados
   contra a loja errada.

   Foi o que aconteceu, e não por descuido de cadastro: o formulário de
   filial do painel não tinha campo de latitude e longitude. Toda filial
   criada por ele nasceu assim.

   Esta bandeira é a recusa de adivinhar. Sem coordenada, o site não
   calcula taxa nenhuma — diz que a loja confirma no WhatsApp, que é o
   que ele já faz quando não encontra a rua do cliente no mapa. Cobrar
   um valor errado é pior que combinar o valor na conversa. */
let LOJA_SEM_COORDENADA = false;

/* As famílias de categoria moram no familias.js, carregado antes
   deste arquivo. Saíram daqui quando o painel da loja passou a
   precisar delas para filtrar promoções por grupo: duas cópias da
   mesma lista é a receita para o site e o painel discordarem sobre
   onde um produto está. */

const FAIXAS_FRETE = [
  { ate: 3.9, valor: 3.00 },
  { ate: 5,   valor: 5.00 },
  { ate: 6,   valor: 6.00 }
];
const FRETE_BASE_ACIMA = 7.00;   // acima de 6km: base...
const FRETE_KM_ACIMA = 1.50;     // ...+ R$1,50 por km excedente

function calcularValorFrete(dist) {
  const faixa = FAIXAS_FRETE.find(f => dist <= f.ate);
  if (faixa) return faixa.valor;
  return FRETE_BASE_ACIMA + (dist - 6) * FRETE_KM_ACIMA;
}

/* =========================
🗄️ ESTADO
========================= */
let produtos = [];
let produtosFiltrados = [];
let maisVendidos = [];
/* Antes do carregarCarrinho(), que a usa já na carga: const declarada
   depois daria erro de inicialização, engolido pelo try — e o carrinho
   ficaria sem dono, calado. */
const CHAVE_DONO_CARRINHO = "carrinhoLoja";
let carrinho = carregarCarrinho();
let categoriaAtual = "todas";
let subcategoriaAtual = "todas";
let termoBusca = "";
let catalogoCompleto = false;
const filtrosAvancadosAtivos = { laboratorio: "", marca: "", categoria: "", subcategoria: "", preco: "", classe: "" };
let modoOfertas = false;
let produtosDaOferta = null;
let ordenacao = "relevancia";
let pagina = 0;
let carregando = false;
let freteCalculado = null;
let timeoutBusca;
let toastTimer;

/* localStorage inválido não pode derrubar o site inteiro: antes, um
   JSON.parse solto aqui em cima impedia TODO o resto de rodar. */
/* De quem é o carrinho guardado no aparelho.

   A chave "carrinho" é uma só por endereço, e no endereço da plataforma
   (/loja/<slug>) as farmácias dividem o mesmo endereço. Sem dono, o
   carrinho montado numa farmácia aparecia na outra — e, como cada uma
   tem os códigos do próprio sistema, a Fralda de R$ 68,99 de uma virava
   o Shampoo de R$ 9,90 da outra, com o aviso "1 preço atualizado".

   O dono é o escopo da loja: "rede" no site único (as unidades dividem
   o carrinho de propósito; a troca de unidade confere o estoque) e o
   slug nas outras. Ao entrar noutra farmácia, o carrinho da anterior
   fica guardado com o nome dela e volta quando o cliente voltar.
   Carrinho antigo, sem dono, é adotado por quem o abrir primeiro: é o
   que acontecia antes, e na farmácia de domínio próprio é o certo. */
function donoDoCarrinho() {
  try { return (typeof LojaAtual !== "undefined" && LojaAtual.escopo()) || ""; }
  catch (e) { return ""; }
}

function carrinhoDaLojaCerta() {
  const dono = donoDoCarrinho();
  try {
    const anterior = localStorage.getItem(CHAVE_DONO_CARRINHO);
    if (anterior !== null && anterior !== dono) {
      localStorage.setItem("carrinho:" + anterior, localStorage.getItem("carrinho") || "[]");
      localStorage.setItem("carrinho", localStorage.getItem("carrinho:" + dono) || "[]");
      localStorage.removeItem("carrinho:" + dono);
    }
    localStorage.setItem(CHAVE_DONO_CARRINHO, dono);
  } catch (e) { /* sem armazenamento: segue como antes */ }
}

function carregarCarrinho() {
  carrinhoDaLojaCerta();
  try {
    const bruto = localStorage.getItem("carrinho");
    const lista = bruto ? JSON.parse(bruto) : [];
    return Array.isArray(lista) ? lista.filter(i => i && i.codigo) : [];
  } catch (e) {
    console.warn("Carrinho salvo estava inválido, começando vazio.", e);
    try { localStorage.removeItem("carrinho"); } catch (_) {}
    return [];
  }
}

/* =========================
🛠️ HELPERS
========================= */
const el = id => document.getElementById(id);

const fmt = v =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// preço com tipografia em duas escalas: R$ + parte inteira grande + centavos pequenos
function precoGrandeHTML(v) {
  const partes = Number(v || 0)
    .toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .split(",");
  return `<span class="preco-cifra">R$</span><span class="preco-reais">${partes[0]}</span><span class="preco-centavos">,${partes[1] || "00"}</span>`;
}

function descontoPercent(original, promo) {
  const o = Number(original || 0);
  const p = Number(promo || 0);
  if (!o || !p || p >= o) return 0;
  return Math.round((1 - p / o) * 100);
}

function telValido(tel) {
  return tel.replace(/\D/g, "").length >= 10;
}

function icone(id, tam = 14) {
  return `<svg class="ic" width="${tam}" height="${tam}" aria-hidden="true"><use href="#ic-${id}"></use></svg>`;
}

function toast(msg) {
  const t = el("toast");
  if (!t) return;
  clearTimeout(toastTimer);
  t.textContent = msg;
  t.className = "toast ativo";
  toastTimer = setTimeout(() => (t.className = "toast"), 3200);
}

function mostrarLoader(ligado) {
  const l = el("loader");
  if (!l) return;
  l.classList.toggle("ativo", !!ligado);
  l.setAttribute("aria-hidden", ligado ? "false" : "true");
}

/* =========================
🕒 STATUS LOJA
========================= */
function atualizarStatusLoja() {
  const statusEl = el("status");
  if (!statusEl) return;

  /* O horário saiu daqui e foi para a tabela `lojas_horario` no D1: era
     o último lugar do site que decidia sozinho quando a farmácia abre, e
     numa rede cada unidade tem o seu. O loja.js responde, lendo o relógio
     DA LOJA — não o de quem está olhando, que pode estar em outro fuso.

     Se o loja.js não tiver carregado, vale o horário de hoje, escrito
     ali como padrão. */
  const aberto = typeof lojaAbertaAgora === "function"
    ? lojaAbertaAgora()
    : (() => {
        const agora = new Date();
        const minutos = agora.getHours() * 60 + agora.getMinutes();
        const domingo = agora.getDay() === 0;
        return minutos >= (domingo ? 8 * 60 : 7 * 60)
            && minutos <  (domingo ? 19 * 60 + 30 : 21 * 60 + 30);
      })();

  statusEl.innerHTML = `<i class="status-dot" aria-hidden="true"></i>${aberto ? "Aberto" : "Fechado"}`;
  /* Fechado não quer dizer "não compre": o site aceita pedido 24 h. */
  const proxima = !aberto && typeof proximaAberturaDaLoja === "function" ? proximaAberturaDaLoja() : null;
  statusEl.title = proxima ? `Aceitamos pedidos 24 horas. Abrimos ${proxima.texto}.` : "";
  statusEl.className = aberto ? "status-aberto" : "status-fechado";
}

/* =========================
🚀 INIT
========================= */

/* O navegador devolve o cliente para onde ele estava ao recarregar. Numa
   página comum isso é bom; aqui é o contrário.

   O catálogo chega depois do HTML: no instante em que o navegador
   restaura a rolagem a página tem 1.500px, e um segundo depois tem
   3.300px. Ele acerta uma posição que já não quer dizer nada — medido,
   quem estava em 900px voltava em 529px, no meio da lista e abaixo das
   ofertas do dia, sem ter rolado.

   Abrir a loja é abrir a vitrine: começa do começo, sempre. O
   scrollTo(0,0) vai junto porque o Safari às vezes já restaurou antes de
   este script rodar, e aí só desligar não desfaz o que ele fez. */
if ("scrollRestoration" in history) history.scrollRestoration = "manual";
window.addEventListener("pageshow", () => window.scrollTo(0, 0));

document.addEventListener("DOMContentLoaded", () => {
  carregar();

  atualizarStatusLoja();
  setInterval(atualizarStatusLoja, 60000);

  el("busca")?.addEventListener("input", e => {
    clearTimeout(timeoutBusca);
    const valor = e.target.value;

    /* As sugestões vêm SEM espera. Elas são uma leitura de lista já
       carregada na memória, não uma ida ao servidor, e esperar 300ms
       para desenhá-las seria inventar lentidão. O filtro da grade
       continua com a espera, porque ele remonta a tela inteira. */
    mostrarSugestoes(valor);

    timeoutBusca = setTimeout(() => {
      const novoTermo = normalizar(valor);
      if (novoTermo !== termoBusca) resetarFiltrosAvancados();
      termoBusca = novoTermo;
      if (termoBusca) { categoriaAtual = "todas"; subcategoriaAtual = "todas"; marcarChipAtivo("todas"); }
      modoOfertas = false;
      produtosDaOferta = null;
      aplicarFiltro();
      /* Junto com o filtro, e não só no botão Buscar: quem digita e
         para de digitar já está vendo o resultado — o endereço tem de
         estar certo nesse instante, que é quando a atendente copia. */
      sincronizarEndereco();
    }, 300);
  });

  el("busca")?.addEventListener("focus", e => mostrarSugestoes(e.target.value));
  el("sugestoes")?.addEventListener("click", e => {
    const limpar = e.target.closest("[data-limpar-historico]");
    if (limpar) { try { sessionStorage.removeItem(chaveHistoricoBusca()); } catch {} fecharSugestoes(); return; }
    const antigo = e.target.closest("[data-historico-busca]");
    if (antigo) { el("busca").value = antigo.dataset.historicoBusca; buscar(); return; }
    if (e.target.closest("a.sugestao")) guardarHistoricoBusca(el("busca")?.value);
  });

  /* Fechar a lista: tocar fora, e Esc.

     Sem o Esc, no celular a lista fica tapando o primeiro resultado
     depois que o teclado some — e o cliente não tem onde "clicar fora"
     sem acertar um produto. */
  document.addEventListener("click", (ev) => {
    if (!ev.target.closest(".busca-wrapper")) fecharSugestoes();
  });

  el("busca")?.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") fecharSugestoes();
    if (ev.key === "Enter") fecharSugestoes();
  });

  el("filtrosAvancados")?.addEventListener("click", e => {
    const botao = e.target.closest("[data-filtro-campo]");
    if (botao) {
      const campo = botao.dataset.filtroCampo;
      if (!Object.hasOwn(filtrosAvancadosAtivos,campo)) return;
      const valor = botao.dataset.filtroValor;
      filtrosAvancadosAtivos[campo] = filtrosAvancadosAtivos[campo] === valor ? "" : valor;
      aplicarFiltro();
      sincronizarEndereco();
      return;
    }
    const ordem = e.target.closest("[data-ordenacao-sidebar]");
    if (ordem) {
      ordenacao = ordem.dataset.ordenacaoSidebar;
      if (el("ordenacao")) el("ordenacao").value = ordenacao;
      aplicarFiltro();
    }
  });
  el("limparFiltrosAvancados")?.addEventListener("click", () => {
    resetarFiltrosAvancados();
    aplicarFiltro();
    sincronizarEndereco();
  });
  el("abrirFiltrosAvancados")?.addEventListener("click", () => {
    catalogoCompleto = true;
    aplicarFiltro();
    sincronizarEndereco();
    const detalhes = el("filtrosAvancados");
    if (detalhes) detalhes.open = true;
    detalhes?.scrollIntoView({block:"center",behavior:"smooth"});
  });
  el("ordenacao")?.addEventListener("change", e => {
    ordenacao = e.target.value;
    aplicarFiltro();
  });

  el("voltarTopo")?.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  window.addEventListener("scroll", () => {
    // Na home o grid está escondido (quem aparece são as seções por família).
    // Sem esta guarda, o scroll ficava montando cards dentro de um container
    // com display:none — trabalho jogado fora a cada rolagem.
    if (carregando || estaNaHome()) return;

    const dist =
      document.documentElement.scrollHeight - window.scrollY - window.innerHeight;

    if (dist < 400) renderMais();
  });

  ligarDelegacaoDeCliques();
  _atualizarBarraFiltros = ligarBarraFiltros();
  toggleEndereco();
  vigiarTetoGrudado();
  carregarBanners();
  carregarChamadaDoEncarte();
});

/* Chegou da landing (ou de um link compartilhado) pedindo uma categoria:
   abre a vitrine já filtrada, em vez de largar a pessoa na home para
   procurar de novo o que ela acabou de clicar.

   Espera o catálogo porque o filtro depende de produtos[] estar cheio —
   e o endereço fica limpo depois, para o botão "voltar" do navegador não
   trazer a pessoa de volta para o mesmo filtro sem ela pedir. */
document.addEventListener("produtosProntos", (ev) => {
  if (!ev.detail || !ev.detail.ok) return;

  const parametros = new URLSearchParams(location.search);
  const ofertas = parametros.getAll("oferta").filter(codigo => codigo && codigo.length <= 80);
  if (ofertas.length) {
    verOfertas(new Set(ofertas));
    restaurarFiltrosAvancados(parametros);
    return;
  }

  /* ?busca=dipirona — é o endereço que o próprio Google usa quando
     oferece a caixa de busca do site no resultado (o SearchAction
     declarado no index.html). Sem isto, quem clicasse ali cairia na home
     com o termo ignorado, o que é pior do que não oferecer a busca.

     Também serve para link mandado no WhatsApp: "olha o preço aqui,
     drogaria-site.pages.dev/?busca=dipirona". */
  const termo = (parametros.get("busca") || "").trim();
  if (termo) {
    const campo = el("busca");
    if (campo) campo.value = termo;
    if (typeof buscar === "function") buscar();
    restaurarFiltrosAvancados(parametros);
    return;
  }

  const familia = parametros.get("familia");
  if (familia && typeof filtrarCategoria === "function" && familiasComProdutos().some(f => f.id === familia)) {
    filtrarCategoria(familia);
    const sub = parametros.get("subcategoria");
    if (sub) filtrarSubcategoria(sub);
  }
  restaurarFiltrosAvancados(parametros);
});

/* ---------------------------------------------------------------------
   O endereço acompanha a busca
   ---------------------------------------------------------------------

   Antes, buscar não mexia na barra de endereço — e quem chegava por
   ?busca=ibuprofeno tinha o parâmetro APAGADO logo depois. Ou seja: o
   link funcionava e não havia como copiá-lo.

   Para a farmácia isso é o dia a dia. O cliente pergunta no WhatsApp
   "tem ibuprofeno?", e a resposta natural é mandar a lista com os
   preços. Sem endereço, a atendente só conseguia mandar a home e pedir
   que ele procurasse — que é pedir ao cliente para fazer o trabalho.

   replaceState, e não pushState: digitar "ibuprofeno" dispara a busca a
   cada tecla, e com pushState o botão "voltar" teria de ser apertado
   dez vezes para sair da página. Com replace, o endereço fica sempre
   certo e o "voltar" leva de onde a pessoa veio.

   E SAIR DA BUSCA TAMBÉM MEXE NO ENDEREÇO. Isto faltava: o parâmetro
   entrava quando alguém buscava e não saía quando a pessoa voltava
   para a vitrine, escolhia uma categoria ou abria as ofertas. A tela
   mostrava os destaques da semana e a barra continuava dizendo
   ?busca=Goodvit — que é justamente o endereço que a atendente copia
   para mandar no WhatsApp. O cliente abriria uma página diferente da
   que ela estava vendo, e um F5 traria de volta a busca que ela já
   tinha deixado.

   Por isso o sincronizarEndereco é chamado em todo caminho que muda o
   que está na grade, e não só no que entra na busca. */
function enderecoDaBusca() {

    const termo = (el("busca")?.value || "").trim();

    const url = new URL(location.href);
    if (!termo && categoriaAtual !== "todas" && !modoOfertas) url.searchParams.set("familia", categoriaAtual);
    else url.searchParams.delete("familia");
    if (!termo && subcategoriaAtual !== "todas" && categoriaAtual !== "todas" && !modoOfertas) url.searchParams.set("subcategoria", subcategoriaAtual);
    else url.searchParams.delete("subcategoria");
    for (const [campo,param] of Object.entries(FILTROS_AVANCADOS_PARAMS)) {
      const valor = filtrosAvancadosAtivos[campo];
      if (valor) url.searchParams.set(param,valor); else url.searchParams.delete(param);
    }
    if (catalogoCompleto) url.searchParams.set("catalogo","1"); else url.searchParams.delete("catalogo");
    if (!produtosDaOferta) url.searchParams.delete("oferta");

    if (termo) url.searchParams.set("busca", termo);
    else url.searchParams.delete("busca");

    return url.pathname + (url.search || "") ;

}

function sincronizarEndereco() {
    try {
        history.replaceState(null, "", enderecoDaBusca());
    } catch {
        /* navegador antigo ou contexto sem history: a busca funciona
           igual, só não dá para copiar o link. */
    }
}

/* =========================
🏷️ PROMOÇÕES FEITAS NO PAINEL
=========================
O preço normal vem da planilha do PDV, reexportada toda semana. A
promoção vem do painel e vive no D1 — porque reexportação sobrescreve o
catálogo inteiro, e promoção que morasse lá sumiria na importação
seguinte, no meio da campanha.

Aqui elas se encontram: o catálogo manda no preço de tabela, o painel
manda no preço promocional enquanto a promoção estiver valendo. */
async function aplicarPromocoesDoPainel() {
  if (!API_PEDIDOS_D1) return;

  /* As promoções são da UNIDADE que atende (cada loja monta as suas no
     painel). Quando o CEP troca a unidade, esta função roda de novo — e
     antes de aplicar as da nova, desfaz as da anterior, senão o cliente
     levaria a promoção de uma loja para o carrinho de outra. */
  desfazerPromocoesDoPainel();

  let promocoes, ofertasDeQuantidade;
  try {
    const resposta = await fetch(LojaAtual.api(API_PEDIDOS_D1, "/promocoes"), { cache: "no-cache" });
    if (!resposta.ok) throw new Error("HTTP " + resposta.status);
    const corpo = await resposta.json();
    promocoes = corpo.promocoes || [];
    ofertasDeQuantidade = corpo.quantidade || [];
  } catch (e) {
    /* Sem o painel, vale o que veio da planilha. Preço de tabela é o
       preço certo; o cliente paga mais caro do que poderia, o que é
       ruim — mas mostrar um preço promocional que a loja não consegue
       mais confirmar seria pior. */
    console.info("Promoções do painel indisponíveis; valendo o preço da planilha.", e);
    return;
  }

  /* As ofertas de quantidade ("leve 3 pague 2", "3 por R$ 10") vêm na
     mesma resposta e ficam penduradas no produto, cruas. Quem decide se
     valem e quanto custam é o promoQtd.js, no momento de somar — porque
     o preço unitário pode mudar depois daqui (promoção do painel,
     reexportação) e uma oferta congelada agora ficaria errada. */
  const ofertas = new Map(
    ofertasDeQuantidade.map(o => [String(o.codigo), o])
  );

  if (ofertas.size) {
    produtos.forEach(p => {
      const oferta = ofertas.get(String(p.codigo));
      if (oferta) { p.ofertaQtd = oferta; p._ofertaDoPainel = true; }
    });
  }

  if (!promocoes.length) return;

  const porCodigo = new Map(promocoes.map(p => [String(p.codigo), Number(p.preco)]));

  produtos.forEach(p => {
    const promo = porCodigo.get(String(p.codigo));
    if (!(promo > 0)) return;

    /* A promoção do painel vale por cima da que veio da planilha, mas
       nunca para ENCARECER: se o preço de tabela já está mais barato
       que a promoção cadastrada, o cliente leva o mais barato. Acontece
       quando a planilha é reexportada com preço menor e ninguém lembra
       de rever a promoção antiga. */
    if (promo >= p.precoOriginal) return;

    p._semPainel = { preco: p.preco, emOferta: p.emOferta, desconto: p.desconto,
                     descontoSuspeito: p.descontoSuspeito };
    p.preco = promo;
    p.emOferta = true;
    p.desconto = descontoPercent(p.precoOriginal, promo);
    /* A promoção do painel foi digitada por alguém da loja, mas ela é
       calculada sobre o MESMO precoVenda do cadastro — se o "de" está
       errado, o desconto sai errado aqui também. */
    p.descontoSuspeito = p.desconto >= DESCONTO_IMPLAUSIVEL;
    p.promocaoDoPainel = true;
  });
}

/* Volta cada produto ao preço de antes das promoções do painel. */
function desfazerPromocoesDoPainel() {
  if (typeof produtos === "undefined") return;
  produtos.forEach(p => {
    if (p._ofertaDoPainel) { delete p.ofertaQtd; delete p._ofertaDoPainel; }
    if (p._semPainel) {
      Object.assign(p, p._semPainel);
      delete p._semPainel;
      delete p.promocaoDoPainel;
    }
  });
}

/* =========================
📰 CHAMADA DO ENCARTE NA HOME
=========================
O encarte tem página própria, mas ninguém digita /encarte: alguém
precisa oferecer. Esta chamada só nasce quando há encarte publicado e
dentro do prazo — encarte vencido no ar é propaganda de preço que a loja
não pratica mais, e o cliente chega no balcão cobrando. */
async function carregarChamadaDoEncarte() {
  const link = el("chamadaEncarte");
  if (!link || !API_PEDIDOS_D1) return;

  try {
    link.hidden = true;
    const resposta = await fetch(LojaAtual.api(API_PEDIDOS_D1, "/encarte"), { cache: "no-cache" });
    if (!resposta.ok) return;

    const { encarte } = await resposta.json();
    if (!encarte || !encarte.paginas || !encarte.paginas.length) return;

    el("chamadaEncarteTitulo").textContent = encarte.titulo || "Encarte de promoções";
    link.hidden = false;

  } catch (e) {
    // sem encarte a home segue igual; a chamada simplesmente não nasce
    console.info("Sem encarte para anunciar.", e);
  }
}

/* =========================
📣 BANNERS DE PROMOÇÃO E PARCEIROS
=========================
A loja publica banner editando o banners.json direto no GitHub, sem
mexer em código e sem esperar por mim. É o mesmo caminho que ela já usa
para o catálogo, então não é ferramenta nova para aprender.

A seção só existe se houver banner válido hoje. Espaço publicitário
vazio numa loja pequena não passa despercebido: passa a impressão de
loja parada, que é pior do que não ter o espaço. */

const BANNERS_JSON = "/banners.json";

/* aaaa-mm-dd comparado como texto, não como Date.

   Date("2026-10-01") é meia-noite em UTC, que no Brasil ainda é o dia 30
   às 21h — um banner com fim em 30/09 sumiria três horas antes da hora
   no fuso de quem está olhando. Comparando a data local formatada como
   texto, "hoje" é o dia do cliente, e o banner vale o dia inteiro. */
function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function bannerNoPrazo(b, hoje) {
  const inicio = String(b.inicio || "").trim();
  const fim = String(b.fim || "").trim();
  if (inicio && hoje < inicio) return false;
  if (fim && hoje > fim) return false;
  return true;
}

function bannerHTML(b) {
  const img = `<img src="${esc(b.imagem)}" alt="${esc(b.alt || "")}"
                    loading="lazy" decoding="async">`;

  /* Link de parceiro sai com rel="sponsored nofollow noopener": o
     primeiro é o que o Google pede para publicidade paga, e sem ele a
     loja empresta reputação de busca para o parceiro sem querer. */
  return b.link
    ? `<a class="promo-item" href="${esc(b.link)}" target="_blank"
          rel="sponsored nofollow noopener">${img}</a>`
    : `<div class="promo-item">${img}</div>`;
}

/* De onde vêm os banners, em ordem de preferência:

   1. O painel da loja (worker + D1). É o caminho normal: a loja cadastra
      pela tela, com formulário e prévia, e o worker já devolve a lista
      filtrada por data — o site não precisa saber a regra.

   2. O banners.json do repositório. Ficou como rede de segurança para
      quando o worker estiver fora do ar ou ainda não tiver a rota. Sem
      ela, um worker indisponível apagaria a faixa da home inteira.

   O primeiro que responder com banner ganha. */
async function buscarBannersDoPainel() {
  if (!API_PEDIDOS_D1) return null;

  /* Os banners são da UNIDADE que atende: cada loja cadastra os seus. */
  const resposta = await fetch(LojaAtual.api(API_PEDIDOS_D1, "/banners"), { cache: "no-cache" });
  if (!resposta.ok) throw new Error("HTTP " + resposta.status);

  const dados = await resposta.json();

  // já vem filtrado por data e por ativo lá do worker
  return (dados.banners || []).filter(b => b && b.imagem);
}

async function buscarBannersDoArquivo() {
  const resposta = await fetch(BANNERS_JSON, { cache: "no-cache" });
  if (!resposta.ok) throw new Error("HTTP " + resposta.status);

  const dados = await resposta.json();
  const hoje = hojeISO();

  return (dados.banners || [])
    .filter(b => b && b.ativo && b.imagem && bannerNoPrazo(b, hoje));
}

/* Gira os banners a cada sete segundos.

   Rola o próprio carrossel em vez de trocar o conteúdo: o arrastar com o
   dedo continua funcionando, o scroll-snap alinha sozinho, e quem chega
   de teclado ou leitor de tela não perde o que estava lendo.

   PARA em três situações, e as três importam mais do que o giro:

   - aba em segundo plano, para não gastar bateria girando o que ninguém
     vê;
   - dedo ou mouse em cima, porque avançar enquanto a pessoa está
     olhando é o que faz carrossel virar motivo de raiva;
   - depois de o cliente arrastar, por trinta segundos. Ele escolheu qual
     quer ver; puxar de volta seria discordar dele. */
const BANNER_SEGUNDOS = 7;
const BANNER_PAUSA_APOS_TOQUE = 30000;

function girarBanners(caixa) {
  const itens = [...caixa.querySelectorAll(".promo-item")];
  if (itens.length < 2) return;

  const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let timer = null;
  let pausadoAte = 0;
  let sobre = false;

  /* Onde cada banner começa, medido no próprio banner. A conta antiga
     (scrollLeft / largura da caixa) errava quando a faixa tinha margem
     lateral: o banner é mais estreito que a caixa, e a cada volta o
     anterior aparecia mais um pouco na borda. */
  const inicio = (i) => itens[i].offsetLeft - itens[0].offsetLeft;
  const atual = () => {
    let melhor = 0;
    itens.forEach((_, i) => {
      if (Math.abs(inicio(i) - caixa.scrollLeft) < Math.abs(inicio(melhor) - caixa.scrollLeft)) melhor = i;
    });
    return melhor;
  };
  const irPara = (i, comoQuer = suave) => {
    const alvo = (i + itens.length) % itens.length;
    caixa.scrollTo({ left: inicio(alvo), behavior: comoQuer ? "smooth" : "auto" });
    marcarPonto(alvo);
  };
  /* Quem escolheu um banner (seta, pontinho, arrasto) manda: o giro
     espera trinta segundos antes de voltar. */
  const escolheu = () => { pausadoAte = Date.now() + BANNER_PAUSA_APOS_TOQUE; };

  const avancar = () => {
    if (sobre || Date.now() < pausadoAte || document.visibilityState === "hidden") return;
    irPara(atual() + 1);
  };

  /* Pontinhos: com o giro ligado, sem eles o cliente não tem como saber
     que existe mais de um banner nem em qual está. */
  const pontos = document.createElement("div");
  pontos.className = "promos-pontos";
  pontos.innerHTML = itens.map((_, i) =>
    `<button type="button" class="promo-ponto${i === 0 ? " ativo" : ""}"
             aria-label="Ver o banner ${i + 1} de ${itens.length}"></button>`).join("");
  caixa.after(pontos);

  function marcarPonto(i) {
    pontos.querySelectorAll(".promo-ponto").forEach((p, j) => p.classList.toggle("ativo", j === i));
  }

  pontos.addEventListener("click", (ev) => {
    const alvo = [...pontos.children].indexOf(ev.target.closest(".promo-ponto"));
    if (alvo < 0) return;
    escolheu();
    irPara(alvo);
  });

  /* SETAS para pular o banner, dos dois lados. A faixa ganha uma moldura
     só para as setas ficarem por cima dela, no meio da altura. Do último
     a seta "próximo" volta ao primeiro, como o giro. */
  const moldura = document.createElement("div");
  moldura.className = "promos-moldura";
  caixa.before(moldura);
  moldura.appendChild(caixa);
  moldura.insertAdjacentHTML("beforeend",
    `<button type="button" class="promos-seta promos-seta-ant" aria-label="Banner anterior">
       <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 5 8 12 15 19"/></svg>
     </button>
     <button type="button" class="promos-seta promos-seta-prox" aria-label="Próximo banner">
       <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 5 16 12 9 19"/></svg>
     </button>`);
  moldura.querySelector(".promos-seta-ant").addEventListener("click", () => { escolheu(); irPara(atual() - 1); });
  moldura.querySelector(".promos-seta-prox").addEventListener("click", () => { escolheu(); irPara(atual() + 1); });

  /* ARRASTAR COM O MOUSE. No celular o dedo já rola a faixa de lado; no
     computador o mouse não rolava, e o banner parecia uma imagem
     parada. Durante o arrasto o encaixe sai (senão ele briga com o
     mouse) e, ao soltar, o banner mais próximo encaixa. Arrastou de
     verdade, o clique que vem junto não abre o link do banner. */
  let arrasto = null;
  caixa.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType !== "mouse" || ev.button !== 0) return;
    arrasto = { x: ev.clientX, esquerda: caixa.scrollLeft, de: atual(), mexeu: false };
  });
  window.addEventListener("pointermove", (ev) => {
    if (!arrasto) return;
    const dx = ev.clientX - arrasto.x;
    if (!arrasto.mexeu && Math.abs(dx) < 6) return;
    if (!arrasto.mexeu) {
      arrasto.mexeu = true;
      caixa.classList.add("promos-arrastando");
    }
    caixa.scrollLeft = arrasto.esquerda - dx;
  });
  window.addEventListener("pointerup", () => {
    if (!arrasto) return;
    const { mexeu, de } = arrasto;
    const dx = caixa.scrollLeft - arrasto.esquerda;
    arrasto = null;
    if (!mexeu) return;
    caixa.classList.remove("promos-arrastando");
    escolheu();
    /* Um puxão curto já vira a página: quem arrasta 60px quer o
       próximo, não voltar para o mesmo. */
    const alvo = Math.abs(dx) > 60 ? de + Math.sign(dx) : atual();
    irPara(Math.max(0, Math.min(alvo, itens.length - 1)));
    /* O clique sai logo depois do soltar; o bloqueio vive só até ali,
       para não engolir um clique de verdade mais tarde. */
    const engolir = (e) => { e.preventDefault(); e.stopPropagation(); };
    caixa.addEventListener("click", engolir, { capture: true });
    setTimeout(() => caixa.removeEventListener("click", engolir, { capture: true }), 0);
  });
  caixa.addEventListener("dragstart", (ev) => ev.preventDefault());

  caixa.addEventListener("scroll", () => marcarPonto(atual()), { passive: true });

  ["pointerenter", "focusin"].forEach(e => moldura.addEventListener(e, () => { sobre = true; }));
  ["pointerleave", "focusout"].forEach(e => moldura.addEventListener(e, () => { sobre = false; }));
  ["touchstart", "wheel"].forEach(e =>
    caixa.addEventListener(e, escolheu, { passive: true }));

  const ligar = () => { if (!timer) timer = setInterval(avancar, BANNER_SEGUNDOS * 1000); };
  const desligar = () => { if (timer) { clearInterval(timer); timer = null; } };

  const aoTrocarAba = () => document.visibilityState === "hidden" ? desligar() : ligar();
  document.addEventListener("visibilitychange", aoTrocarAba);

  ligar();

  /* Desmonta o giro: a troca de unidade redesenha a faixa com os
     banners da outra loja. */
  caixa._pararGiro = () => {
    desligar();
    document.removeEventListener("visibilitychange", aoTrocarAba);
    pontos.remove();
    moldura.replaceWith(caixa);
    delete caixa._pararGiro;
  };
}

function mostrarFaixaDoCabecalho(banner) {
  const header = document.querySelector("header.header");
  if (!header || !banner?.imagem) return;

  const clicavel = /^https:\/\//i.test(banner.link || "");
  const faixa = document.createElement(clicavel ? "a" : "div");
  if (clicavel) faixa.href = banner.link;
  faixa.style.cssText = "display:block;background:#000;text-align:center";
  faixa.id = "faixaDoCabecalho";
  const picture = document.createElement("picture");
  if (banner.faixa_mobile) {
    const mobile = document.createElement("source");
    mobile.media = "(max-width: 767px)";
    mobile.srcset = banner.faixa_mobile;
    picture.append(mobile);
  }
  const imagem = document.createElement("img");
  imagem.src = banner.imagem;
  imagem.alt = banner.alt || "Conferir ofertas";
  imagem.style.cssText = "display:block;width:100%;height:auto;max-height:50px;object-fit:contain;margin:auto";
  imagem.addEventListener("error", () => faixa.remove(), { once: true });
  picture.append(imagem);
  faixa.append(picture);
  header.before(faixa);
}

async function carregarBanners() {
  const caixa = el("promos");
  if (!caixa) return;

  /* Segunda vez (troca de unidade): tira a faixa da loja anterior. */
  if (caixa._pararGiro) caixa._pararGiro();
  caixa.hidden = true;
  caixa.innerHTML = "";
  document.getElementById("faixaDoCabecalho")?.remove();

  try {
    let validos = null;

    try {
      validos = await buscarBannersDoPainel();
    } catch (e) {
      console.info("Painel de banners indisponível; tentando o arquivo.", e);
    }

    if (!validos || !validos.length) {
      validos = await buscarBannersDoArquivo();
    }

    mostrarFaixaDoCabecalho(validos.find(b => b.faixa_mobile != null));
    validos = validos.filter(b => b.faixa_mobile == null);
    if (!validos.length) return;   // segue oculto

    caixa.innerHTML = validos.map(bannerHTML).join("");
    caixa.hidden = false;

    girarBanners(caixa);

    /* Uma imagem quebrada aqui é pior do que banner nenhum: a moldura
       fica, o alt aparece solto e a home parece defeituosa. Some o item
       inteiro, e se não sobrar nenhum some a seção. */
    caixa.querySelectorAll("img").forEach(img => {
      img.addEventListener("error", () => {
        img.closest(".promo-item")?.remove();
        if (!caixa.querySelector(".promo-item")) caixa.hidden = true;
      }, { once: true });
    });

    /* A mesma lista decide o aviso de entrada. Nenhuma chamada a mais:
       o banner marcado no painel já veio aqui com `entrada: 1`. */
    avisoDeEntrada(validos);

  } catch (e) {
    // sem arquivo, com o arquivo escrito errado ou sem rede: a home
    // continua inteira, só sem a faixa
    console.info("Sem banners para mostrar.", e);
  }
}

/* =========================
🪧 O AVISO DE ENTRADA
=========================

   Mostra o aviso na primeira abertura elegível da home, uma vez
   por campanha. Links de busca e produto preservam o destino. */

const AVISOS_VISTOS = "avisos-de-entrada";

function avisoJaVisto(id) {
    try {
        return (JSON.parse(localStorage.getItem(AVISOS_VISTOS) || "[]")).includes(id);
    } catch (e) {
        return false;
    }
}

function guardarAvisoVisto(id) {
    try {
        const vistos = JSON.parse(localStorage.getItem(AVISOS_VISTOS) || "[]");
        if (!vistos.includes(id)) vistos.push(id);
        /* Só os vinte últimos: a lista cresceria para sempre com uma
           campanha nova por semana, e ninguém volta a um banner de dois
           anos atrás. */
        localStorage.setItem(AVISOS_VISTOS, JSON.stringify(vistos.slice(-20)));
    } catch (e) {
        /* Sem onde guardar, o aviso reaparece na próxima visita. É
           chato e é o pior que acontece. */
    }
}

function fecharAvisoDeEntrada() {
    const caixa = el("avisoEntrada");
    if (!caixa) return;
    caixa.remove();
    document.body.classList.remove("com-aviso");
}

function avisoDeEntrada(banners) {

    const alvo = (banners || []).find(b => b && b.entrada && b.imagem);
    if (!alvo) return;

    if (typeof estaNaHome === "function" && !estaNaHome()) return;

    /* A busca na barra de endereço é alguém chegando atrás de um
       produto específico — de um link compartilhado, quase sempre. */
    try {
        const parametros = new URL(location.href).searchParams;
        if (parametros.get("busca") || parametros.has("oferta")) return;
    } catch (e) { /* URL estranha: segue */ }

    const menosMovimento = window.matchMedia
        && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (menosMovimento) return;

    const id = String(alvo.id || alvo.imagem);
    if (avisoJaVisto(id)) return;

    const caixa = document.createElement("div");
    caixa.id = "avisoEntrada";
    caixa.className = "aviso-entrada";
    caixa.setAttribute("role", "dialog");
    caixa.setAttribute("aria-modal", "true");
    caixa.setAttribute("aria-label", alvo.alt || "Promoção da loja");

    /* A arte do aviso, quando a loja mandou uma; a da faixa, quando
       não. A da faixa é 3:1 e no celular vira uma tira de 119px — pior,
       e melhor que não aparecer. */
    const arte = alvo.entrada_imagem || alvo.imagem;
    const imagem = `<img src="${esc(arte)}" alt="${esc(alvo.alt || "")}" decoding="async">`;

    caixa.innerHTML = `
      <div class="aviso-entrada-fundo" data-fechar-aviso></div>
      <div class="aviso-entrada-card">
        <button type="button" class="aviso-entrada-x" data-fechar-aviso
                aria-label="Fechar">&times;</button>
        ${alvo.link
            ? `<a href="${esc(alvo.link)}" target="_blank" rel="sponsored nofollow noopener"
                  class="aviso-entrada-img">${imagem}</a>`
            : `<div class="aviso-entrada-img">${imagem}</div>`}
      </div>`;

    document.body.appendChild(caixa);
    document.body.classList.add("com-aviso");

    /* Guardado ao MOSTRAR, não ao fechar: quem sai da página sem clicar
       em nada já viu a campanha, e reaparecer na visita seguinte seria
       cobrar duas vezes a atenção de quem não quis. */
    guardarAvisoVisto(id);

    caixa.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-fechar-aviso]")) fecharAvisoDeEntrada();
    });

    document.addEventListener("keydown", function aoTeclar(ev) {
        if (ev.key !== "Escape") return;
        document.removeEventListener("keydown", aoTeclar);
        fecharAvisoDeEntrada();
    });

    /* O foco vai para o diálogo, não para o X.

       Focar o botão fazia o anel amarelo de teclado aparecer sozinho
       em cima da arte, no primeiro quadro, para quem abriu o site com
       o dedo e não com o teclado. O diálogo com tabindex="-1" recebe o
       foco sem desenhar nada, o Esc continua funcionando e o leitor de
       tela continua anunciando o aviso ao abrir. */
    caixa.setAttribute("tabindex", "-1");
    caixa.focus({ preventScroll: true });

    /* Imagem que não carrega não pode deixar uma moldura vazia por cima
       da vitrine — isso é pior que não ter pop-up nenhum. */
    caixa.querySelector("img")?.addEventListener("error", fecharAvisoDeEntrada, { once: true });
}

function estaNaHome() {
  return categoriaAtual === "todas" && !termoBusca && !modoOfertas && !catalogoCompleto && !Object.values(filtrosAvancadosAtivos).some(Boolean);
}

/* =========================
🖱️ DELEGAÇÃO DE CLIQUES
Um listener só, no documento, em vez de onclick escrito dentro de cada card.
Some o risco de nome de produto com aspas quebrar o HTML.
========================= */
function ligarDelegacaoDeCliques() {
  document.addEventListener("click", ev => {
    const alvo = ev.target.closest("[data-acao]");
    if (!alvo) return;

    const acao = alvo.dataset.acao;
    const codigo = alvo.dataset.codigo;

    if (acao === "mais")            { ev.preventDefault(); mais(codigo); }
    else if (acao === "menos")      { ev.preventDefault(); menos(codigo); }
    else if (acao === "filtrar")    { ev.preventDefault(); filtrarCategoria(alvo.dataset.familia); }
    else if (acao === "filtrar-sub") { ev.preventDefault(); filtrarSubcategoria(alvo.dataset.subcategoria); }
    else if (acao === "ofertas")    { ev.preventDefault(); verOfertas(); }
    else if (acao === "receita")    { ev.preventDefault(); falarSobreReceita(codigo); }
    else if (acao === "encomendar") { ev.preventDefault(); encomendarProduto(codigo); }
    else if (acao === "recarregar") { ev.preventDefault(); carregar(); }
    else if (acao === "voltar-vitrine") { ev.preventDefault(); voltarParaVitrine(); }
  });
}

/* =========================
📡 CARREGAR PRODUTOS
========================= */
/* =========================
💊 TARJA (CMED / ANVISA)
========================= */
/* P = preta (Portaria 344)  R = vermelha sob restrição
   V = vermelha              L = livre, isento de prescrição (MIP)
   Só informativo agora - não decide mais o bloqueio do carrinho (ver
   bloqueioPresencial/receitaRemota em mapearProduto). */
let _tarjas = null;   // Map<eanNumerico, "P"|"R"|"V"|"L">

const TARJA_ROTULO = {
  P: "Tarja preta — retenção de receita",
  R: "Tarja vermelha sob restrição",
  V: "Tarja vermelha — venda sob prescrição",
  L: "Isento de prescrição"
};

/* =========================
🏷️ OS NOMES DOS SUBFILTROS
=========================

Os rótulos da barra de subcategoria nascem do texto CRU: a categoria da
Lista da distribuidora quando existe, senão a categoria do PDV. É código
interno virando texto para o cliente — medido no catálogo de hoje, dava
"Gener/Similar S/Gt", "Etico", "Fr Geriatrica", "Perf/Aplic/Afericao",
"Varejo", e 64 chips rolando para o lado só em Higiene Pessoal.

Este arquivo guarda o que a LOJA escreveu por cima: o nome que o cliente
lê e o que ela decidiu esconder. Fica no mesmo lugar genérico onde a CMED
e a lista da distribuidora já moram (imagens-proxy, /referencias/:chave),
gravado pelo painel com a senha da loja e lido daqui sem chave nenhuma.

É de leitura pública e de propósito: não há nada aqui que não esteja na
tela da loja um segundo depois.

Falhar aqui não pode apagar a barra: sem o dicionário, cada rótulo volta
a ser o texto cru em Maiúsculas, que é como ele estava antes. */
const API_ROTULOS_SUB =
  "https://farmatech-imagens-proxy.zaureliojr.workers.dev/referencias/subcategorias";

let ROTULOS_SUB = null;

/* O QUE A LOJA ENSINOU À BUSCA.

   "tinta de cabelo vermelho" foi uma busca real que deu zero num dia
   em que a loja tinha 12 produtos exatos do que o cliente queria. Ela
   não achou porque o cliente diz "tinta" e o catálogo diz "Coloração"
   e "Tintura Capilar" — 323 produtos que a palavra do cliente não
   alcançava.

   Nenhuma regra automática resolve isso: é vocabulário de balcão, e
   quem sabe é a farmácia. Daí a lista vir do painel, da mesma tela
   onde ela já vê "Procuraram e não acharam" — o relatório vira a
   própria lista de trabalho.

   Mora no MESMO documento dos nomes dos subfiltros, e não numa chave
   nova: a rota de referências tem lista fechada de nomes, e cada nome
   novo custa uma republicação do worker à mão. Os dois são a mesma
   coisa — o que a loja escreveu por cima do que o PDV mandou. */
let SINONIMOS_BUSCA = null;

/* chaveRotulo() mora no familias.js, que o site e o painel carregam:
   a chave tem de ser a mesma nos dois. */

async function carregarRotulosSub() {

  /* Só onde existe a barra de subcategoria, que é a home. A página do
     produto, o carrinho, o encarte e a de políticas carregam o mesmo
     script.js e não têm essa barra — buscar o dicionário lá é uma ida
     à rede por nada, e o 400 de uma referência ainda não criada
     aparecia no console de todas elas. */
  /* Onde existe a barra de subcategoria (a home) ou o campo de busca.
     A página do produto e o carrinho carregam o mesmo script.js e não
     têm nenhum dos dois — buscar o dicionário lá é ida à rede por
     nada. */
  if (!document.getElementById("subfiltros") && !document.getElementById("busca")) {
    ROTULOS_SUB = {};
    SINONIMOS_BUSCA = {};
    return;
  }

  try {
    const resposta = await fetch(API_ROTULOS_SUB);
    if (!resposta.ok) throw new Error("HTTP " + resposta.status);
    const dados = await resposta.json();
    ROTULOS_SUB = (dados && dados.rotulos) || {};
    SINONIMOS_BUSCA = (dados && dados.sinonimos) || {};
  } catch (e) {
    /* Sem dicionário a barra continua como era: texto cru em
       Maiúsculas, e a busca sem os sinônimos. Nunca vazia, nunca
       quebrada. */
    ROTULOS_SUB = {};
    SINONIMOS_BUSCA = {};
  }
}

/* O que a loja escreveu para esta chave, ou nada. */
function rotuloEditado(chave) {
  return (ROTULOS_SUB && ROTULOS_SUB[chaveRotulo(chave)]) || null;
}

/* JUNTAR DOIS RÓTULOS NUM SÓ.

   "Gener/Similar S/Gt" são 823 produtos cujo nome não diz nada ao
   cliente, e a loja quer que eles contem dentro de "Genérico". Isso não
   é renomear: renomear daria dois chips com o mesmo nome, cada um com
   metade dos produtos.

   A ida é de um salto, mas quem aponta para quem é a loja, e nada
   impede que ela aponte A para B e B para A sem perceber. O limite de
   saltos é o que faz este laço terminar — e, ao parar num ciclo, ele
   devolve onde parou, que é um chip esquisito, nunca uma tela travada. */
function chaveFinalRotulo(chave) {

  let atual = chaveRotulo(chave);
  const vistos = new Set();

  for (let salto = 0; salto < 6; salto++) {
    if (vistos.has(atual)) break;
    vistos.add(atual);
    const destino = (ROTULOS_SUB && ROTULOS_SUB[atual] || {}).juntarCom;
    if (!destino) break;
    const proximo = chaveRotulo(destino);
    if (!proximo || proximo === atual) break;
    atual = proximo;
  }

  return atual;
}

/* A chave do subfiltro de um produto, já com o que a loja juntou. É a
   mesma conta nos dois lugares que precisam dela: montar os chips e
   decidir quem entra quando um chip está escolhido. Duas contas seria
   um chip que mostra 9 produtos e filtra 6. */
function chaveSubfiltro(p) {
  return chaveFinalRotulo(grupoSubBarra(p));
}

/* A FAMÍLIA que a loja mandou, quando mandou.

   "Aerossol" aparecia em Perfumaria e em Higiene Pessoal, e pertence à
   segunda. A regra é por RÓTULO e vale no catálogo inteiro: aerossol é
   higiene onde quer que ele esteja cadastrado.

   Devolve null quando não há regra, ou quando ela aponta para uma
   família que não existe mais — o que acontece se alguém renomear uma
   família no familias.js depois de a loja ter escolhido. Nesse caso
   vale a família de sempre, e não um buraco. */
function familiaMandadaPelaLoja(categoria, subcategoria) {

  if (!ROTULOS_SUB) return null;

  const regra = ROTULOS_SUB[chaveRotulo(subcategoria || categoria)];
  if (!regra || !regra.familia) return null;

  return FAMILIAS.find(f => f.id === regra.familia) || null;
}

async function carregarTarjas() {
  try {
    const resposta = await fetch(API_TARJAS);
    if (!resposta.ok) throw new Error("HTTP " + resposta.status);

    const { tarjas } = await resposta.json();
    const mapa = new Map();

    // o gerador já entrega cada EAN uma vez só, na tarja mais restritiva.
    // A ordem aqui garante isso de novo: se um EAN repetir, fica a pior,
    // e não a que aparecer por último no arquivo.
    const peso = { P: 4, R: 3, V: 2, L: 1 };
    Object.keys(tarjas || {}).forEach(codigo => {
      (tarjas[codigo] || []).forEach(ean => {
        if (peso[codigo] > (peso[mapa.get(ean)] || 0)) mapa.set(ean, codigo);
      });
    });

    _tarjas = mapa;
  } catch (e) {
    // Sem a tabela o site não para: cai na regra por categoria, que é
    // mais frouxa. O aviso fica no console para aparecer em teste.
    console.error("Tabela de tarjas não carregou; usando só a categoria.", e);
    _tarjas = null;
  }
}

function tarjaDe(ean) {
  if (!_tarjas) return "";
  const n = Number(String(ean || "").replace(/\D/g, ""));
  return n ? (_tarjas.get(n) || "") : "";
}

/* O "estoque" do FarmaxPDV já chegou aqui como número, como "S"/"N" e
   como célula vazia. Campo ausente ou ilegível vale como DISPONÍVEL: se
   um dia a coluna sumir da exportação, é melhor a loja vender do que a
   vitrine inteira aparecer esgotada.
   Fica aqui, e não em cada página, porque a grade e a página do produto
   precisam responder a mesma coisa sobre o mesmo item. */
function temEstoqueDe(estoque) {

  if (estoque === undefined || estoque === null || String(estoque).trim() === "") return true;

  const n = Number(String(estoque).replace(",", "."));
  if (!isNaN(n)) return n > 0;

  const t = String(estoque).trim().toUpperCase();
  if (["N", "NAO", "NÃO", "FALSE", "INDISPONIVEL"].includes(t)) return false;

  return true;
}

/* O export do padronizador só escreve o campo quando ele é VERDADEIRO:
   produto que não precisa de receita não recebe "confirmarReceita: false",
   ele simplesmente não tem a chave. Então ausência não é "não sei" — é
   "não", desde que o catálogo use o campo em algum lugar.

   Era essa leitura que fazia todo tarjado pedir receita: o teste era por
   produto (typeof === "boolean"), lia a ausência como desconhecido e
   voltava ao critério antigo, que é a tarja vermelha inteira.

   A pergunta certa é sobre o CATÁLOGO, não sobre o produto: se algum
   produto traz o campo, o padronizador está marcando, e quem não tem é
   porque não precisa. Se nenhum traz, o catálogo é anterior à mudança e
   aí sim vale o critério antigo — controle sanitário não pode ficar sem
   regra nenhuma enquanto o dado não chega. */
let catalogoMarcaConfirmarReceita = false;

/* A pergunta é "está marcado como esgotado?", e não "tem o campo?".
   Só o false explícito tira o produto da venda; undefined é ausência de
   informação e vale como disponível. É o que impede um produto guardado
   por uma versão anterior do site — ou um export sem a coluna — de
   sumir da loja inteira. Falhar vendendo é melhor que falhar escondendo. */
function semEstoque(p) {
  return p && p.temEstoque === false;
}

/* "Este produto precisa de receita, de qualquer forma?"

   Existe porque `exigeReceita`, no produto mapeado, quer dizer outra
   coisa: "não entra no carrinho", que hoje são só as listas A e B da
   Portaria 344. É o nome que o resto do código já usava, e a própria
   linha que o define avisa isso.

   O problema é que os dois lugares onde a home ESCOLHE o que mostrar —
   os destaques e a tira de ofertas — filtravam por `!p.exigeReceita`
   acreditando no nome. Tarja vermelha passava reto. Foi assim que
   Finasterida 5mg e Carvedilol 25mg, as duas tarja V, foram parar na
   primeira dobra do site com preço riscado.

   Anunciar medicamento sob prescrição ao público é o que a RDC 96/2008
   proíbe, e é a regra que o anunciar.js já aplica nas sugestões de
   campanha. A vitrine precisava da mesma.

   A união dos três campos é o que o Anunciar.exigeReceita calcula, só
   que aqui ela sai de graça: o mapearProduto já guardou as três
   decisões em cada produto.

   NÃO exclui medicamento isento de prescrição. O anunciar.js exclui,
   porque lá o destino é anúncio pago no Google e no Meta, onde a conta
   da farmácia é suspensa antes de alguém ler a regra. Aqui é a vitrine
   da própria loja, e uma farmácia que não mostra dipirona na home não é
   uma farmácia. */
function pedeReceita(p) {
  return !!(p && (p.exigeReceita || p.receitaRemota || p.confirmarReceita));
}


/* =========================
🏬 ESTOQUE DA REDE (site único)
========================= */
/* No site único das três unidades, o catálogo é o da principal. Quem
   ENTREGA, porém, é a unidade que o CEP do cliente escolheu (rede.js).

   Até 22/12/2026 o site mostrava a SOMA das três: o cliente via
   "disponível" um produto que só a Casa Grande tinha, o pedido caía na
   unidade dele e a mensagem dizia "Buscar na unidade: Casa Grande (8)".
   As lojas são longe uma da outra; ir buscar não é viável. Decisão da
   loja: cada cliente vê e compra só o que a unidade que o atende tem.

   O arquivo abaixo é gerado pelo GitHub (scripts/gerar-estoque-rede.mjs)
   com o estoque de cada unidade por EAN — só dos produtos que têm
   estoque em alguma unidade além da principal. Aqui ele vira:

     p.estoque            = o da unidade que atende
     p.estoquePorUnidade  = { slug: quantidade }

   Unidade que atende = a principal: vale o catálogo (mais novo que o
   arquivo). Outra unidade: vale o arquivo, e produto que não está nele
   é zero lá (o arquivo traz todo produto que essa unidade tem).

   Aplicado DEPOIS do cache, a cada carregamento, e de novo quando o CEP
   troca a unidade (evento "unidadeTrocada"). Só no site único
   (LojaAtual.rede()). Arquivo fora do ar, de outra rede ou com mais de
   um dia: ignorado, e vale o estoque da principal, como antes. */
const ESTOQUE_REDE_URL =
  "https://raw.githubusercontent.com/zaureliojr-bit/drogaria-site/main/dados/estoque-rede.json";
const ESTOQUE_REDE_VALIDADE_MS = 26 * 60 * 60 * 1000;
let ESTOQUE_REDE = null;

function numeroDeEstoque(v) {
  if (v === undefined || v === null || String(v).trim() === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : null;
}

async function aplicarEstoqueDaRede(lista) {
  const rede = typeof LojaAtual !== "undefined" && LojaAtual.rede && LojaAtual.rede();
  if (!rede) return;

  let dados;
  try {
    const r = await fetch(ESTOQUE_REDE_URL, { cache: "no-cache" });
    if (!r.ok) return;
    dados = await r.json();
  } catch (e) {
    return;
  }

  if (!dados || !Array.isArray(dados.unidades) || !dados.estoque) return;
  if (dados.unidades[0] !== rede[0]) return;
  const quando = Date.parse(dados.atualizado || "");
  if (!Number.isFinite(quando) || Date.now() - quando > ESTOQUE_REDE_VALIDADE_MS) return;

  ESTOQUE_REDE = dados;

  aplicarPrecoDaRede(lista, dados.precos);
  aplicarEstoqueDaUnidade(lista);
}

/* O estoque da unidade que atende, a partir do arquivo já carregado.
   Idempotente: guarda o estoque do catálogo (o da principal) em
   _estoqueCatalogo e sempre parte dele — roda de novo a cada troca de
   unidade sem acumular. */
function aplicarEstoqueDaUnidade(lista) {
  if (!ESTOQUE_REDE || typeof LojaAtual === "undefined") return;
  const dados = ESTOQUE_REDE;
  const atende = LojaAtual.slug();
  const indice = dados.unidades.indexOf(atende);
  if (indice < 0) return;   // unidade fora do arquivo: fica como está

  for (const p of lista) {
    if (p.encomenda) continue;
    if (!("_estoqueCatalogo" in p)) p._estoqueCatalogo = p.estoque;

    const q = dados.estoque[String(p.ean || "").replace(/\D/g, "")];
    const daPrincipal = numeroDeEstoque(p._estoqueCatalogo);

    const porUnidade = {};
    dados.unidades.forEach((u, i) => {
      porUnidade[u] = i === 0 ? (daPrincipal ?? (Array.isArray(q) ? q[0] || 0 : null)) : (Array.isArray(q) ? q[i] || 0 : 0);
    });
    p.estoquePorUnidade = porUnidade;

    /* Na principal vale o catálogo, como ele veio (campo ausente segue
       "não sei", que vale como disponível — ver temEstoqueDe). Nas
       outras, o arquivo é a única fonte: fora dele é zero. */
    const daUnidade = indice === 0 ? p._estoqueCatalogo : porUnidade[atende];
    p.estoque = daUnidade;
    p.temEstoque = temEstoqueDe(daUnidade);
  }
}

/* O CEP trocou a unidade: a vitrine passa a ser a dela — banners,
   encarte e promoções são de cada loja. */
document.addEventListener("unidadeTrocada", async () => {
  carregarBanners();
  carregarChamadaDoEncarte();
  if (typeof produtos === "undefined" || !produtos.length) return;
  await aplicarPromocoesDoPainel();
  reconciliarCarrinho({ silencioso: true });
  maisVendidos = escolherDestaques();
  renderCategoriasHome();
  aplicarFiltro();
  renderMaisVendidos();
  renderCarrinho();
  atualizarTotais();
});

/* O CEP trocou a unidade: o que ela tem é outro. Reaplica, tira do
   carrinho o que ela não tem e redesenha o que estiver na tela. */
document.addEventListener("unidadeTrocada", () => {
  if (!ESTOQUE_REDE || typeof produtos === "undefined" || !produtos.length) return;
  aplicarEstoqueDaUnidade(produtos);

  const antes = carrinho.map(i => i.nome);
  reconciliarCarrinho({ silencioso: true });
  const sairam = antes.filter(n => !carrinho.some(i => i.nome === n));
  if (sairam.length) {
    toast(sairam.length === 1
      ? `${sairam[0]} não tem na unidade que atende seu endereço e saiu do carrinho`
      : `${sairam.length} itens não têm na unidade que atende seu endereço e saíram do carrinho`);
  }

  if (el("produtos")) { maisVendidos = escolherDestaques(); aplicarFiltro(); renderMaisVendidos(); }
  renderCarrinho();
  atualizarTotais();
  document.dispatchEvent(new CustomEvent("estoqueDaUnidadeMudou"));
});

/* PREÇO DA REDE: o maior das três unidades.

   O preço devia ser o mesmo nas três, mas o cadastro diverge: a
   Oliveira com R$ 6,70 o que a Prudente vende a R$ 19,99 (abaixo do
   custo de R$ 12,79), ou R$ 0,01 num item de R$ 39,99. Como o catálogo
   do site é o da Oliveira, o erro dela ia direto para o cliente — e a
   unidade que atende, se não for a Oliveira, entregava no prejuízo.

   Regra: vale o MAIOR preço cobrado na rede (a promoção do Farmax conta
   como o preço daquela unidade), com o "de/por" da mesma unidade, para
   o desconto mostrado ser o que ela pratica de fato.

   Exceção: produto em promoção no Farmax da Oliveira (a principal) fica
   como está. A promoção dela é decisão da rede, não erro de cadastro —
   escolha da loja em 14/12/2026. As promoções do painel do site vêm
   depois (aplicarPromocoesDoPainel) e continuam valendo também.

   A principal vem do catálogo (mais novo que o arquivo); as outras, do
   arquivo. Idempotente: guarda o preço do catálogo em _precoCatalogo e
   sempre parte dele. */
function aplicarPrecoDaRede(lista, precos) {
  if (!precos || typeof precos !== "object") return;
  const cobrado = (venda, promo) => (promo > 0 && promo < venda ? promo : venda);

  for (const p of lista) {
    const pares = precos[String(p.ean || "").replace(/\D/g, "")];
    if (!Array.isArray(pares)) continue;

    if (!p._precoCatalogo) {
      p._precoCatalogo = { venda: p.precoOriginal, promo: p.emOferta ? p.preco : 0 };
    }
    let venda = Number(p._precoCatalogo.venda) || 0;
    let promo = Number(p._precoCatalogo.promo) || 0;
    if (promo > 0 && promo < venda) continue;   // promoção da Oliveira: mantém

    pares.slice(1).forEach((par) => {
      if (!Array.isArray(par)) return;
      const v = Number(par[0]) || 0;
      const pr = Number(par[1]) || 0;
      if (v > 0 && cobrado(v, pr) > cobrado(venda, promo)) { venda = v; promo = pr; }
    });

    const emOferta = promo > 0 && promo < venda;
    p.precoOriginal = venda;
    p.preco = emOferta ? promo : venda;
    p.emOferta = emOferta;
    p.desconto = emOferta ? descontoPercent(venda, promo) : 0;
    p.descontoSuspeito = emOferta && p.desconto >= DESCONTO_IMPLAUSIVEL;
  }
}

/* Para a equipe da unidade que atende: o item que ELA não tem, e onde
   tem. Desde que o site vende só o estoque da unidade, isto quase nunca
   aparece — fica para o caso de o arquivo envelhecer entre o carrinho e
   o pedido. Vazio quando a própria unidade tem, ou fora do site único. */
function ondeBuscarNaRede(item) {
  if (!ESTOQUE_REDE || typeof LojaAtual === "undefined") return "";
  const ean = String(item.ean || "").replace(/\D/g, "");
  const p = produtos.find(x => String(x.ean || "").replace(/\D/g, "") === ean);
  const por = p && p.estoquePorUnidade;
  if (!por) return "";
  const atende = LojaAtual.slug();
  if ((por[atende] || 0) >= (item.qtd || 1)) return "";
  const outras = ESTOQUE_REDE.unidades
    .filter(u => u !== atende && (por[u] || 0) > 0)
    .map(u => `${(ESTOQUE_REDE.nomes && ESTOQUE_REDE.nomes[u]) || u} (${por[u]})`);
  return outras.length ? `Buscar na unidade: ${outras.join(", ")}` : "";
}

function mapearProduto(p) {
  const venda = Number(String(p.precoVenda || 0).replace(",", "."));
  const promo = Number(String(p.precoPromocao || 0).replace(",", "."));
  const emOferta = promo > 0 && promo < venda;

  /* O nome como o cliente lê, e a prateleira certa (nomes.js e
     roteamento.js). O original fica guardado: é dele que sai a URL do
     produto, e a busca procura nos dois. */
  const nomeOriginal = p.nome || p.descricao;
  const nome = typeof Nomes !== "undefined" ? Nomes.normalizar(nomeOriginal) : nomeOriginal;
  const categoria = typeof Roteamento !== "undefined"
    ? Roteamento.categoriaDaVitrine(p.categoria, nome)
    : p.categoria;

  const familia = familiaMandadaPelaLoja(p.categoria, p.subcategoria)
    || familiaDe(categoria);
  // O padronizador passou a gravar a tarja no próprio produtos.json. Quando
  // ela vem de lá, o tarjas.json não é consultado — e assim que todo o
  // catálogo estiver exportado com o campo, aquele arquivo pode ser apagado.
  const tarja = p.tarja || tarjaDe(p.ean);

  // Retenção de receita sempre presencial (Portaria 344, listas A/B) - tira
  // do carrinho e manda para o WhatsApp. A categoria SOMA bloqueios: nada
  // que já era bloqueado volta a ser vendido porque o produto não bateu
  // com a lista de substâncias do padronizador.
  // Só as listas A/B da Portaria 344 ficam fora do carrinho: elas exigem
  // receita retida e dispensação presencial, e isso não é escolha da loja.
  //
  // A tarja preta entra aqui como rede de segurança. O padronizador só
  // marca bloqueioPresencial quando reconhece a substância; quando o
  // cruzamento com a CMED falha, um Dimorf ou um Concerta passaria batido.
  // A tarja vem do tarjas.json, por outro caminho, e não depende disso.
  /* As três decisões de receita saíram para receita.js, que roda sem
     navegador e tem teste. Era aqui que estava a regra que travava
     remédio de venda livre no carrinho. */
  const receita = Receita.decidirReceita(
    { tarja, descricao: p.descricao,
      bloqueioPresencial: p.bloqueioPresencial,
      receitaRemota: p.receitaRemota, confirmarReceita: p.confirmarReceita },
    { trava: TRAVA_RECEITA,
      familiaExigeReceita: !!familia.receita,
      /* A categoria vem do PDV da própria farmácia. É a classificação
         que ela mantém no Farmax, e vale como fonte: quando o cadastro
         por EAN falha, isto ainda sabe que o remédio é controlado. */
      categoriaControlada: String(p.categoria || "").toUpperCase() === "ETICO CONTROLADO",
      catalogoMarcaConfirmar: catalogoMarcaConfirmarReceita }
  );

  const bloqueioPresencial = receita.bloqueioPresencial;
  const precisaDeReceita = receita.precisaDeReceita;
  const confirmarReceita = receita.confirmarReceita;

  return {
    tarja,
    tarjaNome: TARJA_ROTULO[tarja] || "",
    codigo: p.codigo,
    ean: p.ean,
    nome,
    nomeOriginal,
    marca: p.marca || "",
    laboratorio: p.laboratorio || "",
    /* A categoria já roteada: dentro de "Cabelo", o subfiltro passa a
       dizer "Shampoo" e "Condicionador" em vez de "Perfumaria". */
    categoria: categoria || "",
    // Filtro dentro da família (ver subfiltros) - só quem a Lista da
    // distribuidora trouxer tem; o resto do catálogo fica sem.
    subcategoria: p.subcategoria || "",

    familia: familia.id,
    familiaNome: familia.nome,
    // "exigeReceita" aqui quer dizer "não entra no carrinho" — é o nome que
    // o resto do código já usava. Hoje só as listas A/B caem nele.
    exigeReceita: bloqueioPresencial,
    // precisa de receita, mas vende pelo site com conferência antes do envio.
    // Continua sendo o que mostra "Com receita" no card e na página do
    // produto: a informação de que o remédio exige receita segue valendo
    // para a tarja vermelha inteira.
    receitaRemota: precisaDeReceita,

    // recorte menor: só estes obrigam o cliente a confirmar o envio da
    // foto da receita antes de fechar o pedido
    confirmarReceita,
    controleEspecial: p.controleEspecial || "",
    tipoReceita: p.tipoReceita || "",

    /* Ficha técnica. Tudo isto já vinha da CMED pelo padronizador e
       parava no arquivo sem ninguém mostrar — é informação de bula, não
       propaganda, e é o que separa uma farmácia de uma loja qualquer
       vendendo caixa. */
    substancia: p.substancia || "",
    classeTerapeutica: p.classeTerapeutica || "",
    classeFarmacologica: p.classeFarmacologica || "",
    subgrupoFarmacologico: p.subgrupoFarmacologico || "",
    registroAnvisa: p.registroAnvisa || "",
    ehMedicamento: !!familia.medicamento,
    temSeloGenerico: CATS_COM_SELO_GENERICO.includes(chaveCategoria(p.categoria)),

    preco: emOferta ? promo : venda,
    precoOriginal: venda,
    emOferta,
    desconto: emOferta ? descontoPercent(venda, promo) : 0,

    /* O preço continua sendo o de promoção; o que esta marca tira é a
       comparação com um "de" que a loja não consegue sustentar (ver
       DESCONTO_IMPLAUSIVEL, no alto do arquivo). Por isso ela é um
       campo à parte, e não um emOferta falso: desligar o emOferta
       devolveria o preço de tabela ao cliente — cobraria R$ 227,50 por
       causa de uma correção de vitrine. */
    descontoSuspeito: emOferta && descontoPercent(venda, promo) >= DESCONTO_IMPLAUSIVEL,

    estoque: p.estoque,

    // Duas informações diferentes, e a distinção importa:
    //   temEstoque = false  -> não dá para comprar agora
    //   encomenda  = true   -> não veio na planilha desta importação, mas
    //                          a loja consegue trazer se o cliente pedir
    // Um item que veio na planilha zerado de propósito (descontinuado)
    // tem temEstoque falso e encomenda falso: fica visível e honesto,
    // sem prometer uma encomenda que não vai acontecer.
    temEstoque: p.encomenda === true ? false : temEstoqueDe(p.estoque),
    encomenda: p.encomenda === true,

    imagem: p.imagem || "",
    tipoImg: tipoImagemProduto(p.descricao, p.categoria),

    /* Só o nome, sem acento. A pontuação de relevância compara
       contra ele para saber se a palavra está no NOME do produto ou
       só na categoria dele — "cabelo" tem de trazer o shampoo antes
       do esmalte que só mora na mesma família. */
    nomeNormalizado: normalizar(p.nome || p.descricao || ""),

    /* ÍNDICE DE BUSCA: nome + marca + laboratório + EAN + ONDE O
       PRODUTO ESTÁ.

       A família, a categoria do PDV e a subcategoria entraram aqui
       depois de uma busca real que deu zero: "tinta de cabelo
       vermelho". A loja tinha 12 produtos exatos, e nenhum deles
       escreve "cabelo" no nome — são "Coloração Maxton 06.66 Vermelho
       Cereja". A palavra "cabelo" só existia no nome da FAMÍLIA, que
       a busca não enxergava.

       Com isto, "fralda para bebê", "absorvente noturno" e "creme
       para o rosto" saem do zero também — medidos no catálogo de
       hoje. */
    busca: normalizar([
      p.nome, p.descricao, p.marca, p.laboratorio, p.ean,
      familia.nome, p.categoria, p.subcategoria
    ].filter(Boolean).join(" "))
  };
}

/* guarda o catálogo já mapeado, para não rebaixar 3 MB ao ir e voltar
   da página de produto. Falha em silêncio se não couber. */
function lerCache() {
  try {
    const bruto = sessionStorage.getItem(CACHE_CHAVE);
    if (!bruto) return null;
    const { quando, lista } = JSON.parse(bruto);
    if (!Array.isArray(lista) || !lista.length) return null;
    if (Date.now() - quando > CACHE_MINUTOS * 60000) return null;
    return lista;
  } catch (e) {
    return null;
  }
}

function gravarCache(lista) {
  try {
    sessionStorage.setItem(CACHE_CHAVE, JSON.stringify({ quando: Date.now(), lista }));
  } catch (e) {
    console.info("Catálogo não coube no cache do navegador; seguindo sem ele.");
  }
}

/* A central só complementa fotos ausentes; nunca altera estoque, preço
   ou o catálogo salvo. O índice contém apenas EANs aprovados. */
const CENTRAL_IMAGENS_URL = "https://drogalink-imagens-proxy.zaureliojr.workers.dev";
function temFotoPropriaCentral(p) {
  const foto = String(p.imagem || "").trim();
  return /^https:\/\/[^\s]+$/i.test(foto) && !/\/sem-imagem(?:-neutra)?\./i.test(foto);
}
function combinarImagensCentral(lista, eans) {
  const aprovados = new Set(eans.filter(ean => typeof ean === "string" && /^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(ean)));
  return lista.map(p => {
    const ean = String(p.ean || "");
    return !temFotoPropriaCentral(p) && aprovados.has(ean)
      ? { ...p, imagem: CENTRAL_IMAGENS_URL + "/image/" + ean }
      : p;
  });
}
async function aplicarImagensCentral(lista) {
  try {
    if (!lista.some(p => !temFotoPropriaCentral(p))) return lista;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1800);
    try {
      const response = await fetch(CENTRAL_IMAGENS_URL + "/library/index", { signal: controller.signal, credentials: "omit" });
      if (!response.ok) return lista;
      const data = await response.json();
      return Array.isArray(data.eans) ? combinarImagensCentral(lista, data.eans) : lista;
    } finally { clearTimeout(timer); }
  } catch { return lista; }
}

async function carregar() {
  const container = el("produtos");
  mostrarLoader(true);

  try {
    let lista = lerCache();

    if (!lista) {
      // as duas descidas em paralelo: a tarja precisa estar na mão antes
      // de mapear os produtos, senão o bloqueio sai errado.
      const [resposta] = await Promise.all([
        fetch(API_PRODUTOS), carregarTarjas(), carregarRotulosSub()
      ]);
      if (!resposta.ok) throw new Error("HTTP " + resposta.status);

      const dados = await resposta.json();

      const crus = (dados.produtos || []).filter(p => p && p.ean && p.descricao);

      // precisa ser decidido ANTES de mapear: o mapearProduto consulta
      // esta resposta produto a produto
      catalogoMarcaConfirmarReceita = crus.some(p => p.confirmarReceita === true);

      /* O vocabulário para consertar letra quebrada sai do catálogo
         inteiro (ver nomes.js), então vem antes do primeiro nome. */
      if (typeof Nomes !== "undefined") Nomes.prepararVocabulario(crus.map(p => p.nome || p.descricao));

      lista = crus.map(mapearProduto);

      gravarCache(lista);
    }

    /* Site único: soma o estoque das outras unidades (ver
       aplicarEstoqueDaRede) ANTES de a lista virar `produtos`. A página
       de produto começa a desenhar no instante em que `produtos` tem
       itens; somar depois a deixaria mostrar "esgotado" por um momento.
       E antes do reconciliarCarrinho, que limita quantidades. */
    const comImagens = await aplicarImagensCentral(lista);
    await aplicarEstoqueDaRede(comImagens);
    produtos = comImagens;
    if (!produtos.length) throw new Error("Lista de produtos vazia");

    /* A camada de promoção entra DEPOIS do cache, e não dentro dele.

       O cache guarda o catálogo já mapeado, para a navegação não baixar
       seis mil produtos a cada página. Se a promoção fosse aplicada
       antes de gravar, ela ficaria congelada junto: a loja tiraria uma
       promoção no painel e o cliente continuaria vendo o preço velho
       até o cache vencer. Aplicando por cima a cada carregamento, o
       preço promocional é sempre o de agora, e o cache continua
       poupando o download. */
    await aplicarPromocoesDoPainel();

    reconciliarCarrinho();

    maisVendidos = escolherDestaques();

    gerarFiltros();
    /* A fileira de ladrilhos saiu daqui: virou a folha da aba
       Categorias (ver familiasParaNavegar). */
    renderCategoriasHome();
    aplicarFiltro();
    renderMaisVendidos();
    renderCarrinho();
    atualizarTotais();

    document.dispatchEvent(new CustomEvent("produtosProntos", { detail: { ok: true } }));
  } catch (e) {
    console.error("Erro ao carregar produtos", e);
    if (container) {
      container.style.display = "grid";
      container.innerHTML = `
        <div class="aviso-vazio">
          <p>Não foi possível carregar os produtos.</p>
          <p class="aviso-vazio-sub">Confira sua conexão e tente de novo.</p>
          <button class="btn-buscar" data-acao="recarregar">Tentar novamente</button>
        </div>
      `;
    }
    document.dispatchEvent(new CustomEvent("produtosProntos", { detail: { ok: false } }));
  } finally {
    mostrarLoader(false);
  }
}

/* sorteio determinístico: muda por dia, não a cada carregamento */
function amostraDoDia(lista, quantos) {
  const hoje = new Date();
  let semente = hoje.getFullYear() * 10000 + (hoje.getMonth() + 1) * 100 + hoje.getDate();
  const rnd = () => {
    semente = (semente * 1103515245 + 12345) % 2147483648;
    return semente / 2147483648;
  };
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia.slice(0, quantos);
}

/* =========================
⭐ O QUE A HOME MOSTRA EM "DESTAQUES"
=========================

   Era um sorteio. `amostraDoDia` embaralhava o catálogo inteiro e
   pegava 12 — e o bloco chamava-se "Destaques da semana", que promete
   curadoria. No site publicado, os dois primeiros que o cliente via
   eram Esmalte Impala R$ 4,99 e sandália Havaiana R$ 44,99.

   Quem chega procurando farmácia e vê esmalte e chinelo conclui que
   não é aqui, e vai embora antes de buscar — que é exatamente o degrau
   onde o funil perde 67%.

   A ESCOLHA, EM TRÊS CAMADAS

   1. o que a loja PÔS EM PROMOÇÃO, da maior para a menor — é a única
      curadoria humana que existe hoje no sistema, e estava sendo
      ignorada aqui;
   2. o resto, UM DE CADA FAMÍLIA por vez. É o que troca "três esmaltes"
      por "um de cada coisa" e faz a fileira ler como farmácia completa:
      remédio, higiene, infantil, pele, perfumaria;
   3. dentro de cada família, o sorteio do dia continua — a vitrine
      precisa mudar de um dia para o outro sem mudar a cada F5.

   QUEM NÃO ENTRA, NUNCA

   Produto que precisa de receita (ver pedeReceita), que está sem
   estoque, ou cujo desconto é implausível.

   A FOTO É PREFERÊNCIA, NÃO EXIGÊNCIA

   Quem tem foto vem primeiro, porque a caixa cinza de "sem imagem"
   repetida num bloco de destaque lê como "não carregou". Mas exigir
   foto deixaria a fileira VAZIA numa farmácia recém-instalada, cujo
   catálogo ainda não passou pelo casamento de imagens — e vitrine sem
   destaque nenhum é pior que destaque sem foto.

   QUANDO HOUVER VENDA DE VERDADE

   O worker já soma unidades por EAN a partir de pedido_itens — é o que
   alimenta o relatório do painel. Quando essa lista virar rota pública,
   ela entra como camada 0, antes da promoção, e o resto daqui continua
   valendo como complemento. */
function escolherDestaques(quantos = 12) {

  const elegivel = (p) =>
    !pedeReceita(p) && !semEstoque(p) && !p.descontoSuspeito;

  const candidatos = produtos.filter(elegivel);

  /* Foto na frente, em qualquer empate. */
  const comFotoAntes = (a, b) => (b.imagem ? 1 : 0) - (a.imagem ? 1 : 0);

  const emPromocao = candidatos
    .filter(p => p.emOferta)
    .sort((a, b) => comFotoAntes(a, b) || b.desconto - a.desconto);

  /* Um balde por família, cada um já na ordem do dia — e, dentro do
     dia, os que têm foto antes. */
  const baldes = new Map();
  amostraDoDia(candidatos.filter(p => !p.emOferta), candidatos.length)
    .forEach((p) => {
      if (!baldes.has(p.familia)) baldes.set(p.familia, []);
      baldes.get(p.familia).push(p);
    });
  baldes.forEach((fila) => fila.sort(comFotoAntes));

  const escolhidos = emPromocao.slice(0, Math.ceil(quantos / 2));
  const jaEscolhido = new Set(escolhidos.map(p => p.codigo));

  /* Rodízio: tira um de cada família, dá a volta, tira outro. Enquanto
     houver família com produto sobrando, ninguém repete família antes
     de todas aparecerem uma vez. */
  /* No máximo dois por família, e a fileira pode terminar mais curta
     que o pedido.

     Sem esse teto, o rodízio dá a primeira volta com um de cada e
     depois volta a encher com quem tem mais produto — que no catálogo
     real é esmalte, com oito. A fileira acabaria de novo cheia de
     esmalte, só que depois de uma primeira volta bonita. Nove produtos
     variados valem mais que doze com um terço da mesma coisa. */
  /* Perfumaria e beleza são o forte da rede: entram primeiro em cada
     volta e podem ter uma vaga a mais. */
  const DESTAQUE = ["perfumaria", "beleza", "cabelo", "pele"];
  const MAX_POR_FAMILIA = 2;
  const tetoDe = (fam) => DESTAQUE.includes(fam) ? MAX_POR_FAMILIA + 1 : MAX_POR_FAMILIA;
  const posicao = (fam) => { const i = DESTAQUE.indexOf(fam); return i < 0 ? DESTAQUE.length : i; };

  const filas = [...baldes.entries()]
    .sort((a, b) => posicao(a[0]) - posicao(b[0]))
    .map(([fam, fila]) => ({ fila, teto: tetoDe(fam) }));
  let rodada = 0;
  while (escolhidos.length < quantos
         && rodada < MAX_POR_FAMILIA + 1
         && filas.some(f => f.fila.length > rodada && f.teto > rodada)) {
    for (const { fila, teto } of filas) {
      if (escolhidos.length >= quantos) break;
      if (rodada >= teto) continue;
      const p = fila[rodada];
      if (!p || jaEscolhido.has(p.codigo)) continue;
      escolhidos.push(p);
      jaEscolhido.add(p.codigo);
    }
    rodada++;
  }

  return escolhidos;
}

/* O catálogo é reimportado do FarmaxPDV; o carrinho fica no navegador.
   Sem isto, quem volta depois de um reajuste vê (e pede) o preço antigo. */
function reconciliarCarrinho({ silencioso = false } = {}) {
  if (!carrinho.length) return;

  const antes = carrinho.length;
  let mudouPreco = 0;
  let cortouQtd = 0;

  carrinho = carrinho.reduce((acc, item) => {
    const p = produtos.find(x => String(x.codigo) === String(item.codigo));
    if (!p) return acc;                                     // saiu do catálogo
    /* Mesmo código e outro código de barras é outro produto: o código é
       de cada sistema. Sem isto, o item trocaria de produto calado. */
    if (item.ean && p.ean && String(item.ean) !== String(p.ean)) return acc;
    if (BLOQUEAR_CONTROLADOS && p.exigeReceita) return acc;  // passou a exigir receita
    // Sem esta linha a correção seria só de fachada: o card pararia de
    // oferecer o produto, mas quem já tinha ele no carrinho de ontem
    // fecharia o pedido do mesmo jeito.
    if (semEstoque(p)) return acc;                          // acabou o estoque

    if (Number(item.preco) !== Number(p.preco)) mudouPreco++;

    /* A quantidade também envelhece. O carrinho fica guardado no
       aparelho: quem montou 5 unidades ontem, quando havia 5, não pode
       fechar o pedido hoje com 5 se a extração da manhã diz 2. O item
       continua no carrinho — só desce para o que existe. */
    const qtd = Estoque.ajustarQuantidade(p, item.qtd);
    if (qtd !== Number(item.qtd)) cortouQtd++;

    // relê tudo do catálogo, e não do que estava salvo: é isto que
    // preenche o EAN nos carrinhos guardados antes de ele existir aqui
    acc.push({ codigo: p.codigo, ean: p.ean, nome: p.nome, preco: p.preco, imagem: p.imagem, qtd });
    return acc;
  }, []);

  const removidos = antes - carrinho.length;
  if (removidos || mudouPreco || cortouQtd) {
    salvar();
    if (silencioso) return;
    const partes = [];
    if (mudouPreco) partes.push(`${mudouPreco} ${mudouPreco > 1 ? "preços atualizados" : "preço atualizado"}`);
    if (cortouQtd) partes.push(`${cortouQtd} ${cortouQtd > 1 ? "quantidades ajustadas" : "quantidade ajustada"} ao estoque`);
    if (removidos) partes.push(`${removidos} ${removidos > 1 ? "itens saíram" : "item saiu"} do carrinho`);
    toast(partes.join(" · "));
  }
}

/* =========================
🏷️ FILTROS POR FAMÍLIA
========================= */
function familiasComProdutos() {
  const contagem = new Map();
  produtos.forEach(p => contagem.set(p.familia, (contagem.get(p.familia) || 0) + 1));

  return [...FAMILIAS, FAMILIA_OUTROS]
    .filter(f => contagem.has(f.id))
    .map(f => ({ ...f, total: contagem.get(f.id) }));
}

function gerarFiltros() {
  const container = el("filtros");
  if (!container) return;

  const temOferta = produtos.some(p => p.emOferta);

  container.innerHTML = [
    `<button data-acao="filtrar" data-familia="todas" data-categoria="todas" class="ativo">
       ${icone("home", 13)}Todos
     </button>`,
    temOferta
      ? `<button data-acao="ofertas" data-categoria="ofertas" class="chip-ofertas">
           ${icone("tag", 13)}Ofertas
         </button>`
      : "",
    ...familiasComProdutos().map(f => `
      <button data-acao="filtrar" data-familia="${esc(f.id)}" data-categoria="${esc(f.id)}">
        ${esc(f.nome)}
      </button>`)
  ].join("");

  // os chips acabaram de nascer: recalcula o tamanho do polegar da barra
  if (_atualizarBarraFiltros) _atualizarBarraFiltros();
}

/* =========================
↔️ BARRA DE ROLAGEM DOS FILTROS
A barra nativa dos navegadores é "overlay": no celular ela só aparece
enquanto o dedo arrasta e some logo em seguida, então o cliente não
descobre que existem mais categorias fora da tela. Esta aqui fica
sempre visível quando há transbordo, acompanha a rolagem e pode ser
arrastada com o mouse.
========================= */
function ligarBarraFiltros() {
  return ligarBarraDeRolagem(el("filtros"), el("filtrosBarra"), el("filtrosThumb"));
}

/* A mecânica em si, separada para servir também aos carrosséis de
   produto ("Destaques da semana", "Mais de ..."). Lá o problema é o
   mesmo dos filtros: a barra nativa está escondida por CSS e, no
   celular, ela é overlay — aparece durante o arrasto e some depois.
   Sem uma barra desenhada, o cliente não descobre que existem mais
   produtos para o lado. */
function ligarBarraDeRolagem(trilho, barra, polegar) {
  if (!trilho || !barra || !polegar) return;

  function atualizar() {
    const transbordo = trilho.scrollWidth - trilho.clientWidth;

    // sem categoria escondida não há o que rolar: esconde a barra
    if (transbordo <= 1) {
      barra.classList.remove("ativa");
      return;
    }
    barra.classList.add("ativa");

    const larguraTrilho = barra.clientWidth;
    const proporcao = trilho.clientWidth / trilho.scrollWidth;
    const larguraPolegar = Math.max(26, Math.round(larguraTrilho * proporcao));
    const avanco = trilho.scrollLeft / transbordo;              // 0 → 1
    const deslocamento = Math.round((larguraTrilho - larguraPolegar) * avanco);

    polegar.style.width = larguraPolegar + "px";
    polegar.style.transform = `translateX(${deslocamento}px)`;
  }

  trilho.addEventListener("scroll", atualizar, { passive: true });
  window.addEventListener("resize", atualizar);

  // arrastar a barra rola os filtros junto
  let arrastando = false;

  function moverPara(clienteX) {
    const caixa = barra.getBoundingClientRect();
    const larguraPolegar = polegar.offsetWidth;
    const util = caixa.width - larguraPolegar;
    if (util <= 0) return;

    const pos = clienteX - caixa.left - larguraPolegar / 2;
    const avanco = Math.min(1, Math.max(0, pos / util));
    trilho.scrollLeft = avanco * (trilho.scrollWidth - trilho.clientWidth);
  }

  barra.addEventListener("pointerdown", ev => {
    arrastando = true;
    barra.classList.add("arrastando");
    barra.setPointerCapture(ev.pointerId);
    moverPara(ev.clientX);
  });

  barra.addEventListener("pointermove", ev => {
    if (arrastando) moverPara(ev.clientX);
  });

  const soltar = ev => {
    if (!arrastando) return;
    arrastando = false;
    barra.classList.remove("arrastando");
    if (ev.pointerId != null && barra.hasPointerCapture(ev.pointerId)) {
      barra.releasePointerCapture(ev.pointerId);
    }
  };

  barra.addEventListener("pointerup", soltar);
  barra.addEventListener("pointercancel", soltar);

  atualizar();
  return atualizar;
}

/* Coloca uma barra de rolagem embaixo de cada carrossel de produtos que
   ainda não tenha uma.

   É chamada depois de cada render porque os carrosséis nascem em
   momentos diferentes: os destaques na carga, as seções de categoria
   conforme o cliente rola, e os relacionados só na página de produto.
   Marcar o trilho com dataset.barraLigada deixa a função repetível —
   chamar duas vezes no mesmo carrossel não cria barra duplicada.

   A barra também se atualiza quando o carrossel muda de tamanho, o que
   acontece quando as fotos terminam de carregar e empurram a largura. */
function ligarBarrasDosCarrosseis(raiz = document) {
  raiz.querySelectorAll(".scroll-horizontal").forEach(trilho => {
    if (trilho.dataset.barraLigada) return;
    trilho.dataset.barraLigada = "1";

    const barra = document.createElement("div");
    barra.className = "scroll-barra";
    barra.setAttribute("aria-hidden", "true");

    const polegar = document.createElement("span");
    polegar.className = "scroll-barra-thumb";
    barra.appendChild(polegar);

    trilho.insertAdjacentElement("afterend", barra);

    const atualizar = ligarBarraDeRolagem(trilho, barra, polegar);

    if (atualizar && typeof ResizeObserver !== "undefined") {
      new ResizeObserver(atualizar).observe(trilho);
    }
  });
}

let _atualizarBarraFiltros = null;

function marcarChipAtivo(chave) {
  document.querySelectorAll("#filtros button").forEach(btn => {
    btn.classList.toggle("ativo", btn.dataset.categoria === chave);
  });
}

function filtrarCategoria(familiaId) {
  catalogoCompleto = false;
  resetarFiltrosAvancados();
  categoriaAtual = familiaId || "todas";
  // Subcategoria é filha da família - trocar de família sem zerar isto
  // deixava "Fita" (de Fralda) ativa depois de entrar em Capilar, onde
  // não existe, e nenhum produto batia o filtro escondido.
  subcategoriaAtual = "todas";
  modoOfertas = false;
  produtosDaOferta = null;
  termoBusca = "";
  const campoBusca = el("busca");
  if (campoBusca) campoBusca.value = "";

  marcarChipAtivo(categoriaAtual);
  aplicarFiltro();
  sincronizarEndereco();

  if (categoriaAtual !== "todas") {
    rolarParaResultados();
  }
}

/* =========================
🏷️ SUBCATEGORIA (dentro da família)
A subcategoria da DPC (ver extrairCategoria.js no padronizador) é a
mais específica, mas só quem a Lista da distribuidora trouxer tem.
Pra família não ficar sem separação nenhuma na maioria do catálogo,
quem não tem subcategoria cai de volta na própria categoria do PDV
(ex.: dentro de Perfumaria, sem dado da distribuidora ainda separa em
Perfume/Desodorante/Talco, que é a categoria de cada produto). Só com
2+ grupos diferentes é que vale mostrar a barra - família com uma
categoria só (ex.: receita, hoje com só ETICO CONTROLADO) não ganha
filtro nenhum, "Todas" e o único chip seriam a mesma coisa.
Calculada a cada troca de família, não guardada junto com FAMILIAS: a
divisão muda a cada publicação, diferente da família, que é fixa no
código.
========================= */
function grupoSubBarra(p) {

  /* EM MEDICAMENTO, O GRUPO FARMACOLÓGICO GANHA.

     Os 1.930 remédios que cruzaram com a CMED passam a se agrupar por
     para que servem, e não por como a farmácia os compra. Os outros
     1.304 continuam na classe do PDV — foi a escolha da loja, e é a
     que não esconde produto nenhum: a barra mistura dois critérios,
     mas ninguém some num balde "Outros".

     Vale só onde a família é de medicamento. Em Higiene Pessoal a
     CMED classifica 2 produtos em 2.085, e deixar esses dois virarem
     grupo próprio seria uma prateleira de duas unidades ao lado de
     uma de mil. */
  if (p.ehMedicamento) {
    const grupo = grupoFarmacologico(p.classeTerapeutica);
    if (grupo) return grupo;
  }

  return p.subcategoria || p.categoria || "";

}

/* tituloCaso() mora no familias.js, junto da chaveRotulo: o nome
   automático tem de ser o mesmo no site e no painel. */

function subcategoriasComProdutos() {
  if (categoriaAtual === "todas") return [];

  /* JUNTA pela chave normalizada, não pelo texto cru.

     O catálogo de hoje tem "Creme De Tratamento" e "Creme Tratamento"
     na mesma família, e a barra mostrava os dois como se fossem
     coisas diferentes. A normalização é a mesma que o painel usa para
     gravar o nome editado — se as duas divergirem, a loja renomeia um
     rótulo e o site continua mostrando o outro. */
  const contagem = new Map();

  produtos.forEach(p => {
    if (p.familia !== categoriaAtual) return;
    const cru = grupoSubBarra(p);
    if (!cru) return;
    /* Já com o que a loja juntou: o produto de "Gener/Similar S/Gt"
       conta dentro de "Genérico" se foi para lá. */
    const chave = chaveSubfiltro(p);
    if (!chave) return;

    const atual = contagem.get(chave) || { total: 0, grafias: new Map() };
    atual.total++;
    /* Guarda COMO cada produto escreveu, para o nome automático do
       chip juntado ser a grafia mais comum e não a chave normalizada:
       entre "Creme De Tratamento" (99) e "Creme Tratamento" (3), o
       cliente lê a de 99. Sem isto o chip sairia "Creme Tratamento",
       porque a normalização tira o "de". */
    atual.grafias.set(cru, (atual.grafias.get(cru) || 0) + 1);
    contagem.set(chave, atual);
  });

  const grafiaMaisComum = (grafias) =>
    [...grafias.entries()].sort((a, b) => b[1] - a[1])[0][0];

  const familia = FAMILIAS.find(f => f.id === categoriaAtual);

  const lista = [...contagem.entries()].map(([chave, dados]) => {
    const editado = rotuloEditado(chave);
    const total = dados.total;
    return {
      chave,
      nome: (editado && editado.nome) || rotuloDeExibicao(grafiaMaisComum(dados.grafias)),
      total,
      oculto: !!(editado && editado.oculto),
      /* O rótulo que REPETE o nome da família não filtra nada: dentro
         de Higiene Pessoal, o chip "Higiene Pessoal" tinha 1.201 de
         1.201 produtos. É o "Todas" com outro nome, e some sozinho —
         sem a loja precisar esconder um por um. */
      ehAFamilia: !!familia && chaveRotulo(familia.nome) === chave
    };
  });

  const visiveis = lista
    .filter(s => !s.oculto && !s.ehAFamilia)
    .sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, "pt-BR"))
    /* TETO DE OITO.

       Esta é a regra que faz a barra existir. Sem ela o catálogo de
       hoje dá 61 chips em Higiene Pessoal e 93 em Outros — 276 no
       total, rolando para o lado. Isso não é filtro, é parede, e
       nenhuma quantidade de renomear conserta.

       Oito porque os oito maiores cobrem de 84% a 100% dos produtos
       de cada família (Higiene Pessoal é a exceção, com 58%): quem
       procura pelo subfiltro encontra, e quem procura pelo resto usa a
       busca, que é melhor para isso de qualquer jeito.

       Vem DEPOIS do que a loja escondeu, de propósito: esconder o
       primeiro promove o nono. É assim que ela escolhe quais oito
       aparecem, sem precisar de uma tela de ordenação. */
    .slice(0, 8);

  /* Menos de dois chips não é filtro: ou está tudo num só, ou sobrou
     um. A barra inteira sai. */
  return visiveis.length < 2 ? [] : visiveis;
}

function marcarSubchipAtivo(chave) {
  document.querySelectorAll("#subfiltros button").forEach(btn => {
    btn.classList.toggle("ativo", btn.dataset.subcategoria === chave);
  });
}

function gerarSubfiltros() {
  const container = el("subfiltros");
  if (!container) return;

  const subs = subcategoriasComProdutos();

  if (!subs.length) {
    container.hidden = true;
    container.innerHTML = "";
    return;
  }

  container.hidden = false;
  container.innerHTML = [
    `<button data-acao="filtrar-sub" data-subcategoria="todas" class="${subcategoriaAtual === "todas" ? "ativo" : ""}">
       Todas
     </button>`,
    ...subs.map(s => `
      <button data-acao="filtrar-sub" data-subcategoria="${esc(s.chave)}" class="${subcategoriaAtual === s.chave ? "ativo" : ""}">
        ${esc(s.nome)}
      </button>`)
  ].join("");
}

function filtrarSubcategoria(subcategoria) {
  subcategoriaAtual = subcategoria || "todas";
  marcarSubchipAtivo(subcategoriaAtual);
  aplicarFiltro();
  sincronizarEndereco();
}

/* Quanto do topo da tela está coberto por barra grudada.

   São três, empilhadas: o cabeçalho, a busca e os filtros. O
   scrollIntoView alinha o elemento no topo ABSOLUTO da janela, que fica
   atrás das três — medido, entrar numa categoria deixava a barra
   "N produtos" 87px acima da tela e a primeira fileira de cards
   escondida atrás do cabeçalho. Quem entrava via o meio da lista e
   pensava que a página tinha aberto rolada.

   Medido a cada uso, e não guardado numa constante, porque a altura
   muda: o cabeçalho tem 92px no celular e 62px no computador, e a barra
   de filtros cresce quando os chips quebram em duas linhas. */
function alturaGrudada() {
  return [".header", ".busca-container", ".filtros-wrap"]
    .map(sel => document.querySelector(sel))
    .filter(e => e && getComputedStyle(e).position === "sticky")
    .reduce((soma, e) => soma + e.getBoundingClientRect().height, 0);
}

/* Publica a medida para o CSS, que precisa dela para grudar a barra de
   resultado no lugar certo.

   Não basta medir uma vez no carregamento: naquele instante a barra de
   filtros ainda está VAZIA, porque os chips só nascem depois de o
   catálogo chegar. Medindo cedo, a barra de resultado grudava acima de
   onde devia e ficava por baixo dos filtros — visível na tela e
   impossível de clicar, que é o pior dos dois mundos.

   Por isso um observador de tamanho na barra de filtros: ele pega o
   nascimento dos chips, a quebra em duas linhas e o giro do aparelho,
   sem precisar adivinhar quando cada um acontece. */
function publicarTetoGrudado() {
  document.documentElement.style.setProperty("--teto-grudado", Math.round(alturaGrudada()) + "px");
}

function vigiarTetoGrudado() {
  publicarTetoGrudado();

  if (typeof ResizeObserver === "function") {
    const olho = new ResizeObserver(publicarTetoGrudado);
    [".header", ".busca-container", ".filtros-wrap"].forEach(sel => {
      const e = document.querySelector(sel);
      if (e) olho.observe(e);
    });
  }

  // navegador sem ResizeObserver ainda acerta nestes dois momentos
  window.addEventListener("resize", publicarTetoGrudado);
  window.addEventListener("orientationchange", publicarTetoGrudado);
}

/* Leva o cliente ao COMEÇO do resultado, e não ao começo do grid.

   A barra "N produtos em Medicamentos" fica acima do grid e é ela que
   responde "onde eu estou". Sem ela na tela, a lista filtrada e a lista
   inteira parecem a mesma coisa. */
function rolarParaResultados() {
  const grid = el("produtos");
  if (!grid) return;

  const barra = el("barraResultado");
  const temBarra = barra && barra.offsetParent;

  /* A conta sai do GRID, e não da barra de resultado, porque a barra é
     grudada: quando ela já está presa no topo, o getBoundingClientRect
     devolve a posição presa e não a de origem — e o destino calculado
     dali não sai do lugar. Foi o que aconteceu ao entrar por "Ver tudo"
     de um bloco lá embaixo: a barra ficava certa e a primeira fileira de
     cards terminava 84px acima da tela.

     O grid não gruda, então a posição dele é sempre a de verdade. Daí
     subimos o que está preso no topo mais a altura da própria barra, que
     vai ficar presa logo acima dos cards. */
  const alturaBarra = temBarra ? barra.getBoundingClientRect().height : 0;
  const destino = grid.getBoundingClientRect().top + window.scrollY
                  - alturaGrudada() - alturaBarra - 8;

  window.scrollTo({
    top: Math.max(0, Math.round(destino)),
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"
  });
}

/* volta da tela de resultado para a vitrine: limpa categoria, busca e
   ofertas de uma vez, e sobe a página — o cliente estava lá embaixo na
   lista, e a vitrine começa de cima. */
function voltarParaVitrine() {
  catalogoCompleto = false;
  resetarFiltrosAvancados();
  subcategoriaAtual = "todas";
  categoriaAtual = "todas";
  modoOfertas = false;
  produtosDaOferta = null;
  termoBusca = "";

  const campoBusca = el("busca");
  if (campoBusca) campoBusca.value = "";

  marcarChipAtivo("todas");
  aplicarFiltro();
  sincronizarEndereco();

  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* mostra só os produtos em oferta no grid principal */
function verOfertas(selecao = null) {
  catalogoCompleto = false;
  resetarFiltrosAvancados();
  subcategoriaAtual = "todas";
  modoOfertas = true;
  produtosDaOferta = selecao;
  categoriaAtual = "todas";
  termoBusca = "";

  const campoBusca = el("busca");
  if (campoBusca) campoBusca.value = "";

  marcarChipAtivo("ofertas");
  aplicarFiltro();
  sincronizarEndereco();
  rolarParaResultados();
}

/* =========================
🔎 SUGESTÕES ENQUANTO SE DIGITA
=========================
A regra (o que sugerir e em que ordem) mora no busca.js, que roda sem
navegador e tem teste. Aqui fica só o que é tela: montar, abrir e
fechar a lista. */

function fecharSugestoes() {
  const caixa = el("sugestoes");
  if (!caixa) return;
  caixa.hidden = true;
  caixa.innerHTML = "";
  el("busca")?.setAttribute("aria-expanded", "false");
}

function chaveHistoricoBusca() { return "busca-recente:" + ((LojaAtual.escopo ? LojaAtual.escopo() : LojaAtual.slug()) || location.hostname); }
function historicoBusca() {
  try { const dados = JSON.parse(sessionStorage.getItem(chaveHistoricoBusca()) || "[]"); return Array.isArray(dados) ? dados.filter(v => typeof v === "string").slice(0,6) : []; } catch { return []; }
}
function guardarHistoricoBusca(valor) {
  const termo = String(valor || "").trim().slice(0,120);
  if (termo.length < 2) return;
  try { sessionStorage.setItem(chaveHistoricoBusca(), JSON.stringify([termo, ...historicoBusca().filter(t=>normalizar(t)!==normalizar(termo))].slice(0,6))); } catch {}
}

function mostrarSugestoes(valor) {
  const caixa = el("sugestoes");
  if (!caixa || typeof Busca === "undefined") return;
  if (!String(valor || "").trim()) {
    const recentes = historicoBusca();
    if (!recentes.length) return fecharSugestoes();
    caixa.innerHTML = '<li style="padding:8px;font-size:12px;display:flex;justify-content:space-between">Buscas desta sessão <button type="button" data-limpar-historico>Limpar</button></li>' +
      recentes.map(t=>`<li role="option"><button type="button" class="sugestao" data-historico-busca="${esc(t)}" style="width:100%;border:0;background:none;text-align:left">↶ <span class="sugestao-nome">${esc(t)}</span></button></li>`).join("");
  } else {
    const opcoes = { limite: 6, sinonimos: SINONIMOS_BUSCA };
    const resultado = typeof Busca.sugestoes === "function" ? Busca.sugestoes(produtos, valor, opcoes) : {lista:Busca.sugerir(produtos,valor,opcoes),aproximada:false};
    if (!resultado.lista.length) return fecharSugestoes();
    const aviso = resultado.aproximada ? '<li style="padding:8px;font-size:12px">Resultados aproximados. Confira nome e apresentação.</li>' : "";
    caixa.innerHTML = aviso + resultado.lista.map(item => {
      const partes = Busca.partesDoDestaque(item.nome, valor);
      const nome = `${esc(partes.antes)}<b>${esc(partes.meio)}</b>${esc(partes.depois)}`;
      return `<li role="option">
        <a class="sugestao" href="${esc(urlProduto(item))}">
          <svg class="ic" width="14" height="14" aria-hidden="true"><use href="#ic-search"></use></svg>
          <span class="sugestao-nome">${nome}</span>
          ${item.marca ? `<span class="sugestao-marca">${esc(item.marca)}</span>` : ""}
          ${semEstoque(item) ? '<small>Indisponível</small>' : ""}
        </a>
      </li>`;
    }).join("");
  }
  caixa.hidden = false;
  el("busca")?.setAttribute("aria-expanded", "true");
}

/* =========================
🔎 BUSCA E ORDENAÇÃO
========================= */
function buscar() {
  fecharSugestoes();
  clearTimeout(timeoutBusca);
  modoOfertas = false;
  produtosDaOferta = null;
  const novoTermo = normalizar(el("busca")?.value || "");
  if (novoTermo !== termoBusca) resetarFiltrosAvancados();
  termoBusca = novoTermo;
  if (termoBusca) { categoriaAtual = "todas"; subcategoriaAtual = "todas"; marcarChipAtivo("todas"); guardarHistoricoBusca(el("busca")?.value); }
  aplicarFiltro();
  sincronizarEndereco();
  // tocar em Buscar é o cliente dizendo que terminou de digitar
  enviarBuscaPendente();
  rolarParaResultados();
}

/* =========================
🔎 COMO A BUSCA CASA
=========================

Era uma linha: `p.busca.includes(termoBusca)` — a frase digitada tinha
de aparecer literal e NESSA ORDEM dentro do texto do produto. Qualquer
busca de três palavras morria ali.

O caso que trouxe isto: "tinta de cabelo vermelho", uma busca real que
deu zero num dia em que a loja tinha 12 produtos exatos do que o
cliente queria.

Agora cada palavra é procurada por conta própria, e todas precisam
estar presentes (E, não OU: quem digita três palavras está estreitando,
não ampliando).

TRÊS CUIDADOS, e cada um é um defeito que existiria sem ele:

  - CASAR POR PALAVRA, não por pedaço de texto. Na primeira versão
    desta função, "vitamina c" devolveu 351 produtos: o "c" casava
    dentro de "creme", "cabelo", "shampoo". Agora a palavra do produto
    precisa COMEÇAR com o que foi digitado — "vermelho" acha "Vermelho
    Cereja", e "c" só acha um "c" sozinho;

  - as palavras de ligação saem. "creme para o rosto" tem duas
    palavras que importam, não quatro, e exigir "para" e "o" não
    estreita nada — só derruba o resultado;

  - mas se SOBRAR só ligação, vale a frase inteira. Alguém buscando
    "da" merece o comportamento antigo em vez de a loja inteira.

Busca por nome exato não muda: "dipirona" continua achando as mesmas
16, "dorflex" as mesmas 10. Era a parte que não podia quebrar. */

const LIGACAO_NA_BUSCA = new Set([
  "de", "da", "do", "das", "dos", "com", "para", "e", "a", "o",
  "em", "no", "na", "que", "sem", "ao"
]);

/* As palavras da busca em curso. Preenchida pelo aplicarFiltro e lida
   pelo ordenar — os dois precisam da mesma quebra. */
let palavrasBuscadas = [];

function palavrasDaBusca(termo) {

  const todas = String(termo || "").split(/[^a-z0-9]+/).filter(Boolean);
  const uteis = todas.filter((w) => !LIGACAO_NA_BUSCA.has(w));

  return uteis.length ? uteis : todas;

}

/* Escapa o que o cliente digitou antes de virar expressão regular. Sem
   isto, uma busca por "c/10" ou "50%" lança um erro de sintaxe e a
   vitrine inteira para. */
function escaparRegex(texto) {
  return String(texto).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/* Abaixo disto, o pedaço digitado não identifica nada: casar por
   início de palavra com "c" acha "creme", "cápsulas" e "com". */
const LETRAS_PARA_PREFIXO = 3;

function casaPalavra(textoDoProduto, palavra) {

  const inicio = "(^|[^a-z0-9])" + escaparRegex(palavra);

  /* Palavra curta ("c" de vitamina C, "10" de c/10) casa INTEIRA; da
     terceira letra em diante, basta o começo, e é isso que faz
     "vermelho" achar "Vermelho Cereja" e "infantil" achar
     "Infantis".

     Sem a distinção, "vitamina c" devolvia 299 produtos e "c/10"
     devolvia 1.079 — o site inteiro, com outro nome. */
  const padrao = palavra.length >= LETRAS_PARA_PREFIXO
    ? inicio
    : inicio + "([^a-z0-9]|$)";

  return new RegExp(padrao).test(textoDoProduto);

}

/* As formas que uma palavra digitada pode assumir no catálogo: ela
   mesma, mais o que a loja ensinou. "tinta" vira
   ["tinta","coloracao","tintura"].

   A loja escreve a lista no painel, e o site nunca inventa: sinônimo
   de farmácia é vocabulário de balcão, e chutar aqui faria "dor"
   trazer coisa que não alivia dor nenhuma. */
function formasDaPalavra(palavra) {

  const ensinadas = (SINONIMOS_BUSCA && SINONIMOS_BUSCA[palavra]) || [];

  return [palavra, ...ensinadas];

}

/* O produto serve para o que foi digitado?

   TODAS as palavras precisam casar (quem digita três está estreitando,
   não ampliando), mas cada uma pode casar por qualquer das suas
   formas. */
function produtoCasaBusca(p, palavras) {
  return palavras.every((palavra) =>
    formasDaPalavra(palavra).some((forma) => casaPalavra(p.busca, forma)));
}

/* QUÃO BEM O PRODUTO RESPONDE AO QUE FOI DIGITADO.

   Enquanto a busca casava a frase inteira, ordem não era problema: o
   que casava era quase sempre uma coisa só. Agora "fralda para bebê"
   devolve 80 produtos, e 80 em ordem de cadastro é quase tão ruim
   quanto zero.

   A régua: a palavra no NOME do produto vale mais que a palavra na
   categoria dele. Quem busca "cabelo" quer o shampoo antes do
   esmalte que só está na mesma família. E, em empate, o que dá para
   comprar agora vem antes do esgotado — sugerir o que não tem é
   mandar a pessoa bater na porta fechada. */
function pontoDaBusca(p, palavras) {

  if (!palavras.length) return 0;

  let ponto = 0;

  for (const palavra of palavras) {
    const formas = formasDaPalavra(palavra);
    /* A palavra que o cliente digitou vale mais que o sinônimo: quem
       busca "tintura" quer ver "Tintura Capilar" antes de "Coloração",
       mesmo que as duas sirvam. */
    if (casaPalavra(p.nomeNormalizado, palavra)) ponto += 4;
    else if (formas.some((f) => casaPalavra(p.nomeNormalizado, f))) ponto += 3;
    else if (formas.some((f) => casaPalavra(p.busca, f))) ponto += 1;
  }

  /* Começar com o que foi digitado vale mais que ter no meio:
     "Dipirona 500mg" antes de "Adesivo Dipirona". */
  if (p.nomeNormalizado.startsWith(palavras[0])) ponto += 3;

  if (!semEstoque(p)) ponto += 2;

  return ponto;

}

function ordenar(lista) {
  // Estoque é o primeiro critério em qualquer ordenação. A relevância,
  // o preço, o desconto e o nome continuam ordenando dentro de cada grupo.
  const disponiveis = [];
  const indisponiveis = [];
  for (const produto of lista) {
    (semEstoque(produto) ? indisponiveis : disponiveis).push(produto);
  }

  const ordenarGrupo = (grupo) => {
    if (ordenacao === "menor-preco") return grupo.sort((a, b) => a.preco - b.preco);
    if (ordenacao === "maior-preco") return grupo.sort((a, b) => b.preco - a.preco);
    if (ordenacao === "desconto")    return grupo.sort((a, b) => b.desconto - a.desconto);
    if (ordenacao === "nome")        return grupo.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    if (!palavrasBuscadas.length) return grupo;
    return grupo.sort((a, b) =>
      pontoDaBusca(b, palavrasBuscadas) - pontoDaBusca(a, palavrasBuscadas)
      || a.nome.length - b.nome.length);
  };

  return [...ordenarGrupo(disponiveis), ...ordenarGrupo(indisponiveis)];
}

const FILTROS_AVANCADOS_IDS = { categoria:"filtroCategoriaAvancado", subcategoria:"filtroSubcategoriaAvancado", preco:"filtroPrecoAvancado", classe:"filtroClasseAvancado", marca:"filtroMarca", laboratorio:"filtroLaboratorio" };
const FILTROS_AVANCADOS_PARAMS = { laboratorio:"flab", marca:"fmarca", categoria:"fcat", subcategoria:"fsub", preco:"fpreco", classe:"fclasse" };
const FAIXAS_PRECO_FILTRO = [{chave:"0-20",rotulo:"Até R$ 19,99",min:0,max:20},{chave:"20-50",rotulo:"R$ 20 a R$ 49,99",min:20,max:50},{chave:"50-100",rotulo:"R$ 50 a R$ 99,99",min:50,max:100},{chave:"100-200",rotulo:"R$ 100 a R$ 199,99",min:100,max:200},{chave:"200+",rotulo:"R$ 200 ou mais",min:200,max:Infinity}];
function resetarFiltrosAvancados() {
  for (const campo of Object.keys(filtrosAvancadosAtivos)) filtrosAvancadosAtivos[campo] = "";
}
function restaurarFiltrosAvancados(parametros) {
  const temFiltro = Object.values(FILTROS_AVANCADOS_PARAMS).some(param => parametros.get(param));
  if (!temFiltro && parametros.get("catalogo") !== "1") return;
  catalogoCompleto = parametros.get("catalogo") === "1";
  for (const [campo,param] of Object.entries(FILTROS_AVANCADOS_PARAMS)) {
    filtrosAvancadosAtivos[campo] = normalizar(parametros.get(param) || "").slice(0,160);
  }
  aplicarFiltro();
  sincronizarEndereco();
}
function valorFiltroAvancado(produto,campo) {
  let valor = produto[campo];
  if (campo === "categoria") valor = produto.familiaNome || produto.categoria;
  if (campo === "subcategoria") valor = produto.subcategoria || produto.categoria;
  if (campo === "classe") valor = produto.ehMedicamento ? (produto.classeFarmacologica || produto.classeTerapeutica || "").replace(/^\s*[A-Z][0-9][A-Z0-9]*\s*[-–]\s*/i,"") : "";
  if (campo === "preco") {
    const preco = Number(produto.preco);
    return Number.isFinite(preco) && preco>0 ? FAIXAS_PRECO_FILTRO.find(f=>preco>=f.min && preco<f.max)?.chave || "" : "";
  }
  return String(valor || "").trim().replace(/\s+/g," ");
}
function casaFiltrosAvancados(produto,ativos,exceto="") {
  return Object.entries(ativos).every(([campo,valor]) =>
    campo === exceto || !valor || normalizar(valorFiltroAvancado(produto,campo)) === valor);
}
function opcoesFiltroAvancado(lista,campo,ativos) {
  const mapa = new Map();
  for (const produto of lista) {
    if (!casaFiltrosAvancados(produto,ativos,campo)) continue;
    const bruto = valorFiltroAvancado(produto,campo);
    const chave = normalizar(bruto);
    const rotulo = campo === "preco" ? FAIXAS_PRECO_FILTRO.find(f=>f.chave===chave)?.rotulo || bruto : bruto;
    if (!chave) continue;
    const anterior = mapa.get(chave);
    mapa.set(chave,{ chave,rotulo:anterior?.rotulo || rotulo,total:(anterior?.total || 0)+1 });
  }
  const atual = ativos[campo];
  if (atual && !mapa.has(atual)) mapa.set(atual,{chave:atual,rotulo:campo==="preco" ? FAIXAS_PRECO_FILTRO.find(f=>f.chave===atual)?.rotulo || atual : atual,total:0});
  return [...mapa.values()].sort((a,b)=>campo==="preco" ? FAIXAS_PRECO_FILTRO.findIndex(f=>f.chave===a.chave)-FAIXAS_PRECO_FILTRO.findIndex(f=>f.chave===b.chave) : b.total-a.total || a.rotulo.localeCompare(b.rotulo,"pt-BR"));
}
function renderFiltrosAvancados(base,home) {
  const painel = el("filtrosAvancados");
  if (!painel) return;
  painel.hidden = home;
  const layout = el("layoutResultados");
  if (layout) layout.hidden = home;
  const abrir = el("abrirFiltrosAvancados");
  if (abrir) abrir.hidden = !home;
  if (home) { painel.open = false; return; }
  const desktop = window.matchMedia("(min-width:901px)").matches;
  if (desktop) painel.open = true;
  for (const [campo,id] of Object.entries(FILTROS_AVANCADOS_IDS)) {
    const lista = el(id);
    if (!lista) continue;
    const opcoes = opcoesFiltroAvancado(base,campo,filtrosAvancadosAtivos);
    const atual = filtrosAvancadosAtivos[campo];
    const grupo = lista.closest("[data-grupo-filtro]");
    if (grupo) grupo.hidden = !atual && !opcoes.length;
    lista.innerHTML = opcoes.map(o=>`<button type="button" class="opcao-filtro" data-filtro-campo="${esc(campo)}" data-filtro-valor="${esc(o.chave)}" aria-pressed="${o.chave===atual}"><span>${esc(o.rotulo)}</span><small>(${o.total.toLocaleString("pt-BR")})</small></button>`).join("");
  }
  painel.querySelectorAll("[data-ordenacao-sidebar]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.ordenacaoSidebar===ordenacao)));
  const n = Object.values(filtrosAvancadosAtivos).filter(Boolean).length;
  el("contagemFiltrosAvancados").textContent = n ? `${n} ativo${n===1?"":"s"}` : "";
  el("limparFiltrosAvancados").disabled = !n;
}

function aplicarFiltro() {

  /* Quebrado UMA vez por filtragem, e não uma vez por produto: são
     quase dez mil produtos, e refazer a conta em cada um era o tipo de
     desperdício que só aparece no celular antigo. De módulo porque o
     ordenar() também precisa dele, para pontuar a relevância. */
  palavrasBuscadas = termoBusca ? palavrasDaBusca(termoBusca) : [];

  const candidatos = !modoOfertas && !produtosDaOferta && categoriaAtual === "todas" && subcategoriaAtual === "todas" ? produtos : produtos.filter(p => {
    if (modoOfertas && !produtosDaOferta && !p.emOferta) return false;
    if (produtosDaOferta && !produtosDaOferta.has(String(p.codigo || p.ean))) return false;
    if (!modoOfertas && categoriaAtual !== "todas" && p.familia !== categoriaAtual) return false;
    /* Pela chave NORMALIZADA, igual à que monta os chips. O chip
       carrega a chave normalizada; comparar com o texto cru deixaria
       "Creme Tratamento" de fora do chip "Creme De Tratamento", que é
       justamente o par que a normalização juntou. */
    if (!modoOfertas && subcategoriaAtual !== "todas"
        && chaveSubfiltro(p) !== subcategoriaAtual) return false;
    return true;
  });
  let buscaAproximada = false;
  if (termoBusca && typeof Busca !== "undefined" && typeof Busca.buscar === "function") {
    const resultado = Busca.buscar(candidatos, termoBusca, { sinonimos: SINONIMOS_BUSCA });
    buscaAproximada = resultado.aproximada;
    produtosFiltrados = ordenacao === "relevancia" ? resultado.lista : ordenar(resultado.lista);
  } else {
    produtosFiltrados = ordenar(candidatos.filter(p => !termoBusca || produtoCasaBusca(p,palavrasBuscadas)));
  }

  // aqui, e só aqui, existem as duas metades ao mesmo tempo: o que foi
  // digitado e quantos produtos aquilo achou
  const baseFiltros = produtosFiltrados;
  anotarBusca(termoBusca, baseFiltros.length);
  if (Object.values(filtrosAvancadosAtivos).some(Boolean)) produtosFiltrados = baseFiltros.filter(p => casaFiltrosAvancados(p,filtrosAvancadosAtivos));

  const modoHome = estaNaHome();
  renderFiltrosAvancados(baseFiltros,modoHome);

  const boxCategorias = el("categoriasHome");
  const boxProdutos = el("produtos");

  if (boxCategorias) boxCategorias.style.display = modoHome ? "block" : "none";
  if (boxProdutos) boxProdutos.style.display = modoHome ? "none" : "grid";

  // Vitrine e resultado são telas diferentes. Quem escolheu uma categoria
  // já disse o que quer ver: ofertas do dia e destaques da semana viram
  // ruído no meio do caminho, e empurram o primeiro produto para fora da
  // tela. Ficam só o cabeçalho, os filtros e os produtos da categoria.
  const destaques = document.querySelector(".mais-vendidos");
  /* Os atalhos vão junto, pela mesma razão: quem já escolheu
     "Infantil" não precisa de uma fileira oferecendo as outras onze
     antes do primeiro produto da categoria que pediu. Os chips do topo
     continuam — ali a troca de categoria é um toque. */
  const atalhos = el("atalhos");

  if (destaques) destaques.style.display = modoHome ? "" : "none";
  if (atalhos) atalhos.style.display = modoHome ? "" : "none";

  // Subcategoria só faz sentido dentro de uma família escolhida, fora
  // de busca/ofertas - nos outros casos (vitrine, busca, "Ofertas") o
  // conjunto de produtos não tem uma família única pra oferecer
  // subcategoria de dentro dela.
  if (modoHome || modoOfertas || termoBusca) {
    const subfiltros = el("subfiltros");
    if (subfiltros) { subfiltros.hidden = true; subfiltros.innerHTML = ""; }
  } else {
    gerarSubfiltros();
  }

  const apresentacao = el("apresentacaoVitrine");
  if (apresentacao) apresentacao.hidden = !modoHome;

  /* O encarte e os banners de parceiro ficavam. Buscar "dip" mostrava a
     chamada do encarte e um banner de 400px de altura, e o primeiro
     resultado caía abaixo da tela: o cliente digitava e não via resposta
     nenhuma, só propaganda.

     display "" e não hidden=false: os dois têm o atributo hidden como
     estado de "não existe hoje" (sem encarte publicado, sem banner no
     prazo). Devolver o display deixa esse estado decidir, em vez de
     ressuscitar um bloco vazio na volta para a vitrine. */
  [el("chamadaEncarte"), el("promos")].forEach((bloco) => {
    if (bloco) bloco.style.display = modoHome ? "" : "none";
  });

  /* A seta do cabeçalho acompanha a barra de resultado: as duas existem
     enquanto a vitrine estiver dando lugar a uma lista. Ela some na
     vitrine porque ali não há de onde voltar — e seta que não leva a
     lugar nenhum ensina a pessoa a ignorar a seta. */
  const setaTopo = el("voltarHeader");
  if (setaTopo) setaTopo.hidden = modoHome;

  const barra = el("barraResultado");
  if (barra) {
    if (modoHome) {
      barra.style.display = "none";
    } else {
      barra.style.display = "flex";
      const rotulo = modoOfertas
        ? (produtosDaOferta ? "Produtos da campanha" : "Ofertas")
        : termoBusca
          ? `${buscaAproximada ? "Resultados aproximados — confira nome e apresentação" : "Resultados"} para "${(el("busca")?.value || "").trim()}"`
          : categoriaAtual === "todas" ? "Todos os produtos" : nomeFamilia(categoriaAtual);
      el("resultadoTitulo").textContent = rotulo;
      el("resultadoContagem").textContent =
        `${produtosFiltrados.length} ${produtosFiltrados.length === 1 ? "produto" : "produtos"}`;

    }
  }

  pagina = 0;
  if (boxProdutos) boxProdutos.innerHTML = "";
  if (!modoHome) renderMais();
}

/* =========================
🧾 CARD (grid e versão compacta dos carrosséis)
========================= */
/* A parte de baixo do card, que tem três estados:

     exige receita      -> WhatsApp da farmacêutica
     nada no carrinho   -> botão "Adicionar"
     já está no carrinho -> stepper com a quantidade

   O stepper não aparece mais marcando zero. Ele dizia "0" e oferecia um
   botão de menos que não fazia nada, ocupando justamente o lugar onde
   deveria estar a ação principal do card. Botão e stepper têm a mesma
   altura, então a troca entre eles não mexe no tamanho do card.

   Fica separado do cardHTML porque o atualizarQtdNaTela redesenha só este
   pedaço quando a quantidade muda — os dois precisam gerar o mesmo HTML. */
function acoesDoCardHTML(p, qtd, mini = false) {
  const nome = esc(p.nome);
  const codigo = esc(p.codigo);

  /* Vem antes de tudo, inclusive do stepper: até aqui o card mostrava
     "Adicionar" mesmo com estoque zero, e o pedido só esbarrava na
     realidade no WhatsApp, com o cliente já esperando o produto.

     Quem pode ser encomendado ganha um caminho; quem está zerado de
     propósito só avisa. Prometer encomenda de item descontinuado seria
     trocar uma frustração por outra. */
  if (semEstoque(p)) {

    if (p.encomenda) {
      return `<button class="btn-encomendar" data-acao="encomendar" data-codigo="${codigo}"
                      aria-label="Encomendar ${nome} pelo WhatsApp">
                ${icone("whats", mini ? 12 : 13)}Encomendar
              </button>`;
    }

    return `<button class="btn-esgotado" disabled
                    aria-label="${nome} está indisponível">
              Indisponível
            </button>`;
  }

  if (BLOQUEAR_CONTROLADOS && p.exigeReceita) {
    return `<button class="btn-receita" data-acao="receita" data-codigo="${codigo}">
              ${icone("whats", 13)}Falar com a farmacêutica
            </button>`;
  }

  if (qtd > 0) {
    // na última unidade o "−" vira lixeira: tirar o único item não é
    // diminuir quantidade, é remover o produto do carrinho
    const remover = qtd === 1
      ? { simbolo: icone("trash", mini ? 12 : 13), rotulo: `Remover ${nome} do carrinho` }
      : { simbolo: "−", rotulo: `Remover uma unidade de ${nome}` };

    return `<div class="${mini ? "controle-mini" : "controle"}">
              <button data-acao="menos" data-codigo="${codigo}" aria-label="${remover.rotulo}">${remover.simbolo}</button>
              <span aria-live="polite">${qtd}</span>
              <button data-acao="mais" data-codigo="${codigo}" aria-label="Adicionar uma unidade de ${nome}">+</button>
            </div>`;
  }

  return `<button class="btn-add" data-acao="mais" data-codigo="${codigo}"
                  aria-label="Adicionar ${nome} ao carrinho">
            ${icone("cart-add", mini ? 14 : 15)}Adicionar
          </button>`;
}

/* Transforma "Dipirona Sódica 500mg C/ 20" em
   "dipirona-sodica-500mg-c-20": tira acento, deixa minúsculo e troca
   tudo que não é letra ou número por hífen.

   Esta função e a desslugificar() da functions/produto/[[rota]].js são
   as duas pontas do mesmo acordo. Mexer numa sem mexer na outra muda o
   endereço das páginas já indexadas — o que, para o Google, é o site
   perdendo 6.800 páginas e ganhando 6.800 novas. */
function slugificar(texto) {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

/* O endereço da página do produto.

   São DOIS endereços para o mesmo produto, e é de propósito:

     /produto/<nome>-<ean>              a página canônica, do produto
     /loja/<slug>/produto/<nome>-<ean>  a página de compra, da farmácia

   Os cards apontam para a segunda — é nela que o cliente vê o preço
   daquela loja e põe no carrinho. A primeira é a que vai para o sitemap
   e a que o Google mostra; a de compra aponta para ela com rel=canonical.

   O motivo é o marketplace: com dez farmácias no mesmo domínio, se cada
   uma gerasse a sua página do mesmo remédio, dez páginas quase idênticas
   de Dipirona disputariam entre si. O Google trata como conteúdo
   duplicado e escolhe uma — ou nenhuma.

   Sem EAN, continua o endereço antigo por código. Nenhum produto do
   catálogo cai nesse caso hoje (o carregar() descarta produto sem EAN),
   mas o fallback evita gerar link quebrado se isso mudar. */
function urlProduto(p) {
  /* Estamos no domínio da própria farmácia? Quem diz é o servidor, com
     uma <meta> posta na vitrine e na página de produto.

     Lido do HTML, e não do endereço do navegador: a página não sabe
     qual é o domínio da plataforma, e adivinhar por "tem ponto no
     começo" erraria no dia em que a loja tiver domínio próprio de
     verdade (farmaciadocentro.com.br). O servidor sabe; a página só
     obedece.

     Lido AQUI DENTRO, e não numa constante do arquivo, porque esta
     função é extraída e rodada sozinha pelo teste de endereços — uma
     referência externa a quebraria fora do navegador. O guarda do
     typeof é o que a mantém rodando nos dois lugares. */
  const lojaPropria = typeof document !== "undefined"
    ? (document.querySelector('meta[name="loja-propria"]')?.content || "")
    : "";

  const ean = String(p.ean || "").replace(/\D/g, "");

  /* A loja vem do cadastro (loja.js). Enquanto ele não responde, vale o
     slug da loja de hoje — e não um endereço sem loja, que mandaria o
     cliente para a página canônica, que não tem botão de comprar. */
  const loja = (typeof LOJA !== "undefined" && LOJA && LOJA.slug) || "mais-barato";

  if (ean.length >= 8) {
    /* Do nome ORIGINAL do cadastro: arrumar o nome para mostrar não
       pode mudar o endereço que o Google já indexou. */
    const slug = slugificar(p.nomeOriginal || p.nome);
    const caminho = `${slug ? slug + "-" : ""}${ean}`;

    /* No domínio dela, o endereço curto. Com o /loja/<slug> no meio o
       middleware encurtaria com um 301 — funciona, mas é uma ida e
       volta ao servidor a cada clique, num site que se usa na rua. */
    return lojaPropria
      ? `/produto/${caminho}`
      : `/loja/${loja}/produto/${caminho}`;
  }
  return `/produto?codigo=${encodeURIComponent(p.codigo)}`;
}

function cardHTML(p, mini = false) {
  const qtd = carrinho.find(i => String(i.codigo) === String(p.codigo))?.qtd || 0;
  const nome = esc(p.nome);
  const codigo = esc(p.codigo);
  const href = esc(urlProduto(p));

  // A faixa fica numa tira no topo do card, e não flutuando sobre a foto:
  // cabe o texto inteiro sem tapar o produto, e a foto de todos os cards
  // da fileira começa na mesma altura (por isso a tira vazia).
  //
  // Receita ganha da oferta porque muda o que o cliente precisa fazer.
  // O desconto não some mais nesse caso: ele saiu daqui e virou a pílula
  // ao lado do preço riscado, que aparece nas duas situações.
  /* Estoque ganha da receita e da oferta: não adianta dizer que está 20%
     mais barato se não dá para levar. */
  /* A tira só fala de receita quando ela muda o que o cliente tem que
     FAZER — ou seja, no mesmo recorte do checkout (confirmarReceita).

     Antes ela saía para receitaRemota, que é a tarja vermelha inteira, e
     dizia "Com receita". Numa vitrine, ao lado do preço, isso é lido como
     "não dá para comprar aqui" — e um losartana de uso contínuo vende
     pelo site sem nenhum passo extra. A informação não sumiu: continua na
     página do produto, onde há espaço para explicar em vez de alarmar.

     "Envie a receita" no lugar de "Com receita" pelo mesmo motivo: diz o
     que fazer, não em que categoria o remédio se encaixa. */
  const faixa = semEstoque(p)
    ? `<div class="faixa faixa-indisponivel">Indisponível no momento</div>`
    : p.exigeReceita
    ? `<div class="faixa faixa-receita">${icone("receita", 11)}Retém receita</div>`
    : p.confirmarReceita
      ? `<div class="faixa faixa-controle">${icone("receita", 11)}Envie a receita</div>`
      : rotuloDaOfertaQtd(p)
        /* A oferta de quantidade vem ANTES de "Oferta" porque diz mais:
           "Leve 3 pague 2" é a promoção inteira numa frase, enquanto
           "Oferta" só avisa que existe desconto e manda procurar. */
        ? `<div class="faixa faixa-oferta-qtd">${icone("tag", 11)}${esc(rotuloDaOfertaQtd(p))}</div>`
        : p.emOferta && !p.descontoSuspeito
          ? `<div class="faixa faixa-oferta">${icone("tag", 11)}Oferta</div>`
          : `<div class="faixa faixa-vazia" aria-hidden="true"></div>`;

  // Quem fabrica, abaixo do nome. É o que separa dois genéricos de mesmo
  // princípio ativo com preços diferentes — no card antigo essa informação
  // só existia na página do produto.
  const fabricante = esc(p.marca || p.laboratorio || "");
  const linhaMarca = mini
    ? ""
    : `<div class="card-marca">${fabricante || "&nbsp;"}</div>`;

  // A linha do preço antigo sai vazia quando não há desconto, em vez de não
  // sair: assim o preço fica na mesma altura em todos os cards da fileira,
  // e não sobe no card sem oferta. Quem reserva a altura é o CSS.
  /* O QUE SE ECONOMIZA, EM REAIS, no lugar da porcentagem.

     A vitrine abria com −67%, −65%, −69% em cards seguidos, cada um ao
     lado de um "de" alto. Repetido assim, o desconto para de convencer e
     passa a levantar suspeita sobre o preço — e a trava de implausível
     (DESCONTO_IMPLAUSIVEL, lá em cima) só pega o que passa de 70%, então
     a faixa logo abaixo dela aparecia inteira.

     "Economize R$ 11,91" não depende de o preço "de" ser crível para
     significar algo: é a conta que o cliente faria. E é o trabalho que a
     marca já dá ao amarelo — por isso a pílula é amarela, e não mais uma
     etiqueta vermelha ao lado de outras três.

     A porcentagem não some do site: continua na página do produto e na
     ordenação "maior desconto", onde ela é a pergunta certa. */
  const economia = Math.max(0, (p.precoOriginal || 0) - (p.preco || 0));

  const bloco = p.emOferta && !p.descontoSuspeito
    ? `<div class="preco-linha-de">
         <span class="preco-antes">antes</span>
         <span class="preco-de">${fmt(p.precoOriginal)}</span>
       </div>
       <span class="preco preco-por">${precoGrandeHTML(p.preco)}</span>
       ${economia >= 0.01
          ? `<span class="preco-economia">Economize ${fmt(economia)}</span>`
          : ""}`
    : `<div class="preco-linha-de" aria-hidden="true"></div>
       <span class="preco">${precoGrandeHTML(p.preco)}</span>`;

  const acoes = acoesDoCardHTML(p, qtd, mini);

  return `
    <div class="${mini ? "card-mini" : "card"}${semEstoque(p) ? " card-indisponivel" : ""}" data-codigo="${codigo}">
      ${faixa}
      <a class="produto-foto" href="${href}" tabindex="-1" aria-hidden="true">
        <img src="${esc(imagemDe(p))}"
             onerror="this.onerror=null;this.src='${esc(svgDe(p))}'"
             alt="" loading="lazy">
      </a>
      <div class="produto-nome-wrap"><a class="produto-nome-link" href="${href}">${nome}</a></div>
      ${linhaMarca}
      <div class="card-preco">${bloco}</div>
      ${acoes}
    </div>
  `;
}

const cardMiniHTML = p => cardHTML(p, true);

/* "Não achei. Pergunta pra gente."

   A busca vazia é o momento em que o cliente está mais perto de ir
   embora e mais perto de comprar ao mesmo tempo: ele disse exatamente
   o que quer, e o site respondeu que não tem. Hoje a tela só o
   aconselhava a tentar outro termo.

   Mas "não achou" quase nunca quer dizer "a farmácia não tem". Quer
   dizer que o nome no catálogo é outro ("Chichlere" não casa com
   "Chiclete"), que o produto está no balcão e não na extração, ou que
   a loja consegue encomendar. Quem resolve as três é a pessoa do
   WhatsApp — e o botão leva o termo digitado junto, para ela não
   precisar perguntar "o que você procurava?".

   O termo vai como o cliente escreveu, não normalizado: o erro de
   digitação é informação para quem vai responder. */
function botaoDePerguntarNoWhats() {

  if (!WHATS_LOJA) return "";

  const procurado = (el("busca")?.value || "").trim();

  const mensagem = procurado
    ? `Olá! Procurei por "${procurado}" no site e não encontrei. Vocês têm?`
    : "Olá! Não encontrei o que eu procurava no site. Vocês podem me ajudar?";

  const url = linkWhatsApp(mensagem);

  return `
    <a class="aviso-vazio-whats" href="${esc(url)}" target="_blank" rel="noopener">
      ${icone("whats", 17)}
      <span>Consultar disponibilidade no WhatsApp</span>
    </a>`;
}

/* =========================
📦 RENDER PRODUTOS (grid principal)
========================= */
function renderMais() {
  const container = el("produtos");
  if (!container || carregando) return;

  carregando = true;

  const inicio = pagina * POR_PAGINA;
  const slice = produtosFiltrados.slice(inicio, inicio + POR_PAGINA);

  if (slice.length === 0 && pagina === 0) {
    container.innerHTML = `
      <div class="aviso-vazio">
        <p>Nenhum produto encontrado.</p>
        <p class="aviso-vazio-sub">Tente outro termo — dá para buscar pela marca, pelo laboratório ou pelo código de barras.</p>
        ${botaoDePerguntarNoWhats()}
      </div>`;
    carregando = false;
    return;
  }

  const molde = document.createElement("div");
  molde.innerHTML = slice.map(p => cardHTML(p, false)).join("");
  while (molde.firstElementChild) container.appendChild(molde.firstElementChild);

  pagina++;
  carregando = false;
}

/* =========================
🔥 MAIS VENDIDOS
========================= */
/* =========================
🧭 ATALHOS DE CATEGORIA
=========================

   Os chips do topo e estes atalhos parecem a mesma coisa e não são. O
   chip filtra o que está na tela e vive grudado no alto, onde o espaço
   é contado em pixels; o atalho é a vitrine dizendo o que a farmácia
   tem, para quem chegou sem nome de produto na cabeça.

   Essa pessoa é a maior parte de quem entra: o funil mostra 251 visitas
   e 84 buscas. Os outros 167 não digitaram nada — e, com chips de texto
   que leem como filtro, não havia por onde entrar.

   Sem contagem ao lado do nome. Ela entrou como prova de sortimento —
   "Infantil 329" — e o que fez foi encher de número uma fileira que
   precisa ser lida de relance, em cartões de 70px. O cliente não
   escolhe categoria por tamanho de estoque; ele escolhe pelo que veio
   buscar. O número continua existindo onde serve: no título de cada
   seção da home ("Infantil 329") e no painel. */
/* AS FAMÍLIAS QUE VIRAM PORTA DE ENTRADA.

   Isto era o renderAtalhos(), que desenhava uma fileira de ladrilhos
   logo abaixo da busca. A fileira saiu: ela e os chips de cima
   chamavam o MESMO data-acao="filtrar" com o MESMO data-familia, e no
   computador as duas apareciam inteiras, uma embaixo da outra. A
   farmácia viu e disse o óbvio: "as categorias aparecem 2x".

   Ficaram os chips, que além de filtrar mostram QUAL filtro está ativo
   e trazem o "Ofertas". A navegação com ícone, que era o que os
   ladrilhos ofereciam de diferente, está na folha da aba Categorias —
   lista inteira, sem rolagem lateral cortando nome.

   O que NÃO podia sair com eles é a curadoria abaixo. Ela não é
   estética, e a folha de categorias passou a usá-la: sem ela, a folha
   oferecia família sem produto nenhum e levava a uma lista vazia. */
function familiasParaNavegar() {

  /* Três exclusões, e nenhuma é estética:

     "Exigem receita" sai porque é controlado da Portaria 344 — produto
     que nem entra no carrinho, e que vai para o balcão com a receita
     retida. Oferecer isso como porta de entrada, com ícone e contagem,
     logo abaixo da promessa de entrega em 2 horas, é convidar o cliente
     a uma compra que a farmácia não pode fazer pela internet. Nos chips
     ele continua, como filtro de quem já está procurando.

     "Outros" sai porque não é categoria: é o balde do que não foi
     classificado. "Outros 2124" não ajuda ninguém a decidir onde tocar.

     E família com menos de 8 produtos sai porque atalho leva a uma
     lista — "Beleza e Maquiagem 1" é uma porta para um produto só, que
     é pior que não ter a porta. */
  return familiasComProdutos()
    .filter(f => !f.receita && f.id !== FAMILIA_OUTROS.id && f.total >= 8);

}

function renderMaisVendidos() {
  const container = el("listaMaisVendidos");
  if (!container) return;
  container.innerHTML = maisVendidos.map(cardMiniHTML).join("");
  ligarBarrasDosCarrosseis(container.parentElement || document);
}

/* =========================
🗂️ SEÇÕES POR FAMÍLIA (home)
Só as primeiras já vêm montadas; as demais entram conforme o cliente rola.
========================= */
function renderCategoriasHome() {
  const container = el("categoriasHome");
  if (!container) return;

  const MAX_ITENS_PREVIA = 12;

  // agrupamento numa passada só (antes era um filter dentro de um map,
  // varrendo os 5 mil produtos uma vez por categoria)
  const porFamilia = new Map();
  produtos.forEach(p => {
    if (!porFamilia.has(p.familia)) porFamilia.set(p.familia, []);
    porFamilia.get(p.familia).push(p);
  });

  const blocos = familiasComProdutos()
    .map(f => ({ ...f, itens: porFamilia.get(f.id) || [] }))
    .filter(b => b.itens.length >= 4);

  container.innerHTML = blocos.map(({ id, nome, itens }, i) => `
    <section class="categoria-bloco" aria-label="${esc(nome)}" data-familia="${esc(id)}">
      <div class="categoria-bloco-header">
        <h2>${esc(nome)} <span class="categoria-contador">${itens.length}</span></h2>
        <button class="ver-tudo" data-acao="filtrar" data-familia="${esc(id)}">
          Ver tudo ${icone("chevron-right", 12)}
        </button>
      </div>
      <div class="scroll-horizontal">
        ${i < SECOES_INICIAIS ? itens.slice(0, MAX_ITENS_PREVIA).map(cardMiniHTML).join("") : ""}
      </div>
    </section>
  `).join("");

  ligarBarrasDosCarrosseis(container);

  // monta as seções restantes quando elas chegam perto da tela
  const pendentes = blocos.slice(SECOES_INICIAIS);
  if (!pendentes.length || !("IntersectionObserver" in window)) return;

  const obs = new IntersectionObserver((entradas, observador) => {
    entradas.forEach(entrada => {
      if (!entrada.isIntersecting) return;
      const secao = entrada.target;
      const bloco = blocos.find(b => b.id === secao.dataset.familia);
      const trilho = secao.querySelector(".scroll-horizontal");
      if (bloco && trilho && !trilho.children.length) {
        trilho.innerHTML = bloco.itens.slice(0, MAX_ITENS_PREVIA).map(cardMiniHTML).join("");
        ligarBarrasDosCarrosseis(secao);
      }
      observador.unobserve(secao);
    });
  }, { rootMargin: "400px 0px" });

  pendentes.forEach(b => {
    const secao = container.querySelector(`[data-familia="${CSS.escape(b.id)}"]`);
    if (secao) obs.observe(secao);
  });
}

/* =========================
🔄 SINCRONIZAR QUANTIDADE NA TELA
========================= */
function atualizarQtdNaTela(codigo) {
  const qtd = carrinho.find(i => String(i.codigo) === String(codigo))?.qtd || 0;
  const p = produtos.find(i => String(i.codigo) === String(codigo));
  const chave = CSS.escape(String(codigo));

  // Nos cards não dá mais para trocar só o número: em 0 o bloco é um botão
  // "Adicionar", em 1 é o stepper com lixeira, em 2 ou mais é o stepper
  // comum. Redesenha o bloco inteiro a partir do mesmo gerador do card.
  document.querySelectorAll(`.card[data-codigo="${chave}"], .card-mini[data-codigo="${chave}"]`)
    .forEach(card => {
      const mini = card.classList.contains("card-mini");
      const bloco = card.querySelector(".btn-add, .controle, .controle-mini, .btn-receita, .btn-encomendar, .btn-esgotado");
      if (!bloco || !p) return;

      // se o foco estava aqui dentro, ele se perde ao trocar o HTML —
      // devolve para o botão equivalente, senão quem navega por teclado
      // volta para o começo da página a cada clique
      const tinhaFoco = bloco.contains(document.activeElement)
        ? document.activeElement.dataset.acao
        : null;

      bloco.outerHTML = acoesDoCardHTML(p, qtd, mini);

      if (tinhaFoco) {
        card.querySelector(`[data-acao="${tinhaFoco}"]`)?.focus();
      }
    });

  /* A página de produto tem o bloco dela, com outro desenho, e agora ele
     também troca de forma: em 0 é o botão "Adicionar ao carrinho", em 1
     ou mais é o contador. Trocar só o número deixaria o botão e o
     contador na tela ao mesmo tempo, que era o comportamento antigo.
     Quem sabe desenhar isso é o produto.js, que só existe naquela
     página — daí a checagem. */
  if (document.querySelector(`.produto-detalhe[data-codigo="${chave}"]`)
      && typeof repintarAcoesDoDetalhe === "function" && p) {
    repintarAcoesDoDetalhe(p, qtd);
  }
}

/* =========================
🛒 CARRINHO — adicionar / remover
========================= */
/* Devolve se o item ENTROU mesmo no carrinho.

   Quem chama precisa saber: o botão do banner dizia "adicionado" em
   seguida, por conta própria, e anunciava a compra de um produto que o
   mais() tinha acabado de recusar por estar esgotado. */
function mais(codigo) {
  const p = produtos.find(i => String(i.codigo) === String(codigo));
  if (!p) return false;

  if (BLOQUEAR_CONTROLADOS && p.exigeReceita) { falarSobreReceita(codigo); return false; }

  /* Porta única: todo caminho que põe item no carrinho passa por aqui —
     o card, a página do produto e o carrossel de ofertas, que tem botão
     próprio e escaparia de uma checagem feita só no card.
     Não fica em silêncio: sem estoque com encomenda vira conversa no
     WhatsApp, e o resto explica por que nada aconteceu. */
  if (semEstoque(p)) {
    if (p.encomenda) encomendarProduto(codigo);
    else toast(`${p.nome} está indisponível no momento.`);
    return false;
  }

  const item = carrinho.find(i => String(i.codigo) === String(codigo));

  /* O limite do estoque, na mesma porta única.
     Até aqui o carrinho aceitava 6 unidades de um item que tem 2 na
     prateleira, e a conta só aparecia no WhatsApp — com a farmacêutica
     avisando o cliente de que vai faltar parte do pedido. */
  if (!Estoque.cabeMaisUm(p, item ? item.qtd : 0)) {
    toast(Estoque.avisoDeLimite(p));
    return false;
  }

  if (item) item.qtd++;
  else carrinho.push({ codigo: p.codigo, ean: p.ean, nome: p.nome, preco: p.preco, imagem: p.imagem, qtd: 1 });

  atualizarQtdNaTela(codigo);
  salvar();

  /* Depois de todas as recusas, nunca antes: esgotado e controlado
     saem por cima, e marcar ali diria que a visita chegou ao carrinho
     sem nada ter entrado nele. */
  marcarEtapa("carrinho");
  registrarDiagnosticoBusca("carrinho");
  window.registrarEventoGA4?.("adicao_carrinho");

  return true;
}

function menos(codigo) {
  const item = carrinho.find(i => String(i.codigo) === String(codigo));
  if (!item) return;

  item.qtd--;
  if (item.qtd <= 0) carrinho = carrinho.filter(i => String(i.codigo) !== String(codigo));

  atualizarQtdNaTela(codigo);
  salvar();
}

/* medicamento que exige receita: leva a conversa para o WhatsApp da loja */
/* Encomenda: o produto não está na prateleira, mas a loja consegue
   trazer. O pedido sai pelo WhatsApp porque é conversa — prazo e preço
   dependem do distribuidor, e nada disso cabe num botão de carrinho. */
function encomendarProduto(codigo) {
  const p = produtos.find(i => String(i.codigo) === String(codigo));

  if (!p) return abrirWhatsApp("Olá! Gostaria de encomendar um produto que vi no site.");

  abrirWhatsApp(
    `Olá! Vi no site que *${p.nome}* (Cód. ${p.codigo}) está indisponível. ` +
    `Vocês conseguem encomendar?`
  );
}

function falarSobreReceita(codigo) {
  const p = produtos.find(i => String(i.codigo) === String(codigo));
  if (!p) return abrirWhatsApp("Olá! Gostaria de falar com a farmacêutica sobre um medicamento com receita.");

  // tarja preta: a receita fica retida e a retirada é presencial. Dizer
  // isso já na primeira mensagem evita o cliente esperar por uma entrega.
  const texto = p.tarja === "P"
    ? `Olá! Gostaria de saber sobre *${p.nome}* (Cód. ${p.codigo}). Sei que é tarja preta e que preciso levar a receita à loja.`
    : `Olá! Gostaria de saber sobre *${p.nome}* (Cód. ${p.codigo}). Sei que precisa de receita.`;
  abrirWhatsApp(texto);
}

/* Código de barras do item do pedido.

   Vem do próprio item do carrinho, mas com o catálogo como reserva: quem
   já tinha carrinho salvo antes desta mudança guardou item sem EAN, e o
   pedido dessa pessoa não pode sair sem o código. Normalmente o
   reconciliarCarrinho já preencheu na carga; isto cobre o caso de ele não
   ter rodado (catálogo fora do ar, por exemplo). */
function eanDoItem(item) {
  if (item.ean) return item.ean;

  if (typeof produtos === "undefined") return "";

  const p = produtos.find(x => String(x.codigo) === String(item.codigo));

  return p?.ean || "";
}

/* Acima disto o WhatsApp começa a cortar o texto preenchido pelo link.
   Não é número documentado; 2.000 é o patamar que se sustenta nos clientes
   antigos de Android, que são justamente os que cortam mais cedo. */
const LIMITE_URL_WHATSAPP = 2000;

/* O link do WhatsApp já no endereço FINAL, e não no wa.me.

   O wa.me redireciona para o api.whatsapp.com/send, e nesse redirecionamento
   os emojis "de quatro bytes" (🛒 👤 📞 🚚 📍 💳 📋 🏪, tudo acima de
   U+FFFF) viram "�". Visto num pedido de verdade: a mensagem chegava com
   "� NOVO PEDIDO", "� Entrega", "� Pix" — e "—" e "•", que são de três
   bytes, chegavam inteiros, que foi o que denunciou a causa. Indo direto
   ao destino não há redirecionamento, e o texto chega como saiu daqui.
   No celular, o api.whatsapp.com/send abre o app do mesmo jeito.

   Só isso não bastou: pelo computador (o api.whatsapp.com abrindo o
   WhatsApp do Windows) os emojis de quatro bytes continuaram virando
   "�" — visto num pedido de 11/12/2026, com o "—" de novo inteiro. Por
   isso a mensagem do pedido usa só símbolos de até três bytes (✅ ☎️
   ➡️ ✋ ✉️ ☑️ ⚠️, todos abaixo de U+FFFF), que chegam inteiros por
   qualquer caminho. Não volte a pôr 🛒 📞 🚚 ali. */
function linkWhatsApp(texto, numero = WHATS_LOJA) {
  return `https://api.whatsapp.com/send?phone=${numero}&text=${encodeURIComponent(texto)}`;
}

function tamanhoDaURL(texto) {
  return linkWhatsApp(texto).length;
}

/* Número do pedido: 9 dígitos, sem letra nenhuma.

   Não é sorteio puro, e não podia ser. Este número é chave primária do
   histórico e é o que casa o WhatsApp com a planilha: dois pedidos com o
   mesmo número fariam um sobrescrever o outro sem ninguém perceber. Com
   6 dígitos sorteados isso acontece em 39% dos casos já no milésimo
   pedido; mesmo com 8, chega a 39% em dez mil.

   Então: 3 dígitos sorteados na frente, e atrás os 6 últimos dígitos do
   relógio em segundos. A parte do relógio não repete por 11 dias, e a
   sorteada quebra o empate de dois pedidos no mesmo segundo — em
   simulação de um ano a 200 pedidos por dia, deu zero a seis colisões.

   Os dígitos sorteados vêm primeiro de propósito: com o relógio na
   frente, pedidos seguidos sairiam quase iguais (369537447, 369544900) e
   pareceriam sequenciais. */
function gerarNumeroDoPedido() {
  const sorteio = Math.floor(Math.random() * 1000);
  const relogio = Math.floor(Date.now() / 1000) % 1000000;

  return String(sorteio).padStart(3, "0") + String(relogio).padStart(6, "0");
}

/* ---- o último pedido tentado, para não duplicar ----
   Guardado no aparelho (localStorage) porque a pessoa pode fechar a aba
   e voltar; 30 minutos depois, o mesmo carrinho já é outro pedido. */
const CHAVE_ULTIMO_PEDIDO = "ultimoPedido";
const REENVIO_MS = 30 * 60 * 1000;

function assinaturaDoPedido({ telefone, tipoEntrega, enderecoTexto, totalGeral }) {
  const itens = carrinho
    .map((p) => `${p.codigo || p.ean || p.nome}x${p.qtd}`)
    .sort()
    .join(",");
  return [LojaAtual.slug() || "", String(telefone || "").replace(/\D/g, ""), tipoEntrega,
          enderecoTexto || "", Number(totalGeral || 0).toFixed(2), itens].join("|");
}

function pedidoRepetido(dados) {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_ULTIMO_PEDIDO) || "null");
    if (!salvo || !salvo.ref || !salvo.codigo) return null;
    if (Date.now() - Number(salvo.quando) > REENVIO_MS) return null;
    return salvo.assinatura === assinaturaDoPedido(dados) ? salvo : null;
  } catch (e) { return null; }
}

function lembrarPedido(dados, ref, codigo) {
  try {
    localStorage.setItem(CHAVE_ULTIMO_PEDIDO, JSON.stringify({
      assinatura: assinaturaDoPedido(dados), ref, codigo, quando: Date.now()
    }));
  } catch (e) { /* sem armazenamento: segue como antes */ }
}

function abrirWhatsApp(texto) {
  const url = linkWhatsApp(texto);
  const janela = window.open(url, "_blank");
  return { url, abriu: !!janela };
}

function salvar() {
  try {
    localStorage.setItem("carrinho", JSON.stringify(carrinho));
    localStorage.setItem(CHAVE_DONO_CARRINHO, donoDoCarrinho());
  } catch (e) {
    console.warn("Não foi possível salvar o carrinho.", e);
  }
  renderCarrinho();
  atualizarTotais();
}

function limparCarrinho() {
  carrinho = [];

  document.querySelectorAll("[data-codigo]").forEach(card => {
    const span = card.querySelector(".controle span, .controle-mini span");
    if (span) span.textContent = "0";
  });

  const check = el("confirmaReceita");
  if (check) check.checked = false;

  el("linkPedido")?.remove();
  resetarFrete();
  salvar();
}

/* =========================
📋 RENDER LISTA DO CARRINHO
========================= */
function renderCarrinho() {
  const container = el("itens");
  if (!container) return;

  /* Na página do carrinho, o formulário inteiro some quando não há o que
     comprar: pedir nome, telefone e CEP para um carrinho vazio é um beco
     sem saída. Quem manda na tela nesse caso é o "Continuar comprando". */
  const bloco = el("blocoCheckout");
  if (bloco) bloco.hidden = !carrinho.length;

  if (!carrinho.length) {
    container.innerHTML = `<p class="carrinho-vazio">Seu carrinho está vazio</p>`;
    atualizarAvisoControleEspecial();
    return;
  }

  container.innerHTML = carrinho.map(p => {

    const conta = contaDoItem(p);
    const oferta = ofertaDoItem(p);

    /* Três informações diferentes, e cada uma só aparece quando tem o
       que dizer:
         o rótulo da oferta       — sempre que ela existe
         o que esta linha custou  — só quando a oferta mudou a conta,
                                    senão "R$ 5,00 cada" já responde
         o convite                — só quando falta pouco para o
                                    próximo pacote */
    const rotulo = oferta ? PromoQtd.rotulo(oferta, p.preco) : "";
    const convite = oferta ? PromoQtd.convite(oferta, p.qtd, p.preco) : "";

    return `
    <div class="item">
      <div class="item-info">
        <b>${esc(p.nome)}</b>
        <small>${fmt(p.preco)} cada</small>
        ${rotulo ? `<small class="item-oferta">${esc(rotulo)}</small>` : ""}
        ${conta.economia > 0
            /* "Você paga", e não "3 por R$ 19,99": quando a quantidade
               fecha o pacote exato, essa segunda frase era idêntica ao
               rótulo logo acima e a linha ficava gaguejando. Esta diz
               o que a de cima não diz — o que sai do bolso agora. */
            ? `<small class="item-oferta-conta">Você paga ${fmt(conta.total)}
                 <span>· economia de ${fmt(conta.economia)}</span></small>`
            : ""}
        ${convite ? `<small class="item-oferta-convite">${esc(convite)}</small>` : ""}
      </div>
      <div class="item-qtd">
        <button class="qtd-btn" data-acao="menos" data-codigo="${esc(p.codigo)}" aria-label="Remover uma unidade de ${esc(p.nome)}">−</button>
        <span>${p.qtd}</span>
        <button class="qtd-btn" data-acao="mais" data-codigo="${esc(p.codigo)}" aria-label="Adicionar uma unidade de ${esc(p.nome)}">+</button>
      </div>
    </div>`;

  }).join("");

  atualizarAvisoControleEspecial();
}

/* =========================
📋 CONTROLE ESPECIAL NO CARRINHO (Portaria 344, listas C)
Itens destas listas entram no carrinho normalmente, mas a lei só permite
entrega remota se a receita for conferida antes do envio (Art. 34-B) - o
site não consegue anexar a foto sozinho num link wa.me, então quem garante
isso é o cliente, confirmando aqui que vai enviar a receita pelo WhatsApp
depois de finalizar o pedido (conforme o POP de entregas remotas da loja).
========================= */
function itensDeControleEspecialNoCarrinho() {
  return carrinho
    .map(item => ({ item, p: produtos.find(x => String(x.codigo) === String(item.codigo)) }))
    .filter(({ p }) => p && p.confirmarReceita);
}

function atualizarAvisoControleEspecial() {
  const box = el("avisoControleEspecial");
  if (!box) return;

  const tem = itensDeControleEspecialNoCarrinho().length > 0;
  box.style.display = tem ? "block" : "none";

  // some o item, some a obrigação de confirmar de novo
  if (!tem) {
    const check = el("confirmaReceita");
    if (check) check.checked = false;
  }
}

/* O rótulo da oferta de quantidade de um produto, ou "" quando ele não
   tem nenhuma — ou quando a que tem saiu mais cara que o preço normal e
   o promoQtd.js a descartou. */
function rotuloDaOfertaQtd(p) {
  return p && p.ofertaQtd ? PromoQtd.rotulo(p.ofertaQtd, p.preco) : "";
}

/* =========================
💰 TOTAIS
========================= */
/* A oferta de quantidade que vale para um item do carrinho, hoje.

   Vem do produto no catálogo, e não do item guardado: o carrinho
   sobrevive a recarga e a troca de dia, e uma oferta que terminou
   ontem não pode continuar valendo no carrinho de quem deixou a aba
   aberta desde então. */
function ofertaDoItem(item) {
  const p = produtos.find(x => String(x.codigo) === String(item.codigo));
  return p ? (p.ofertaQtd || null) : null;
}

/* O que esta linha do carrinho custa, já com a oferta aplicada.

   A conta mora no promoQtd.js, que roda sem navegador e tem teste.
   Aqui só se escolhe a oferta e se entrega o preço do dia. */
function contaDoItem(item) {
  return PromoQtd.aplicar(ofertaDoItem(item), item.qtd, item.preco);
}

function subtotalCarrinho() {
  return carrinho.reduce((a, b) => a + contaDoItem(b).total, 0);
}

/* Quanto as ofertas de quantidade tiraram do subtotal. Vai escrito na
   tela e na mensagem do WhatsApp: desconto que ninguém vê é desconto
   que a loja deu sem receber crédito por dar. */
function economiaDasOfertas() {
  return carrinho.reduce((a, b) => a + contaDoItem(b).economia, 0);
}

function valorFreteAtual() {
  const tipo = el("tipoEntrega")?.value;
  if (tipo !== "Entrega" || !freteCalculado) return 0;
  if (FRETE_GRATIS_ACIMA_DE > 0 && subtotalCarrinho() >= FRETE_GRATIS_ACIMA_DE) return 0;
  return freteCalculado.valor;
}

/* =========================
🎟️ CUPOM DE DESCONTO
=========================
Quem valida é o SERVIDOR. O que mora aqui é só o que a tela mostra: o
código digitado e o desconto que veio de lá.

Validar no navegador seria mais rápido e estaria errado — o site não
cobra nada, o pedido vira mensagem de WhatsApp e quem cobra é a pessoa
do balcão. Um cupom inventado no console apareceria para ela como
qualquer outro, e ela daria o desconto.

O cupom é reconferido no envio do pedido, e lá o servidor refaz o total.
Entre aplicar e finalizar cabe de tudo: o cupom expirar, o carrinho
mudar de valor, alguém editar o JSON. */
let cupomAplicado = null;

/* CUPOM PELO LINK: site/?cupom=BEMVINDO10, em qualquer página.

   Copiar e colar um código no celular é onde a promoção se perde: a
   pessoa troca de app, volta, não acha o campo. Com o link, o código é
   guardado ao chegar (anotarCupomDoEndereco) e o carrinho aplica
   sozinho — a pessoa só vê "Cupom aplicado".

   Guardar não é validar: o servidor continua decidindo tudo na hora do
   carrinho (mínimo, prazo, limite por telefone, unidade). Guardado por
   7 dias, que é o tempo de alguém clicar no anúncio hoje e comprar no
   fim de semana; esquecido quando o pedido sai com ele. */
const CUPOM_GUARDADO = "cupom-do-link";
const CUPOM_GUARDADO_VALIDADE_MS = 7 * 24 * 60 * 60 * 1000;

function codigoDeCupomValido(bruto) {
  const codigo = String(bruto || "").trim().toUpperCase();
  return /^[A-Z0-9-]{1,40}$/.test(codigo) ? codigo : "";
}

function cupomGuardado() {
  try {
    const g = JSON.parse(localStorage.getItem(CUPOM_GUARDADO) || "null");
    if (!g || Date.now() - Number(g.quando) > CUPOM_GUARDADO_VALIDADE_MS) return "";
    return codigoDeCupomValido(g.codigo);
  } catch {
    return "";
  }
}

function guardarCupom(codigo) {
  try {
    localStorage.setItem(CUPOM_GUARDADO, JSON.stringify({ codigo, quando: Date.now() }));
  } catch { /* armazenamento bloqueado: o link só não sobrevive à troca de página */ }
}

function esquecerCupomGuardado() {
  try { localStorage.removeItem(CUPOM_GUARDADO); } catch { /* idem */ }
}

/* Lido, guardado e apagado da barra — como o ?c= da campanha. O
   endereço que sobra é o que a pessoa compartilha, e ele não deve levar
   o cupom de boas-vindas para o grupo da família inteira. */
function anotarCupomDoEndereco() {
  let codigo = "";
  try {
    codigo = codigoDeCupomValido(new URLSearchParams(location.search).get("cupom"));
  } catch {
    return;
  }
  if (!codigo) return;

  guardarCupom(codigo);

  try {
    const url = new URL(location.href);
    url.searchParams.delete("cupom");
    history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
  } catch { /* fica o endereço com o cupom: feio, não quebra */ }

  /* Na página do carrinho quem fala é o próprio campo do cupom. */
  if (!el("cupom")) {
    setTimeout(() => toast(`Cupom ${codigo} ativado! O desconto entra no carrinho.`), 600);
  }
}

/* Página do carrinho: o cupom guardado entra sozinho, já escrito no
   campo — a pessoa vê qual código está valendo e pode trocar. */
async function aplicarCupomGuardado() {
  const codigo = cupomGuardado();
  if (!codigo || !el("cupom") || cupomAplicado) return;
  el("cupom").value = codigo;
  if (!carrinho.length) {
    recadoDoCupom(`Cupom ${codigo} guardado: o desconto entra quando você adicionar produtos.`, "ok");
    return;
  }
  await aplicarCupom(codigo, { silencioso: true });
}

function descontoAtual() {
  return cupomAplicado ? Number(cupomAplicado.desconto) || 0 : 0;
}

function recadoDoCupom(texto, tipo) {
  const alvo = el("cupomRecado");
  if (!alvo) return;
  alvo.hidden = !texto;
  alvo.textContent = texto || "";
  alvo.dataset.tipo = tipo || "";
}

/* O cupom cai sozinho quando o carrinho muda de valor.

   Sem isto, quem aplica "R$ 10 acima de R$ 50" e depois tira itens até
   R$ 30 fecha o pedido com o desconto na tela — e o servidor recusa na
   hora do envio, com a pessoa já achando que pagou menos. Melhor
   avisar agora, com o carrinho aberto, do que no WhatsApp. */
async function reconferirCupom() {
  /* Sem cupom aplicado, tenta o do link: o "mínimo de R$ 50" que
     recusou com o carrinho em R$ 30 passa a valer quando ele cresce. */
  if (!cupomAplicado) return aplicarCupomGuardado();
  await aplicarCupom(cupomAplicado.codigo, { silencioso: true });
}

/* Site único: o CEP pode trocar a unidade que atende, e o cupom
   conferido na anterior pode não valer na nova (cupom criado só numa
   filial). Sem reconferir, a tela seguia "Cupom aplicado" e o servidor
   tirava o desconto na hora do pedido, em silêncio. */
document.addEventListener("unidadeTrocada", async () => {
  if (!cupomAplicado) return;
  const codigo = cupomAplicado.codigo;
  await reconferirCupom();
  if (!cupomAplicado) {
    recadoDoCupom(`O cupom ${codigo} não vale na unidade que vai atender seu endereço.`, "erro");
  }
});

async function aplicarCupom(codigoBruto, { silencioso = false } = {}) {

  const codigo = String(codigoBruto ?? el("cupom")?.value ?? "").trim().toUpperCase();

  if (!codigo) {
    /* Apagou o campo e apertou Aplicar: tirou o cupom, inclusive o do
       link — senão ele voltaria sozinho no próximo carregamento. */
    if (!silencioso) esquecerCupomGuardado();
    cupomAplicado = null;
    recadoDoCupom("");
    atualizarTotais();
    return;
  }

  if (!API_PEDIDOS_D1) return;

  const botao = el("aplicarCupom");
  if (botao && !silencioso) { botao.disabled = true; botao.textContent = "Conferindo…"; }

  try {

    const resposta = await fetch(LojaAtual.api(API_PEDIDOS_D1, "/cupom/validar"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        codigo,
        subtotal: subtotalCarrinho(),
        frete: valorFreteAtual(),
        telefone: el("telefone")?.value || "",
        /* A distância até a loja, para o cupom que vale só perto
           ("entrega grátis até 3 km"). Vem da conta do frete, que já
           geocodificou o endereço — não há segunda consulta ao mapa.

           Zero quando o cliente ainda não calculou a entrega, e o
           worker recusa nesse caso em vez de liberar: liberar na dúvida
           daria frete grátis a quem mora a 9 km e não preencheu o CEP,
           que é justamente o que o raio existe para evitar. */
        km: freteCalculado ? freteCalculado.dist : 0
      })
    });

    const dados = await resposta.json().catch(() => ({}));

    if (dados.valido) {
      cupomAplicado = { codigo: dados.codigo, desconto: dados.desconto, tipo: dados.tipo };
      recadoDoCupom(`Cupom ${dados.codigo} aplicado.`, "ok");
      /* O que vale é o último que entrou: digitado ou do link. */
      if (codigoDeCupomValido(dados.codigo)) guardarCupom(codigoDeCupomValido(dados.codigo));
    } else {
      cupomAplicado = null;
      recadoDoCupom(dados.motivo || "Cupom não encontrado.", "erro");
      /* Recusa que não muda com o carrinho: o cupom do link não volta.
         "Não encontrado" fica guardado — no site único ele pode ser de
         outra unidade, e o CEP ainda pode trocar quem atende. */
      if (/expirou|limite de usos|já usou/i.test(dados.motivo || "")) esquecerCupomGuardado();
    }

  } catch (e) {
    /* Sem rede, o cupom não entra — e dizer isso é melhor que deixar a
       pessoa achando que entrou e descobrir no balcão. */
    cupomAplicado = null;
    recadoDoCupom("Não consegui conferir o cupom agora. Tente de novo.", "erro");
  }

  if (botao && !silencioso) { botao.disabled = false; botao.textContent = "Aplicar"; }

  atualizarTotais();

}

function atualizarTotais() {
  const subtotal = subtotalCarrinho();
  const qtd = carrinho.reduce((a, b) => a + b.qtd, 0);
  const frete = valorFreteAtual();
  const desconto = Math.min(descontoAtual(), subtotal + frete);
  const totalGeral = Math.max(subtotal + frete - desconto, 0);

  el("total") && (el("total").textContent = fmt(totalGeral));
  el("qtd") && (el("qtd").textContent = qtd);
  el("qtdTop") && (el("qtdTop").textContent = qtd);
  el("totalTop") && (el("totalTop").textContent = fmt(totalGeral));

  /* Resumo destrinchado — só existe na página do carrinho. Na barra fixa
     da vitrine cabe um número só, e lá o que importa é o total; aqui, na
     hora de confirmar, o cliente quer ver de onde saiu esse total. A
     linha do frete some quando é retirada na loja, para não anunciar uma
     taxa que ninguém vai pagar. */
  el("resumoSubtotal") && (el("resumoSubtotal").textContent = fmt(subtotal));
  el("resumoTotal") && (el("resumoTotal").textContent = fmt(totalGeral));

  const linhaDesconto = el("linhaDesconto");
  if (linhaDesconto) {
    linhaDesconto.hidden = !desconto;
    el("rotuloDesconto") &&
      (el("rotuloDesconto").textContent =
        cupomAplicado ? `Desconto (${cupomAplicado.codigo})` : "Desconto");
    el("resumoDesconto") && (el("resumoDesconto").textContent = "− " + fmt(desconto));
  }

  const linhaFrete = el("linhaFrete");
  if (linhaFrete) {
    const entregando = el("tipoEntrega")?.value === "Entrega";
    linhaFrete.hidden = !entregando;
    /* "a calcular" promete uma conta que vai acontecer. Quando a loja
       não tem coordenada, ela não vai — e deixar "a calcular" no
       resumo faria o cliente procurar um botão que não resolve. */
    el("resumoFrete") &&
      (el("resumoFrete").textContent = freteCalculado
        ? fmt(frete)
        : (LOJA_SEM_COORDENADA ? "a combinar" : "a calcular"));
  }

  mostrarMinimo();

  document.querySelector(".header-carrinho")?.classList.toggle("tem-itens", qtd > 0);
  document.body.classList.toggle("carrinho-com-itens", qtd > 0);
}

/* O aviso de pedido mínimo, e o botão travado junto.

   Diz QUANTO FALTA, e não só "o mínimo é R$ 19,99": a primeira frase é
   uma tarefa que o cliente sabe cumprir, a segunda é uma regra que ele
   tem de calcular. É a diferença entre pôr mais um item no carrinho e
   desistir.

   O botão fica desabilitado de verdade, e não só avisando no clique —
   quem chega ao fim do pedido e leva um toast de recusa já preencheu
   nome, telefone e endereço à toa. */
function mostrarMinimo() {

  const aviso = el("avisoMinimo");
  const botao = document.querySelector(".btn-finalizar");

  if (!aviso && !botao) return;

  const falta = faltaParaOMinimo();
  const temItem = carrinho.length > 0;

  if (aviso) {
    aviso.hidden = !(falta > 0 && temItem);
    if (falta > 0 && temItem) {
      aviso.innerHTML =
        `Faltam <strong>${fmt(falta)}</strong> para fechar o pedido. ` +
        `O mínimo para entrega é ${fmt(PEDIDO_MINIMO)} em produtos, sem contar a taxa.`;
    }
  }

  if (botao) {
    const barrado = falta > 0 && temItem;
    botao.disabled = barrado;
    botao.classList.toggle("btn-finalizar-barrado", barrado);
  }

}

/* =========================
🚚 TIPO DE ENTREGA
========================= */
function toggleEndereco() {
  const tipo = el("tipoEntrega")?.value;
  const box = el("boxEndereco");
  if (!box) return;

  box.style.display = tipo === "Entrega" ? "flex" : "none";
  if (tipo !== "Entrega") resetarFrete();
  atualizarTotais();
}

/* =========================
📮 CEP — máscara e busca (ViaCEP)
========================= */
/* Telefone com a máscara (11) 98765-4321.

   Celular e fixo não têm o mesmo tamanho — 9 dígitos contra 8 —, então a
   máscara decide pelo que já foi digitado, em vez de forçar um formato
   só. Fixo da loja, com 8, fecha como (11) 4321-8765.

   O valor mascarado não atrapalha nada adiante: o telValido() e o
   soDigitos() do worker já tiram tudo que não é número, e é pelos
   dígitos que o cliente é reconhecido entre um pedido e outro. */
function mascaraTelefone(input) {
  const d = input.value.replace(/\D/g, "").slice(0, 11);

  let v = d;
  if (d.length > 10)     v = d.replace(/^(\d{2})(\d{5})(\d{0,4}).*/, "($1) $2-$3");
  else if (d.length > 6) v = d.replace(/^(\d{2})(\d{4})(\d{0,4}).*/, "($1) $2-$3");
  else if (d.length > 2) v = d.replace(/^(\d{2})(\d{0,5})/, "($1) $2");
  else if (d.length > 0) v = "(" + d;

  input.value = v;
}

function mascaraCEP(input) {
  let v = input.value.replace(/\D/g, "").slice(0, 8);
  if (v.length > 5) v = v.replace(/(\d{5})(\d)/, "$1-$2");
  input.value = v;
}

function limparCamposEndereco() {
  ["endereco", "bairro", "cidade"].forEach(id => { if (el(id)) el(id).value = ""; });
}

/* Rua, bairro e cidade nascem bloqueados porque, quando o CEP é
   encontrado, deixar digitar só serve para o cliente errar e o entregador
   rodar. Mas a base do ViaCEP não tem todo CEP do Brasil — e quando ela
   não tem, campo bloqueado e vazio vira beco sem saída: o cliente não
   consegue pedir entrega de jeito nenhum, e a loja perde a venda sem
   ficar sabendo por quê.

   Então o bloqueio deixa de ser permanente e passa a seguir o que o CEP
   respondeu. */
function liberarEnderecoManual() {
  ["endereco", "bairro", "cidade"].forEach(id => el(id)?.removeAttribute("readonly"));
  el("endereco")?.focus();
}

function travarEnderecoAutomatico() {
  ["endereco", "bairro", "cidade"].forEach(id => el(id)?.setAttribute("readonly", ""));
}

/* Guarda a busca em andamento para o calcularFrete poder esperá-la.

   Sem isto havia uma corrida: o cliente digita o CEP e toca direto em
   "Calcular taxa de entrega". O toque tira o foco do campo, o que dispara
   esta busca — mas o clique no botão roda antes de a resposta chegar, e
   o frete reclamava "Informe um CEP válido primeiro" com um CEP válido
   na tela. Na segunda tentativa funcionava, o que é o pior tipo de
   defeito: some quando alguém vai conferir. */
let buscaCEPEmAndamento = null;

async function buscarCEP() {
  const cep = el("cep")?.value.replace(/\D/g, "");
  resetarFrete();

  if (!cep || cep.length !== 8) return;

  buscaCEPEmAndamento = (async () => {
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const data = await res.json();

      // o ViaCEP devolve a string "true", não o booleano
      if (data.erro) {
        window.registrarDiagnosticoGA4?.("cep_nao_encontrado");

        /* Segunda chance antes de desistir: o CEP da raiz, com os três
           últimos dígitos zerados. Ele é o CEP geral daquele pedaço da
           cidade e está na base mesmo quando o da rua não está — o
           09761-181 do cliente não existe lá, mas o 09761-000 existe e
           devolve Baeta Neves, São Bernardo do Campo.

           Isso não adivinha a rua, e nem tenta: preenche bairro e cidade,
           que é o que o cálculo da entrega precisa, e deixa a rua para o
           cliente escrever. */
        const raiz = cep.slice(0, 5) + "000";
        const porRegiao = raiz !== cep
          ? await fetch(`https://viacep.com.br/ws/${raiz}/json/`).then(r => r.json()).catch(() => null)
          : null;

        limparCamposEndereco();
        liberarEnderecoManual();

        if (porRegiao && !porRegiao.erro && porRegiao.localidade) {
          el("bairro").value = porRegiao.bairro || "";
          el("cidade").value = porRegiao.localidade;
          mostrarResultadoFrete(
            `Esse CEP não está na base dos Correios, mas identificamos a região (${porRegiao.bairro || porRegiao.localidade}). Escreva a rua e o número que a gente calcula a entrega.`,
            "erro"
          );
        } else {
          mostrarResultadoFrete(
            "Não encontramos esse CEP na base dos Correios. Preencha a rua, o bairro e a cidade à mão que a gente calcula a entrega do mesmo jeito.",
            "erro"
          );
        }

        return;
      }

      el("endereco").value = data.logradouro || "";
      el("bairro").value = data.bairro || "";
      el("cidade").value = data.localidade || "";

      /* CEP de cidade inteira (os terminados em -000, por exemplo) vem
         sem logradouro. Aí a rua continua sendo o cliente que diz. */
      if (data.logradouro) travarEnderecoAutomatico();
      else liberarEnderecoManual();

      el("numero")?.focus();

      /* Cliente que volta a comprar costuma ter o número já preenchido
         pelo navegador: aí o endereço ficou completo agora, e não há o
         que esperar. */
      agendarCalculoFrete();

    } catch (e) {
      console.error("Erro buscar CEP", e);
      window.registrarDiagnosticoGA4?.("cep_erro");
      liberarEnderecoManual();
      mostrarResultadoFrete(
        "Não conseguimos consultar o CEP agora. Preencha o endereço à mão que a gente calcula a entrega do mesmo jeito.",
        "erro"
      );
    } finally {
      buscaCEPEmAndamento = null;
    }
  })();

  await buscaCEPEmAndamento;
}

/* =========================
🚚 FRETE (geocodificação + distância)
========================= */
async function geocodificar(params) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=br&limit=1&${params}`;
  const res = await fetch(url, { headers: { "Accept-Language": "pt-BR" } });
  const data = await res.json();

  if (!data.length) return null;
  return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
}

/* Tenta achar o endereço do mais preciso pro mais amplo, até conseguir
   coordenadas. O Nominatim é bem exigente com texto livre completo, então é
   melhor ir afrouxando a busca aos poucos do que falhar de primeira. */
/* O OpenStreetMap não tem todas as ruas de São Bernardo. "Rua Paul
   Sousa", por exemplo, não existe lá em nenhuma grafia — conferido nas
   quatro tentativas de rua, todas vazias. Antes disso significar "não
   conseguimos calcular", e o cliente ficar sem poder pedir, a última
   tentativa desce para o nível do bairro.

   Bairro de São Bernardo tem cerca de um quilômetro, e a área de entrega
   tem oito. O erro que isso introduz na conta cabe dentro da faixa, e o
   resultado sai marcado como aproximado — a tela diz que é pela região,
   e a loja confirma no WhatsApp. É melhor do que uma venda perdida por
   causa de um mapa incompleto. */
async function geocodificarComFallback({ numero, endereco, bairro, cidade, cepLimpo }) {
  const tentativas = [
    // nível da porta
    { params: `street=${encodeURIComponent(`${numero} ${endereco}`)}&city=${encodeURIComponent(cidade)}&postalcode=${cepLimpo}` },
    { params: `street=${encodeURIComponent(endereco)}&city=${encodeURIComponent(cidade)}` },
    { params: `postalcode=${cepLimpo}&country=Brasil` },
    { params: `q=${encodeURIComponent(`${endereco}, ${bairro}, ${cidade}, Brasil`)}` },

    // nível da região: não acha a casa, acha o pedaço da cidade
    bairro ? { params: `q=${encodeURIComponent(`${bairro}, ${cidade}, Brasil`)}`, aproximado: true } : null,
    cidade ? { params: `q=${encodeURIComponent(`${cidade}, Brasil`)}`, aproximado: true } : null
  ].filter(Boolean);

  for (const tentativa of tentativas) {
    try {
      const coords = await geocodificar(tentativa.params);
      if (coords) return { ...coords, aproximado: !!tentativa.aproximado };
    } catch (e) {
      console.error("Tentativa de geocodificação falhou", tentativa.params, e);
    }
  }

  return null;
}

function calcularDistanciaKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) *
    Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2;

  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function mostrarResultadoFrete(msg, tipo) {
  const resultado = el("resultadoFrete");
  if (!resultado) return;

  resultado.textContent = msg;
  resultado.style.display = "block";
  resultado.classList.remove("ok", "erro");
  resultado.classList.add(tipo);
}

function resetarFrete() {
  freteCalculado = null;

  /* A chave vai junto. Sem isso, apagar e redigitar o mesmo endereço
     cairia no "já calculei esse" e a taxa nunca voltaria para a tela. */
  chaveFreteCalculada = "";
  clearTimeout(relogioFrete);

  const resultado = el("resultadoFrete");
  if (resultado) {
    resultado.style.display = "none";
    resultado.textContent = "";
    resultado.classList.remove("ok", "erro");
  }

  atualizarTotais();
}

/* ---------------------------------------------------------------------
   Cálculo automático: o cliente não devia ter que pedir
   ---------------------------------------------------------------------

   Antes, a taxa só aparecia depois de um clique em "Calcular taxa de
   entrega". Quem não reparasse no botão chegava ao fim do pedido com
   "a calcular" no lugar do valor — e quanto custa o que se está
   comprando não pode ser uma coisa que o cliente precise descobrir que
   precisa pedir.

   NÃO DÁ PARA CALCULAR SÓ COM O CEP, e vale dizer por quê: a conta é
   feita sobre as coordenadas da PORTA, achadas a partir de rua +
   número. O CEP preenche a rua; o número é o cliente que digita. Então
   o gatilho não é "CEP preenchido", é "endereço completo" — o que na
   prática acontece no instante em que ele termina de digitar o número,
   logo depois do CEP. Da cadeira dele, é automático.

   Três cuidados, e cada um é um defeito que existiria sem ele:

     - ESPERAR a digitação parar. Sem isso, "123" dispara três
       geocodificações, e o Nominatim pede no máximo uma por segundo.
       Abusar derruba o serviço para todo mundo, inclusive para nós;
     - NÃO repetir o mesmo endereço. Sair e voltar do campo sem mudar
       nada não é endereço novo;
     - a resposta ANTIGA não pode vencer a nova. Com duas consultas no
       ar e a primeira demorando mais, o cliente ficaria com a taxa do
       endereço que ele acabou de corrigir. */

const ESPERA_DIGITACAO_MS = 700;

let relogioFrete = null;
let chaveFreteCalculada = "";
let sequenciaFrete = 0;

function enderecoDoFormulario() {
  return {
    numero: el("numero")?.value.trim() || "",
    endereco: el("endereco")?.value.trim() || "",
    bairro: el("bairro")?.value.trim() || "",
    cidade: el("cidade")?.value.trim() || "",
    cepLimpo: (el("cep")?.value || "").replace(/\D/g, "")
  };
}

function chaveDoEndereco(e) {
  return [e.cepLimpo, e.endereco, e.numero, e.bairro, e.cidade]
    .map((p) => p.toLowerCase().replace(/\s+/g, " ")).join("|");
}

function enderecoEstaCompleto(e) {
  return !!(e.endereco && e.cidade && e.numero);
}

/* Chamada a cada tecla dos campos de endereço. Barata de propósito: só
   remarca o relógio e sai. */
function agendarCalculoFrete() {
  clearTimeout(relogioFrete);

  if (el("tipoEntrega")?.value !== "Entrega") return;

  relogioFrete = setTimeout(() => {
    const atual = enderecoDoFormulario();
    if (!enderecoEstaCompleto(atual)) return;
    if (chaveDoEndereco(atual) === chaveFreteCalculada) return;
    calcularFrete({ automatico: true });
  }, ESPERA_DIGITACAO_MS);
}

/* `automatico` muda duas coisas: não reclama de campo faltando (o
   cliente ainda está digitando, e avisar seria atrapalhar) e dá o aviso
   de "calculando" na área do resultado, em vez de no botão — que ele
   não clicou e pode nem estar olhando. */
async function calcularFrete({ automatico = false } = {}) {
  // se o cliente tocou no botão logo depois de digitar o CEP, a consulta
  // ainda está voando; sem esperar, o endereço estaria vazio aqui
  if (buscaCEPEmAndamento) await buscaCEPEmAndamento.catch(() => {});

  /* Farmácia sem coordenada no cadastro: não há de onde medir.

     Sai antes de qualquer outra coisa — inclusive antes de cobrar rua e
     número —, porque não adianta exigir o endereço do cliente para uma
     conta que não vai acontecer. A taxa fica combinada na conversa, que
     é o que o site já faz quando não acha a rua no mapa.

     Calcular assim mesmo seria usar a coordenada da PRIMEIRA farmácia,
     escrita no alto deste arquivo, e cobrar de um cliente de Diadema a
     distância até São Bernardo. Ver LOJA_SEM_COORDENADA. */
  const redeAtiva = !!(window.Rede && window.Rede.ativa());
  if (LOJA_SEM_COORDENADA && !redeAtiva) {
    freteCalculado = null;
    mostrarResultadoFrete(
      "Nosso time de vendas confirma a taxa de entrega no WhatsApp quando receber seu pedido.",
      "ok"
    );
    atualizarTotais();
    return;
  }

  const { numero, endereco, bairro, cidade, cepLimpo } = enderecoDoFormulario();

  if (!endereco || !cidade) return automatico ? undefined : toast("Preencha a rua e a cidade");
  if (!numero) return automatico ? undefined : toast("Informe o número do endereço");

  /* Quem chega pelo botão recalcula mesmo sem nada ter mudado — é o
     caminho de tentar de novo depois de um erro de rede. */
  const chave = chaveDoEndereco({ numero, endereco, bairro, cidade, cepLimpo });
  const minhaVez = ++sequenciaFrete;
  window.registrarDiagnosticoGA4?.("frete_consultado");
  const fuiAtropelado = () => minhaVez !== sequenciaFrete;

  const btn = el("btnCalcularFrete");
  if (btn) { btn.disabled = true; btn.textContent = "Calculando..."; }
  if (automatico) mostrarResultadoFrete("Calculando a taxa de entrega…", "ok");

  try {
    const coords = await geocodificarComFallback({ numero, endereco, bairro, cidade, cepLimpo });

    /* O cliente já mudou o endereço enquanto esta consulta voava: o
       resultado dela é sobre um endereço que não está mais na tela. */
    if (fuiAtropelado()) return;

    if (!coords) {
      window.registrarDiagnosticoGA4?.("frete_erro");
      freteCalculado = null;
      mostrarResultadoFrete("Não localizamos esse endereço automaticamente. Fale com a gente pelo WhatsApp para confirmar a entrega.", "erro");
      return;
    }

    /* Site único: o endereço completo escolhe a unidade mais próxima
       que entrega ali, e a taxa é medida DELA. Mede com a coordenada e o
       raio que a escolha devolveu, sem esperar o cadastro da unidade
       nova carregar — o WhatsApp e o rodapé trocam logo depois, sozinhos. */
    let origemLat = LOJA_LAT, origemLng = LOJA_LNG, raioMax = RAIO_MAX_KM;
    if (redeAtiva) {
      const escolhida = await window.Rede.escolherPorCoordenada(coords).catch(() => null);
      if (fuiAtropelado()) return;
      if (escolhida) {
        origemLat = escolhida.unidade.lat;
        origemLng = escolhida.unidade.lng;
        raioMax = escolhida.unidade.raio;
      } else if (LOJA_SEM_COORDENADA) {
        freteCalculado = null;
        mostrarResultadoFrete("Nosso time de vendas confirma a taxa de entrega no WhatsApp quando receber seu pedido.", "ok");
        return;
      }
    }

    const dist = calcularDistanciaKm(origemLat, origemLng, coords.lat, coords.lng);

    if (dist > raioMax) {
      window.registrarDiagnosticoGA4?.("frete_fora_area");
      freteCalculado = null;
      chaveFreteCalculada = chave;
      mostrarResultadoFrete(`Endereço fora da área de entrega (${dist.toFixed(1)} km). Finalize como retirada e solicite a entrega por aplicativo.`, "erro");
      return;
    }

    window.registrarDiagnosticoGA4?.("frete_calculado");
    const valor = calcularValorFrete(dist);
    freteCalculado = { dist, valor, aproximado: coords.aproximado };
    chaveFreteCalculada = chave;

    const gratis = FRETE_GRATIS_ACIMA_DE > 0 && subtotalCarrinho() >= FRETE_GRATIS_ACIMA_DE;
    const base = gratis
      ? `Entrega grátis neste pedido (${dist.toFixed(1)} km)`
      : `Taxa de entrega: ${fmt(valor)} (${dist.toFixed(1)} km)`;

    /* Quando a conta saiu do bairro e não da porta, o cliente precisa
       saber — senão uma diferença na entrega vira discussão no balcão. */
    mostrarResultadoFrete(
      coords.aproximado
        /* "Nosso time de vendas", e não "a farmacêutica": conferir taxa
           de entrega é atendimento, não ato farmacêutico. Quem responde
           o WhatsApp sobre frete é quem está no balcão. A farmacêutica
           continua nomeada onde o assunto é dela — receita, controlado,
           orientação sobre medicamento. */
        ? `${base}. Valor estimado pela região: não achamos essa rua no mapa, então nosso time de vendas confirma a taxa no WhatsApp.`
        : base,
      "ok"
    );
  } catch (e) {
    console.error("Erro calcular frete", e);
    if (fuiAtropelado()) return;
    window.registrarDiagnosticoGA4?.("frete_erro");
    /* Sem gravar a chave de propósito: foi falha de rede, não resposta
       sobre este endereço. Deixar gravada faria a tentativa seguinte,
       com o MESMO endereço, ser descartada como repetida. */
    freteCalculado = null;
    mostrarResultadoFrete("Erro ao calcular a taxa de entrega. Tente novamente.", "erro");
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = `${icone("pin", 14)}Recalcular taxa de entrega`; }
    atualizarTotais();
  }
}

/* =========================
💳 PAGAMENTO
========================= */
function trocarPagamento() {
  const pagamento = el("pagamento")?.value;
  const box = el("boxTroco");
  if (!box) return;

  if (pagamento === "Dinheiro") {
    box.style.display = "block";
    if (el("trocoInput") && !el("trocoInput").value) el("trocoInput").value = "R$ 0,00";
  } else {
    box.style.display = "none";
    if (el("trocoInput")) el("trocoInput").value = "";
  }
}

function formatarTroco(input) {
  let valor = input.value.replace(/\D/g, "");

  if (!valor) {
    input.value = "R$ 0,00";
    return;
  }

  valor = (parseInt(valor, 10) / 100).toFixed(2);
  input.value = "R$ " + valor.replace(".", ",");
}

/* =========================
📦 FINALIZAR PEDIDO
========================= */
function finalizar() {
  if (!carrinho.length) return toast("Carrinho vazio");
  window.registrarEventoGA4?.("inicio_finalizacao");

  /* Trava de segurança, e não checagem de conveniência.

     Quem decide se o pedido exige receita é itensDeControleEspecialNoCarrinho(),
     que cruza o carrinho com o catálogo. Com o catálogo fora do ar essa
     função devolve lista vazia — ou seja, um pedido de antibiótico
     passaria SEM a confirmação da receita, em silêncio, e ninguém na loja
     saberia. Falhar calado do lado errado da Portaria 344 não é opção.

     Some daqui também a conferência de preço que o reconciliarCarrinho
     faz: sem catálogo, o valor no carrinho é o que estava guardado no
     aparelho, que pode ser de antes de um reajuste. */
  if (!produtos.length) {
    return toast("Não conseguimos conferir o catálogo agora. Recarregue a página e tente de novo.");
  }

  /* Mesmo com o botão desabilitado: o Enter do teclado, um clique que
     escapou entre o recalcular e o desenhar, ou alguém chamando
     finalizar() pelo console. A tela orienta; aqui é onde se decide. */
  const faltaMinimo = faltaParaOMinimo();
  if (faltaMinimo > 0) {
    el("avisoMinimo")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return toast(`Faltam ${fmt(faltaMinimo)} para o mínimo de ${fmt(PEDIDO_MINIMO)}`);
  }

  const itensControleEspecial = itensDeControleEspecialNoCarrinho();

  if (itensControleEspecial.length && !el("confirmaReceita")?.checked) {
    el("avisoControleEspecial")?.scrollIntoView({ behavior: "smooth", block: "center" });
    return toast("Confirme o envio da receita para finalizar");
  }

  const nome = el("nome")?.value.trim();
  const telefone = el("telefone")?.value.trim();
  const tipoEntrega = el("tipoEntrega")?.value;
  const pagamento = el("pagamento")?.value;

  if (!nome) return toast("Informe seu nome");
  if (!telValido(telefone || "")) return toast("Informe um telefone válido");
  if (!pagamento) return toast("Escolha a forma de pagamento");

  let enderecoTexto = "";

  if (tipoEntrega === "Entrega") {
    const numero = el("numero")?.value.trim();
    const endereco = el("endereco")?.value.trim();
    const bairro = el("bairro")?.value.trim();
    const cidade = el("cidade")?.value.trim();
    const cep = el("cep")?.value.trim();

    if (!endereco || !numero) return toast("Preencha o endereço completo");

    /* A trava do frete calculado não vale quando a loja não tem
       coordenada: aí não existe conta a fazer, e exigi-la trancaria o
       pedido da filial inteira no último botão. O pedido sai com a taxa
       a combinar, que é como a loja já trabalha enquanto o cadastro não
       está completo. */
    if (!LOJA_SEM_COORDENADA && !freteCalculado) {
      return toast("Calcule a taxa de entrega antes de finalizar");
    }

    enderecoTexto = `${endereco}, ${numero} - ${bairro}, ${cidade} - CEP ${cep}`;
  }

  let trocoTexto = "";
  if (pagamento === "Dinheiro") {
    const valorTroco = Number(
      (el("trocoInput")?.value || "")
        .replace("R$", "")
        .replace(/\s/g, "")
        .replace(/\./g, "")
        .replace(",", ".")
    ) || 0;
    if (valorTroco > 0) trocoTexto = `\nTroco para: ${fmt(valorTroco)}`;
  }

  const subtotal = subtotalCarrinho();
  const frete = tipoEntrega === "Entrega" ? valorFreteAtual() : 0;
  const desconto = Math.min(descontoAtual(), subtotal + frete);
  const totalGeral = Math.max(subtotal + frete - desconto, 0);

  /* O MESMO pedido tocado de novo sai com o MESMO número.

     Cada toque em "Finalizar" gerava um número novo, e o servidor só
     reconhece repetição pelo número. Quando o WhatsApp não abre (o
     navegador do Instagram ou do Facebook bloqueia a janela, a conexão
     cai), o carrinho fica cheio e a pessoa toca de novo — e a loja
     recebia o mesmo pedido cinco vezes, cada um com um número.

     Agora, com o mesmo carrinho, telefone, entrega e total nos últimos
     30 minutos, vale o número (e o link de acompanhar) da primeira
     tentativa. O worker trata o número repetido do mesmo telefone como
     reenvio e não grava de novo. */
  const reenvio = pedidoRepetido({ telefone, tipoEntrega, enderecoTexto, totalGeral });

  // código curto para casar o WhatsApp com a linha da planilha
  const ref = reenvio ? reenvio.ref : gerarNumeroDoPedido();

  /* O link "Acompanhe seu pedido". O código nasce aqui, e não no
     servidor, porque o link vai DENTRO da mensagem do WhatsApp — que
     abre antes de a gravação do pedido responder. É aleatório e longo:
     o número do pedido não serve de chave, porque trocar um dígito dele
     abriria o pedido de outra pessoa. A equipe não precisa mais do link
     do painel aqui: os pedidos chegam na tela de balcão (/pedidos). */
  const codigoAcompanhar = reenvio ? reenvio.codigo : gerarCodigoAcompanhar();
  lembrarPedido({ telefone, tipoEntrega, enderecoTexto, totalGeral }, ref, codigoAcompanhar);
  const linkAcompanhar = new URL("/acompanhar", location.origin);
  linkAcompanhar.searchParams.set("c", codigoAcompanhar);
  if (LojaAtual.slug()) linkAcompanhar.searchParams.set("loja", LojaAtual.slug());

  const foraDoExpediente = typeof proximaAberturaDaLoja === "function" ? proximaAberturaDaLoja() : null;

  const montarMensagem = (comCodigos) => {

    let m = `✅ NOVO PEDIDO — ${ref}\n\n`;

    carrinho.forEach(p => {

      const conta = contaDoItem(p);

      m += `${p.qtd}x ${p.nome} - ${fmt(conta.total)}\n`;

      /* A oferta vai ESCRITA, com o rótulo que o cliente viu.

         Quem cobra é a pessoa do balcão, e uma linha de 3 unidades por
         R$ 10 quando a etiqueta diz R$ 4,50 parece erro do site. Sem a
         explicação ela "corrige" para R$ 13,50 — e quem confiou na
         promoção paga mais caro por causa dela. É a mesma razão de o
         cupom ir escrito na mensagem.

         Sem acento e sem "·" de propósito, como o resto: isto viaja
         dentro da URL do wa.me. */
      if (conta.economia > 0) {
        m += ` Oferta: ${PromoQtd.rotulo(ofertaDoItem(p), p.preco)}`
           + ` (${fmt(p.preco)} cada fora da oferta)\n`;
      }

      /* Site único: o item que a unidade que atende não tem — a equipe
         já sabe, pela mensagem, de qual unidade buscar. */
      const buscar = ondeBuscarNaRede(p);
      if (buscar) m += ` ${buscar}\n`;

      if (!comCodigos) return;

      // Código e código de barras numa linha só embaixo, e não no fim da
      // linha do produto: no celular o WhatsApp quebra a linha onde couber,
      // e um EAN partido no meio não dá para bipar nem copiar.
      //
      // Texto sem acento e sem "·" de propósito: isto tudo viaja dentro de
      // uma URL, onde cada um deles ocupa 6 caracteres. Num pedido de 20
      // itens a diferença passa de 300 caracteres.
      const ean = eanDoItem(p);
      m += ` Cod ${p.codigo}${ean ? ` EAN ${ean}` : ""}\n`;
    });

    if (!comCodigos) {
      m += `\n_Pedido longo: os códigos de barras foram para a planilha, na referência ${ref}._\n`;
    }

    /* O subtotal já vem com as ofertas aplicadas. Dizer quanto elas
       economizaram é o que faz o cliente perceber que a promoção
       funcionou — e é o que a loja quer que ele perceba. */
    const economia = economiaDasOfertas();

    m += `\nSubtotal: ${fmt(subtotal)}`;
    if (economia > 0) m += `\nVoce economizou nas ofertas: ${fmt(economia)}`;
    if (tipoEntrega === "Entrega") m += `\nTaxa de entrega: ${fmt(frete)}`;
    /* O cupom vai escrito na mensagem, com o código.
       Quem vai cobrar é a pessoa do balcão, e um total menor que a soma
       dos itens, sem explicação, é o caminho mais curto para ela
       "corrigir" o valor e cobrar o preço cheio de quem tinha desconto. */
    if (desconto > 0) m += `\nDesconto (${cupomAplicado.codigo}): -${fmt(desconto)}`;
    m += `\n*TOTAL: ${fmt(totalGeral)}*\n`;

    m += `\n☺️ ${nome}`;
    m += `\n☎️ ${telefone}`;
    m += `\n${tipoEntrega === "Entrega" ? "➡️ Entrega" : "✋ Retirada na loja"}`;
    if (enderecoTexto) m += `\n✉️ ${enderecoTexto}`;
    m += `\n☑️ ${pagamento}${trocoTexto}`;
    /* Pedido feito com a loja fechada (o site fica no ar 24 h): a
       equipe lê isto de manhã e precisa da data escrita, não de um
       "amanhã" que já virou hoje. */
    if (foraDoExpediente) {
      m += `\n⏰ *Pedido feito fora do horario.* ${tipoEntrega === "Entrega" ? "Entregar" : "Retirada"} a partir de ${foraDoExpediente.completo}.`;
    }
    if (pagamento === "Pix") m += "\nPagamento via Pix; comprovante a enviar nesta conversa."

    if (itensControleEspecial.length) {
      m += `\n\n⚠️ *Item(ns) com receita neste pedido - envie a foto da receita aqui no WhatsApp antes da entrega:*`;
      itensControleEspecial.forEach(({ item }) => { m += `\n• ${item.nome}`; });
    }

    m += `\n\n⏱️ Acompanhe seu pedido:\n${linkAcompanhar.href}`;
    return m;
  };

  // A mensagem viaja inteira dentro da URL do WhatsApp, que corta o
  // texto passado desse tamanho — calado, no meio da lista. Um pedido
  // grande perderia itens sem ninguém perceber. Quando não couber com os
  // códigos, vai sem eles: a planilha recebe a lista completa de qualquer
  // jeito, então o que se perde é conveniência, não informação.
  let msg = montarMensagem(true);

  if (tamanhoDaURL(msg) > LIMITE_URL_WHATSAPP) msg = montarMensagem(false);

  const pedido = {
    ref,
    cliente: nome,
    telefone,
    entrega: tipoEntrega,
    pagamento,
    subtotal,
    frete,
    total: totalGeral,
    itens: carrinho.map(item => {
      const ean = eanDoItem(item);
      return `${item.qtd}x ${item.nome}${ean ? ` [${ean}]` : ""}`;
    }).join(" | ")
  };

  const dadosD1 = {
        ref,
        acompanhar: codigoAcompanhar,
        cliente: nome,
        telefone,
        entrega: tipoEntrega,
        endereco: enderecoTexto,
        pagamento,
        subtotal,
        frete,
        total: totalGeral,
        /* O código vai; o DESCONTO não. Quem recalcula é o servidor, com
           o cupom conferido de novo na hora — mandar o número daqui
           seria pedir para o navegador dizer quanto quer pagar. */
        cupom: cupomAplicado ? cupomAplicado.codigo : "",
        /* De onde veio esta venda, se veio de algum anúncio nos últimos
           7 dias. Vazio é o caso normal — a maioria dos pedidos não vem
           de campanha nenhuma, e é justamente a comparação com esses
           que diz se o anúncio valeu. */
        campanha: campanhaDeOrigem(),
        temReceita: itensControleEspecial.length > 0,
        itens: carrinho.map(item => {

          const conta = contaDoItem(item);

          return {
            ean: eanDoItem(item),
            codigo: item.codigo,
            descricao: item.nome,
            qtd: item.qtd,
            /* O que a linha CUSTOU dividido pelas unidades, e não o
               preço de etiqueta. O worker regrava total_item como
               qtd x preco, e e esse total que alimenta o faturamento e
               "produtos mais vendidos". Mandando o preco cheio, uma
               loja com "3 por R$ 10" veria no relatorio um faturamento
               que nao teve - e decidiria compra em cima dele. */
            preco: item.qtd > 0 ? conta.total / item.qtd : item.preco
          };

        })
      };
  let enviado = false;
  const enviarPedido = (pagamentoDeclarado = false) => {
    if (enviado) return;
    enviado = true;
    if (pagamentoDeclarado) {
      msg += "\n\nCliente informa que realizou o Pix. Comprovante será anexado nesta conversa; aguardar conferência da loja.";
    }
    /* A planilha não sabe descartar repetição: no reenvio ela já tem a
       linha. O D1, abaixo, recebe de novo — se a primeira gravação
       falhou, é esta que vale; se não, o worker ignora. */
    if (!reenvio) fetch(API_PEDIDOS, { method: "POST", body: JSON.stringify(pedido) })
      .catch(err => console.error("Erro ao salvar pedido:", err));
    let gravacaoD1 = Promise.resolve(null);
    if (API_PEDIDOS_D1) {
      gravacaoD1 = fetch(LojaAtual.api(API_PEDIDOS_D1, "/pedidos"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dadosD1)
      }).then(async resposta => {
        if (!resposta.ok) throw new Error("HTTP " + resposta.status);
        return resposta.json();
      }).catch(err => { console.error("Erro ao gravar no histórico:", err); return null; });

      /* O cupom é conferido de novo no servidor, na hora de gravar: pode
         ter vencido ou esgotado depois de entrar no carrinho. Aí o
         pedido entra sem o desconto — e a cliente, que viu o total com
         desconto na mensagem, precisa saber antes de a loja cobrar. */
      const cupomEnviado = cupomAplicado ? cupomAplicado.codigo : "";
      gravacaoD1.then(resposta => {
        if (cupomEnviado && resposta && resposta.cupom_recusado) {
          avisarCupomRecusado(cupomEnviado, resposta.cupom_recusado, resposta.total);
        }
      });
    }
    window.registrarEventoGA4?.("pedido_whatsapp");
    const { url, abriu } = abrirWhatsApp(msg);
    if (abriu) {
      window.registrarDiagnosticoGA4?.("checkout_whatsapp_aberto");
      toast(`Pedido ${ref} enviado!`);
      /* O cupom foi usado neste pedido: não pode voltar sozinho no
         próximo, onde o servidor recusaria ("você já usou"). */
      if (cupomAplicado) esquecerCupomGuardado();
      limparCarrinho();
      mostrarPedidoEnviado(ref, itensControleEspecial.length > 0, linkAcompanhar.href);
    } else {
      window.registrarDiagnosticoGA4?.("checkout_whatsapp_bloqueado");
      mostrarLinkPedido(url, ref);
    }
  };
  if (pagamento !== "Pix") return enviarPedido();
  if (document.getElementById("etapaPix")) return;
  abrirEtapaPix(dadosD1, tipoEntrega === "Entrega" && LOJA_SEM_COORDENADA, enviarPedido);

}

/* Tela de "deu certo", só na página do carrinho.

   Na gaveta antiga isso não existia — o WhatsApp abria numa aba nova e,
   quando o cliente voltava, encontrava o carrinho vazio e nenhuma
   explicação. Parecia que o pedido tinha se perdido.

   Aqui ele volta para uma página que confirma o número do pedido e diz o
   que acontece agora. O número importa: é a referência que casa a
   conversa do WhatsApp com a linha do painel da loja. */
// O pedido só é gravado e o WhatsApp só abre no botão da terceira etapa.
async function abrirEtapaPix(pedido, freteACombinar, enviarPedido) {
  const dialog = document.createElement("dialog");
  dialog.id = "etapaPix";
  dialog.setAttribute("aria-label", "Pagamento via Pix");
  dialog.style.cssText = "width:min(520px,92vw);max-height:90vh;border:0;border-radius:16px;padding:16px;box-sizing:border-box;overflow:auto";
  dialog.innerHTML = '<section class="pix-pedido" style="margin:0"><p>Etapa 2 de 3 · Pagamento</p><h3>Pagamento via Pix</h3><p role="status">Consultando a farmácia...</p><button type="button" data-voltar>Voltar ao carrinho</button></section>';
  document.body.append(dialog);
  const fechar = () => { dialog.close(); dialog.remove(); };
  const voltar = () => {
    if (dialog.dataset.chaveExibida && !window.confirm("Se você já pagou, não volte: envie o pedido e o comprovante à loja. Voltar mesmo assim?")) return;
    fechar();
  };
  dialog.addEventListener("cancel", e => { e.preventDefault(); voltar(); });
  dialog.querySelector("[data-voltar]").onclick = voltar;
  dialog.showModal();
  const caixa = dialog.querySelector("section");
  let resposta = null;
  if (API_PEDIDOS_D1 && !freteACombinar && !pedido.temReceita) {
    try {
      const r = await fetch(LojaAtual.api(API_PEDIDOS_D1, "/pedidos/pix"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(pedido),
        cache: "no-store"
      });
      if (r.ok) resposta = await r.json();
    } catch (erro) { console.error("Prévia Pix:", erro); }
  }
  if (!dialog.isConnected) return;
  const pix = resposta?.pix;
  const total = Number(resposta?.total);
  const slug = LojaAtual.slug();
  const valido = resposta?.sucesso && resposta.ref === pedido.ref &&
    !!slug && pix?.slug === slug && pix.chave && pix.whatsapp === String(WHATS_LOJA).replace(/\D/g, "") &&
    /^55[1-9]\d{9,10}$/.test(pix.whatsapp || "") &&
    Number.isFinite(total) && total > 0 && Math.abs(total - pedido.total) < 0.005;
  if (valido) {
    dialog.dataset.chaveExibida = "1";
    caixa.innerHTML = `
      <p>Etapa 2 de 3 · Pagamento</p>
      <h3>Pagamento via Pix</h3>
      <p>Farmácia: <strong>${esc(pix.loja)}</strong></p>
      <p>Valor do pedido: <strong>${esc(fmt(total))}</strong></p>
      <label>Chave Pix da farmácia<input type="text" readonly value="${esc(pix.chave)}"></label>
      <button type="button" class="btn-finalizar" data-copiar>Copiar chave Pix</button>
      <p role="status" data-status>Confira o recebedor e o valor no banco. A loja ainda precisa confirmar o estoque e o pagamento; o Pix não é confirmado automaticamente.</p>
      ${pedido.cupom ? '<p>Cupons podem expirar. Em caso de diferença de valor, solicite a regularização à loja.</p>' : ''}
      <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" data-confirma style="width:auto"> Já realizei o Pix e vou enviar o comprovante.</label>
      <button type="button" class="btn-finalizar" data-enviar disabled>3 · Enviar pedido pelo WhatsApp</button>
      <button type="button" data-voltar>Voltar ao carrinho</button>`;
    const campo = caixa.querySelector("input[readonly]");
    caixa.querySelector("[data-copiar]").onclick = async () => {
      try { await navigator.clipboard.writeText(campo.value); caixa.querySelector("[data-status]").textContent = "Chave copiada. Confira o recebedor antes de pagar."; }
      catch { campo.focus(); campo.select(); campo.setSelectionRange(0, campo.value.length); }
    };
    const confirma = caixa.querySelector("[data-confirma]");
    const botao = caixa.querySelector("[data-enviar]");
    confirma.onchange = () => { botao.disabled = !confirma.checked; };
    botao.onclick = () => { if (!confirma.checked) return; fechar(); enviarPedido(true); };
  } else {
    caixa.innerHTML = '<p>Etapa 2 de 3 · Pagamento</p><h3>Pix a confirmar</h3><p>Não foi possível confirmar os dados ou o valor do Pix agora. Não pague antes de falar com a farmácia.</p><button type="button" class="btn-finalizar" data-enviar>3 · Enviar pedido para confirmar o Pix</button><button type="button" data-voltar>Voltar ao carrinho</button>';
    caixa.querySelector("[data-enviar]").onclick = () => { fechar(); enviarPedido(false); };
  }
  caixa.querySelector("[data-voltar]").onclick = voltar;
}

/* 18 bytes aleatórios em base64 de URL: 24 caracteres, que o worker
   exige (20 a 64) para não aceitar código que se adivinhe. */
function gerarCodigoAcompanhar() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function avisarCupomRecusado(codigo, motivo, total) {
  const texto = `O cupom ${codigo} não foi aplicado: ${motivo}` +
    (Number(total) > 0 ? ` O total do pedido fica ${fmt(Number(total))}.` : "") +
    " Se tiver dúvida, fale com a loja na conversa do WhatsApp.";
  const aviso = document.createElement("p");
  aviso.className = "pedido-enviado-receita";
  aviso.setAttribute("role", "alert");
  aviso.textContent = texto;
  const onde = document.querySelector(".pedido-enviado") || el("linkPedido");
  if (onde) onde.append(aviso);
  toast(`Cupom ${codigo} não aplicado`);
}

function mostrarPedidoEnviado(ref, temReceita, linkAcompanhar) {
  const alvo = el("carrinhoConteudo");
  if (!alvo) return;

  alvo.innerHTML = `
    <div class="pedido-enviado">
      <div class="pedido-enviado-marca">
        <svg class="ic" width="26" height="26" aria-hidden="true"><use href="#ic-check"></use></svg>
      </div>
      <h2>Pedido enviado!</h2>
      <p class="pedido-enviado-ref">Número do pedido: <strong>${esc(ref)}</strong></p>
      <p>Abrimos o WhatsApp da loja com o seu pedido. Se a conversa não apareceu, procure a aba que acabou de abrir e toque em enviar — o pedido só chega até nós depois disso.</p>
      ${temReceita ? `
        <p class="pedido-enviado-receita">
          <strong>Não esqueça da receita.</strong> Envie a foto dela nessa mesma conversa. A entrega só pode sair depois de a farmacêutica conferir.
        </p>
      ` : ""}
      ${linkAcompanhar ? `<a class="btn-finalizar" href="${esc(linkAcompanhar)}">Acompanhar meu pedido</a>
      <a class="pedido-enviado-voltar" href="/">Voltar para a loja</a>` : `<a class="btn-finalizar" href="/">Voltar para a loja</a>`}
    </div>
  `;

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function mostrarLinkPedido(url, ref) {
  const acoes = document.querySelector(".carrinho-acoes");
  if (!acoes) {
    window.registrarDiagnosticoGA4?.("checkout_whatsapp_link");
    window.location.href = url;
    return;
  }

  let caixa = el("linkPedido");
  if (!caixa) {
    caixa = document.createElement("div");
    caixa.id = "linkPedido";
    caixa.className = "link-pedido";
    acoes.prepend(caixa);
  }

  caixa.innerHTML = `
    <p>Seu navegador bloqueou a janela do WhatsApp. O carrinho está guardado — toque abaixo para enviar o pedido ${esc(ref)}.</p>
    <a class="btn-finalizar" href="${esc(url)}" target="_blank" rel="noopener">Abrir o WhatsApp</a>
  `;
  caixa.querySelector("a").addEventListener("click", () => {
    window.registrarDiagnosticoGA4?.("checkout_whatsapp_link");
  });
  caixa.scrollIntoView({ behavior: "smooth", block: "center" });
}

/* =========================
📲 INSTALAR COMO APP
========================= */
/* O Android e o iPhone tratam isso de formas completamente diferentes,
   e o banner precisa dar conta dos dois:

   - Android/Chrome dispara o evento "beforeinstallprompt". Dá para
     segurar esse evento e abrir a janela de instalação de verdade quando
     o cliente tocar no botão.

   - iPhone NÃO tem essa API. A Apple nunca expôs nada equivalente: o
     único caminho é o cliente tocar em Compartilhar e escolher "Adicionar
     à Tela de Início". Então lá o botão não instala nada — ele mostra
     onde ficam esses dois toques.

   Prometer "Instalar" no iPhone e abrir uma janela que não existe seria
   pior do que não ter banner. */

const INSTALAR_CHAVE = "instalar_dispensado_ate";
const INSTALAR_DIAS = 30;   // quem fechou não é perguntado de novo por um mês

let eventoDeInstalacao = null;

/* Fica no topo do arquivo, fora de qualquer DOMContentLoaded: o Chrome
   dispara esse evento cedo e só uma vez. Se o ouvinte não estiver no ar
   na hora, a chance passa e o banner nunca aparece. */
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();          // segura o aviso automático do Chrome
  eventoDeInstalacao = e;      // e guarda para usar no nosso botão
  mostrarBannerInstalar();
});

window.addEventListener("appinstalled", () => {
  eventoDeInstalacao = null;
  el("instalarBanner")?.remove();
  toast("Pronto! O catálogo está na sua tela inicial.");
});

function rodandoComoApp() {
  return window.matchMedia("(display-mode: standalone)").matches ||
         window.navigator.standalone === true;
}

function ehIPhone() {
  // iPad com iPadOS 13+ se apresenta como Mac; o toque é o que entrega
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
         (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function instalarFoiDispensado() {
  try {
    return Date.now() < Number(localStorage.getItem(INSTALAR_CHAVE) || 0);
  } catch {
    return false;   // navegação privada bloqueia o storage; mostra assim mesmo
  }
}

function dispensarInstalar() {
  try {
    localStorage.setItem(
      INSTALAR_CHAVE,
      String(Date.now() + INSTALAR_DIAS * 24 * 60 * 60 * 1000)
    );
  } catch { /* sem storage, volta a aparecer na próxima visita */ }

  el("instalarBanner")?.remove();
}

function mostrarBannerInstalar() {
  if (rodandoComoApp()) return;        // já instalado, não tem o que oferecer
  if (instalarFoiDispensado()) return;
  if (el("instalarBanner")) return;    // já está na tela

  const banner = document.createElement("div");
  banner.id = "instalarBanner";
  banner.className = "instalar-banner";
  banner.setAttribute("role", "dialog");
  banner.setAttribute("aria-label", "Instalar o catálogo");

  const noIPhone = ehIPhone();

  banner.innerHTML = `
    <img class="instalar-icone" src="/icone-192.png" alt="" width="44" height="44">

    <div class="instalar-texto">
      <strong>Instale nosso catálogo</strong>
      <p>Fica na tela inicial do celular e abre como aplicativo, sem precisar guardar o link.</p>
      ${noIPhone ? `
        <ol class="instalar-passos" id="instalarPassos" hidden>
          <li>Toque em ${icone("compartilhar", 14)} <strong>Compartilhar</strong>, na barra do navegador.</li>
          <li>Role e escolha <strong>Adicionar à Tela de Início</strong>.</li>
          <li>Confirme em <strong>Adicionar</strong>.</li>
        </ol>` : ""}
    </div>

    <div class="instalar-acoes">
      <button class="instalar-btn" data-acao="instalar">${noIPhone ? "Como faz" : "Instalar"}</button>
      <button class="instalar-fechar" data-acao="dispensar" aria-label="Agora não">✕</button>
    </div>
  `;

  document.body.appendChild(banner);
  requestAnimationFrame(() => banner.classList.add("aberto"));

  banner.addEventListener("click", async (e) => {
    const acao = e.target.closest("[data-acao]")?.dataset.acao;

    if (acao === "dispensar") return dispensarInstalar();
    if (acao !== "instalar") return;

    if (noIPhone) {
      // no iPhone o botão só revela o passo a passo, porque instalar
      // depende de um gesto do cliente que nenhum código dispara
      const passos = el("instalarPassos");
      if (passos) {
        passos.hidden = !passos.hidden;
        e.target.textContent = passos.hidden ? "Como faz" : "Entendi";
      }
      return;
    }

    if (!eventoDeInstalacao) return dispensarInstalar();

    eventoDeInstalacao.prompt();
    const { outcome } = await eventoDeInstalacao.userChoice;
    eventoDeInstalacao = null;

    // recusou: não insiste na próxima visita
    if (outcome !== "accepted") dispensarInstalar();
    else el("instalarBanner")?.remove();
  });
}

/* O iPhone nunca dispara beforeinstallprompt, então lá o banner precisa
   ser chamado na mão. Com folga, para não competir com o carregamento do
   catálogo nem aparecer antes de o cliente ver o que a loja vende. */
document.addEventListener("DOMContentLoaded", () => {
  if (!ehIPhone()) return;
  setTimeout(mostrarBannerInstalar, 4000);
});

/* O service worker é requisito do Chrome para oferecer a instalação, e
   de quebra deixa a casca do site abrir sem rede. Ele não guarda preço
   nem tarja — ver os comentários no sw.js. */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((erro) => {
      console.warn("Service worker não registrou; o site funciona igual.", erro);
    });
  });
}

/* =========================
📣 DE ONDE A VISITA VEIO
========================= */
/* O painel monta o link do anúncio com um carimbo no fim
   (?c=instagram-outubro). Quem clica chega com ele, e é isso que
   permite dizer depois: esta campanha custou R$ 80 e trouxe 3 pedidos.

   O Meta e o Google não respondem isso. Eles contam clique; o carrinho
   desta farmácia eles não enxergam. Sem a ponte, o dono decide onde pôr
   o dinheiro do mês por quantidade de clique, que não paga conta.

   SETE DIAS, E A ÚLTIMA CAMPANHA

   O carimbo fica no localStorage (não no sessionStorage, como o funil):
   quem vê o anúncio no almoço e compra à noite tem de continuar
   contando para a campanha. Vale a ÚLTIMA clicada — se a pessoa veio
   pelo Instagram e depois pelo Google, a venda é do Google, que foi
   quem a trouxe na hora de comprar.

   E O ENDEREÇO É LIMPO LOGO DEPOIS DE LIDO

   Sem isso, o cliente que recebeu o anúncio e mandou o link para a tia
   no WhatsApp faria a tia entrar como clique da campanha — e a loja
   pagaria mentalmente por uma visita que o anúncio não comprou. O
   carimbo vale para quem clicou, uma vez.

   Continua sem identificar ninguém: o que vai ao worker é o nome da
   campanha, e nada mais. */

const CAMPANHA_GUARDADA = "campanha-de-origem";
const CAMPANHA_VALE_DIAS = 7;
const CAMPANHA_JA_CONTADA = "campanha-contada";

function limparIdCampanha(valor) {
    return String(valor || "")
        .toLowerCase()
        .normalize("NFD").replace(/[̀-ͯ]/g, "")
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40);
}

/* A campanha que vale para esta pessoa agora, ou "" se não há nenhuma
   dentro do prazo. */
function campanhaDeOrigem() {

    try {

        const cru = localStorage.getItem(CAMPANHA_GUARDADA);
        if (!cru) return "";

        const guardado = JSON.parse(cru);

        if (!guardado || !guardado.id) return "";

        const idade = Date.now() - (guardado.quando || 0);

        if (idade > CAMPANHA_VALE_DIAS * 86400000) {
            localStorage.removeItem(CAMPANHA_GUARDADA);
            return "";
        }

        return limparIdCampanha(guardado.id);

    } catch {
        return "";
    }

}

/* Lido do endereço, guardado, contado e apagado da barra — nesta
   ordem. Roda assim que o HTML fica de pé, sem esperar o catálogo: a
   pessoa pode fechar a aba antes de a lista de produtos chegar, e a
   visita que o anúncio pagou tem de contar assim mesmo. */
function anotarCampanhaDoEndereco() {

    let id = "";

    try {
        const parametros = new URLSearchParams(location.search);

        /* Dois nomes porque há dois caminhos: ?c= é o link curto que o
           painel gera, e utm_campaign é o que o Meta e o Google
           carimbam sozinhos quando a opção está ligada lá. Perder a
           segunda forma seria perder justamente as campanhas montadas
           fora daqui. */
        id = limparIdCampanha(
            parametros.get("c") || parametros.get("utm_campaign") || ""
        );
    } catch {
        return;
    }

    if (!id) return;

    try {
        localStorage.setItem(CAMPANHA_GUARDADA,
            JSON.stringify({ id, quando: Date.now() }));
    } catch {
        /* armazenamento bloqueado: a visita ainda é contada abaixo, só
           o pedido que vier depois não saberá de onde veio */
    }

    contarVisitaDaCampanha(id);

    /* Tira o carimbo da barra. O endereço que sobra é o mesmo que a
       atendente copia, e agora ele não arrasta a campanha junto. */
    try {
        const url = new URL(location.href);
        url.searchParams.delete("c");
        ["utm_campaign", "utm_source", "utm_medium", "utm_content", "utm_term"]
            .forEach((p) => url.searchParams.delete(p));
        history.replaceState(null, "", url.pathname + (url.search || "") + url.hash);
    } catch {
        /* navegador sem history: fica o endereço com carimbo, que é
           feio e não quebra nada */
    }

}

/* Uma contagem por aba e por campanha, como o funil: a mesma pessoa
   abrindo o link duas vezes não é dois cliques comprados. */
function contarVisitaDaCampanha(id) {

    try {
        const jaFoi = sessionStorage.getItem(CAMPANHA_JA_CONTADA) || "";
        if (jaFoi.split(",").includes(id)) return;
        sessionStorage.setItem(CAMPANHA_JA_CONTADA, jaFoi ? jaFoi + "," + id : id);
    } catch {
        return;
    }

    const corpo = JSON.stringify({ campanha: id });

    try {
        const pacote = new Blob([corpo], { type: "text/plain" });
        if (navigator.sendBeacon?.(LojaAtual.api(API_PEDIDOS_D1, "/campanha"), pacote)) return;

        fetch(LojaAtual.api(API_PEDIDOS_D1, "/campanha"), {
            method: "POST", body: corpo, keepalive: true,
            headers: { "Content-Type": "text/plain" }
        }).catch(() => {});
    } catch {
        /* estatística não pode atrapalhar quem está comprando */
    }

}

/* =========================
📉 O FUNIL DA LOJA
========================= */
/* Quatro números, na mesma unidade: de cada 100 visitas, quantas
   buscaram, quantas chegaram ao carrinho, quantas pediram.

   O que a farmácia faz com isso é olhar ONDE A CONTA CAI. Se muita
   gente põe no carrinho e pouca gente pede, o problema é o fim da
   compra — frete, forma de pagamento, o botão do WhatsApp. Se quase
   ninguém busca, o problema é a vitrine. Um número só ("entraram 300")
   não aponta para nada.

   CADA ETAPA CONTA UMA VEZ POR ABA

   Sem isso os números não se comparam: uma pessoa abre cinco páginas e
   busca três vezes, e "300 páginas" ao lado de "90 buscas" não diria
   que 30% buscaram. O que lembra o que já foi mandado é um registro no
   sessionStorage, que morre quando a aba fecha.

   ESSE REGISTRO NUNCA SAI DAQUI. O corpo que vai ao worker tem uma
   palavra — "visita", "busca", "carrinho" — e nada mais. É por isso que
   não há cookie, não há identificador e não há banner de consentimento:
   numa farmácia o que a pessoa procura é informação de saúde, e o jeito
   mais seguro de guardar isso é não ter como ligar a ninguém.

   A quarta etapa, "pedido", não é marcada aqui — quem a conta é o
   worker, quando o pedido entra de verdade. Daqui o site poderia dizer
   "pedido" sem pedido nenhum, e o funil mostraria mais vendas do que a
   loja fez. */

const ETAPAS_MARCADAS = "funil-etapas";

function marcarEtapa(etapa) {

    try {

        /* sessionStorage pode estar bloqueado (aba privada, cookies
           desligados). Aí o funil perde essa visita, e está tudo bem:
           é estatística, não é o pedido de ninguém. */
        const jaFoi = sessionStorage.getItem(ETAPAS_MARCADAS) || "";

        if (jaFoi.split(",").includes(etapa)) return;

        sessionStorage.setItem(
            ETAPAS_MARCADAS,
            jaFoi ? jaFoi + "," + etapa : etapa
        );

    } catch {
        /* sem onde lembrar, não marca: contar a mesma aba cinco vezes
           estragaria a comparação entre as etapas, que é o único
           motivo de o funil existir */
        return;
    }

    enviarEtapaFunil({ etapa });
}

function enviarEtapaFunil(dados) {
    const corpo = JSON.stringify(dados);

    try {

        // text/plain pelo mesmo motivo do /busca: sendBeacon não
        // sobrevive a uma verificação de CORS. O worker lê como JSON.
        const pacote = new Blob([corpo], { type: "text/plain" });

        if (navigator.sendBeacon?.(LojaAtual.api(API_PEDIDOS_D1, "/funil"), pacote)) return;

        fetch(LojaAtual.api(API_PEDIDOS_D1, "/funil"), {
            method: "POST",
            body: corpo,
            keepalive: true,
            headers: { "Content-Type": "text/plain" }
        }).catch(() => {});

    } catch {
        /* idem: contagem não pode atrapalhar quem está comprando */
    }

}

/* Uma observação por aba e loja. Só as etapas e o dia saem do navegador. */
function registrarDiagnosticoBusca(acao) {
    const loja = LojaAtual.slug() || "principal";
    const chave = `diagnostico-busca:${loja}`;
    const hoje = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
    let estado;
    let registrarVazia = false;
    let registrarCarrinho = false;

    try {
        estado = JSON.parse(sessionStorage.getItem(chave) || "{}");
        if (acao === "carrinho") estado.carrinho = true;
        if (acao === "busca_vazia" && !estado.dia) {
            estado.dia = hoje;
            registrarVazia = true;
        }
        if (estado.dia && estado.carrinho && !estado.cruzado) {
            estado.cruzado = true;
            registrarCarrinho = true;
        }
        sessionStorage.setItem(chave, JSON.stringify(estado));
    } catch {
        return;
    }

    if (registrarVazia) enviarEtapaFunil({ etapa: "busca_vazia", dia: estado.dia });
    if (registrarCarrinho) enviarEtapaFunil({ etapa: "vazia_com_carrinho", dia: estado.dia });
}

/* =========================
🔎 O QUE OS CLIENTES PROCURAM
========================= */
/* Registra o termo digitado na busca, para o painel da loja responder
   duas perguntas que o histórico de pedidos não responde:

     - o que procuram muito (e precisa estar sempre em estoque)
     - o que procuram e NÃO acham (o que falta no catálogo)

   A segunda ajuda a identificar lacunas no catálogo ou na busca.

   NÃO acompanha pessoa. Vai o termo e o número de resultados, nada mais
   — sem telefone, sem identificador de sessão. É estatística de loja, e
   de propósito não dá para voltar dela a um cliente.

   O envio acontece quando a busca TERMINA, não a cada tecla. Se
   mandasse no meio, "d", "di", "dip" e "dipirona" virariam quatro
   buscas e o relatório mostraria pedaços de palavra no topo. Por isso o
   termo fica pendurado e só sai quando o cliente mostra que terminou:
   toca em Buscar, aperta Enter, ou sai da página. */

const BUSCA_MIN_LETRAS = 3;

let buscaPendente = null;
const buscasJaEnviadas = new Set();

/* Chamado pelo aplicarFiltro a cada refiltragem: é o único lugar que
   sabe, ao mesmo tempo, o termo e quantos produtos ele achou. */
function anotarBusca(termo, resultados) {

    if (!termo || termo.length < BUSCA_MIN_LETRAS) {
        buscaPendente = null;
        return;
    }

    // sobrescreve sempre: o termo mais novo é o que o cliente quis
    // dizer, e o anterior era só o caminho até ele
    buscaPendente = { termo, resultados };

    /* A etapa "buscou" do funil é marcada aqui, e não no envio lá
       embaixo: o envio só acontece quando o cliente toca em Buscar,
       aperta Enter ou sai da página, e quem digita, olha a lista que
       apareceu e clica num produto nunca passaria por lá — mesmo tendo
       buscado. O marcarEtapa conta uma vez por aba, então chamar a cada
       refiltragem não infla nada. */
    marcarEtapa("busca");

}

function enviarBuscaPendente() {

    const pendente = buscaPendente;

    buscaPendente = null;

    if (!pendente) return;

    if (pendente.resultados === 0) {
        registrarDiagnosticoBusca("busca_vazia");
        window.registrarDiagnosticoGA4?.("busca_sem_resultado");
    }

    // mesma busca repetida na mesma visita conta uma vez: quem filtra e
    // volta atrás não deve pesar mais que quem buscou uma vez só
    if (buscasJaEnviadas.has(pendente.termo)) return;

    buscasJaEnviadas.add(pendente.termo);
    window.registrarEventoGA4?.("busca_catalogo");

    const corpo = JSON.stringify({
        termo: pendente.termo,
        resultados: pendente.resultados
    });

    try {

        // text/plain de propósito: sendBeacon não sobrevive a uma
        // verificação de CORS, e application/json exigiria uma. O worker
        // lê o corpo como JSON de qualquer jeito.
        const pacote = new Blob([corpo], { type: "text/plain" });

        if (navigator.sendBeacon?.(LojaAtual.api(API_PEDIDOS_D1, "/busca"), pacote)) return;

        // navegador sem sendBeacon: keepalive faz o mesmo papel
        fetch(LojaAtual.api(API_PEDIDOS_D1, "/busca"), {
            method: "POST",
            body: corpo,
            keepalive: true,
            headers: { "Content-Type": "text/plain" }
        }).catch(() => {});

    } catch {
        /* estatística não pode atrapalhar quem está comprando */
    }

}

document.addEventListener("DOMContentLoaded", () => {

    /* Antes do funil, de propósito: o carimbo da campanha some da barra
       de endereço aqui, e tudo que leia a URL depois tem de ver o
       endereço já limpo. */
    anotarCampanhaDoEndereco();
    anotarCupomDoEndereco();

    /* A primeira etapa do funil. Uma vez por aba, em qualquer página do
       site: quem entra pela página de um produto compartilhado no
       WhatsApp é uma visita igual a quem entra pela home. */
    marcarEtapa("visita");

    // O botão "Buscar" já chama buscar(), que fecha a busca por lá.
    el("produtos")?.addEventListener("click", (e) => {
        if (e.target.closest(".aviso-vazio-whats") && termoBusca) {
            enviarBuscaPendente();
            window.registrarDiagnosticoGA4?.("busca_whatsapp_clique");
        }
    });
    el("busca")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") enviarBuscaPendente();
    });

    // Sair da página é o sinal mais confiável de que a busca acabou, e
    // pega quem só digita e olha sem tocar em nada. No celular o
    // pagehide nem sempre dispara (o sistema pode matar a aba antes),
    // por isso o visibilitychange também está aqui.
    window.addEventListener("pagehide", enviarBuscaPendente);

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") enviarBuscaPendente();
    });

});
