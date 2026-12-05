-- 0003: configuração pelo painel, entrada manual da Amazon e segurança (RLS)

-- ── Configuração editável no painel (/config) ─────────────────────────────
-- min_score: score antigolpe mínimo para aprovar
-- niche_keywords: { "nicho": ["palavra 1", "palavra 2"] } — usado na busca e para rotear para a fila do nicho
alter table settings add column if not exists min_score int not null default 70
  check (min_score between 0 and 100);
alter table settings add column if not exists niche_keywords jsonb not null default '{
  "tech":   ["fone bluetooth", "smartwatch"],
  "casa":   ["air fryer", "organizador", "panela"],
  "moda":   ["tenis", "mochila"],
  "beleza": ["kit skincare"]
}'::jsonb;
alter table settings add column if not exists updated_at timestamptz default now();

-- intervalos das filas: nunca abaixo de 5 min entre posts (proteção contra ban do número)
alter table queues add constraint queues_interval_ok
  check (min_interval_sec >= 300 and max_interval_sec >= min_interval_sec);

-- ── Amazon: links colados no painel ───────────────────────────────────────
create table if not exists manual_links (
  id uuid primary key default gen_random_uuid(),
  marketplace marketplace not null default 'amazon',
  url text not null,
  niche text,
  status text not null default 'pending',   -- pending | done | error
  error text,
  offer_id uuid references offers(id) on delete set null,
  created_at timestamptz default now(),
  processed_at timestamptz
);
create index if not exists manual_links_pending on manual_links (created_at) where status = 'pending';

insert into affiliate_accounts (marketplace, active) values ('amazon', false)
  on conflict (marketplace) do nothing;

-- ── Segurança: RLS ligado em tudo ─────────────────────────────────────────
-- Sem policies = a chave "anon" (pública) não lê nem escreve nada.
-- O painel e o worker usam a SERVICE_ROLE, que ignora RLS.
alter table affiliate_accounts enable row level security;
alter table sellers            enable row level security;
alter table products           enable row level security;
alter table price_history      enable row level security;
alter table offers             enable row level security;
alter table blocked_terms      enable row level security;
alter table groups             enable row level security;
alter table queues             enable row level security;
alter table queue_groups       enable row level security;
alter table queue_items        enable row level security;
alter table sends              enable row level security;
alter table short_links        enable row level security;
alter table clicks             enable row level security;
alter table settings           enable row level security;
alter table alerts             enable row level security;
alter table manual_links       enable row level security;
