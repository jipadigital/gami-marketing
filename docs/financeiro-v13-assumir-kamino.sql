-- ============================================================
-- FINANCEIRO v13 (02/12/2026): ASSUMIR CONTAS DO KAMINO (etapa 2 da troca)
--
-- As meninas vão sair do Kamino até 31/01/2027. As contas copiadas de lá (origem 'kamino_api')
-- eram só leitura. Agora uma conta pendente pode ser ASSUMIDA pela plataforma:
--  * passa a se editar, dar baixa, conciliar com o extrato e cancelar como qualquer conta daqui
--    (mesmas travas das contas manuais: paga congela, cancelar exige motivo, nada se apaga);
--  * a cópia automática do Kamino (ponte) NÃO mexe mais nela, mesmo que mude no Kamino;
--  * assumir não se desfaz e fica auditado (quem e quando).
-- A coluna da_plataforma em fin_v_lanc (manual OU assumida) é o que os totais e as listas usam.
--
-- Rode INTEIRO no SQL Editor do projeto gami-financeiro (vyjjdirlgvysbalrmmih). Idempotente.
-- ============================================================
SET search_path = public, extensions;

ALTER TABLE fin_lancamentos ADD COLUMN IF NOT EXISTS assumido_em timestamptz;
ALTER TABLE fin_lancamentos ADD COLUMN IF NOT EXISTS assumido_por text;

-- view: mesmas colunas do v7 + assumido_em e da_plataforma NO FIM
CREATE OR REPLACE VIEW fin_v_lanc WITH (security_invoker = true) AS
SELECT l.id, l.origem, l.tipo, l.status,
  CASE WHEN l.status = 'pendente' AND l.vencimento < (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN 'atrasado' ELSE l.status END AS situacao_calc,
  l.pessoa_id, coalesce(p.nome, l.pessoa) AS pessoa_nome, p.documento AS pessoa_doc,
  l.descricao, l.observacao,
  l.classificacao_id, coalesce(c.nome, l.categoria) AS classificacao_nome, c.grupo AS classificacao_grupo, c.subgrupo AS classificacao_subgrupo, c.dre_linha,
  l.centro_custo_id, cc.nome AS centro_custo_nome,
  l.unidade_id, coalesce(u.nome, l.unidade) AS unidade_nome,
  l.conta_id, coalesce(ct.nome, l.conta_nome) AS conta_nome,
  l.forma, l.valor, l.juros, l.multa, l.desconto, l.retencao, l.retencao_tipo,
  (l.valor + l.juros + l.multa - l.desconto - l.retencao) AS valor_final,
  l.vencimento, l.competencia, l.data_pagamento,
  l.nf_numero, l.codigo_barras, l.pix_copia_cola,
  l.grupo_parcela, l.parcela_num, l.parcela_total, l.rateio,
  l.criado_por, l.criado_em, l.atualizado_em, l.cancelado_por, l.motivo_cancelamento,
  b.id AS baixa_id, b.conta_id AS baixa_conta_id, b.origem AS baixa_origem, b.por AS baixa_por,
  cn.extrato_id,
  (SELECT count(*) FROM fin_anexos a WHERE a.lancamento_id = l.id) AS anexos,
  l.recorrencia_id, l.recorrencia_seq, l.valor_a_confirmar,
  l.assumido_em, (l.origem = 'manual' OR l.assumido_em IS NOT NULL) AS da_plataforma
FROM fin_lancamentos l
LEFT JOIN fin_pessoas p ON p.id = l.pessoa_id
LEFT JOIN fin_classificacoes c ON c.id = l.classificacao_id
LEFT JOIN fin_centros_custo cc ON cc.id = l.centro_custo_id
LEFT JOIN fin_unidades u ON u.id = l.unidade_id
LEFT JOIN fin_contas ct ON ct.id = l.conta_id
LEFT JOIN fin_baixas b ON b.lancamento_id = l.id AND NOT b.estornada
LEFT JOIN fin_conciliacoes cn ON cn.lancamento_id = l.id AND cn.ativo;
REVOKE ALL ON fin_v_lanc FROM PUBLIC, anon, authenticated;
GRANT SELECT ON fin_v_lanc TO service_role;

-- guarda geral: conta assumida segue as regras das contas manuais
CREATE OR REPLACE FUNCTION fin_trg_lanc_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.origem <> OLD.origem OR NEW.chave <> OLD.chave OR NEW.tipo <> OLD.tipo OR NEW.criado_em <> OLD.criado_em THEN
    RAISE EXCEPTION 'FINANCEIRO: identidade do lançamento não pode mudar';
  END IF;
  IF OLD.assumido_em IS NOT NULL AND (NEW.assumido_em IS DISTINCT FROM OLD.assumido_em OR NEW.assumido_por IS DISTINCT FROM OLD.assumido_por) THEN
    RAISE EXCEPTION 'FINANCEIRO: conta assumida não volta a ser do Kamino';
  END IF;
  -- espelho do Kamino ainda não assumido: o Kamino é a fonte (fica auditado)
  IF OLD.origem <> 'manual' AND OLD.assumido_em IS NULL THEN NEW.atualizado_em := now(); RETURN NEW; END IF;
  IF OLD.status = 'cancelado' THEN
    RAISE EXCEPTION 'FINANCEIRO: lançamento cancelado não pode ser alterado';
  END IF;
  IF OLD.status = 'pago' AND NEW.status = 'pago' AND (
       NEW.valor IS DISTINCT FROM OLD.valor OR NEW.pessoa_id IS DISTINCT FROM OLD.pessoa_id
       OR NEW.juros IS DISTINCT FROM OLD.juros OR NEW.multa IS DISTINCT FROM OLD.multa OR NEW.desconto IS DISTINCT FROM OLD.desconto
       OR NEW.data_pagamento IS DISTINCT FROM OLD.data_pagamento OR NEW.pix_copia_cola IS DISTINCT FROM OLD.pix_copia_cola
       OR NEW.codigo_barras IS DISTINCT FROM OLD.codigo_barras) THEN
    RAISE EXCEPTION 'FINANCEIRO: lançamento já pago, estorne a baixa antes de alterar valor, pessoa ou data';
  END IF;
  IF NEW.status = 'cancelado' AND (NEW.cancelado_por IS NULL OR length(btrim(coalesce(NEW.motivo_cancelamento,''))) < 10) THEN
    RAISE EXCEPTION 'FINANCEIRO: cancelamento exige motivo (mín. 10 caracteres)';
  END IF;
  NEW.atualizado_em := now();
  RETURN NEW;
END $$;

-- trava do Kamino: assumida se mexe à mão; e a ponte do Kamino passa a IGNORAR a assumida
CREATE OR REPLACE FUNCTION fin_trg_lanc_kmn_trava() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_ator text := coalesce(current_setting('fin.ator', true), '');
BEGIN
  IF OLD.origem <> 'kamino_api' THEN RETURN NEW; END IF;
  IF OLD.assumido_em IS NOT NULL THEN
    IF v_ator = 'sistema:kamino' THEN RETURN NULL; END IF;   -- a cópia automática não sobrescreve conta assumida
    RETURN NEW;
  END IF;
  IF coalesce(current_setting('fin.kmn_assumir', true), '') = '1' THEN RETURN NEW; END IF;  -- o próprio "assumir"
  IF v_ator <> 'sistema:kamino' THEN
    RAISE EXCEPTION 'FINANCEIRO: este lançamento veio do Kamino. Assuma a conta (botão Assumir) para editar aqui.';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fin_trg_baixa_kmn_trava() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM fin_lancamentos WHERE id = NEW.lancamento_id AND origem = 'kamino_api' AND assumido_em IS NULL) THEN
    RAISE EXCEPTION 'FINANCEIRO: este lançamento veio do Kamino. Assuma a conta (botão Assumir) para dar baixa aqui.';
  END IF;
  RETURN NEW;
