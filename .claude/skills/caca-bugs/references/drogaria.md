# Guia da drogaria para quem caça bugs

O site é a DrogaLink: uma plataforma que serve várias farmácias. A maior cliente é a Rede de Drogarias Mais Barato (várias unidades num site só); outras farmácias, como a farmácia teste, são independentes e não podem herdar nada que seja só da rede.

## Índice
1. Como o código está dividido
2. O que nunca pode quebrar (gravidade máxima)
3. Privacidade: o que não abrir e não escrever
4. Onde os defeitos costumam morar
5. O que parece defeito e não é
6. Como testar
7. Os pedidos e a entrega

## 1. Como o código está dividido

| Onde | O que é |
|---|---|
| `public/` | O site estático. A Cloudflare Pages publica a pasta como está, sem build. |
| `public/script.js` | A vitrine e o carrinho: catálogo, busca, preços, ofertas, `finalizar()` e a mensagem do WhatsApp. |
| `public/loja.js` | Cadastro da farmácia (endereço, WhatsApp, horário) lido do worker em `/loja`. |
| `public/lojaAtual.js` | Qual farmácia é esta: slug pelo subdomínio, `<meta name="loja">` ou localStorage; `rede()`, `daRedeMaisBarato()`, `trocarUnidade`. |
| `public/rede.js` | Qual unidade da rede atende o CEP do cliente. |
| `public/horario.js` | Aberta agora? Quando abre de novo? Sem dependências, usado também pelo balcão. |
| `public/busca.js` | Como a busca casa: abreviações, associações, vitaminas. |
| `public/pedidos.js` | A tela do balcão (`/pedidos`). |
| `public/painel.html` | O painel da farmácia. |
| `public/sw.js` | Service worker. Arquivo novo da casca entra em `CASCA` e o `CACHE` sobe de versão. |
| `functions/` | Pages Functions: `_middleware.js` (subdomínio, domínio próprio, rede), `_vitrine.js`, `_rede.js`, `_paginaProduto.js`. |
| `teste-*.mjs` | Os testes, em Node e Playwright. |
| worker `farmatech-pedidos-proxy` | Fica em outro repositório (FarmaTech-Padronizador, `pedidos-proxy/worker.js`): pedidos, cupons, Pix, horário e banco D1 de cada loja. |

- O worker escolhe a farmácia pelo `?loja=<slug>`. **Sem o parâmetro, ele responde com a primeira loja (a Mais Barato).** Toda chamada do site passa por `LojaAtual.api(...)`.
- `dados/estoque-rede.json` é gerado pelo GitHub Actions (`.github/workflows/estoque-rede.yml`) a cada 10 minutos. Os commits "Atualiza o estoque da rede [CF-Pages-Skip]" são dele.

## 2. O que nunca pode quebrar

Qualquer caminho do código que chegue a um destes resultados é **Grave**:

- **Pedido em dobro.** A mesma compra gravada duas vezes no balcão ou na planilha. O número do pedido é a chave: o worker descarta o mesmo número do mesmo telefone.
- **Pedido perdido.** O cliente acha que pediu e a loja não recebeu: a mensagem do WhatsApp cortada, a gravação que falha calada, a janela bloqueada sem alternativa.
- **Preço ou total errado.** O total do carrinho diferente do que o worker recalcula; desconto que o navegador decide (quem decide o cupom é o worker); oferta cobrada diferente da etiqueta.
- **Vender o que a unidade não tem.** Na rede, o estoque é o da unidade que atende o CEP. Pedido não pode cair numa unidade sem o item.
- **Uma farmácia aparecendo em outra.** CNPJ, licença, WhatsApp, banners, estoque, cadastro ou cache de uma loja na página de outra. Já aconteceu várias vezes.
- **Remédio controlado sem receita.** Listas A/B da Portaria 344 ficam fora do carrinho; item com receita exige a confirmação do envio.
- **Pix com recebedor errado.** A chave mostrada tem de ser da loja do pedido, e o valor o do pedido conferido pelo worker.
- **Dado do cliente vazando.** Link de acompanhar que se adivinha, telefone ou endereço em log, URL ou analytics.
- **Urgência de saúde sem resposta.** Qualquer tela que responda ao cliente sobre sintoma, dose ou remédio (uma IA, por exemplo) tem de mandar para o farmacêutico e, em risco, para o SAMU (192), o Disque-Intoxicação (0800 722 6001) e o CVV (188).

## 3. Privacidade

Não copie para o relatório nome, telefone, endereço ou pedido de cliente de verdade, nem chave Pix, senha do painel ou chave de API. Se precisar de exemplo, invente. Prints que a pessoa manda com dados de cliente servem para entender o defeito, não para ir parar num teste ou num commit.

## 4. Onde os defeitos costumam morar

Defeitos que já chegaram a cliente. Procure parentes deles:

