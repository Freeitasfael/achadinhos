-- De onde vêm as pessoas da página pública /grupo (ex.: /grupo?origem=insta).
-- Cada abertura da página ('visita') e cada toque em "Entrar no grupo" ('entrar').
-- Sem IP e sem dado pessoal: só a marca anônima do celular (cookie), o tipo de aparelho e se é robô/prévia de link.
create table if not exists grupo_visitas (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('visita', 'entrar')),
  origem text not null default 'direto',
  visitor text,
  device text,
  bot boolean not null default false
);
create index if not exists grupo_visitas_at_idx on grupo_visitas(at);
alter table grupo_visitas enable row level security;
