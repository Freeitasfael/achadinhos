-- Radar lê cupons dos posts dos concorrentes (código do ML, cupom de resgate da Shopee, cupom no anúncio)
alter table radar_posts add column if not exists coupon jsonb;
alter table radar_posts add column if not exists coupon_done boolean not null default false;
create index if not exists radar_posts_coupon on radar_posts (created_at) where coupon is not null and not coupon_done;
alter table coupons add column if not exists seen_count int not null default 1;
