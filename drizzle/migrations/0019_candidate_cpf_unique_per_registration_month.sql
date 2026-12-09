CREATE UNIQUE INDEX candidates_cpf_registration_month_unique ON public.candidates (
  cpf,
  (EXTRACT(YEAR FROM COALESCE(data_cadastro, (created_at AT TIME ZONE 'America/Sao_Paulo')::date))),
  (EXTRACT(MONTH FROM COALESCE(data_cadastro, (created_at AT TIME ZONE 'America/Sao_Paulo')::date)))
) WHERE cpf IS NOT NULL AND length(cpf) = 11;
DROP INDEX IF EXISTS public.candidates_cpf_unique;
COMMENT ON INDEX public.candidates_cpf_registration_month_unique IS 'CPF único por mês e ano da data de inclusão; registros sem data usam a data de criação em São Paulo.';