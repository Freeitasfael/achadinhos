-- Chamada com IA reescrita antes do envio (para posts que entraram na fila no formato antigo)
alter table offers add column if not exists ai_text_status text check (ai_text_status in ('ok','error','skip'));
