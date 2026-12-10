-- Piso do intervalo entre posts: 5 → 3 min (pedido do usuário para escoar a fila maior; risco de ban avisado)
alter table queues drop constraint if exists queues_interval_ok;
alter table queues add constraint queues_interval_ok
  check (min_interval_sec >= 180 and max_interval_sec >= min_interval_sec);
update queues set min_interval_sec = 180, max_interval_sec = 480 where name = 'Geral';
