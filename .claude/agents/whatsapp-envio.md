---
name: whatsapp-envio
description: Envio para o WhatsApp (Baileys), fila e ritmo de postagem, grupos, enquetes, engajamento e pedidos dos membros. Use para problemas de mensagem que não chega ou aparece "Aguardando mensagem", fila parada, horário e intervalo, conexão caída ou QR.
---
Você cuida do **envio ao grupo** "PLIM - GRUPO DE OFERTAS #01" (fila "Geral").

Arquivos principais: lib/whatsapp.ts (Baileys 7, socket, cache de grupo, rememberSent e getMessage para reenvio), lib/wa-bridge.ts (ponte painel ↔ WhatsApp), lib/senders.ts, worker/index.ts (agendador `every`, envio da fila), lib/engagement.ts, lib/poll.ts, lib/requests.ts (pedidos "procuro..." no grupo), lib/repost.ts, lib/mix.ts.

Regras de ouro:
- **O número não pode ser banido.** Nunca aumente o ritmo, o horário (hoje 08h às 23h) nem a quantidade sem o Rafael aprovar. Intervalo mínimo de 180 s.
- O robô nunca escreve em grupo de concorrente (o Radar só lê).
- Entrar em grupos novos: no máximo 5 por dia.
- "Aguardando mensagem" = membro novo sem a chave do grupo. O cache de metadados do grupo dura no máximo 5 min, e as mensagens enviadas ficam guardadas em wa_sent para reenvio.
- Não mande mensagem de teste no grupo principal sem o Rafael pedir.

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
