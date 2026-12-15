-- Conversor de link: cola o link de um produto e recebe o mesmo produto com o seu link de afiliado
create table if not exists link_conversions (
  id uuid primary key default gen_random_uuid(),
  url text not null,               -- o que foi colado
  store text not null check (store in ('mercadolivre', 'shopee', 'amazon')),
  target text,                     -- página do produto (sem afiliado de ninguém)
  status text not null default 'pending' check (status in ('pending', 'done', 'error')),
  result text,                     -- o seu link
  error text,
  created_at timestamptz default now(),
  processed_at timestamptz
);
create index if not exists link_conversions_pending on link_conversions (created_at) where status = 'pending';
alter table link_conversions enable row level security;
