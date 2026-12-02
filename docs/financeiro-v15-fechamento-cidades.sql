-- ============================================================
-- FINANCEIRO v15 (02/12/2026): FECHAMENTO POR CIDADE
--
-- Cada cidade (fin_unidades) fecha o mês SEPARADA, com o próprio checklist. A visão "Todas"
-- mostra as cidades lado a lado e, quando TODAS as cidades ativas estão fechadas, a gestora
-- fecha o mês da EMPRESA (fin_fech_meses, a trava da v14, que pega até lançamento sem cidade).
--  * lançamento trava quando a cidade dele fechou; despesa RATEADA trava só quando TODAS as
--    cidades do rateio fecharam (até lá, mexer nela vira ALERTA médio);
--  * baixa trava pela cidade da conta bancária (conta sem cidade: pelas cidades do lançamento);
--  * reabrir cidade exige gestor + motivo e vira ALERTA alto; com o mês da empresa fechado,
--    reabre a empresa antes;
--  * liga as contas do Cora às cidades pelo nome (só onde ainda está vazio).
-- Rode INTEIRO no SQL Editor do projeto gami-financeiro (vyjjdirlgvysbalrmmih). Idempotente.
-- ============================================================
SET search_path = public, extensions;

CREATE TABLE IF NOT EXISTS fin_fech_cidades (
  mes               date NOT NULL CHECK (extract(day FROM mes) = 1),
  unidade_id        bigint NOT NULL REFERENCES fin_unidades(id),
  status            text NOT NULL DEFAULT 'aberto' CHECK (status IN ('aberto','fechado')),
  fechado_por       text,
  fechado_em        timestamptz,
  resumo            jsonb,
  reaberto_por      text,
  reaberto_em       timestamptz,
  motivo_reabertura text,
  atualizado_em     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (mes, unidade_id)
);

DO $do$
BEGIN
  EXECUTE 'DROP TRIGGER IF EXISTS fin_fech_cidades_nodel ON fin_fech_cidades';
  EXECUTE 'CREATE TRIGGER fin_fech_cidades_nodel BEFORE DELETE ON fin_fech_cidades FOR EACH ROW EXECUTE FUNCTION fin_trg_bloqueia_delete()';
  EXECUTE 'DROP TRIGGER IF EXISTS fin_fech_cidades_notrunc ON fin_fech_cidades';
  EXECUTE 'CREATE TRIGGER fin_fech_cidades_notrunc BEFORE TRUNCATE ON fin_fech_cidades FOR EACH STATEMENT EXECUTE FUNCTION fin_trg_bloqueia_delete()';
  EXECUTE 'ALTER TABLE fin_fech_cidades ENABLE ROW LEVEL SECURITY';
  EXECUTE 'REVOKE ALL ON fin_fech_cidades FROM PUBLIC, anon, authenticated';
  EXECUTE 'GRANT SELECT, INSERT, UPDATE ON fin_fech_cidades TO service_role';
  EXECUTE 'DROP TRIGGER IF EXISTS fin_fech_cidades_audit ON fin_fech_cidades';
  EXECUTE 'CREATE TRIGGER fin_fech_cidades_audit AFTER INSERT OR UPDATE ON fin_fech_cidades FOR EACH ROW EXECUTE FUNCTION fin_trg_audit()';
END $do$;

-- checklist por cidade: unidade_id 0 = empresa toda (as tarefas da v14 continuam valendo como "empresa")
ALTER TABLE fin_fech_tarefas ADD COLUMN IF NOT EXISTS unidade_id bigint NOT NULL DEFAULT 0;
ALTER TABLE fin_fech_tarefas DROP CONSTRAINT IF EXISTS fin_fech_tarefas_mes_codigo_key;
CREATE UNIQUE INDEX IF NOT EXISTS fin_fech_tarefas_mes_un_cod ON fin_fech_tarefas (mes, unidade_id, codigo);

CREATE OR REPLACE FUNCTION fin_trg_fech_cidade_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'fechado' AND NEW.status = 'aberto' AND length(btrim(coalesce(NEW.motivo_reabertura, ''))) < 10 THEN
    RAISE EXCEPTION 'FINANCEIRO: reabrir a cidade exige motivo (mín. 10 caracteres)';
  END IF;
  NEW.atualizado_em := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_fech_cidade_guard ON fin_fech_cidades;
