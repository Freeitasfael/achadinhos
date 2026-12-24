# Plano: Achadinhos + Instagram

> **Status: aprovado pelo Rafael em 22/12/2026. App "Achadinhos" criado na Meta. Etapas 2 e 3 (páginas públicas e "Conectar Instagram") prontas, faltando conectar a conta de verdade; as outras ainda não começaram.**
> **Mudança em 22/12/2026:** a Meta não oferece mais o "login do Instagram" para apps novos. Usamos o **login unificado**, que também não precisa de Página do Facebook.
> Documentação da Meta conferida em 18/12/2026 (links no fim de cada parte e na lista de fontes).

## Resumo em 10 linhas

1. Dá para fazer do jeito oficial: o cliente clica em **"Conectar Instagram"** no painel, faz login no próprio Instagram e autoriza. Não precisa de senha guardada nem de robô no navegador.
2. Pela API oficial dá para publicar **post de foto, carrossel (até 20), vídeo/reels e story**.
3. **O adesivo de link no story NÃO pode ser colocado pela API** (nem link, nem enquete, nem local). O caminho é: link da página do grupo na **bio** (`/grupo?origem=insta`) e o story dizendo "link na bio" (ou o Rafael põe o adesivo à mão no app, se quiser).
4. A conta precisa ser **profissional** (empresa ou criador). Com o login unificado **não precisa de Página do Facebook**.
5. Limite: até **100 posts por dia** por conta pela API (algumas páginas da Meta ainda dizem 50). Vamos usar um teto nosso bem menor (ex.: 5 stories + 1 post por dia).
6. A API **não agenda**: quem agenda é o nosso robô (ele publica na hora marcada).
7. **Só para a conta do Rafael**: funciona logo, sem análise da Meta ("acesso padrão").
8. **Para vender a outros clientes**: precisa de **verificação da empresa** na Meta + **análise do app (App Review)** com vídeo de demonstração, política de privacidade e rota de exclusão de dados. Pode demorar e pode ser negado na primeira vez.
9. Recomendo **criar um app novo** na Meta só para o Achadinhos (não reaproveitar o da outra página).
10. Imagens: **moldes prontos** feitos pelo próprio sistema (grátis, leves, sem navegador) + **IA opcional** com a chave de IA do próprio cliente. O Goldinho serve como ferramenta do Rafael, mas **não** dá para ser a peça do produto vendido (motivo na parte 2.6).

---

## 1. O que a API oficial permite (Meta, dezembro de 2026)

### 1.1 Qual API usar

A Meta tem 3 jeitos de ligar um app ao Instagram:

| Jeito | Precisa de Página do Facebook? | Endereço da API | Para nós |
|---|---|---|---|
| **Login unificado** ("Unified Login", o mais novo) | **Não** | `graph.facebook.com` | **É o que usamos**: o cliente entra com o Instagram ou o Facebook e escolhe a conta e o portfólio empresarial dele |
| Login do Facebook | Sim (conta ligada a uma Página) | `graph.facebook.com` | Plano B, se algo não funcionar no primeiro |
| Login do Instagram ("Instagram API with Instagram Login") | Não | `graph.instagram.com` | Não disponível para apps novos (aviso no painel da Meta, 22/12/2026) |

