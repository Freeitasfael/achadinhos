-- Cupons das lojas: cadastrados à mão (ou pelo robô no futuro), testados antes de ir ao grupo
create table if not exists coupons (
  id uuid primary key default gen_random_uuid(),
  store text not null check (store in ('shopee', 'mercadolivre', 'amazon')),
  code text not null,
  description text,                    -- "15% OFF em bebês e pets"
  discount text,                       -- "15%" ou "R$ 20"
  min_value numeric,                   -- compra mínima
  max_discount numeric,                -- limite do desconto
  link text,                           -- página oficial do cupom
  valid_until timestamptz,
  status text not null default 'untested' check (status in ('untested', 'valid', 'invalid', 'expired')),
  tested_at timestamptz,
  note text,
  created_at timestamptz default now()
);
create index if not exists coupons_store on coupons (store, status);
alter table coupons enable row level security;
