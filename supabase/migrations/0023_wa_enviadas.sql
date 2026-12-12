-- Mensagens que o robô enviou (3 dias): quando o celular de alguém não consegue abrir
-- ("Aguardando mensagem"), ele pede de novo e o robô reenvia a partir daqui.
create table if not exists wa_sent (
  id text primary key,
  message jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists wa_sent_created on wa_sent (created_at);
alter table wa_sent enable row level security;
