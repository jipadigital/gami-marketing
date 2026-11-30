-- ============================================================
-- SEGURANÇA: fechar o que ainda vaza dado da Machine pela chave pública
-- (30/11/2026)
-- ------------------------------------------------------------
-- SONDA (chave pública sb_publishable_..., SEM sessão), 30/11/2026:
--   machine_corridas / empresas / condutores / sync_log  → 200 [] (RLS ok desde R2, 28/10)
--   RPCs do R2 (mapa, raio-X, pararam, churn, fantasmas, ranking...) → 401 permission denied (ok)
--   ABERTO, achado agora:
--   1) mv_empresa_canonica → 200 com 4.647 linhas (nome de toda empresa
--      cliente + lat/lng da coleta, todas as cidades). Nasceu depois do R2
--      com "GRANT SELECT ... TO anon" (empresas-canonica-por-endereco.sql).
--   2) RPC prospeccao_sinal_machine(text) → EXECUTÁVEL pelo anon e
--      SECURITY DEFINER (ignora RLS): devolve loja prospectada x qtd de
--      corridas + 1ª/última corrida. A v2 (30/10) refez o GRANT pro anon
--      depois que o R2 tinha revogado.
--   Defesa em profundidade (hoje voltam [] porque são INVOKER, mas são
--   executáveis pelo anon e ninguém no app chama):
--   3) empresas_atividade_periodo(text,date,date)
--   4) motoboys_atividade_periodo(text,date,date)
--
-- POR QUE NÃO QUEBRA O PAINEL:
--   * O app não lê mv_empresa_canonica direto; só as RPCs (já travadas pro
--     anon) e o refresh (SECURITY DEFINER, roda como dono) usam ela.
--   * prospeccao_sinal_machine já vai pelo proxy supabase-read (service key,
--     sessão validada): está em _SUPA_SENSIVEL_RPC (index.html) e em
--     RPCS_LEITURA (supabase-read.js) desde a v33.35.
--   * gami-crm lê com service key no servidor.
--   * service_role ignora RLS e mantém os grants abaixo.
--
-- REVERSÍVEL: GRANT SELECT ON mv_empresa_canonica TO anon;
--             GRANT EXECUTE ON FUNCTION public.prospeccao_sinal_machine(text) TO anon;
-- ============================================================

-- 1) MV de nomes canônicos: só servidor lê
REVOKE ALL ON public.mv_empresa_canonica FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mv_empresa_canonica TO service_role;

-- 2-4) RPCs que leem dado da Machine: tira EXECUTE do público (pega overloads)
DO $do$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('prospeccao_sinal_machine','empresas_atividade_periodo','motoboys_atividade_periodo')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $do$;

-- 5) Reafirma a trava das tabelas machine_* (idempotente, igual R2):
--    RLS ligada e NENHUMA policy que deixe anon/authenticated/public ler.
DO $do$
DECLARE t text; pol record;
BEGIN
  FOREACH t IN ARRAY ARRAY['machine_corridas','machine_empresas','machine_condutores','machine_sync_log'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    FOR pol IN
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = t
        AND (roles && ARRAY['anon','authenticated','public']::name[])
    LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, t);
    END LOOP;
  END LOOP;
END $do$;

-- ------------------------------------------------------------
-- CONFERIR (tudo deve voltar vazio / false):
--   SELECT tablename, policyname, roles FROM pg_policies WHERE tablename LIKE 'machine_%';
--   SELECT has_table_privilege('anon','public.mv_empresa_canonica','SELECT');          -- false
--   SELECT p.oid::regprocedure, has_function_privilege('anon', p.oid, 'EXECUTE')
--     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
--    WHERE n.nspname='public' AND p.proname IN
--      ('prospeccao_sinal_machine','empresas_atividade_periodo','motoboys_atividade_periodo'); -- false
-- ------------------------------------------------------------
