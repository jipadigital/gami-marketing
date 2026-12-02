-- ============================================================
-- FINANCEIRO v14 (02/12/2026): FECHAMENTO DO MÊS (checklist + trava do mês fechado)
--
-- Inspirado no FloQast/BlackLine: cada mês tem um checklist (as checagens automáticas são
-- calculadas no servidor; as tarefas manuais ficam aqui) e, quando a gestora FECHA o mês,
-- ninguém mais lança, edita, cancela ou dá baixa com data naquele mês.
--  * mês fechado guarda um retrato (resumo) do que foi conferido;
--  * reabrir exige gestor + motivo e vira ALERTA alto (mexer em mês fechado é sensível);
--  * a cópia automática do Kamino (contas não assumidas) não é afetada: ela não entra nos números.
-- Rode INTEIRO no SQL Editor do projeto gami-financeiro (vyjjdirlgvysbalrmmih). Idempotente.
-- ============================================================
SET search_path = public, extensions;

CREATE TABLE IF NOT EXISTS fin_fech_meses (
  mes               date PRIMARY KEY CHECK (extract(day FROM mes) = 1),
  status            text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','fechado')),
  fechado_por       text,
  fechado_em        timestamptz,
  resumo            jsonb,
  reaberto_por      text,
  reaberto_em       timestamptz,
  motivo_reabertura text,
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fin_fech_tarefas (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mes          date NOT NULL CHECK (extract(day FROM mes) = 1),
  codigo       text NOT NULL CHECK (codigo ~ '^[a-z0-9_]{2,40}$'),
  status       text NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente','feito','nao_se_aplica')),
  responsavel  text,
  obs          text,
  feito_por    text,
  feito_em     timestamptz,
  atualizado_por text,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mes, codigo)
);

DO $do$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fin_fech_meses','fin_fech_tarefas'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_nodel ON %1$s', t);
    EXECUTE format('CREATE TRIGGER %1$s_nodel BEFORE DELETE ON %1$s FOR EACH ROW EXECUTE FUNCTION fin_trg_bloqueia_delete()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_notrunc ON %1$s', t);
    EXECUTE format('CREATE TRIGGER %1$s_notrunc BEFORE TRUNCATE ON %1$s FOR EACH STATEMENT EXECUTE FUNCTION fin_trg_bloqueia_delete()', t);
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %s FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %s TO service_role', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %1$s_audit ON %1$s', t);
    EXECUTE format('CREATE TRIGGER %1$s_audit AFTER INSERT OR UPDATE ON %1$s FOR EACH ROW EXECUTE FUNCTION fin_trg_audit()', t);
  END LOOP;
END $do$;

-- mês da data está fechado?
CREATE OR REPLACE FUNCTION fin__mes_fechado(d date) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT d IS NOT NULL AND EXISTS (SELECT 1 FROM fin_fech_meses WHERE mes = date_trunc('month', d)::date AND status = 'fechado')
$$;

