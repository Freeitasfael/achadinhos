-- Filtros da busca: { seller, rating, min, max, sort } (vazio = todos, ordem por custo-benefício)
alter table searches add column if not exists filters jsonb;
