-- Pedido por resposta: alguém escreve "procuro air fryer" no grupo, o robô busca e responde com a melhor oferta
create table if not exists group_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups(id) on delete cascade,
  jid text not null,                 -- quem pediu (id do WhatsApp)
  name text,                         -- nome que aparece no WhatsApp
  wa_msg_id text not null,           -- mensagem do pedido (a resposta sai citando ela)
  text text not null,                -- o que a pessoa escreveu
  query text not null,               -- o que o robô buscou
  status text not null default 'pending' check (status in ('pending', 'answered', 'nothing', 'limit', 'error')),
  search_ids uuid[] default '{}',
  answer text,
  error text,
  created_at timestamptz default now(),
  answered_at timestamptz
);
create index if not exists group_requests_pending on group_requests (created_at) where status = 'pending';
alter table group_requests enable row level security;
alter table settings add column if not exists requests_on boolean default true;
