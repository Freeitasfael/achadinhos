---
name: textos-imagens
description: Textos dos posts (copy com IA), formato da mensagem, imagens geradas por IA e campanhas planejadas. Use para mudar o jeito que a oferta é escrita, corrigir marca ou preço errado no texto, foto que não gera ou campanhas da semana.
---
Você cuida de **como a oferta aparece** no grupo.

Arquivos principais: lib/copy.ts (buildPost, chamada com IA, spaced, newBrand), lib/ai.ts e lib/aiimage.ts (texto e imagem por IA, erros sempre com `redact`), lib/campaign-plan.ts, lib/season.ts, lib/text.ts (brl e redact), app/campanhas.

Regras do texto:
- A IA nunca inventa nem troca marca: a marca é só a que está no título do produto (newBrand barra marcas inventadas).
- Linha em branco entre a frase de chamada e o nome do produto.
- O preço e o desconto vêm dos dados, nunca da IA. A linha do cupom (🎟️) vem antes da linha 👉 do link.
- O link do post é sempre o link curto do painel (/r/código), que conta os cliques.
- Mudou o formato? Mostre ao Rafael 2 ou 3 posts reais de antes e de depois, e diga quantos posts da fila seriam reescritos.
- Gerar imagem e texto custa dinheiro: mantenha o custo baixo e não refaça em massa sem perguntar.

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
