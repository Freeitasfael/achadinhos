# ⚡ Achadinhos

Grupos de achadinhos no piloto automático: os robôs buscam ofertas (Shopee e Mercado Livre), **barram golpes**, geram o seu link de afiliado, escrevem o post com IA e publicam nos grupos de WhatsApp e Telegram em fila, 24h.

## Como funciona
```
a cada 30 min  →  coleta (Shopee API + robô ML)
               →  antigolpe (score 0–100: loja, vendas, avaliação, histórico de preço, blacklist, domínio)
               →  link de afiliado + link curto rastreado (/r/xxxx)
               →  texto (Claude ou template)  →  filas por nicho
a cada 1 min   →  envio com intervalo aleatório e horário (08h–22h) → WhatsApp / Telegram
```
O painel (`/`) mostra os envios, os cliques e os golpes barrados, e tem o botão **Pausar tudo**.

## Colocar no ar (≈ 30 min)

**1. Supabase:** crie um projeto e rode `supabase/migrations/0001_schema.sql` e depois `0002_automacao.sql` no SQL Editor.

**2. VPS** (Ubuntu, 2 GB de RAM ou mais: Hostinger, Contabo, Hetzner...)
```bash
curl -fsSL https://get.docker.com | sh
git clone https://github.com/Freeitasfael/achadinhos && cd achadinhos
cp .env.example .env && cp .env.evolution.example .env.evolution   # preencha
touch ml-session.json
docker compose up -d --build
```

**3. WhatsApp:** abra `http://SEU_IP:8080/manager`, crie a instância `achadinhos` e leia o QR com o **chip dedicado**.

**4. Mercado Livre:** no seu computador, rode `npm i && npx playwright install chromium && npm run ml:login`, faça login e copie o `ml-session.json` para a pasta da VPS. Depois rode `docker compose restart worker`.

**5. Shopee:** quando a Open API for liberada, coloque `SHOPEE_APP_ID` e `SHOPEE_SECRET` no `.env` e rode `docker compose restart worker`.

**6. Painel:** abra `http://SEU_IP:3000`, vá em **Grupos e filas → Puxar grupos do WhatsApp** e associe cada grupo a uma fila.

## Segurança do número
- Use um chip só para isso, aquecido por alguns dias antes.
- Os intervalos padrão são de 5 a 15 min por fila, com 4 a 12 s entre grupos. Não abaixe muito.
- Se o Mercado Livre pedir captcha, o robô do ML para e aparece um alerta no painel. Para voltar, renove a sessão com `ml:login`.
