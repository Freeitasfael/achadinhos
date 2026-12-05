-- Achadinhos: schema inicial (Supabase / Postgres)

create extension if not exists "pgcrypto";

-- Marketplaces e contas de afiliado
create type marketplace as enum ('shopee','amazon','mercadolivre');

create table affiliate_accounts (
  id uuid primary key default gen_random_uuid(),
  marketplace marketplace not null unique,
  tag text,                 -- ex.: tag Amazon, ID afiliado ML
  app_id text,              -- Shopee App ID
  secret_ref text,          -- nome do secret no Vault (nunca o valor)
  active boolean default false,
  created_at timestamptz default now()
);

-- Lojas: reputação + blacklist
create table sellers (
  id uuid primary key default gen_random_uuid(),
  marketplace marketplace not null,
  external_id text not null,
  name text,
  rating numeric,
  sales_count int,
  is_official boolean default false,
  blacklisted boolean default false,
  unique (marketplace, external_id)
);

-- Produtos
create table products (
  id uuid primary key default gen_random_uuid(),
  marketplace marketplace not null,
  external_id text not null,
  seller_id uuid references sellers(id),
  title text not null,
  image_url text,
  original_url text not null,
  affiliate_url text,
  category text,
  created_at timestamptz default now(),
  unique (marketplace, external_id)
);

-- Histórico de preço (detecta falso desconto)
create table price_history (
  id bigserial primary key,
  product_id uuid references products(id) on delete cascade,
  price numeric not null,
  list_price numeric,
  captured_at timestamptz default now()
);
create index on price_history (product_id, captured_at desc);

-- Ofertas candidatas, com score antigolpe
create type offer_status as enum ('pending','approved','rejected','blocked','queued','sent');

create table offers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references products(id) on delete cascade,
  price numeric not null,
  list_price numeric,
  coupon text,
  trust_score int,                -- 0..100
  trust_reasons jsonb default '[]',
  status offer_status default 'pending',
  post_text text,                 -- texto gerado pela IA
  created_at timestamptz default now()
);

-- Palavras proibidas (réplica, 1ª linha...)
create table blocked_terms (
  term text primary key
);
insert into blocked_terms values ('réplica'),('replica'),('1ª linha'),('primeira linha'),('similar ao original'),('aaa');

-- Canais e grupos
create type channel as enum ('whatsapp','telegram');

create table groups (
  id uuid primary key default gen_random_uuid(),
  channel channel not null,
  external_id text not null,      -- JID do WhatsApp / chat_id Telegram
  name text,
  niche text,                     -- casa, tech, moda... (roteador)
  members int,
  active boolean default true,
  unique (channel, external_id)
);

-- Filas
create table queues (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  min_interval_sec int default 300,
  max_interval_sec int default 900,
  active_from time default '08:00',
  active_to time default '22:00',
  active boolean default true
);

create table queue_groups (
  queue_id uuid references queues(id) on delete cascade,
  group_id uuid references groups(id) on delete cascade,
  primary key (queue_id, group_id)
);

create table queue_items (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid references queues(id) on delete cascade,
  offer_id uuid references offers(id) on delete cascade,
  scheduled_for timestamptz,
  created_at timestamptz default now()
);

-- Envios
create table sends (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid references offers(id),
  group_id uuid references groups(id),
  status text default 'ok',       -- ok | error
  error text,
  sent_at timestamptz default now()
);

-- Link curto rastreado
create table short_links (
  code text primary key,
  offer_id uuid references offers(id) on delete cascade,
  group_id uuid references groups(id),
  target_url text not null,
  created_at timestamptz default now()
);

create table clicks (
  id bigserial primary key,
  code text references short_links(code) on delete cascade,
  clicked_at timestamptz default now(),
  user_agent text
);
