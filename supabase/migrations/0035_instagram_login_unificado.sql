-- Login unificado da Meta: o acesso não tem prazo (null = não vence).
-- token_refreshed_at passa a ser a última vez que o robô conferiu o acesso.
alter table ig_accounts alter column token_expires_at drop not null;