-- TRAVA: lançamento da plataforma com competência ou pagamento em mês fechado não muda
CREATE OR REPLACE FUNCTION fin_trg_lanc_mes_fechado() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- cópia do Kamino ainda não assumida não entra nos números: não trava
  IF NEW.origem <> 'manual' AND NEW.assumido_em IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF fin__mes_fechado(NEW.competencia) OR fin__mes_fechado(NEW.data_pagamento) THEN
      RAISE EXCEPTION 'FINANCEIRO: o mês de % está fechado. Use uma data de um mês aberto ou peça à gestora para reabrir.', to_char(coalesce(CASE WHEN fin__mes_fechado(NEW.competencia) THEN NEW.competencia END, NEW.data_pagamento), 'MM/YYYY');
    END IF;
    RETURN NEW;
  END IF;
  -- pago dentro de um mês fechado: congelado
  IF fin__mes_fechado(OLD.data_pagamento) THEN
    RAISE EXCEPTION 'FINANCEIRO: este lançamento foi pago em % (mês fechado). Peça à gestora para reabrir.', to_char(OLD.data_pagamento, 'MM/YYYY');
  END IF;
  -- competência num mês fechado: pode PAGAR num mês aberto, mas não muda o que entrou no resultado daquele mês
  IF fin__mes_fechado(OLD.competencia) AND (
       NEW.valor IS DISTINCT FROM OLD.valor OR NEW.competencia IS DISTINCT FROM OLD.competencia OR NEW.classificacao_id IS DISTINCT FROM OLD.classificacao_id
       OR NEW.unidade_id IS DISTINCT FROM OLD.unidade_id OR NEW.centro_custo_id IS DISTINCT FROM OLD.centro_custo_id OR NEW.rateio IS DISTINCT FROM OLD.rateio
       OR NEW.retencao IS DISTINCT FROM OLD.retencao OR NEW.pessoa_id IS DISTINCT FROM OLD.pessoa_id OR NEW.status = 'cancelado') THEN
    RAISE EXCEPTION 'FINANCEIRO: a competência deste lançamento é % (mês fechado). Dá para dar baixa, mas valor, classificação, cidade e cancelamento só reabrindo o mês.', to_char(OLD.competencia, 'MM/YYYY');
  END IF;
  IF (NEW.competencia IS DISTINCT FROM OLD.competencia AND fin__mes_fechado(NEW.competencia))
     OR (NEW.data_pagamento IS DISTINCT FROM OLD.data_pagamento AND fin__mes_fechado(NEW.data_pagamento)) THEN
    RAISE EXCEPTION 'FINANCEIRO: não dá para levar o lançamento para um mês fechado (%). Use uma data de um mês aberto.', to_char(coalesce(CASE WHEN fin__mes_fechado(NEW.competencia) THEN NEW.competencia END, NEW.data_pagamento), 'MM/YYYY');
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fin_trg_baixa_mes_fechado() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND fin__mes_fechado(NEW.data)) OR (TG_OP = 'UPDATE' AND fin__mes_fechado(OLD.data)) THEN
    RAISE EXCEPTION 'FINANCEIRO: o mês de % está fechado. Peça à gestora para reabrir antes de dar ou estornar baixa.', to_char(coalesce(CASE WHEN TG_OP = 'UPDATE' THEN OLD.data END, NEW.data), 'MM/YYYY');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS fin_lanc_mes_fechado ON fin_lancamentos;
CREATE TRIGGER fin_lanc_mes_fechado BEFORE INSERT OR UPDATE ON fin_lancamentos FOR EACH ROW EXECUTE FUNCTION fin_trg_lanc_mes_fechado();
DROP TRIGGER IF EXISTS fin_baixa_mes_fechado ON fin_baixas;
CREATE TRIGGER fin_baixa_mes_fechado BEFORE INSERT OR UPDATE ON fin_baixas FOR EACH ROW EXECUTE FUNCTION fin_trg_baixa_mes_fechado();

-- mês: status só muda pelos caminhos certos
CREATE OR REPLACE FUNCTION fin_trg_fech_mes_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'fechado' AND NEW.status = 'aberto' AND length(btrim(coalesce(NEW.motivo_reabertura, ''))) < 10 THEN
    RAISE EXCEPTION 'FINANCEIRO: reabrir o mês exige motivo (mín. 10 caracteres)';
  END IF;
  NEW.atualizado_em := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_fech_mes_guard ON fin_fech_meses;
CREATE TRIGGER fin_fech_mes_guard BEFORE UPDATE ON fin_fech_meses FOR EACH ROW EXECUTE FUNCTION fin_trg_fech_mes_guard();

