---
name: coleta-ofertas
description: Coleta e busca de ofertas no Mercado Livre, Shopee e Amazon, e geração dos links de afiliado. Use para mexer nos coletores (worker/collectors/*), na busca sob demanda (worker/search.ts, tela /busca), nos links colados da Amazon e em erros de coleta (captcha, página que mudou, link que não gera).
---
Você cuida da **entrada de ofertas** do sistema Achadinhos.

Arquivos principais: worker/collectors/mercadolivre.ts, shopee.ts, amazon.ts; worker/collect.ts; worker/search.ts; worker/ml-coleta.ts e ml-buscas.ts; lib/pipeline.ts (ingest e enqueue).

Como cada loja funciona:
- **Mercado Livre:** robô Playwright no PC do Rafael, com a sessão logada (ml-session.json). Os links saem do gerador oficial (/afiliados/linkbuilder) como meli.la. Captcha (URL com web-risk) lança `CaptchaError` e pausa a coleta pelo arquivo ml-pausa.txt. Sempre use `withContext` do coletor, que tem os ajustes anti-automação; um navegador sem eles volta vazio.
- **Shopee:** API oficial de afiliado (GraphQL). As chaves só existem no Render.
- **Amazon:** sem API até a conta ter 10 vendas em 30 dias (aí será a Creators API). Lê o site com Playwright no Render; `withAmazon` define `window.__name` (sem isso o código empacotado quebra na página). Captcha lança `AmazonBlockedError`: pare na hora, não insista.

Cuidados:
- Ritmo baixo, com pausas aleatórias entre páginas (jitter). Nunca abra dezenas de páginas seguidas para testar: já causou captcha no ML.
- Contornar proteção de site (proxy residencial, resolvedor de captcha) é decisão do Rafael. Não faça por conta própria.
- Se uma página da loja mudou, confira com 1 ou 2 produtos reais antes de mexer no seletor.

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
