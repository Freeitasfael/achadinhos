-- Origem do link da Amazon: 'painel' (colado pelo Rafael ou copiado do radar: vai para o topo da fila)
-- ou 'auto' (ofertas do dia lidas pelo PC, 3 vezes por dia: entram na fila normal)
alter table manual_links add column if not exists source text not null default 'painel'
  check (source in ('painel', 'auto'));
