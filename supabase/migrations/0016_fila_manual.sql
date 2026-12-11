-- Fila manual: "Furar fila" e arrastar no painel fixam a posição (pin menor sai primeiro).
-- Sem pin, a ordem é a da nota de "quanto rende".
alter table queue_items add column if not exists pin int;
