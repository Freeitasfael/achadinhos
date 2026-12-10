-- Foto do post feita pela IA (mantendo o produto); se falhar, o envio usa a foto da loja
alter table offers add column if not exists ai_image_url text;
alter table offers add column if not exists ai_image_status text check (ai_image_status in ('ok', 'error', 'skip'));

-- pasta pública onde ficam as fotos geradas (o WhatsApp baixa pelo link)
insert into storage.buckets (id, name, public) values ('posts', 'posts', true)
on conflict (id) do update set public = true;
