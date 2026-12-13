-- Buscar produtos também na Amazon
alter table searches drop constraint if exists searches_marketplace_check;
alter table searches add constraint searches_marketplace_check check (marketplace in ('mercadolivre', 'shopee', 'amazon'));
