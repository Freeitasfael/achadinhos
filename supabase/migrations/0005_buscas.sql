-- Busca sob demanda (tela /busca): o painel cria o pedido, o robô de cada loja processa.
-- Mercado Livre é processado no PC (IP do Brasil); Shopee no Render (API oficial).
create table if not exists searches (
  id uuid primary key default gen_random_uuid(),
  query text not null check (length(trim(query)) between 2 and 120),
  marketplace text not null check (marketplace in ('mercadolivre', 'shopee')),
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'error')),
  results jsonb,            -- [{ title, price, listPrice, url, affiliateUrl, image, seller, official, score, blocked, reasons }]
  error text,
  created_at timestamptz default now(),
  processed_at timestamptz
);
create index if not exists searches_pending on searches (marketplace, created_at) where status = 'pending';
alter table searches enable row level security;
