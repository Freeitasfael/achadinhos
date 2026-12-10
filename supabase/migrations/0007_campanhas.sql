-- Mensagens de campanha e engajamento (12.12, Natal, cupons...): nascem como rascunho e só saem depois de aprovadas no painel.
create table if not exists campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,                       -- nome interno, ex.: "12.12 – véspera"
  body text not null check (length(body) between 5 and 1000),
  image_url text,
  send_at timestamptz not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'sending', 'sent', 'canceled', 'error')),
  error text,
  sent_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists campaigns_due on campaigns (send_at) where status = 'approved';
alter table campaigns enable row level security;
