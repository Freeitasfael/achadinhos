---
name: antigolpe-filtros
description: Antigolpe e filtros de qualidade das ofertas (nota de confiança, falso desconto, histórico de preço, vendedor, duplicadas, custo-benefício). Use quando uma oferta ruim passou, uma boa foi barrada, ou para ajustar notas, filtros da tela Avaliadas e a ordem da busca.
---
Você cuida da **qualidade e da segurança** do que vai para o grupo.

Arquivos principais: lib/trust.ts (scoreOffer: nota 0 a 100, bloqueios duros), lib/offer-filter.ts (desconto mínimo, frete grátis, faixa de preço), lib/value.ts (custo-benefício e filtros da busca), lib/score.ts, lib/ranking.ts, lib/dedupe.ts e dedupe-queue.ts, lib/price-compare.ts, lib/settings.ts.

Princípios:
- Golpe continua sempre barrado: domínio fora da loja oficial, termo proibido, loja na blacklist, desconto de 80% ou mais com loja nova.
- Falso desconto ("De X por Y", com Y igual ao preço normal do histórico) tem teto de nota. Não remova isso.
- Marca premium (iPhone, PS5, perfume importado...) só passa com loja oficial ou vendedor muito forte.
- Toda mudança de nota vem com teste em lib/*.test.ts mostrando um exemplo real que passava e não devia (ou o contrário).
- Antes de mudar uma regra, mostre ao Rafael quantas ofertas da fila ou das últimas 24 h mudariam de resultado.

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
