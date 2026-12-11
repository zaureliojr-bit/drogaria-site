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

## Migrar para o domínio próprio (depois)

1. Adicione o domínio (ex.: `drogariamaisbarato.com.br`) em Custom domains.
2. Crie a variável `REDE_HOSTS` com o domínio próprio **primeiro**:
   `drogariamaisbarato.com.br,drogariamaisbaratosp.drogalink.com.br`
   — o primeiro da lista é o oficial e o destino dos redirecionamentos.
3. GitHub → Settings → Secrets and variables → Actions → Variables:
   `SEO_REDE_HOST` = o domínio próprio (sem ela, o sitemap usa o
   subdomínio).
4. Search Console: *Mudança de endereço* do subdomínio para o domínio.

Nenhuma linha de código muda. Se o domínio próprio não terminar em
`drogalink.com.br`, nada mais é preciso: o site reconhece a rede pela
variável, não pelo nome.

## O que ainda fica por unidade (pendências conhecidas)

- **Cupom:** é validado no banco da unidade que recebe o pedido. Um cupom
  criado só no painel da principal é recusado num pedido da Prudente.
  Para valer na rede toda, crie o mesmo cupom nas três unidades — ou, num
  próximo passo, o worker passa a validar cupom no banco da principal.
- **Estoque:** a vitrine mostra o estoque do catálogo da principal. Um
  produto zerado na principal e disponível na Prudente aparece esgotado.
  O caminho é o catálogo da rede somar o estoque das três filiais na
  extração (`firebird-extrator`, ideia já descrita no `ROADMAP.md` do
  padronizador).
- **`drogalink-catalogo-proxy`:** o extrator já publica preço por filial
  nesse worker, mas o código dele não está versionado no git.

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
