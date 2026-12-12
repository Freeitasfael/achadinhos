-- Cupons lidos pelo Radar nos grupos de ofertas (origem "radar")
alter table coupons drop constraint if exists coupons_source_check;
alter table coupons add constraint coupons_source_check check (source in ('manual', 'auto', 'radar'));
