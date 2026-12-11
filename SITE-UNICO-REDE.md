# Site único da rede — as 3 unidades num endereço só

As três unidades da Drogaria Mais Barato passam a ter **um site**, e o
CEP do cliente escolhe a unidade que atende.

| Unidade | Cadastro (`slug`) | Endereço antigo | Farmax |
|---|---|---|---|
| Parque São Bernardo (Oliveira) — **principal** | `mais-barato` | `mais-barato.drogalink.com.br` | filial 3 |
| Prudente | `prudente-01` | `mb-prudente.drogalink.com.br` | filial 1 |
| Jardim Silvina (Menezes) | `mb-jdsilvina` | `mb-jdsilvina.drogalink.com.br` | filial 2 |

A lista está em `functions/_rede.js` (`REDE`).

## Como funciona

**É da rede (sempre da principal):** catálogo, preço, promoções, banners e
encarte. O preço é igual nas três unidades.

**É da unidade que atende:** o pedido (cai no banco D1 dela, no painel
dela), o cupom, o WhatsApp, o endereço e o horário no rodapé, o
farmacêutico responsável e o ponto de onde se mede o frete.

**Qual unidade atende:**

1. O cliente informa o CEP (faixa da home) ou o endereço (carrinho).
2. Atende a unidade **mais próxima que entrega ali** (cada uma com o raio
   de entrega dela, do cadastro).
3. Se nenhuma entrega ali, fica a mais próxima (para retirada).
4. O cliente pode trocar na mão ("trocar unidade", abaixo da faixa de CEP).
5. Sem CEP, atende a principal — ou a unidade do endereço antigo por onde
   ele chegou (os endereços antigos redirecionam com `?unidade=`).

Ver `public/rede.js` e `public/lojaAtual.js`.

## Ligar — passo a passo

Endereço do site único: **`drogariamaisbaratosp.drogalink.com.br`** (já é o
padrão no código, em `functions/_rede.js`). Nada muda no ar antes do
passo 1.

1. **Ligar o endereço.** Cloudflare → Workers & Pages → `maisbaratopqsaober` (o projeto da Pages ligado a este repositório; é o que já tem `mais-barato.drogalink.com.br` em Custom domains) →
   Custom domains → *Set up a custom domain* →
   `drogariamaisbaratosp.drogalink.com.br`. Como o `drogalink.com.br` está na
   mesma conta, o DNS e o certificado saem sozinhos em alguns minutos.

2. **Conferir.** Abra `https://drogariamaisbaratosp.drogalink.com.br`:
   - aparece "Atendimento: Unidade Parque São Bernardo · trocar unidade";
   - informe um CEP perto da Prudente: a unidade troca e o botão de
     WhatsApp passa a ser o da Prudente;
   - faça um pedido de teste e confira que ele cai no painel **da
     unidade** escolhida (aba Filiais → Operar nesta);
   - confira as **coordenadas e o raio de entrega** das três na aba
     Filiais: é com eles que o site escolhe a unidade. Unidade sem
     coordenada não entra na escolha automática.

3. **Redirecionar os endereços antigos** (só depois de conferir o 2).
   Workers & Pages → `maisbaratopqsaober` → Settings → Variables and Secrets →
   *Production* → Add:
   - `REDE_REDIRECIONAR` = `1`

   e publique de novo (Deployments → no último, *Retry deployment*).
   Os três subdomínios antigos passam a responder com 301 para o endereço
   da rede, com o mesmo caminho (link de produto antigo continua abrindo o
   mesmo produto) e com a unidade junto. **O painel de cada unidade não
   redireciona**: `mb-prudente.drogalink.com.br/painel` continua igual.

   Para desfazer: apague a variável e publique de novo.

4. **Google.** O workflow diário gera o sitemap da rede
   (`public/seo/rede.xml`) sozinho. No Search Console, adicione a
   propriedade `drogariamaisbaratosp.drogalink.com.br`, envie o
   `sitemap.xml` e, nas propriedades dos subdomínios antigos, use
   *Mudança de endereço* apontando para o novo.

## Domínio próprio: drogariamaisbaratosp.com.br (no ar desde 11/12/2026)

1. O domínio precisa estar na mesma conta da Cloudflare (Adicionar
   site → trocar os servidores DNS no Registro.br pelos que a
   Cloudflare indicar → esperar ficar "Ativo").
2. Pages → `maisbaratopqsaober` → Domínios personalizados: adicione
   `drogariamaisbaratosp.com.br` e `www.drogariamaisbaratosp.com.br`.
   Espere os dois ficarem "Ativo".
3. Pages → Configurações → Variáveis (Produção):
   `REDE_HOSTS` =
   `drogariamaisbaratosp.com.br,www.drogariamaisbaratosp.com.br,drogariamaisbaratosp.drogalink.com.br`
   O primeiro é o oficial. Com `REDE_REDIRECIONAR=1`, os outros dois e
   os subdomínios antigos das unidades levam para ele (301, mesmo
   caminho; o painel fica de fora). Variável só vale depois de um novo
   deploy: Deployments → último → "Tentar novamente a implantação".
4. Sitemap: o padrão do workflow já é `drogariamaisbaratosp.com.br`
   (a variável `SEO_REDE_HOST` no GitHub só é preciso para trocar).
5. Search Console: propriedade de Domínio `drogariamaisbaratosp.com.br`
   (verifica sozinha pela Cloudflare) e enviar `sitemap.xml`.

## Cupom, estoque e WhatsApp na rede

- **Cupom:** o `pedidos-proxy` procura o cupom primeiro no banco da
  unidade que recebe o pedido e, se não achar, no banco da principal
  (`REDES` no `worker.js`). Basta criar o cupom no painel da principal
  para valer nas três; o uso fica contado lá. Cupom criado no painel de
  uma filial continua valendo só nela.
- **Estoque:** `scripts/gerar-estoque-rede.mjs` lê os catálogos das três
  unidades e grava `dados/estoque-rede.json` (só os produtos que têm
  estoque fora da principal). O workflow `estoque-rede.yml` roda a cada
  2 horas, logo depois da sincronização do extrator, e o commit leva
  `[CF-Pages-Skip]` (não gera deploy). No site único a vitrine soma o
  estoque das três; arquivo com mais de 26 h é ignorado (volta ao
  estoque da principal). A mensagem do pedido avisa a equipe:
  `Buscar na unidade: Prudente (2)` quando a unidade que atende não tem o
  item. O site de cada farmácia (subdomínio próprio) não muda.
- **WhatsApp:** os links vão direto para `api.whatsapp.com/send` — o
  desvio do `wa.me` estragava os emojis (apareciam como "�").

## Pendências conhecidas

- **`drogalink-catalogo-proxy`** e os workers de sincronização de
  estoque (`ESTOQUE_SYNC_URL`) não estão versionados no git: o código só
  existe no painel da Cloudflare.

## Testar localmente

```
node stub-porteiro.mjs &
npx wrangler pages dev public --port 8821 \
  --binding PEDIDOS_PROXY_URL=http://127.0.0.1:8899 \
  --binding DOMINIO_PLATAFORMA=teste.local \
  --binding REDE_HOSTS=maisbarato.teste.local \
  --binding REDE_REDIRECIONAR=1
BASE=http://127.0.0.1:8821 node teste-site-unico.mjs
```
