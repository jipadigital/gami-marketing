// netlify/functions/machine-saldo-sync-background.js
// SALDO DE CRÉDITO de quem cadastrou na Machine e NUNCA pediu (03/12/2026). 1x por dia.
// Pinta de ROXO no mapa a loja que recarregou crédito mas nunca chamou.
//
// Duas listas, a mesma consulta (só LEITURA na API oficial, por id do cadastro):
//   GET /api/v2/integracao/entregas/empresas/creditos/saldo?tipo_identificacao=I&identificacao=<id>
//  1) prospeccao_machine_vinculo: lojas da base de prospecção ligadas a um cadastro (mapa do CRM)
//  2) machine_empresas_saldo: empresas ATIVAS com crédito que pode estar PARADO (pedido do dono,
//     03/12/2026: "parado mesmo" = sem usar há mais de 30 dias):
//       - cadastrou há mais de 30 dias e nunca pediu (RPC clientes_onboarding, pontos pretos);
//       - pediu, mas o último pedido foi há mais de 30 dias (RPC mapa_empresas_cidade, pontos vermelhos).
//     Quem voltou a pedir ou é recente sai da lista. Roxo = saldo >= R$ 20 (coluna gerada).
// As duas tabelas são fechadas (só service key). Roda agendada (netlify.toml) ou por chamada interna.
'use strict';

const { credenciais } = require('../lib/machine-api');
const { ehChamadaInterna, SUPA_URL, chaveServico } = require('../lib/sessao');
const { cidadesMonitoradas } = require('../lib/alertas-atraso');

