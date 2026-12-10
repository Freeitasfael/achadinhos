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

## Colocar no ar no Render (custo zero, 24/7)

Um único serviço **free** roda tudo no mesmo processo (`server.ts`): painel, robôs e WhatsApp (Baileys, sessão guardada no Supabase).

1. No seu PC: `npm run ml:login` (gera o `ml-session.json`) e confira o `.env.render` (valores do Supabase e senha do painel).
2. Render (workspace sem outros serviços) → **New → Blueprint** → `Freeitasfael/achadinhos` → cole os valores do `.env.render` → **Apply**.
3. **Mercado Livre roda no seu PC**: o ML bloqueia IP de data center (pede captcha/login no Render). No PC, rode uma vez
   `powershell -ExecutionPolicy Bypass -File scripts\agendar-ml.ps1`: o Windows coleta o ML a cada 30 min (com o PC ligado)
   e põe as ofertas na fila do Supabase; quem envia é o Render. Log em `logs\ml-coleta.log`. No Render fica `COLLECT_ML=0`.
4. Abra `https://achadinhos-cgxa.onrender.com/whatsapp` (a URL aparece no topo do serviço no Render) (tela de login: `PANEL_USER` + `PANEL_PASSWORD`; 5 erros bloqueiam o IP por 15 min; trocar a senha desconecta todos) e leia o QR com o **chip dedicado**.
5. **Grupos e filas** → puxe os grupos e deixe **só o grupo de teste** numa fila.
6. Reforço para não dormir: crie um monitor HTTP grátis (UptimeRobot ou cron-job.org) para `https://achadinhos-cgxa.onrender.com/api/health` a cada 5 min.

Limites do free: 750 h/mês por workspace (1 serviço 24/7 ≈ 744 h), 512 MB de RAM, servidor nos EUA (o WhatsApp vê um IP americano; por isso o ML fica no PC). A Shopee usa a API oficial e roda no Render 24 h.

## Colocar no ar numa VPS

**1. Supabase:** crie um projeto e rode, no SQL Editor e nesta ordem, `supabase/migrations/0001_schema.sql`, `0002_automacao.sql` e `0003_config_amazon_rls.sql`.

**2. Testes no seu computador**
```powershell
npm i
npx playwright install chromium
npm test              # antigolpe e parsers
npm run ml:login      # faça login no ML na janela e aperte ENTER
npm run test:ml       # 5 ofertas reais com score e link de afiliado
npm run test:shopee   # quando tiver SHOPEE_APP_ID e SHOPEE_SECRET no .env
```

**3. VPS** (Ubuntu, 2 GB de RAM ou mais)
```bash
curl -fsSL https://get.docker.com | sh
git clone https://github.com/Freeitasfael/achadinhos && cd achadinhos
cp .env.example .env && cp .env.evolution.example .env.evolution   # preencha os dois
touch ml-session.json        # depois substitua pelo arquivo gerado no seu computador
docker compose up -d --build
```
Com domínio apontando para a VPS, para ter HTTPS: `DOMAIN=achadinhos.seudominio.com.br docker compose --profile https up -d`.

**4. WhatsApp:** a Evolution só escuta dentro da VPS. No seu computador, abra um túnel com `ssh -L 8080:localhost:8080 root@SEU_IP` e acesse `http://localhost:8080/manager` (a chave é o `AUTHENTICATION_API_KEY`). Crie a instância `achadinhos` e leia o QR com o **chip dedicado**.

**5. Mercado Livre:** copie o `ml-session.json` do seu computador para a pasta da VPS (`scp ml-session.json root@SEU_IP:~/achadinhos/`) e rode `docker compose restart worker`.

**6. Painel:** abra `http://SEU_IP:3000`. Em **Grupos e filas → Puxar grupos do WhatsApp**, deixe só o grupo de teste numa fila. Em **Configurações** ajuste score, nichos, horários e intervalos. Em **Amazon** cole links (precisa de `AMAZON_TAG` no .env).

## Segurança do número
- Use um chip só para isso, aquecido por alguns dias antes.
- Os intervalos padrão são de 5 a 15 min por fila, com 4 a 12 s entre grupos. Não abaixe muito.
- Se o Mercado Livre pedir captcha, o robô do ML para e aparece um alerta no painel. Para voltar, renove a sessão com `ml:login`.
