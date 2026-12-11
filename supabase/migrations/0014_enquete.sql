-- Enquete da semana: toda segunda o grupo vota no tipo de oferta que quer; o que ganha sobe na fila a semana toda
create table if not exists polls (
  id uuid primary key default gen_random_uuid(),
  week date not null,                       -- segunda-feira da enquete (dia de São Paulo)
  group_id uuid not null references groups(id) on delete cascade,
  wa_msg_id text,                           -- id da mensagem da enquete no WhatsApp
  question text not null,
  options jsonb not null,                   -- [{ "label": "📱 Celulares e tech", "cats": ["celulares", ...] }]
  secret text not null,                     -- chave da enquete (base64): sem ela não dá para ler os votos
  result_sent_at timestamptz,
  created_at timestamptz default now(),
  unique (week, group_id)                   -- 1 por semana por grupo, mesmo com 2 cópias do robô
);
create table if not exists poll_votes (
  poll_id uuid not null references polls(id) on delete cascade,
  voter text not null,                      -- quem votou (id do WhatsApp); o voto novo substitui o antigo
  choices text[] not null,
  at timestamptz default now(),
  primary key (poll_id, voter)
);
alter table polls enable row level security;
alter table poll_votes enable row level security;