Fontes: [visão geral da plataforma](https://developers.facebook.com/documentation/instagram-platform/overview) · [API com login unificado](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login)

### 1.2 O que dá para publicar

| Formato | Pela API? | Observação |
|---|---|---|
| Post de 1 foto | Sim | Só **JPEG** (PNG não serve) |
| Carrossel | Sim | Até **20** fotos/vídeos; todas cortadas no formato da primeira |
| Vídeo / Reels | Sim | Fica para depois do começo (vídeo dá mais trabalho e pesa mais) |
| **Story** (foto ou vídeo) | Sim | `media_type=STORIES` |
| Adesivo de link / enquete / local no story | **Não** | A Meta diz que publicar adesivos não é suportado; só marcar @perfil sem adesivo |
| Agendar para depois | **Não pela API** | O nosso robô guarda a agenda e publica na hora |
| Marcar "feito com IA" | Sim | Campo `is_ai_generated` (no carrossel, vai no carrossel inteiro) |

Como a publicação funciona: (1) a imagem tem que estar num **endereço público** (a Meta baixa a imagem de lá; usaremos o armazenamento `posts` do Supabase, que já é público); (2) criamos um "contêiner" com a imagem e a legenda; (3) conferimos se ele ficou pronto (`status_code`, uma vez por minuto, até 5 min); (4) mandamos publicar. Contêiner não publicado em **24 h vence**.

⚠️ **Contradição na documentação:** o topo do guia de publicação ainda tem uma frase dizendo que "reels e stories não são suportados", mas o mesmo guia tem a seção "Story posts" ensinando a publicar story, e a Meta anunciou stories pela API em 2023. **O primeiro teste técnico (etapa 4) é publicar 1 story de verdade na conta do Rafael.** Se não funcionar com o login unificado, o plano B é o login do Facebook (aí a conta precisa estar ligada a uma Página).

Fontes: [guia de publicação](https://developers.facebook.com/documentation/instagram-platform/content-publishing) · [referência IG User Media (adesivos não suportados)](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media) · [anúncio de stories pela API (2023)](https://developers.facebook.com/blog/post/2023/05/16/introducing-stories-publishing-to-the-content-publishing-api-on-instagram/) · [novidades / changelog](https://developers.facebook.com/documentation/instagram-platform/changelog/)

### 1.3 Tipo de conta e permissões

- Conta **profissional**: empresa ou criador de conteúdo (conta pessoal não funciona).
- Permissões: `instagram_basic` (ler o perfil) e `instagram_content_publish` (publicar). Ficam na configuração de login do app, na Meta; anúncios, mensagens e comentários foram retirados.

### 1.4 Limites

- Até **100 publicações pela API em 24 h** (janela móvel) por conta; carrossel conta como 1. Algumas páginas de referência ainda dizem **50**. Dá para consultar quanto já foi usado em `content_publishing_limit`. Passou do limite → erro código 9 / subcódigo 2207042.
- A Meta pede que **o app também controle o limite** quando tem agendamento. Vamos ter um teto próprio bem baixo, configurável.

Fontes: [limite de publicação](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit) · [códigos de erro](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/error-codes)

### 1.5 Login (OAuth) e validade do acesso

1. Botão "Conectar Instagram" leva a `https://www.facebook.com/dialog/oauth?client_id=…&config_id=…&redirect_uri=…&response_type=code&state=…`.
2. A Meta devolve um **código** para o nosso endereço de retorno.
3. O servidor troca o código pelo **acesso** (`graph.facebook.com/oauth/access_token`), **só no servidor**, porque usa a chave secreta do app. Depois lista as contas liberadas em `me/assigned_instagram_accounts`.
4. **Validade:** o acesso não tem prazo (configuração "Nunca"). Ele cai se o cliente remover o app ou mudar a conta de portfólio; o robô confere uma vez por dia e avisa.

Fonte: [login unificado: autenticação](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication)

### 1.6 Só o Rafael × vender para outros

| | Só a conta do Rafael | Vender para clientes |
|---|---|---|
| Nível de acesso | **Padrão** (Standard): para contas que o dono do app tem/gerencia e que foram adicionadas ao app | **Avançado** (Advanced): para contas de outras pessoas |
| Análise da Meta (App Review) | Não precisa | **Precisa**: instruções passo a passo para o avaliador testar, **vídeo de tela** mostrando cada permissão em uso (de preferência com o painel em inglês ou com legendas), ícone 1024×1024, categoria, e-mail, **política de privacidade** |
| Verificação da empresa | Não precisa | **Precisa** (documentos de empresa registrada; no Brasil normalmente CNPJ — confirmar no Gerenciador de Negócios) |
| Antes de pedir o avançado | — | Ter feito **pelo menos 1 chamada de API com sucesso** (a etapa do Rafael já garante isso) |
| Rotas obrigatórias | Recomendadas | **Obrigatórias**: "desautorizar" (a Meta avisa quando o cliente remove o app) e "pedido de exclusão de dados" (tem que apagar os dados e devolver um código + link para o cliente acompanhar) |
| Depois de aprovado | — | Pode haver revisão anual de uso de dados ("Data Use Checkup") |

Fontes: [App Review do Instagram](https://developers.facebook.com/documentation/instagram-platform/app-review) · [níveis de acesso](https://developers.facebook.com/docs/graph-api/overview/access-levels) · [criar o app / configurar caso de uso Instagram](https://developers.facebook.com/documentation/development/create-an-app/instagram-use-case) · [callback de exclusão de dados](https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/data-deletion-callback)

### 1.7 Reaproveitar o app da outra página ou criar um novo?

**Recomendo criar um app novo**, chamado "Achadinhos" (ou o nome do produto que você vai vender):

- O **nome e o ícone do app aparecem para o cliente** na tela de autorização do Instagram ("Achadinhos quer publicar no seu perfil"). Com o app da outra página, apareceria o nome errado.
- Análise negada, bloqueio ou problema num app **não derruba o outro**.
- Cada app tem a sua política de privacidade, endereços de retorno e permissões; misturar dificulta a análise da Meta.
- Criar app é grátis e leva poucos minutos. Os dois podem ficar no **mesmo portfólio de negócios** — se você verificar a empresa uma vez, vale para os dois.

Reaproveitar só faz sentido se o outro app **já tiver** acesso avançado aprovado para as mesmas permissões do Instagram — aí economiza a análise. Mesmo assim, o nome mostrado ao cliente seria o do outro app.

---

## 2. Como fica dentro do sistema (Next.js 15 + robô no Render grátis + Supabase)

### 2.1 Visão geral

```
Ofertas enviadas no grupo ──► "Sugestões do dia" (as melhores por nota e cliques)
                                   │
                     molde pronto (grátis)  ou  IA (chave do cliente)  ou  imagem enviada (Muse/Goldinho/Canva)
                                   │
                         JPEG no armazenamento público "posts" (Supabase)
                                   │
                    Agenda (rascunho → aprovado → agendado)
                                   │
        robô, a cada 1 min: cria contêiner → espera ficar pronto → publica → guarda o link
```

### 2.2 Tabelas novas (migrações a partir de `supabase/migrations/0034_instagram.sql`)

- **`ig_accounts`** — contas conectadas: `id`, `owner_id` (vazio agora; vira o "cliente" na versão para vender), `ig_user_id`, `username`, `account_type`, `token_enc` (acesso **criptografado** com o mesmo AES-256-GCM de `lib/keys.ts`), `token_expires_at`, `token_refreshed_at`, `status` (`ok` / `reconectar` / `desconectada`), `daily_cap_stories`, `daily_cap_feed`, `connected_at`.
- **`ig_templates`** — moldes: `id`, `owner_id`, `name`, `format` (`story` 1080×1920 / `feed` 1080×1350), `kind` (`sistema` = desenhado em código, `fundo` = imagem de fundo enviada pelo Rafael/cliente + posições do texto), `config` (cores, fundo, onde vai foto/preço/título), `active`.
- **`ig_posts`** — agenda e histórico: `id`, `account_id`, `format` (`story` / `feed` / `carrossel`), `offer_ids`, `template_id`, `image_urls`, `caption`, `source` (`molde` / `ia` / `upload` / `goldinho`), `status` (`rascunho` / `aprovado` / `agendado` / `publicando` / `publicado` / `erro` / `cancelado`), `scheduled_for`, `container_id`, `media_id`, `permalink`, `error`, `published_at`, `created_at`.
- **Chaves do app da Meta**: `INSTAGRAM_APP_ID` (não é segredo) e `INSTAGRAM_APP_SECRET` (segredo, criptografado) entram na tabela `integration_keys` que já existe, digitadas pelo **Rafael** na tela de Integrações. **Nunca no git.**
- Versão para vender: chave de IA **por cliente** numa tabela `client_keys` (`owner_id`, `name`, `value` criptografado), mesma lógica de `lib/keys.ts`.

### 2.3 Telas (nova aba **Instagram** no painel)

1. **Conta** — botão "Conectar Instagram", @ conectado, validade do acesso, uso do limite de hoje (`content_publishing_limit`), botão "Desconectar". Aviso vermelho se precisar reconectar.
2. **Sugestões do dia** — as melhores ofertas já enviadas no grupo (nota de confiança + cliques), cada uma com prévia do story no molde; botões "Agendar", "Trocar molde", "Gerar com IA".
3. **Agenda** — lista por dia/horário com a prévia, "Aprovar", "Publicar agora", "Cancelar", e o link do post depois de publicado. Começa **sempre pedindo aprovação**; publicação automática só se o Rafael ligar.
4. **Moldes** — lista de moldes, prévia com uma oferta real, enviar imagem de fundo, escolher cores.
5. Páginas **públicas** (sem login, liberadas no `middleware.ts` como o `/grupo`): `/privacidade`, `/termos`, `/api/instagram/retorno` (volta do login), `/api/instagram/desautorizar`, `/api/instagram/exclusao-dados`.

### 2.4 Onde gerar a imagem

| Opção | Custo | Peso no Render (512 MB) | Uso |
|---|---|---|---|
| **Molde desenhado em código** com `next/og` (Satori, já vem no Next 15) → PNG → convertido para **JPEG** | **R$ 0** | Baixo (sem navegador) | **Padrão**, automático |
| Molde = **imagem de fundo** (feita pelo Rafael no Canva/Muse) + foto do produto, preço e título por cima | R$ 0 | Baixo | Os moldes que o Rafael vai mandar entram assim |
| **IA** (OpenAI ou Gemini, como as fotos do grupo hoje — `lib/ai.ts`) | Centavos por imagem, na chave **do cliente** | Baixo (a IA roda fora) | Opcional, botão "Gerar com IA" |
| Desenhar no navegador do painel (canvas) e enviar pronto | R$ 0 | Zero | Ajustes manuais |
| Print de HTML com o Chromium do Playwright | R$ 0 | **Alto** (Chromium pode passar de 200 MB) | **Evitar** no Render |

Uma imagem por vez, apagando as antigas do armazenamento depois de 30 dias (o Supabase grátis tem 1 GB).

### 2.5 Cliente com a própria chave de IA

- Hoje as chaves de IA (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`) já são digitadas no painel e guardadas criptografadas (`lib/keys.ts`).
- Na versão para vender, cada cliente cola a chave dele em **Instagram → IA** (fica só "configurada …ab12", nunca mostrada de volta). Se não tiver chave, usa só os moldes (grátis). A legenda pode usar `aiText` (texto) e a imagem `aiImage`, que já existem.

### 2.6 Onde entram o Goldinho e o Muse

- **Goldinho** é o agente **pessoal do Rafael**, acessado pelo Claude (conector MCP). Ele gera imagem/vídeo e **entrega post para aprovação no Instagram do Rafael**. Por isso:
  - Para o **Rafael**, ele já é útil **hoje, sem programar nada**: numa sessão do Claude dá para pedir "monte um carrossel com as 5 melhores ofertas de hoje" e entregar via Goldinho para você aprovar. Pode virar uma etapa zero.
  - Para o **produto vendido**, ele **não serve como peça**: o robô no Render não fala com conectores do Claude, e o Goldinho usa as contas do Rafael, não as dos clientes. Só daria se o Goldinho tiver um endereço de API próprio, com chave, que o servidor possa chamar (pergunta no fim).
  - Cuidado: se o Goldinho e o Achadinhos postarem na **mesma conta**, os dois somam no limite diário e podem repetir oferta. Combinar quem faz o quê.
- **Muse AI**: entra como **fonte de imagem pronta** ou **fundo de molde** (você exporta e envia no painel, "source = upload"). Integração direta só se o Muse tiver API (pergunta no fim).

### 2.7 Link para o grupo

- O story não pode ter adesivo de link pela API → **bio do Instagram com `https://achadinhos-cgxa.onrender.com/grupo?origem=insta`** e o story com a chamada "Link na bio para entrar no grupo" desenhada no molde.
- Legenda de post do feed também não tem link clicável → mesma chamada "link na bio".
- Rastreio: o `/grupo` registra o `?origem=insta` (já funciona: os números aparecem em Desempenho).
- Opcional: o Rafael põe o adesivo de link à mão no app em 1 story por dia (o mais forte), para comparar.

---

## 3. Etapas (pequenas e testáveis)

Esforço em horas de trabalho do Claude (fora a espera da Meta). Custo em dinheiro: **R$ 0 em todas**, salvo onde está escrito.

### Fase A — só a conta do Rafael (MVP)

| # | Etapa | Quem | Esforço | Como testar | Custo |
|---|---|---|---|---|---|
| 0 | (Opcional, já) Posts com o **Goldinho** a partir das ofertas do dia, aprovados por você | Rafael + Claude | 0 código | Ver o post no Instagram | IA do Goldinho |
| 1 | Deixar a conta do Instagram do grupo **profissional**; **criar o app novo** na Meta (tipo Empresa, caso de uso "Instagram"), colocar a sua conta como dona/testadora; colar App ID e chave secreta em **Integrações** | **Rafael** (o Claude passa o passo a passo, não digita nada) | 30–60 min do Rafael | App aparece no painel da Meta | 0 |
| 2 | Páginas públicas `/privacidade` e `/termos` + rotas de desautorizar e exclusão de dados | Claude | 2–3 h | Abrir as páginas sem login; teste automático da rota de exclusão | 0 |
| 3 | **Conectar Instagram** (login, troca de acesso, acesso criptografado, conferência diária, aviso de reconectar) | Claude | 4–6 h | Você clica em Conectar e aparece o seu @ | 0 |
| 4 | **Teste técnico**: publicar 1 story e 1 post de teste (imagem simples) pelo botão "Publicar agora" | Claude + Rafael aprova | 2–3 h | Story aparece no perfil; se story falhar, decidir plano B | 0 |
| 5 | **Moldes v1**: 2 de story + 1 de post desenhados em código; depois os seus moldes como fundo | Claude (+ moldes do Rafael) | 6–8 h | Prévia na tela com oferta real | 0 |
| 6 | **Agenda + robô de publicação** (aprovar, agendar, publicar, erro, teto diário próprio) | Claude | 6–8 h | Agendar 1 story para daqui a 5 min | 0 |
| 7 | **Sugestões do dia** a partir das ofertas do grupo + bio com `/grupo?origem=insta` | Claude | 4–6 h | Ver as 5 sugestões do dia; contar entradas vindas do Instagram | 0 |
| 8 | **IA opcional** (legenda e/ou imagem) com a chave do painel | Claude | 3–4 h | Botão "Gerar com IA" | centavos/imagem |

**Total da Fase A: ~27–38 h de trabalho, em ~8 commits pequenos.** Depois de 2 semanas usando, medir: quantas pessoas entraram no grupo vindas do Instagram.

### Fase B — vender para outros clientes

| # | Etapa | Quem | Esforço | Custo |
|---|---|---|---|---|
| 9 | Decidir o **modelo de venda** (ver pergunta 2): uma cópia do sistema por cliente ou um painel único com login de cada cliente | **Rafael** | — | — |
| 10 | Contas de clientes (se painel único): login por cliente, `owner_id` em tudo do Instagram, chave de IA por cliente | Claude | 2–4 dias (o resto do sistema hoje é de um dono só) | 0 |
| 11 | **Verificação da empresa** na Meta | **Rafael** (documentos) | dias a semanas de espera | 0 |
| 12 | **App Review**: textos de uso das permissões, vídeo de tela, conta de teste para o avaliador | Claude prepara roteiro e textos; **Rafael** grava e envia | 1 dia + espera (dias a semanas; pode ser negado e reenviado) | 0 |
| 13 | Domínio próprio (recomendado para passar confiança na análise e para os clientes) | Rafael | 30 min | ~R$ 40/ano (.com.br) |
| 14 | Servidor: com vários clientes, o Render grátis (512 MB, 1 serviço) **não aguenta** | Rafael decide | — | plano pago ou VPS |

### Riscos

- **Bloqueio da conta do Instagram**: a API oficial é permitida, mas muitos posts parecidos de oferta com "link na bio" podem parecer spam. Teto baixo (ex.: 5 stories + 1 post por dia), textos variados, aprovação manual no começo, e avisar que são links de afiliado.
- **Story pela API não funcionar com o login unificado** (contradição na documentação): testado na etapa 4; plano B é o login do Facebook com Página.
- **App Review negado**: comum na primeira vez. O vídeo precisa mostrar o login e o uso claramente. Nada disso afeta o uso pelo próprio Rafael.
- **Acesso cancelado**: se o cliente remover o app ou mudar a conta de portfólio, precisa reconectar. O robô confere todo dia e avisa no painel.
- **Render 512 MB**: nada de Chromium para as imagens; uma imagem por vez; vídeo/reels só depois de medir a memória. Se apertar, gerar as imagens no PC (como já é feito com o Mercado Livre) ou no navegador do painel.
- **Armazenamento do Supabase (1 GB grátis)**: apagar imagens publicadas há mais de 30 dias.
- **Chaves**: App Secret e acessos sempre criptografados no banco, nunca no git, nunca no log (usar `redact`).
- **Somar com o Goldinho** na mesma conta: limite e repetição de oferta.

### O que depende do Rafael

1. Conta do Instagram do grupo como **profissional**.
2. **Criar o app** na Meta e colar App ID e chave secreta no painel (ninguém mais digita chave).
3. Mandar os **moldes** (story 1080×1920 e post 1080×1350, PNG/JPG; de preferência com o espaço da foto do produto e do preço vazio).
4. Pôr o link `/grupo?origem=insta` na **bio**.
5. Aprovar os primeiros posts.
6. Para vender: empresa/CNPJ para a verificação, gravar o vídeo da análise e decidir o modelo de venda.

---

## 4. Perguntas que só o Rafael pode responder

1. **Qual conta do Instagram** vai ser usada? Ela já é profissional (empresa ou criador)? Está ligada a alguma Página do Facebook?
2. **Como você quer vender**: (a) uma cópia do sistema para cada cliente, hospedada por você; (b) um painel único onde cada cliente entra com o próprio login; ou (c) ainda não sabe? Isso muda muito o tamanho da Fase B.
3. Você tem **CNPJ** (MEI serve?) e um **portfólio de negócios** na Meta? Ele já é verificado por causa do outro app?
4. O **outro app da Meta**: para que ele é usado e se já tem acesso avançado aprovado em alguma permissão do Instagram?
5. **Goldinho**: em qual conta do Instagram ele publica hoje? Ele faz stories ou só posts? Ele tem endereço de API próprio, fora do Claude?
6. **Muse AI**: o que exatamente você faz nele hoje, quanto custa e se tem API? Quer continuar usando ou trocar pelos moldes?
7. **Quantos stories e posts por dia** você quer? Sempre com sua aprovação ou automático depois de algumas semanas?
8. Tudo bem o story dizer **"link na bio"** (já que a API não coloca o adesivo de link), ou você prefere pôr o adesivo à mão em alguns?
9. **Moldes**: quando manda e em que formato (Canva, PNG, Figma)?
10. Para os clientes, quais **IAs** oferecer: só OpenAI e Gemini (como hoje) ou também outras?
11. Quer começar pela **etapa 0** (Goldinho, sem programar) enquanto cria o app na Meta?

---

## Fontes oficiais (Meta for Developers)

- Visão geral da plataforma do Instagram: https://developers.facebook.com/documentation/instagram-platform/overview
- API com login unificado: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login
- Login (OAuth) e tipo de acesso: https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/authentication
- Guia de publicação (foto, carrossel, reels, stories, limite): https://developers.facebook.com/documentation/instagram-platform/content-publishing
- Referência IG User Media (adesivos não suportados): https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media
- Limite de publicação: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit
- Códigos de erro: https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/error-codes
- Anúncio de stories pela API (2023): https://developers.facebook.com/blog/post/2023/05/16/introducing-stories-publishing-to-the-content-publishing-api-on-instagram/
- Novidades (changelog): https://developers.facebook.com/documentation/instagram-platform/changelog/
- App Review do Instagram: https://developers.facebook.com/documentation/instagram-platform/app-review
- Níveis de acesso: https://developers.facebook.com/docs/graph-api/overview/access-levels
- Configurar o caso de uso Instagram no app: https://developers.facebook.com/documentation/development/create-an-app/instagram-use-case
- Callback de exclusão de dados: https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/data-deletion-callback
