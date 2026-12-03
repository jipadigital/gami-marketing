-- ============================================================
-- FINANCEIRO v16 (03/12/2026): RECORRÊNCIAS DO KAMINO → CONFIRMAR NA PLATAFORMA
--
-- Decisão do dono: das contas a pagar do Kamino, só as RECORRENTES vêm para a plataforma;
-- o resto as meninas lançam de novo. Cada série recorrente do Kamino (fin_kmn_v_rec_pagar)
-- ganha uma decisão:
--  * confirmada: virou uma recorrência nossa (fin_recorrencias), criada pela tela com os
--    dados conferidos; a decisão guarda o vínculo para não criar duas vezes;
--  * descartada: não recorre mais (acabou, foi demitido, trocou de fornecedor), com motivo.
-- Nada se apaga (só "descartada" pode virar "confirmada" depois). Tudo auditado.
-- Rode INTEIRO no SQL Editor do projeto gami-financeiro (vyjjdirlgvysbalrmmih). Idempotente.
-- ============================================================
SET search_path = public, extensions;

CREATE TABLE IF NOT EXISTS fin_kmn_rec_decisoes (
  serie          text PRIMARY KEY CHECK (length(serie) BETWEEN 1 AND 100),
  decisao        text NOT NULL CHECK (decisao IN ('confirmada','descartada')),
  recorrencia_id bigint REFERENCES fin_recorrencias(id),
  motivo         text,
  por            text NOT NULL,
  em             timestamptz NOT NULL DEFAULT now(),
  CHECK (decisao <> 'confirmada' OR recorrencia_id IS NOT NULL),
  CHECK (decisao <> 'descartada' OR length(btrim(coalesce(motivo, ''))) >= 10)
);

DO $do$
BEGIN
  EXECUTE 'DROP TRIGGER IF EXISTS fin_kmn_rec_decisoes_nodel ON fin_kmn_rec_decisoes';
  EXECUTE 'CREATE TRIGGER fin_kmn_rec_decisoes_nodel BEFORE DELETE ON fin_kmn_rec_decisoes FOR EACH ROW EXECUTE FUNCTION fin_trg_bloqueia_delete()';
  EXECUTE 'DROP TRIGGER IF EXISTS fin_kmn_rec_decisoes_notrunc ON fin_kmn_rec_decisoes';
  EXECUTE 'CREATE TRIGGER fin_kmn_rec_decisoes_notrunc BEFORE TRUNCATE ON fin_kmn_rec_decisoes FOR EACH STATEMENT EXECUTE FUNCTION fin_trg_bloqueia_delete()';
  EXECUTE 'ALTER TABLE fin_kmn_rec_decisoes ENABLE ROW LEVEL SECURITY';
  EXECUTE 'REVOKE ALL ON fin_kmn_rec_decisoes FROM PUBLIC, anon, authenticated';
  EXECUTE 'GRANT SELECT, INSERT, UPDATE ON fin_kmn_rec_decisoes TO service_role';
  EXECUTE 'DROP TRIGGER IF EXISTS fin_kmn_rec_decisoes_audit ON fin_kmn_rec_decisoes';
  EXECUTE 'CREATE TRIGGER fin_kmn_rec_decisoes_audit AFTER INSERT OR UPDATE ON fin_kmn_rec_decisoes FOR EACH ROW EXECUTE FUNCTION fin_trg_audit()';
END $do$;

-- decisão: só uma por série; "descartada" pode virar "confirmada" (mudaram de ideia), o contrário não
CREATE OR REPLACE FUNCTION fin_kmn_rec_decidir(p_ator text, p_serie text, p_decisao text, p_recorrencia bigint, p_motivo text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE atual fin_kmn_rec_decisoes%ROWTYPE;
BEGIN
  PERFORM fin_set_ator(p_ator);
  IF p_decisao NOT IN ('confirmada','descartada') THEN RAISE EXCEPTION 'Decisão inválida'; END IF;
  IF NOT EXISTS (SELECT 1 FROM fin_kmn_lanc WHERE tipo = 'pagar' AND sumiu_em IS NULL AND dados->>'serie' = p_serie) THEN
    RAISE EXCEPTION 'Recorrência do Kamino não encontrada'; END IF;
  IF p_decisao = 'confirmada' AND NOT EXISTS (SELECT 1 FROM fin_recorrencias WHERE id = p_recorrencia AND tipo = 'pagar') THEN
    RAISE EXCEPTION 'Recorrência da plataforma não encontrada'; END IF;
  IF p_decisao = 'descartada' AND length(btrim(coalesce(p_motivo, ''))) < 10 THEN
    RAISE EXCEPTION 'Diga por que não recorre mais (mín. 10 letras)'; END IF;
  SELECT * INTO atual FROM fin_kmn_rec_decisoes WHERE serie = p_serie FOR UPDATE;
  IF FOUND THEN
    IF atual.decisao = 'confirmada' THEN RAISE EXCEPTION 'Esta recorrência do Kamino já foi confirmada (recorrência #%)', atual.recorrencia_id; END IF;
    IF p_decisao = 'descartada' THEN RAISE EXCEPTION 'Esta recorrência do Kamino já foi descartada'; END IF;
    UPDATE fin_kmn_rec_decisoes SET decisao = 'confirmada', recorrencia_id = p_recorrencia, motivo = nullif(left(btrim(coalesce(p_motivo, '')), 500), ''), por = p_ator, em = now()
     WHERE serie = p_serie;
  ELSE
    INSERT INTO fin_kmn_rec_decisoes (serie, decisao, recorrencia_id, motivo, por)
    VALUES (p_serie, p_decisao, CASE WHEN p_decisao = 'confirmada' THEN p_recorrencia END, nullif(left(btrim(coalesce(p_motivo, '')), 500), ''), p_ator);
  END IF;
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
