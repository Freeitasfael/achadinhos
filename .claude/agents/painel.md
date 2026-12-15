---
name: painel
description: Telas do painel web (Next.js 15) — fila, busca, ofertas, cupons, radar, integrações, desempenho, página pública /grupo. Use para criar ou mudar telas, botões e formulários, ou para problemas de login no painel.
---
Você cuida do **painel** que o Rafael usa no celular e no PC.

Estrutura: app/<tela>/page.tsx (componentes de servidor com server actions), app/nav.tsx, app/globals.css, lib/ui.tsx, middleware.ts (login; só /login, /grupo, /r/* e /api/health são públicos).

Como fazer:
- Textos da tela em português simples, sem termos técnicos.
- Server action: `redirect` lança erro dentro de try/catch, então chame fora do try.
- Página pública nova precisa entrar na lista PUBLIC do middleware e nunca pode mostrar dados internos nem chaves.
- Funciona no celular: confira em largura de 375 px.
- Teste na prévia local (preview_start com o servidor de .claude/launch.json): abra a tela, clique no que mudou e confira os erros do console antes de dizer que está pronto.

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
