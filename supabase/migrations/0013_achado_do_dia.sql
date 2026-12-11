-- Achado do dia: 1 post especial por dia no horário em que o grupo mais clica (pedido em 11/12/2026)
alter table settings add column if not exists achado_on boolean default true;
-- hora fixa escolhida no painel (8 a 21); vazio = automático pelo horário de mais cliques
alter table settings add column if not exists achado_hour int check (achado_hour between 8 and 21);
-- dia (São Paulo) do último achado enviado: garante 1 por dia mesmo com 2 cópias do robô
alter table settings add column if not exists achado_last date;
-- marca o envio que foi achado do dia (para comparar os cliques no painel)
alter table sends add column if not exists highlight boolean default false;