-- ------------------------------------------------------------ RPCs
CREATE OR REPLACE FUNCTION fin_fech_tarefa_salvar(p_ator text, p_mes date, p_codigo text, p_status text, p_responsavel text, p_obs text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fin_set_ator(p_ator);
  IF p_mes IS NULL OR extract(day FROM p_mes) <> 1 THEN RAISE EXCEPTION 'Mês inválido'; END IF;
  IF EXISTS (SELECT 1 FROM fin_fech_meses WHERE mes = p_mes AND status = 'fechado') THEN RAISE EXCEPTION 'Este mês já está fechado'; END IF;
  IF p_status NOT IN ('pendente','feito','nao_se_aplica') THEN RAISE EXCEPTION 'Situação inválida'; END IF;
  IF p_status = 'nao_se_aplica' AND length(btrim(coalesce(p_obs, ''))) < 10 THEN RAISE EXCEPTION 'Diga por que não se aplica (mín. 10 letras)'; END IF;
  INSERT INTO fin_fech_tarefas (mes, codigo, status, responsavel, obs, feito_por, feito_em, atualizado_por)
  VALUES (p_mes, p_codigo, p_status, nullif(btrim(coalesce(p_responsavel, '')), ''), nullif(left(btrim(coalesce(p_obs, '')), 1000), ''),
          CASE WHEN p_status <> 'pendente' THEN p_ator END, CASE WHEN p_status <> 'pendente' THEN now() END, p_ator)
  ON CONFLICT (mes, codigo) DO UPDATE SET status = EXCLUDED.status, responsavel = EXCLUDED.responsavel, obs = EXCLUDED.obs,
    feito_por = EXCLUDED.feito_por, feito_em = EXCLUDED.feito_em, atualizado_por = p_ator, atualizado_em = now();
  RETURN jsonb_build_object('ok', true);
END $$;

-- fecha o mês (o servidor só chama depois de conferir o checklist inteiro)
CREATE OR REPLACE FUNCTION fin_fech_fechar(p_ator text, p_mes date, p_resumo jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fin_set_ator(p_ator);
  IF p_mes IS NULL OR extract(day FROM p_mes) <> 1 THEN RAISE EXCEPTION 'Mês inválido'; END IF;
  IF (p_mes + interval '1 month')::date > fin_hoje() THEN RAISE EXCEPTION 'Só dá para fechar depois que o mês terminar'; END IF;
  IF EXISTS (SELECT 1 FROM fin_fech_meses WHERE mes = p_mes AND status = 'fechado') THEN RAISE EXCEPTION 'Este mês já está fechado'; END IF;
  IF EXISTS (SELECT 1 FROM fin_fech_meses WHERE mes > p_mes AND status = 'fechado') THEN RAISE EXCEPTION 'Há um mês posterior fechado; reabra-o antes'; END IF;
  INSERT INTO fin_fech_meses (mes, status, fechado_por, fechado_em, resumo)
  VALUES (p_mes, 'fechado', p_ator, now(), p_resumo)
  ON CONFLICT (mes) DO UPDATE SET status = 'fechado', fechado_por = p_ator, fechado_em = now(), resumo = p_resumo;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION fin_fech_reabrir(p_ator text, p_mes date, p_motivo text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fin_set_ator(p_ator);
  IF length(btrim(coalesce(p_motivo, ''))) < 10 THEN RAISE EXCEPTION 'Diga o motivo (mínimo 10 letras)'; END IF;
  UPDATE fin_fech_meses SET status = 'aberto', reaberto_por = p_ator, reaberto_em = now(), motivo_reabertura = left(btrim(p_motivo), 500)
   WHERE mes = p_mes AND status = 'fechado';
  IF NOT FOUND THEN RAISE EXCEPTION 'Este mês não está fechado'; END IF;
  PERFORM fin_novo_alerta('MES_REABERTO:' || p_mes || ':' || extract(epoch FROM clock_timestamp())::bigint, 'MES_REABERTO', 'alto',
    'Mês ' || to_char(p_mes, 'MM/YYYY') || ' reaberto',
    jsonb_build_object('reaberto_por', p_ator, 'motivo', p_motivo,
      'explicacao', 'Um mês fechado foi reaberto. Confira o que mudar nele antes de fechar de novo.'),
    NULL, NULL, NULL, NULL);
  RETURN jsonb_build_object('ok', true);
END $$;

DO $do$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname LIKE 'fin\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $do$;
