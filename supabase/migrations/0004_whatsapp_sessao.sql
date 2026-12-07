-- 0004: sessão do WhatsApp (Baileys) guardada no banco, para sobreviver a reinícios do servidor
-- id = "creds" ou "<tipo>-<id>" das chaves de criptografia do WhatsApp. NUNCA exponha esta tabela.

create table if not exists wa_auth (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz default now()
);

alter table wa_auth enable row level security;  -- sem policies: só a service_role acessa
