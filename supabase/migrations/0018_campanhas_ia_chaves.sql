-- Chaves e configurações das integrações (lojas e IA), editáveis no painel. Chaves vão criptografadas (lib/keys.ts).
create table if not exists integration_keys (
  name text primary key,
  value text not null,
  updated_at timestamptz default now()
);
alter table integration_keys enable row level security;

-- Campanhas planejadas pela IA: o usuário escreve o pedido da semana, o robô monta texto e imagem de cada dia (rascunhos)
create table if not exists campaign_plans (
  id uuid primary key default gen_random_uuid(),
  prompt text not null,
  start_date date not null,
  days int not null check (days between 1 and 14),
  times text[] not null,                       -- horários de cada dia, ex.: {12:00,19:00}
  with_images boolean default true,
  auto boolean default false,                  -- criado pelo planejamento automático de domingo
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'error')),
  error text,
  created_at timestamptz default now()
);
alter table campaign_plans enable row level security;
-- só 1 planejamento automático por semana (mesmo com 2 cópias do robô)
create unique index if not exists campaign_plans_auto_week on campaign_plans (start_date) where auto;

alter table campaigns add column if not exists plan_id uuid references campaign_plans(id) on delete set null;
alter table campaigns add column if not exists image_prompt text;   -- descrição da imagem (para gerar de novo)
alter table campaigns add column if not exists image_text text;     -- até 4 palavras escritas na imagem
alter table campaigns add column if not exists image_status text check (image_status in ('pending', 'ok', 'error'));
alter table campaigns add column if not exists kind text default 'campanha';

alter table settings add column if not exists campaign_auto boolean default false;
alter table settings add column if not exists campaign_prompt text;
alter table settings add column if not exists campaign_times text default '19:00';
