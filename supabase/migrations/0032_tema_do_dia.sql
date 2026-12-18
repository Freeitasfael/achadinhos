-- Tema do dia (pedido em 18/12/2026): plano da semana, troca só de hoje e histórico dos temas (lib/day-theme.ts)
alter table settings add column if not exists day_theme jsonb not null default '{}'::jsonb;
-- Fila Geral começa às 08:00 em vez de 06:00 (aprovado pelo Rafael em 18/12/2026: nenhum clique entre 6h e 8h).
-- Isso reduz posts por dia; o intervalo entre posts (480 a 660 s) não muda.
update queues set active_from = '08:00' where name = 'Geral' and active_from < '08:00';