const BASE = 'https://api.taximachine.com.br/api/v2/integracao';
const CONCORRENCIA = 10;
const DIAS_PARADO = 30;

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
async function paginado(path, body) {
  let out = [];
  for (let o = 0; ; o += 1000) {
    const lote = await supa(path + (path.includes('?') ? '&' : '?') + 'limit=1000&offset=' + o, body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
    out = out.concat(lote || []);
    if (!lote || lote.length < 1000) break;
  }
  return out;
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

// consulta uma lista de {cidade, id} com concorrência limitada e cache por empresa
const _cache = new Map();
async function consultarTodos(itens) {
  let i = 0;
  async function trabalhador() {
    while (i < itens.length) {
      const it = itens[i++];
      const k = it.cidade + '|' + it.id;
      if (_cache.has(k)) continue;
      let r = await saldoDe(it.cidade, it.id);
      // limite de requisições da Machine (429): espera e tenta de novo, até 2 vezes
      for (let t = 1; t <= 2 && r.erro && /HTTP 429/.test(r.erro); t++) {
        await new Promise((ok) => setTimeout(ok, 3000 * t));
        r = await saldoDe(it.cidade, it.id);
      }
      _cache.set(k, r);
    }
  }
  await Promise.all(Array.from({ length: CONCORRENCIA }, trabalhador));
}

const nk = (s) => String(s || '').trim().toLowerCase();
// Contas INTERNAS (da própria Gâmi/Juma, não são clientes): nunca entram no roxo (pedido do dono, 04/12/2026).
// Ex.: "JUMA CAMPO GRANDE", "gami delivery teresina".
const CONTA_INTERNA = /(g[aâ]mi|juma)/i;

exports.handler = async (event) => {
  let agendado = false;
  try { agendado = !!JSON.parse((event && event.body) || '{}').next_run; } catch (e) { agendado = false; }
  if (!agendado && !ehChamadaInterna(event)) return { statusCode: 403, body: 'Acesso negado.' };

  const inicio = Date.now();
  const inicioISO = new Date(inicio).toISOString();
  const resumo = { vinculo: 0, empresas: 0, comSaldo: 0, erros: {} };

  // 2) empresas ATIVAS que nunca pediram, por cidade (nome da RPC -> id no cadastro)
  const porCidade = {};
  const cadastroPorId = new Map();
  for (const cidade of cidadesMonitoradas()) {
    try {
      const limite = inicio - DIAS_PARADO * 86400000;
      const nunca = (await paginado('rpc/clientes_onboarding', { p_cidade_slug: cidade, p_dias_max_cad: 36500 }))
        .filter((o) => String(o.status_empresa || '').toUpperCase() === 'A' && Number(o.dias_cadastrado) > DIAS_PARADO);
      const pararam = (await paginado('rpc/mapa_empresas_cidade', { p_cidade_slug: cidade, p_dias: 365 }))
        .filter((o) => Number(o.qtd_finalizadas) > 0 && o.ultimo && Date.parse(o.ultimo) < limite);
      const cads = await paginado('machine_empresas?select=id,nome,status_empresa,cadastro:raw->>data_hora_cadastro&cidade_slug=eq.' + encodeURIComponent(cidade));
      for (const c of cads) cadastroPorId.set(cidade + '|' + c.id, c.cadastro || null);
      const porNome = new Map();
      for (const c of cads) {
        const k = nk(c.nome);
        if (!k) continue;
        const ja = porNome.get(k);
        if (!ja || (String(c.status_empresa) === 'A' && String(ja.status_empresa) !== 'A')) porNome.set(k, c);
      }
      const vistos = new Set();
      porCidade[cidade] = [];
      const juntar = (o, ultimo) => {
        if (CONTA_INTERNA.test(String(o.nome || ''))) return;
        const c = porNome.get(nk(o.nome));
        if (!c || String(c.status_empresa) !== 'A' || vistos.has(String(c.id))) return;
        vistos.add(String(c.id));
        porCidade[cidade].push({ cidade, id: String(c.id), nome: o.nome, ultimo: ultimo || null, cadastro: c.cadastro || o.data_cadastro || null });
      };
      nunca.forEach((o) => juntar(o, null));
      pararam.forEach((o) => juntar(o, o.ultimo));
    } catch (e) {
      resumo.erros['lista ' + cidade] = String(e.message || e).slice(0, 80);
    }
  }

  // 1) vínculos da base de prospecção
  const vinc = await paginado('prospeccao_machine_vinculo?select=loja_id,cidade_slug,empresa_id&order=loja_id.asc');

  const todos = [].concat(...Object.values(porCidade), vinc.map((v) => ({ cidade: v.cidade_slug, id: String(v.empresa_id) })));
  await consultarTodos(todos);

  // grava vínculos
  for (const v of vinc) {
    const r = _cache.get(v.cidade_slug + '|' + v.empresa_id) || { erro: 'sem consulta' };
    const cad = cadastroPorId.get(v.cidade_slug + '|' + v.empresa_id) || null;
    const patch = Object.assign(r.erro != null ? { erro: r.erro, saldo_em: inicioISO } : { saldo: r.saldo, erro: null, saldo_em: inicioISO }, cad ? { cadastro_em: cad } : {});
    try {
      await supa('prospeccao_machine_vinculo?loja_id=eq.' + encodeURIComponent(v.loja_id), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
      resumo.vinculo++;
    } catch (e) { resumo.erros.vinculo = String(e.message || e).slice(0, 80); }
  }

  // grava empresas (upsert por cidade) e tira quem saiu da lista (começou a pedir / desativou)
  for (const cidade of Object.keys(porCidade)) {
    const rows = porCidade[cidade].map((it) => {
      const r = _cache.get(cidade + '|' + it.id) || { erro: 'sem consulta' };
      if (r.erro == null && r.saldo >= 20) resumo.comSaldo++;
      else if (r.erro != null) { const k = r.erro.slice(0, 40); resumo.erros[k] = (resumo.erros[k] || 0) + 1; }
      return { cidade_slug: cidade, empresa_id: it.id, nome: it.nome, saldo: r.erro == null ? r.saldo : null, erro: r.erro || null, saldo_em: inicioISO, ultimo_pedido: it.ultimo, cadastro_em: it.cadastro };
    });
    try {
      for (let i = 0; i < rows.length; i += 500) {
        await supa('machine_empresas_saldo?on_conflict=cidade_slug,empresa_id', {
          method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(rows.slice(i, i + 500)),
        });
      }
      await supa('machine_empresas_saldo?cidade_slug=eq.' + encodeURIComponent(cidade) + '&saldo_em=lt.' + encodeURIComponent(inicioISO), {
        method: 'DELETE', headers: { Prefer: 'return=minimal' },
      });
      resumo.empresas += rows.length;
    } catch (e) { resumo.erros['grava ' + cidade] = String(e.message || e).slice(0, 80); }
  }

  console.log('[machine-saldo-sync]', JSON.stringify(Object.assign(resumo, { consultas: _cache.size, ms: Date.now() - inicio })));
  return { statusCode: 200, body: 'ok' };
};
