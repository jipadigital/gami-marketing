-- ============================================================
-- CAC DO TIME COMERCIAL (30/11/2026) , separa o custo em VENDAS e MARKETING
-- Rodar 1x no Supabase (SQL Editor). Pode re-rodar: é idempotente.
--
-- Por quê: o CAC do time = custo de VENDAS (salário, comissão, ferramentas do time)
-- dividido pelas ativações creditadas ao time no CRM. Até aqui a tabela guardava só o
-- total (vendas + marketing). O total continua na coluna custo (é o que o CAC antigo usa).
--
-- Os VALORES (planilha do financeiro) NÃO ficam neste arquivo: o repositório é público.
-- Eles são gravados direto no banco depois de rodar isto.
-- ============================================================

ALTER TABLE public.crm_ltv_custos
  ADD COLUMN IF NOT EXISTS custo_vendas numeric,
  ADD COLUMN IF NOT EXISTS custo_mkt    numeric;

-- A tabela segue fechada pro público (RLS ligado, sem policy pro anon): só o servidor lê/grava.
ALTER TABLE public.crm_ltv_custos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.crm_ltv_custos FROM anon;

-- Conferência: as duas colunas novas devem aparecer
SELECT column_name FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'crm_ltv_custos' ORDER BY ordinal_position;
