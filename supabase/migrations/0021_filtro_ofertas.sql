-- Filtro das ofertas escolhido na tela Avaliadas (depois do antigolpe): desconto mínimo, faixa de preço, só frete grátis
alter table settings add column if not exists offer_filter jsonb default '{}'::jsonb;
-- frete grátis da oferta (o ML informa no cartão; a Shopee não) — para o filtro e a simulação
alter table offers add column if not exists free_shipping boolean;
