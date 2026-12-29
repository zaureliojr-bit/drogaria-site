# Farmácia cliente com domínio próprio

Exemplo: a farmácia já tem `maisofertatijuca.com.br` e quer a vitrine
DrogaLink nele.

## 1. Cadastro da farmácia (painel, como master)

Filiais → nova filial. Anote o **apelido** (slug), ex.: `mais-oferta-tijuca`.
Preencha e-mail (é o login do painel da loja), WhatsApp, endereço,
CNPJ, farmacêutico/CRF, AFE e licença, horário e entrega. Defina a
senha própria da loja.

Depois crie o banco D1 dela, ligue o binding no `farmatech-pedidos-proxy`
e rode os schemas, como o painel indica.

## 2. O domínio (quem é dono dele faz no Registro.br)

1. Na Cloudflare: **Add a site** → `maisofertatijuca.com.br` (plano Free).
   A Cloudflare mostra dois *nameservers*.
2. No Registro.br, no domínio → **DNS** → *Alterar servidores DNS*: colar
   os dois nameservers da Cloudflare. Leva de minutos a algumas horas.
3. Quando o site ficar **Active** na Cloudflare: Pages → `drogaria-site`
   → **Custom domains** → adicionar `maisofertatijuca.com.br` e
   `www.maisofertatijuca.com.br`.

> Se o domínio tem e-mail (MX) em uso, confira se os registros MX foram
> copiados para a Cloudflare antes de trocar os nameservers.

## 3. Ligar o domínio à loja

Pages → `drogaria-site` → Settings → **Variables** → `DOMINIOS_PROPRIOS`
(Production). Um par por linha:

```
maisofertatijuca.com.br=mais-oferta-tijuca
```

Salve e faça um novo deploy (Deployments → Retry no último). O `www`
leva sozinho para o endereço sem www; o painel da loja fica em
`maisofertatijuca.com.br/painel`.

## 4. Catálogo

Farmax: instalar o extrator no PC da loja. Outro sistema: planilha com
EAN, descrição, preço e estoque.

Teste: `teste-dominio-proprio.mjs` (instruções no topo do arquivo).
