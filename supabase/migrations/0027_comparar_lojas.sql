-- Antes de postar: comparação de preço nas outras lojas (resultado anotado na oferta)
alter table offers add column if not exists price_check jsonb;
