-- Contas do Instagram conectadas pelo painel (login oficial da Meta).
-- token_enc: acesso criptografado (AES-256-GCM, lib/keys.ts). Vale 60 dias; o robô renova sozinho.
create table if not exists ig_accounts (
  ig_user_id text primary key,               -- número da conta profissional (usado para publicar)
  app_user_ids text[] not null default '{}', -- números da mesma pessoa neste app (a Meta usa ao avisar que o acesso foi retirado)
  username text not null,
  account_type text,
  token_enc text not null,
  token_expires_at timestamptz not null,
  token_refreshed_at timestamptz not null default now(),
  status text not null default 'ok' check (status in ('ok', 'reconectar')),
  connected_at timestamptz not null default now()
);
alter table ig_accounts enable row level security;  -- sem policies: só a service_role acessa

-- Pedidos de exclusão de dados já atendidos: só o código que a pessoa usa para conferir (nenhum dado dela)
create table if not exists ig_deletions (
  code text primary key,
  done_at timestamptz not null default now()
);
alter table ig_deletions enable row level security;