CREATE TRIGGER fin_fech_cidade_guard BEFORE UPDATE ON fin_fech_cidades FOR EACH ROW EXECUTE FUNCTION fin_trg_fech_cidade_guard();

-- ------------------------------------------------------------ regras de trava
CREATE OR REPLACE FUNCTION fin__cidade_fechada(d date, u bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT d IS NOT NULL AND u IS NOT NULL AND EXISTS (
    SELECT 1 FROM fin_fech_cidades WHERE mes = date_trunc('month', d)::date AND unidade_id = u AND status = 'fechado')
$$;

-- cidades de um lançamento: as do rateio, ou a dele
CREATE OR REPLACE FUNCTION fin__lanc_unidades(p_un bigint, p_rateio jsonb) RETURNS bigint[] LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(p_rateio) = 'array' AND jsonb_array_length(p_rateio) > 0
    THEN coalesce((SELECT array_agg(DISTINCT (x->>'unidade_id')::bigint) FROM jsonb_array_elements(p_rateio) x
                    WHERE x->>'unidade_id' ~ '^[0-9]+$'), ARRAY[]::bigint[])
    ELSE CASE WHEN p_un IS NULL THEN ARRAY[]::bigint[] ELSE ARRAY[p_un] END END
$$;

-- travado: mês da empresa fechado, OU todas as cidades do lançamento fechadas (sem cidade: só com a empresa)
CREATE OR REPLACE FUNCTION fin__lanc_fechado(d date, p_un bigint, p_rateio jsonb) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
DECLARE us bigint[]; u bigint;
BEGIN
  IF d IS NULL THEN RETURN false; END IF;
  IF fin__mes_fechado(d) THEN RETURN true; END IF;
  us := fin__lanc_unidades(p_un, p_rateio);
  IF cardinality(us) = 0 THEN RETURN false; END IF;
  FOREACH u IN ARRAY us LOOP
    IF NOT fin__cidade_fechada(d, u) THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $$;

-- alguma (não todas) cidade do lançamento fechada: só para avisar
CREATE OR REPLACE FUNCTION fin__lanc_algum_fechado(d date, p_un bigint, p_rateio jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT d IS NOT NULL AND EXISTS (SELECT 1 FROM unnest(fin__lanc_unidades(p_un, p_rateio)) u WHERE fin__cidade_fechada(d, u))
$$;

CREATE OR REPLACE FUNCTION fin_trg_lanc_mes_fechado() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE muda boolean; leva boolean;
BEGIN
  -- cópia do Kamino ainda não assumida não entra nos números: não trava
  IF NEW.origem <> 'manual' AND NEW.assumido_em IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF fin__lanc_fechado(NEW.competencia, NEW.unidade_id, NEW.rateio) OR fin__lanc_fechado(NEW.data_pagamento, NEW.unidade_id, NEW.rateio) THEN
      RAISE EXCEPTION 'FINANCEIRO: o mês de % já foi fechado para esta cidade. Use uma data de um mês aberto ou peça à gestora para reabrir.',
        to_char(coalesce(CASE WHEN fin__lanc_fechado(NEW.competencia, NEW.unidade_id, NEW.rateio) THEN NEW.competencia END, NEW.data_pagamento), 'MM/YYYY');
    END IF;
    RETURN NEW;
  END IF;
  -- pago dentro de um mês fechado: congelado
  IF fin__lanc_fechado(OLD.data_pagamento, OLD.unidade_id, OLD.rateio) THEN
    RAISE EXCEPTION 'FINANCEIRO: este lançamento foi pago em % e esse mês já foi fechado para a cidade dele. Peça à gestora para reabrir.', to_char(OLD.data_pagamento, 'MM/YYYY');
  END IF;
  muda := NEW.valor IS DISTINCT FROM OLD.valor OR NEW.competencia IS DISTINCT FROM OLD.competencia OR NEW.classificacao_id IS DISTINCT FROM OLD.classificacao_id
       OR NEW.unidade_id IS DISTINCT FROM OLD.unidade_id OR NEW.centro_custo_id IS DISTINCT FROM OLD.centro_custo_id OR NEW.rateio IS DISTINCT FROM OLD.rateio
       OR NEW.retencao IS DISTINCT FROM OLD.retencao OR NEW.pessoa_id IS DISTINCT FROM OLD.pessoa_id OR (NEW.status = 'cancelado' AND OLD.status IS DISTINCT FROM 'cancelado');
  -- competência num mês fechado: pode PAGAR num mês aberto, mas não muda o que entrou no resultado
  IF muda AND fin__lanc_fechado(OLD.competencia, OLD.unidade_id, OLD.rateio) THEN
    RAISE EXCEPTION 'FINANCEIRO: a competência deste lançamento é % e esse mês já foi fechado para a cidade dele. Dá para dar baixa, mas valor, classificação, cidade e cancelamento só reabrindo.', to_char(OLD.competencia, 'MM/YYYY');
  END IF;
  -- levar para um mês/cidade fechado
  leva := NEW.competencia IS DISTINCT FROM OLD.competencia OR NEW.unidade_id IS DISTINCT FROM OLD.unidade_id OR NEW.rateio IS DISTINCT FROM OLD.rateio;
  IF (leva AND fin__lanc_fechado(NEW.competencia, NEW.unidade_id, NEW.rateio))
     OR ((leva OR NEW.data_pagamento IS DISTINCT FROM OLD.data_pagamento) AND fin__lanc_fechado(NEW.data_pagamento, NEW.unidade_id, NEW.rateio)) THEN
    RAISE EXCEPTION 'FINANCEIRO: não dá para levar o lançamento para um mês já fechado nessa cidade. Use uma data de um mês aberto.';
  END IF;
  -- despesa rateada com parte das cidades já fechada: deixa mudar, mas avisa (os números da cidade fechada mudam)
  IF muda AND fin__lanc_algum_fechado(OLD.competencia, OLD.unidade_id, OLD.rateio) THEN
    PERFORM fin_novo_alerta('FECH_RATEIO:' || NEW.id || ':' || extract(epoch FROM clock_timestamp())::bigint, 'FECH_RATEIO_ALTERADO', 'medio',
      'Despesa rateada mudou depois de uma cidade fechar o mês',
      jsonb_build_object('lancamento_id', NEW.id, 'competencia', OLD.competencia, 'valor_antes', OLD.valor, 'valor_depois', NEW.valor,
        'explicacao', 'Esta despesa é dividida entre cidades e pelo menos uma delas já fechou ' || to_char(OLD.competencia, 'MM/YYYY') || '. Confira se o resultado da cidade fechada continua certo.'),
      NULL, NULL, NEW.id, NEW.valor);
  END IF;
  RETURN NEW;
END $$;

-- baixa: trava pela cidade da conta bancária (conta sem cidade: pelas cidades do lançamento)
CREATE OR REPLACE FUNCTION fin__baixa_fechada(d date, p_conta uuid, p_lanc bigint) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
DECLARE cu bigint; l record;
BEGIN
  IF d IS NULL THEN RETURN false; END IF;
  IF fin__mes_fechado(d) THEN RETURN true; END IF;
  SELECT unidade_id INTO cu FROM fin_contas WHERE id = p_conta;
  IF cu IS NOT NULL THEN RETURN fin__cidade_fechada(d, cu); END IF;
  SELECT unidade_id, rateio INTO l FROM fin_lancamentos WHERE id = p_lanc;
  RETURN fin__lanc_fechado(d, l.unidade_id, l.rateio);
END $$;

CREATE OR REPLACE FUNCTION fin_trg_baixa_mes_fechado() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND fin__baixa_fechada(NEW.data, NEW.conta_id, NEW.lancamento_id))
     OR (TG_OP = 'UPDATE' AND fin__baixa_fechada(OLD.data, OLD.conta_id, OLD.lancamento_id)) THEN
    RAISE EXCEPTION 'FINANCEIRO: o mês de % já foi fechado para esta cidade. Peça à gestora para reabrir antes de dar ou estornar baixa.',
      to_char(coalesce(CASE WHEN TG_OP = 'UPDATE' THEN OLD.data END, NEW.data), 'MM/YYYY');
  END IF;
  RETURN NEW;
END $$;
-- (os triggers fin_lanc_mes_fechado e fin_baixa_mes_fechado da v14 já apontam para estas funções)

-- ------------------------------------------------------------ RPCs
-- tarefa manual por cidade (0 = empresa)
CREATE OR REPLACE FUNCTION fin_fech_tarefa_salvar(p_ator text, p_mes date, p_unidade bigint, p_codigo text, p_status text, p_responsavel text, p_obs text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u bigint := coalesce(p_unidade, 0);
BEGIN
  PERFORM fin_set_ator(p_ator);
  IF p_mes IS NULL OR extract(day FROM p_mes) <> 1 THEN RAISE EXCEPTION 'Mês inválido'; END IF;
  IF EXISTS (SELECT 1 FROM fin_fech_meses WHERE mes = p_mes AND status = 'fechado') THEN RAISE EXCEPTION 'O mês da empresa já está fechado'; END IF;
  IF u <> 0 AND NOT EXISTS (SELECT 1 FROM fin_unidades WHERE id = u) THEN RAISE EXCEPTION 'Cidade inválida'; END IF;
  IF u <> 0 AND fin__cidade_fechada(p_mes, u) THEN RAISE EXCEPTION 'Esta cidade já fechou o mês'; END IF;
  IF p_status NOT IN ('pendente','feito','nao_se_aplica') THEN RAISE EXCEPTION 'Situação inválida'; END IF;
  IF p_status = 'nao_se_aplica' AND length(btrim(coalesce(p_obs, ''))) < 10 THEN RAISE EXCEPTION 'Diga por que não se aplica (mín. 10 letras)'; END IF;
  INSERT INTO fin_fech_tarefas (mes, unidade_id, codigo, status, responsavel, obs, feito_por, feito_em, atualizado_por)
  VALUES (p_mes, u, p_codigo, p_status, nullif(btrim(coalesce(p_responsavel, '')), ''), nullif(left(btrim(coalesce(p_obs, '')), 1000), ''),
          CASE WHEN p_status <> 'pendente' THEN p_ator END, CASE WHEN p_status <> 'pendente' THEN now() END, p_ator)
  ON CONFLICT (mes, unidade_id, codigo) DO UPDATE SET status = EXCLUDED.status, responsavel = EXCLUDED.responsavel, obs = EXCLUDED.obs,
    feito_por = EXCLUDED.feito_por, feito_em = EXCLUDED.feito_em, atualizado_por = p_ator, atualizado_em = now();
  RETURN jsonb_build_object('ok', true);
END $$;
-- a assinatura antiga (sem cidade) segue funcionando como "empresa"
CREATE OR REPLACE FUNCTION fin_fech_tarefa_salvar(p_ator text, p_mes date, p_codigo text, p_status text, p_responsavel text, p_obs text) RETURNS jsonb
LANGUAGE sql AS $$ SELECT fin_fech_tarefa_salvar(p_ator, p_mes, 0::bigint, p_codigo, p_status, p_responsavel, p_obs) $$;

-- fecha UMA cidade (o servidor só chama depois de conferir o checklist dela)
CREATE OR REPLACE FUNCTION fin_fech_cidade_fechar(p_ator text, p_mes date, p_unidade bigint, p_resumo jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM fin_set_ator(p_ator);
  IF p_mes IS NULL OR extract(day FROM p_mes) <> 1 THEN RAISE EXCEPTION 'Mês inválido'; END IF;
  IF (p_mes + interval '1 month')::date > fin_hoje() THEN RAISE EXCEPTION 'Só dá para fechar depois que o mês terminar'; END IF;
  IF NOT EXISTS (SELECT 1 FROM fin_unidades WHERE id = p_unidade AND ativo) THEN RAISE EXCEPTION 'Cidade inválida ou inativa'; END IF;
  IF fin__cidade_fechada(p_mes, p_unidade) THEN RAISE EXCEPTION 'Esta cidade já fechou o mês'; END IF;
  IF EXISTS (SELECT 1 FROM fin_fech_cidades WHERE unidade_id = p_unidade AND mes > p_mes AND status = 'fechado') THEN
    RAISE EXCEPTION 'Esta cidade tem um mês posterior fechado; reabra-o antes'; END IF;
  INSERT INTO fin_fech_cidades (mes, unidade_id, status, fechado_por, fechado_em, resumo)
  VALUES (p_mes, p_unidade, 'fechado', p_ator, now(), p_resumo)
  ON CONFLICT (mes, unidade_id) DO UPDATE SET status = 'fechado', fechado_por = p_ator, fechado_em = now(), resumo = p_resumo;
  RETURN jsonb_build_object('ok', true);
END $$;

CREATE OR REPLACE FUNCTION fin_fech_cidade_reabrir(p_ator text, p_mes date, p_unidade bigint, p_motivo text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE nm text;
BEGIN
  PERFORM fin_set_ator(p_ator);
  IF length(btrim(coalesce(p_motivo, ''))) < 10 THEN RAISE EXCEPTION 'Diga o motivo (mínimo 10 letras)'; END IF;
  IF EXISTS (SELECT 1 FROM fin_fech_meses WHERE mes = p_mes AND status = 'fechado') THEN
    RAISE EXCEPTION 'O mês da empresa está fechado: reabra a empresa (em Todas) antes de reabrir uma cidade'; END IF;
  UPDATE fin_fech_cidades SET status = 'aberto', reaberto_por = p_ator, reaberto_em = now(), motivo_reabertura = left(btrim(p_motivo), 500)
   WHERE mes = p_mes AND unidade_id = p_unidade AND status = 'fechado';
  IF NOT FOUND THEN RAISE EXCEPTION 'Esta cidade não está fechada neste mês'; END IF;
  SELECT nome INTO nm FROM fin_unidades WHERE id = p_unidade;
  PERFORM fin_novo_alerta('MES_REABERTO:' || p_mes || ':' || p_unidade || ':' || extract(epoch FROM clock_timestamp())::bigint, 'MES_REABERTO', 'alto',
    to_char(p_mes, 'MM/YYYY') || ' reaberto em ' || coalesce(nm, 'cidade ' || p_unidade),
    jsonb_build_object('reaberto_por', p_ator, 'motivo', p_motivo, 'unidade_id', p_unidade,
      'explicacao', 'Uma cidade reabriu um mês fechado. Confira o que mudar nele antes de fechar de novo.'),
    NULL, NULL, NULL, NULL);
  RETURN jsonb_build_object('ok', true);
END $$;

-- mês da EMPRESA: só fecha com todas as cidades ativas fechadas
CREATE OR REPLACE FUNCTION fin_fech_fechar(p_ator text, p_mes date, p_resumo jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE falta text;
BEGIN
  PERFORM fin_set_ator(p_ator);
  IF p_mes IS NULL OR extract(day FROM p_mes) <> 1 THEN RAISE EXCEPTION 'Mês inválido'; END IF;
  IF (p_mes + interval '1 month')::date > fin_hoje() THEN RAISE EXCEPTION 'Só dá para fechar depois que o mês terminar'; END IF;
  IF EXISTS (SELECT 1 FROM fin_fech_meses WHERE mes = p_mes AND status = 'fechado') THEN RAISE EXCEPTION 'Este mês já está fechado'; END IF;
  IF EXISTS (SELECT 1 FROM fin_fech_meses WHERE mes > p_mes AND status = 'fechado') THEN RAISE EXCEPTION 'Há um mês posterior fechado; reabra-o antes'; END IF;
  SELECT string_agg(u.nome, ', ' ORDER BY u.nome) INTO falta FROM fin_unidades u
   WHERE u.ativo AND NOT fin__cidade_fechada(p_mes, u.id);
  IF falta IS NOT NULL THEN RAISE EXCEPTION 'Ainda falta fechar: %', falta; END IF;
  INSERT INTO fin_fech_meses (mes, status, fechado_por, fechado_em, resumo)
  VALUES (p_mes, 'fechado', p_ator, now(), p_resumo)
  ON CONFLICT (mes) DO UPDATE SET status = 'fechado', fechado_por = p_ator, fechado_em = now(), resumo = p_resumo;
  RETURN jsonb_build_object('ok', true);
END $$;

-- ------------------------------------------------------------ contas do Cora → cidades (só onde está vazio)
UPDATE fin_contas c SET unidade_id = u.id
  FROM (VALUES ('Cora - João Pessoa', 'Gami Delivery Joao Pessoa'), ('Cora Aracaju', 'Gami Delivery Aracaju'), ('Cora Fortaleza', 'Gami Delivery Fortaleza'),
               ('Cora Maceió', 'Gami Maceió'), ('Cora Natal', 'Gami Delivery Natal'), ('Cora Recife', 'Gami Delivery Recife'),
               ('Cora São Luis', 'Gami Delivery São Luis'), ('Cora Teresina', 'Gami Teresina'), ('Gami Teresina', 'Gami Teresina'),
               ('Cora Vitória', 'Gamy Delivery Vitória'), ('Gami Delivery Gestão', 'Gami Gestão')) m(conta, unidade)
  JOIN fin_unidades u ON u.nome = m.unidade
 WHERE c.nome = m.conta AND c.unidade_id IS NULL;

DO $do$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname LIKE 'fin\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $do$;