END $$;

-- ASSUMIR: só contas pendentes do Kamino; até 2000 por chamada
CREATE OR REPLACE FUNCTION fin_kmn_assumir(p_ator text, p_ids bigint[]) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  PERFORM fin_set_ator(p_ator);
  IF p_ids IS NULL OR array_length(p_ids, 1) IS NULL THEN RAISE EXCEPTION 'Nada selecionado'; END IF;
  IF array_length(p_ids, 1) > 2000 THEN RAISE EXCEPTION 'No máximo 2000 por vez'; END IF;
  PERFORM set_config('fin.kmn_assumir', '1', true);
  UPDATE fin_lancamentos SET assumido_em = now(), assumido_por = p_ator, atualizado_por = p_ator
   WHERE id = ANY(p_ids) AND origem = 'kamino_api' AND status = 'pendente' AND assumido_em IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('fin.kmn_assumir', '', true);
  RETURN jsonb_build_object('ok', true, 'assumidas', n, 'ignoradas', array_length(p_ids, 1) - n);
END $$;

-- conciliação com o extrato: conta assumida também recebe baixa (como as manuais)
CREATE OR REPLACE FUNCTION fin_conciliar_manual(p_ator text, p_extrato bigint, p_lanc bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE e fin_extrato; l fin_lancamentos;
BEGIN
  PERFORM fin_set_ator(p_ator);
  SELECT * INTO e FROM fin_extrato WHERE id = p_extrato;
  SELECT * INTO l FROM fin_lancamentos WHERE id = p_lanc FOR UPDATE;
  IF e.id IS NULL OR l.id IS NULL THEN RAISE EXCEPTION 'Linha ou lançamento não encontrado'; END IF;
  IF l.status = 'cancelado' THEN RAISE EXCEPTION 'Lançamento cancelado'; END IF;
  IF (e.valor < 0) <> (l.tipo = 'pagar') THEN RAISE EXCEPTION 'Saída do banco só casa com conta a pagar, entrada só com conta a receber'; END IF;
  INSERT INTO fin_conciliacoes (extrato_id, lancamento_id, metodo, criado_por) VALUES (p_extrato, p_lanc, 'manual', p_ator);
  IF l.status = 'pendente' AND (l.origem <> 'kamino_api' OR l.assumido_em IS NOT NULL) THEN
    PERFORM fin_baixar(p_ator, p_lanc, e.data, e.conta_id, NULL, NULL, NULL, 'Baixa pela conciliação com o extrato', p_extrato);
  END IF;
  RETURN jsonb_build_object('ok', true);
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'erro', 'Essa linha ou esse lançamento já está conciliado. Desfaça antes.');
END $$;

CREATE OR REPLACE FUNCTION fin_conciliar_auto_um(p_ator text, p_extrato bigint, p_lanc bigint) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE e fin_extrato; l fin_lancamentos;
BEGIN
  SELECT * INTO e FROM fin_extrato WHERE id = p_extrato;
  SELECT * INTO l FROM fin_lancamentos WHERE id = p_lanc FOR UPDATE;
  INSERT INTO fin_conciliacoes (extrato_id, lancamento_id, metodo, criado_por) VALUES (p_extrato, p_lanc, 'auto', p_ator);
  IF l.status = 'pendente' AND (l.origem <> 'kamino_api' OR l.assumido_em IS NOT NULL) THEN
    PERFORM fin_baixar(p_ator, p_lanc, e.data, e.conta_id, NULL, NULL, NULL, 'Baixa automática pela conciliação', p_extrato);
  END IF;
  RETURN true;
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
