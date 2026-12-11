-- Cupons automáticos: o robô lê os cupons do Mercado Livre (página de cupons, no PC) e as campanhas da Shopee (API de afiliados)
alter table coupons alter column code drop not null;              -- cupom do ML é "Aplicar" (sem código)
alter table coupons add column if not exists source text default 'manual' check (source in ('manual', 'auto'));
alter table coupons add column if not exists ext_id text;          -- identificador na loja (para não repetir)
alter table coupons add column if not exists title text;           -- "R$40 OFF Multicategoria"
alter table coupons add column if not exists almost_gone boolean default false; -- "Está esgotando!"
alter table coupons add column if not exists image_url text;
alter table coupons add column if not exists seen_at timestamptz;  -- última vez que apareceu na loja
-- sem "where": o upsert precisa de um índice único inteiro (cupons à mão têm ext_id vazio, e vazios não se repetem)
create unique index if not exists coupons_ext on coupons (store, ext_id);

alter table settings add column if not exists coupons_auto boolean default false;      -- posta sozinho todo dia
alter table settings add column if not exists coupons_approve boolean default false;   -- false = vira rascunho para aprovar
alter table settings add column if not exists coupons_hour int default 11 check (coupons_hour between 8 and 21);
alter table settings add column if not exists coupons_last date;                       -- último dia em que montou os posts
alter table settings add column if not exists ml_coupons_at timestamptz;               -- última leitura dos cupons do ML
alter table settings add column if not exists ml_coupons_link text;                    -- link de afiliado da página de cupons do ML
alter table settings add column if not exists coupon_images jsonb default '{}'::jsonb;  -- imagem tema de cada loja
