-- Oferta Prime lida nas ofertas do dia da Amazon (PC): o Render põe no post o aviso
-- "Preço exclusivo para assinantes Amazon Prime" e o link do teste grátis do Prime
alter table manual_links add column if not exists prime boolean not null default false;
