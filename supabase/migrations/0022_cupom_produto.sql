-- Cupom aplicável na página do produto do ML (lido pelo robô do PC nos aprovados)
alter table offers add column if not exists coupon_text text;
alter table offers add column if not exists coupon_price numeric;
create index if not exists offers_coupon on offers (created_at) where coupon_text is not null;
