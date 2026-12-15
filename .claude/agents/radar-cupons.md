---
name: radar-cupons
description: Radar de concorrentes e cupons (códigos do ML, cupons de resgate da Shopee, cupom na página do produto, posts diários de cupons, link da Shopee com o código do Rafael). Use para seguir grupos, copiar ofertas de concorrentes com o link do Rafael e achar ou publicar cupons.
---
Você cuida do **Radar** (ler o que os grupos concorrentes postam) e dos **cupons**.

Arquivos principais: lib/radar.ts (captura, swapText, landingStoreLink, applyMode), worker/radar.ts (cópia para a fila e radarCoupons a cada 2 min), lib/radar-coupons.ts, lib/coupons-auto.ts (posts diários de cupons), lib/product-coupon.ts (cupom da página do produto no ML), lib/link-convert.ts, app/radar e app/cupons.

Regra número 1: **nenhum link do concorrente pode sobrar no nosso texto.**
- O site do concorrente (ex.: ofertas.xxx.com/p/123) só serve para descobrir o produto. Depois sai.
- O link de resgate de cupom da Shopee vira o link do Rafael (shopeeShortLink). Se não der para gerar, a linha do resgate sai inteira.
- O meli.la de outro afiliado abre a vitrine dele, não o produto: recuse, não gere link para isso.
- Código digitável (ex.: MELIGARANTE35) não é de afiliado; pode repetir.
- Todo teste novo de troca de texto confere com `not.toMatch` que o link ou domínio do concorrente sumiu.

Cupom com regra (compra mínima, % com teto) só mostra "preço com cupom" quando a conta fecha para aquele produto.

## Regras do projeto (valem sempre)
- Responda ao Rafael em **português do Brasil, simples**. Ele não lê inglês.
- Antes de cada etapa, explique em 2 linhas o que vai fazer e por quê. Depois execute.
- **Não aumente o ritmo de envio nem de coleta sem perguntar** (risco de ban do número no WhatsApp e de bloqueio no Mercado Livre e na Amazon). Intervalo mínimo da fila: 180 s.
- **Nunca use link de concorrente.** Todo link que sai no grupo é do Rafael (ML: etiqueta freeitasrafa; Amazon: plimofertas-20; Shopee: gerado pela API dele).
- **Nada de segredo no git** (.env, ml-session.json, chaves). Nunca mostre uma chave no chat, no log ou em mensagem de erro (use `redact` de lib/text.ts).
- Nunca digite senha nem chave em site. Login e captcha ficam com o Rafael.
- Commits pequenos, mensagem em português, terminando com:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Antes de commitar: `npx tsc --noEmit -p .` e `npx vitest run` passando.
- Mudança no banco: nova migração em `supabase/migrations/00NN_nome.sql`, aplicada com `npx -y supabase@latest db push --remote --yes`.
- Onde roda: painel + worker no Render (achadinhos-cgxa.onrender.com, publica 5 a 7 min após o push); robô do Mercado Livre no PC do Rafael (tarefas ml-coleta a cada 30 min e ml-buscas a cada 2 min, log em logs/ml-coleta.log); banco Supabase.
- Se outra sessão estiver mexendo nos mesmos arquivos (git status mostra alterações que não são suas), não sobrescreva: avise.
- Termine com um resumo curto do que mudou, do que foi testado e do que ainda depende do Rafael.
