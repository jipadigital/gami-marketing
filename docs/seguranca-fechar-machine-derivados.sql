-- ============================================================
-- SEGURANÇA: fechar o que ainda vaza dado da Machine pela chave pública
-- (30/11/2026)
-- ------------------------------------------------------------
-- SONDA (chave pública sb_publishable_..., SEM sessão), 30/11/2026:
--   machine_corridas / empresas / condutores / sync_log → 200 [] (RLS ok desde R2, 28/10)
--   RPCs do R2 (mapa, raio-X, pararam, churn, fantasmas, ranking...) → 401 (ok)
--
-- ABERTO (achado por sonda + varredura em pg_class/pg_proc):
--   1) mv_motoboys_atividade → 1.382 linhas com NOME + TELEFONE de motoboy (PII, LGPD)
--   2) mv_empresas_atividade → 2.656 clientes com valor_total
--   3) machine_resumo_diario (VIEW sem security_invoker, ignora RLS) → receita diária por cidade
--   4) mv_empresa_canonica → 4.647 nomes de empresa cliente + lat/lng da coleta
--      (nasceu depois do R2 com GRANT SELECT TO anon)
--   5) prospeccao_sinal_machine(text) → SECURITY DEFINER executável pelo anon
--      (a v2 de 30/10 refez o GRANT depois que o R2 tinha revogado)
--   6) funções INVOKER que leem machine_corridas executáveis pelo anon: rel_* (11),
--      top_*_rede (4), *_atividade_periodo (2), machine_estatisticas_cidade,
--      estatisticas_cidade_paradas, empresas_periodo_30x30. Hoje voltam vazio pro
--      anon (RLS); revoga por defesa em profundidade.
--   7) refresh_* e prospeccao_atualizar_status (DEFINER, ESCREVE) executáveis pelo
--      anon: qualquer um disparava REFRESH pesado ou a automação de status.
--      Quem chama de verdade: pg_cron (dono) e supabase-write (service key).
--
-- POR QUE NÃO QUEBRA O PAINEL (v33.62):
--   * Tudo que o painel lê daqui está em _SUPA_SENSIVEL / _SUPA_SENSIVEL_RPC
--     (index.html) e em TABELAS_LEITURA / RPCS_LEITURA (supabase-read.js):
--     o interceptor manda pro proxy, que lê com service key depois de validar sessão.
--   * mv_empresa_canonica só é lida por RPCs/refresh no próprio banco.
--   * gami-crm e as funções Netlify leem com service key.
--   * service_role ignora RLS e mantém os grants abaixo.
--
-- REVERSÍVEL: GRANT SELECT ON <view> TO anon; GRANT EXECUTE ON FUNCTION <f> TO anon;
-- ============================================================

-- 1-4) Views/MVs derivadas das corridas: só o servidor lê
DO $do$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mv_empresa_canonica','mv_empresas_atividade','mv_motoboys_atividade','machine_resumo_diario'] LOOP
    IF to_regclass('public.'||t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
      EXECUTE format('GRANT SELECT ON public.%I TO service_role', t);
    END IF;
  END LOOP;
END $do$;

-- 5-7) Funções: tira EXECUTE do público (pega overloads)
DO $do$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'prospeccao_sinal_machine','empresas_atividade_periodo','motoboys_atividade_periodo',
        'rel_corridas_dia_semana','rel_crescimento_mom','rel_dias_anomalos','rel_pareto_empresas',
        'rel_pareto_motoboys','rel_pico_horario','rel_receita_periodo','rel_rede_visao_geral',
        'rel_saude_cidade','rel_taxa_cancelamento','rel_ticket_evolucao',
        'top_empresas_rede_crescimento','top_empresas_rede_volume',
        'top_motoboys_rede_crescimento','top_motoboys_rede_volume',
        'machine_estatisticas_cidade','estatisticas_cidade_paradas','empresas_periodo_30x30',
        'refresh_empresa_canonica','refresh_raiox','refresh_ltv','refresh_faturamento_diario',
        'refresh_faturamento_mensal','refresh_machine_views','refresh_prospeccao_mapa',
        'prospeccao_atualizar_status')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $do$;

-- 8) Reafirma a trava das tabelas machine_* (idempotente, igual R2):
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
-- CONFERIR (deve voltar 0 linhas):
--   SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--    WHERE n.nspname='public' AND c.relkind IN ('v','m') AND has_table_privilege('anon',c.oid,'SELECT')
--      AND pg_get_viewdef(c.oid) ILIKE '%machine_%';
--   SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
--    WHERE n.nspname='public' AND has_function_privilege('anon',p.oid,'EXECUTE')
--      AND p.prosrc ILIKE '%machine_%';
-- ------------------------------------------------------------
