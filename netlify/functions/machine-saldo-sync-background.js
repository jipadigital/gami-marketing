// netlify/functions/machine-saldo-sync-background.js
// SALDO DE CRÉDITO das lojas cadastradas na Machine que NUNCA pediram (03/12/2026).
// Pinta de ROXO no mapa de prospecção a loja que recarregou crédito mas nunca chamou.
//
// Lê prospeccao_machine_vinculo (loja da prospecção -> id do cadastro na Machine) e, pra cada
// uma, consulta SÓ LEITURA na API oficial:
//   GET /api/v2/integracao/entregas/empresas/creditos/saldo?tipo_identificacao=I&identificacao=<id>
// Grava saldo / saldo_em / erro na própria tabela (fechada, só service key).
// Roda agendada (netlify.toml) ou por chamada interna (X-Gami-Interno). Ninguém de fora dispara.
'use strict';

const { credenciais } = require('../lib/machine-api');
const { ehChamadaInterna, SUPA_URL, chaveServico } = require('../lib/sessao');

const BASE = 'https://api.taximachine.com.br/api/v2/integracao';
const CONCORRENCIA = 4;

async function supa(path, opts) {
  const k = chaveServico();
  const o = opts || {};
  const r = await fetch(SUPA_URL + '/rest/v1/' + path, {
    method: o.method || 'GET',
    headers: Object.assign({ apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }, o.headers || {}),
    body: o.body,
  });
  const t = await r.text();
  if (!r.ok) throw new Error('banco ' + r.status + ': ' + t.slice(0, 160));
  return t ? JSON.parse(t) : null;
}

async function saldoDe(cidade, empresaId) {
  const cred = credenciais(cidade);
  if (!cred) return { erro: 'cidade sem credencial' };
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const url = BASE + '/entregas/empresas/creditos/saldo?tipo_identificacao=I&identificacao=' + encodeURIComponent(empresaId);
    const r = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'api-key': cred.apiKey,
        Authorization: 'Basic ' + Buffer.from(cred.user + ':' + cred.pass).toString('base64'),
      },
      signal: ctrl.signal,
    });
    const j = await r.json().catch(() => null);
    if (r.ok && j && j.success !== false && j.data && j.data.saldo != null) return { saldo: Number(j.data.saldo) || 0 };
    const msg = (j && (j.message || j.error || (j.errors && JSON.stringify(j.errors)))) || '';
    return { erro: ('HTTP ' + r.status + ' ' + String(msg)).slice(0, 200) };
  } catch (e) {
    return { erro: e.name === 'AbortError' ? 'Machine demorou demais' : String(e.message || e).slice(0, 200) };
  } finally {
    clearTimeout(t);
  }
}

exports.handler = async (event) => {
  let agendado = false;
  try { agendado = !!JSON.parse((event && event.body) || '{}').next_run; } catch (e) { agendado = false; }
  if (!agendado && !ehChamadaInterna(event)) return { statusCode: 403, body: 'Acesso negado.' };

  const inicio = Date.now();
  let rows = [];
  for (let o = 0; ; o += 1000) {
    const lote = await supa('prospeccao_machine_vinculo?select=loja_id,cidade_slug,empresa_id&order=loja_id.asc&limit=1000&offset=' + o);
    rows = rows.concat(lote || []);
    if (!lote || lote.length < 1000) break;
  }

  let ok = 0, comSaldo = 0, falhas = 0;
  const erros = {};
  let i = 0;
  async function trabalhador() {
    while (i < rows.length) {
      const v = rows[i++];
      const r = await saldoDe(v.cidade_slug, v.empresa_id);
      const patch = r.erro != null
        ? { erro: r.erro, saldo_em: new Date().toISOString() }
        : { saldo: r.saldo, erro: null, saldo_em: new Date().toISOString() };
      if (r.erro != null) { falhas++; const k = r.erro.slice(0, 40); erros[k] = (erros[k] || 0) + 1; }
      else { ok++; if (r.saldo > 0) comSaldo++; }
      try {
        await supa('prospeccao_machine_vinculo?loja_id=eq.' + encodeURIComponent(v.loja_id), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch),
        });
      } catch (e) { falhas++; }
    }
  }
  await Promise.all(Array.from({ length: CONCORRENCIA }, trabalhador));
  console.log('[machine-saldo-sync]', JSON.stringify({ total: rows.length, ok, comSaldo, falhas, erros, ms: Date.now() - inicio }));
  return { statusCode: 200, body: 'ok' };
};
