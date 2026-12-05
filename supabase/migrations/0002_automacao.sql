-- Automação: pausa global, nicho nas filas, alertas, controle de repetição

create table settings (
  id int primary key default 1 check (id = 1),
  paused boolean default false,
  max_posts_per_hour int default 6
);
insert into settings default values;

alter table queues add column niche text;            -- null = recebe tudo
alter table queues add column last_sent_at timestamptz;
alter table queues add column next_send_at timestamptz default now();

create table alerts (
  id bigserial primary key,
  level text default 'warn',      -- info | warn | error
  message text not null,
  created_at timestamptz default now(),
  seen boolean default false
);

alter table products add column last_posted_at timestamptz;

-- fila padrão
insert into queues (name, niche) values ('Geral', null);
