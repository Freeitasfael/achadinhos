-- Filtro de "mais do mesmo": entre produtos parecidos na fila, fica o que rende mais comissão.
-- Shopee informa a % na API; Mercado Livre e Amazon usam a % padrão das Configurações.
alter table offers add column if not exists commission_rate numeric;           -- fração: 0.07 = 7%
alter table settings add column if not exists default_commission_pct numeric default 8;
