-- Preço do card das ofertas do dia da Amazon (lido no PC). Numa oferta Prime é o preço de assinante,
-- que a página do produto (lida no Render, sem conta Prime) não mostra. Serve só para o aviso do post:
-- o antigolpe e o histórico de preço continuam usando o preço da página.
alter table manual_links add column if not exists deal_price numeric;
alter table manual_links add column if not exists deal_list_price numeric;