- **O mesmo pedido cinco vezes.** Cada toque em "Finalizar" gerava um número novo. Quando o navegador do Instagram bloqueia a janela, o site troca a aba pelo WhatsApp; a cliente volta, o carrinho segue cheio, e ela finaliza de novo. Hoje o último pedido fica guardado 30 minutos (`pedidoRepetido`, `lembrarPedido`). Tudo que cria algo no servidor: o que acontece no segundo toque e na volta do WhatsApp?
- **Pedido na unidade sem o item.** O site único mostrava o estoque somado da rede. Hoje `aplicarEstoqueDaUnidade` usa só o da unidade que atende, e trocar de unidade limpa o carrinho do que ela não tem.
- **Só da rede, aparecendo em todas.** "Trabalhe conosco" foi entregue em todas as farmácias. O que é da rede fica em `[data-so-rede]` ou atrás de `LojaAtual.daRedeMaisBarato()`. Sempre confira a farmácia teste.
- **Cache sem o slug.** `loja-v1` era a mesma chave para todas as lojas na origem da plataforma. Chave de cache, localStorage e sessionStorage levam o slug.
- **Chamada ao worker sem `?loja=`.** Responde com a Mais Barato, calada.
- **Hora do visitante em vez da hora da loja.** `agoraNaLoja()` usa o fuso da loja. Virada da meia-noite, expediente que passa da meia-noite, almoço, domingo.
- **Ordem da busca.** Sugestão errada no topo ("dip" trazendo Adesivo antes de Dipirona). Mudou a pontuação em `busca.js`, rode `teste-busca-associacao.mjs`.
- **Arquivo novo fora do service worker.** O cliente que já instalou o site fica sem ele até o cache trocar.
- **Tela estreita.** O menu de ícones no celular: rótulo comprido encosta no vizinho. Confira em 390 px de largura.

## 5. O que parece defeito e não é

- `try { localStorage... } catch (e) {}`: de propósito. O modo anônimo do Safari e o armazenamento cheio jogam erro, e o site segue sem guardar.
- `${nome}` dentro de HTML quando mais acima há `const nome = esc(p.nome)`: já está escapado. A varredura ainda acusa estes, conferidos: `gerador-landing.js:55` (`titulo` são rótulos fixos), `painel.html:9210` (nome do dia da semana), `produto.js:121` e `:145` (`p.desconto` é número), `script.js:3368` (`nome` escapado mais acima).
- `API_PEDIDOS_D1` e `API_LOJA_SEM_SCRIPT` repetidos: o `teste-politicas.mjs` confere que os dois endereços são iguais.
- Os commits automáticos de estoque na `main`: são do Actions, não de uma pessoa.
- Comentários longos explicando o porquê: são a memória do projeto. Leia antes de chamar algo de estranho.

## 6. Como testar

Os testes de navegador precisam do site servido localmente:

```bash
npx wrangler@4 pages dev public --port 8821 --binding PEDIDOS_PROXY_URL=http://127.0.0.1:8899 --binding DOMINIO_PLATAFORMA=teste.local --binding REDE_HOSTS=maisbarato.teste.local
```

```bash
node stub-porteiro.mjs
```

```bash
BASE=http://127.0.0.1:8821 node teste-pedido-repetido.mjs
```

- Os testes interceptam o worker (`pagina.route("**/farmatech-pedidos-proxy*/**", ...)`) e respondem de mentira. Nunca teste contra o worker de verdade: grava pedido na loja.
- Se o `import { chromium } from "playwright"` não achar o pacote, ligue o Playwright instalado na máquina em `node_modules/playwright` e apague a pasta no fim.
- Falhas que já existem e não são da mudança: compare rodando o mesmo teste com a mudança guardada (`git stash`). Diga isso no relatório, com os números.
- Com relógio: `pagina.clock.setFixedTime(...)` (veja `teste-fora-do-horario.mjs`).

## 7. Os pedidos e a entrega

- Os pedidos chegam na conversa, em português, às vezes com erro de digitação ou por voz. Copie a fala como veio para a lista de tarefas.
- Perguntas em aberto, como o endereço da farmácia teste para o caso dos banners, entram como promessa `[ ]` com o que falta, e não somem da lista.
- A entrega é um pull request para `main`. O site só muda quando a pessoa faz o merge; confira pelo GitHub que o merge entrou e que o check "Cloudflare Pages" passou.

Promessas fáceis de esquecer aqui. Para cada pedido, pergunte quais valem:

| Onde | O que olhar |
|---|---|
| Farmácia | Rede Mais Barato (cada unidade), farmácia independente, farmácia sem coordenada ou sem horário cadastrado. |
| Página | Início, busca, produto, carrinho, oferta, encarte, políticas, trabalhe conosco, balcão, painel. |
| Aparelho | Celular (390 px) e computador. Navegador do Instagram e do Facebook, que bloqueiam janela nova. |
| Pagamento | Pix, dinheiro com troco, cartão. Entrega e retirada. Com cupom e sem cupom. Com item de receita. |
| Hora | Loja aberta, fechada à noite, antes de abrir, domingo, almoço. |
| Volta | Recarregar a página, voltar do WhatsApp, trocar de unidade, instalar como app (service worker). |
