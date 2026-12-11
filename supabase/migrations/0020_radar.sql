-- Radar de concorrentes: grupos de outras pessoas em que o número do robô está; o robô lê e pode copiar com o nosso link
create table if not exists radar_groups (
  jid text primary key,                         -- id do grupo no WhatsApp
  name text,
  active boolean default true,
  mode text not null default 'produto' check (mode in ('produto', 'produto_texto', 'texto_imagem')),
  auto boolean default false,                   -- copia sozinho para a fila (senão, só mostra e você escolhe)
  created_at timestamptz default now()
);
alter table radar_groups enable row level security;

create table if not exists radar_posts (
  id uuid primary key default gen_random_uuid(),
  group_jid text not null,
  msg_id text not null,
  sender text,
  text text,
  image_url text,                               -- foto do post (só guardada no modo "texto + imagem")
  links jsonb default '[]'::jsonb,              -- [{ store, url }]
  store text,
  title text,                                   -- produto (1ª linha do texto)
  price numeric,
  list_price numeric,
  status text not null default 'novo' check (status in ('novo', 'pendente', 'copiado', 'ignorado', 'erro')),
  mode text,                                    -- modo usado ao copiar
  offer_id uuid references offers(id) on delete set null,
  error text,
  created_at timestamptz default now(),
  unique (group_jid, msg_id)
);
create index if not exists radar_posts_status on radar_posts (status, store);
create index if not exists radar_posts_created on radar_posts (created_at desc);
alter table radar_posts enable row level security;

alter table offers add column if not exists radar_post_id uuid;  -- veio do radar (texto/foto do concorrente com o nosso link)
