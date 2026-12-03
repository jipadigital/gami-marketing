// netlify/functions/alertas-atraso-check.js
// MONITOR DE ATRASO DE ENTREGAS (03/12/2026). Agendado de 1 em 1 minuto
// (netlify.toml). Não tem tela e não aceita chamada de fora: só o agendador do Netlify roda.
//
// A cada rodada, por cidade com credencial da Machine (API oficial v2, só LEITURA):
//   POST /corridas/consultar filtrando os status em andamento (P, G, D, T, A, E)
//   e classifica cada corrida num dos 4 status do alerta:
//     pendente   = P/G/D/T (sem motoboy)         desde = hora da solicitação (T: quando vimos)
//     a_caminho  = A sem chegada no local         desde = data_hora_aceite
//     em_coleta  = A com chegada no local         desde = data_hora_chegada_local
//     entregando = E (em andamento)               desde = data_hora_inicio
//   Se passou do limite do status (alertas_atraso_config), abre o alerta UMA vez.
//   Corrida que mudou de status zera o relógio; que finalizou/cancelou some do monitor.
// Guarda só o necessário: id da corrida, nome do motoboy e do cliente (o que a equipe já vê na Machine).
'use strict';

const { credenciais } = require('../lib/machine-api');
const { ehChamadaInterna } = require('../lib/sessao');
const { cidadesMonitoradas, supa, lerConfig } = require('../lib/alertas-atraso');

const BASE = 'https://api.taximachine.com.br/api/v2/integracao';
const STATUS_MACHINE = ['P', 'G', 'D', 'T', 'A', 'E'];
const TEMPO_REQ_MS = 8000;

function dt(v) {
  if (v == null || v === '') return null;
  let s = String(v).trim();
  // "AAAA-MM-DD HH:MM:SS" sem fuso: a doc diz que os campos _utc e data_hora_inicio são UTC
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s = s.replace(' ', 'T') + 'Z';
  const t = Date.parse(s);
  return isFinite(t) ? t : null;
}
const limpaId = (v) => String(v == null ? '' : v).replace(/[^0-9A-Za-z_-]/g, '').slice(0, 40);
const corta = (v, n) => String(v == null ? '' : v).trim().slice(0, n || 120);

function headersMachine(cred) {
  return {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'api-key': cred.apiKey,
    Authorization: 'Basic ' + Buffer.from(cred.user + ':' + cred.pass).toString('base64'),
  };
}

async function consultar(cred, status, minISO, maxISO) {
  const saida = [];
  for (let pagina = 1; pagina <= 5; pagina++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TEMPO_REQ_MS);
    let r, j;
    try {
      r = await fetch(BASE + '/corridas/consultar', {
        method: 'POST',
        headers: headersMachine(cred),
        body: JSON.stringify({ pagina, limite: 100, status_solicitacao: status, data_hora_solicitacao_min: minISO, data_hora_solicitacao_max: maxISO }),
        signal: ctrl.signal,
      });
      j = await r.json().catch(() => null);
    } finally {
      clearTimeout(t);
    }
    if (r.status === 404) break; // sem corridas nesse status
    if (!r.ok || !j || j.success === false) {
      throw new Error(status + ': HTTP ' + r.status + (j && (j.message || j.error) ? ' ' + corta(j.message || j.error, 120) : ''));
    }
    const lote = Array.isArray(j.data) ? j.data : Array.isArray(j.response) ? j.response : [];
    saida.push(...lote);
    if (lote.length < 100) break;
  }
  return saida;
}

// Classifica a corrida e devolve { chave, api } (api = timestamp da Machine pro início do status, ou null)
function classificar(x, agora) {
  const st = String(x.status_solicitacao || '').toUpperCase();
  const sol = dt(x.data_hora_solicitacao_utc);
  if (sol && sol > agora + 60000) return null; // corrida agendada pro futuro: não é atraso
  if (st === 'P' || st === 'G' || st === 'D') return { chave: 'pendente', api: sol };
  if (st === 'T') return { chave: 'pendente', api: null }; // redistribuindo: conta de quando vimos
  if (st === 'A') {
    const cheg = dt(x.data_hora_chegada_local_utc);
    if (cheg) return { chave: 'em_coleta', api: cheg };
    return { chave: 'a_caminho', api: dt(x.data_hora_aceite_utc) };
  }
  if (st === 'E') return { chave: 'entregando', api: dt(x.data_hora_inicio_utc) || dt(x.data_hora_inicio) };
  return null;
}

async function cidadeAtual(slug, agora) {
  const cred = credenciais(slug);
  const minISO = new Date(agora - 24 * 3600 * 1000).toISOString();
  const maxISO = new Date(agora + 2 * 3600 * 1000).toISOString();
  const listas = await Promise.all(STATUS_MACHINE.map((s) => consultar(cred, s, minISO, maxISO)));
  const porId = new Map();
  listas.forEach((lista) => lista.forEach((x) => { const id = limpaId(x.id); if (id) porId.set(id, x); }));
  return porId;
}

exports.handler = async (event) => {
  // Só o agendador do Netlify (manda {"next_run": ...} no corpo) ou chamada interna. Ninguém de fora dispara.
  let agendado = false;
  try { agendado = !!JSON.parse((event && event.body) || '{}').next_run; } catch (e) { agendado = false; }
  if (!agendado && !ehChamadaInterna(event)) return { statusCode: 403, body: 'Acesso negado.' };
  const inicio = Date.now();
  const agora = inicio;
  const agoraISO = new Date(agora).toISOString();
  const cidades = cidadesMonitoradas();
  const erros = {};
  const amostra = [];
  let ativos = 0, novos = 0, abertos = 0;

  let config, anteriores;
  try {
    config = await lerConfig();
    anteriores = await supa('alertas_atraso_estado?select=*');
  } catch (e) {
    console.error('[alertas-atraso] banco:', e.message);
    return { statusCode: 500, body: 'banco' };
  }
  const limite = {};
  config.forEach((c) => { limite[c.status] = c.ativo === false ? null : Math.max(1, Number(c.minutos) || 15); });
  const ant = new Map();
  (anteriores || []).forEach((p) => ant.set(p.cidade + '|' + p.corrida_id, p));

  const resultados = await Promise.all(cidades.map(async (slug) => {
    try { return { slug, mapa: await cidadeAtual(slug, agora) }; }
    catch (e) { erros[slug] = corta(e.name === 'AbortError' ? 'Machine demorou demais' : e.message, 200); return { slug, mapa: null }; }
  }));

  const upserts = [];
  const novosLog = [];
  const fechar = {}; // cidade -> [corrida_id] cujos alertas abertos devem ser encerrados
  const apagar = {}; // cidade -> [corrida_id] que saíram do monitor
  const pushFechar = (cid, id) => { (fechar[cid] = fechar[cid] || []).push(id); };

  for (const { slug, mapa } of resultados) {
    if (!mapa) continue; // falhou: não mexe no estado dessa cidade nesta rodada
    for (const [id, x] of mapa) {
      const c = classificar(x, agora);
      if (!c) continue;
      ativos++;
      const p = ant.get(slug + '|' + id);
      const pDesde = p ? Date.parse(p.desde) : null;
      let desde;
      if (p && p.status === c.chave) desde = c.api != null ? c.api : pDesde;
      else if (c.api != null && (!p || c.api >= pDesde)) desde = c.api;
      else desde = agora;
      desde = Math.min(desde, agora);
      const mudou = !!p && (p.status !== c.chave || Math.abs(pDesde - desde) > 1000);
      if (mudou && p.alertado_em) pushFechar(slug, id);
      const base = mudou || !p ? { alertado_em: null, visto_por: null, visto_nome: null, visto_em: null }
        : { alertado_em: p.alertado_em, visto_por: p.visto_por, visto_nome: p.visto_nome, visto_em: p.visto_em };
      const nomeCli = String(x.nome_passageiro || '').trim().toLowerCase() === 'empresa' ? x.nome_cliente : (x.nome_cliente || x.nome_passageiro);
      const row = Object.assign({
        cidade: slug, corrida_id: id, status: c.chave, status_machine: corta(x.status_solicitacao, 3),
        desde: new Date(desde).toISOString(), condutor: corta(x.nome_condutor || x.nome_taxista, 80) || null,
        cliente: corta(nomeCli, 80) || null, atualizado_em: agoraISO,
      }, base);
      const lim = limite[c.chave];
      if (lim && !row.alertado_em && agora - desde > lim * 60000) {
        row.alertado_em = agoraISO;
        novos++;
        novosLog.push({ cidade: slug, corrida_id: id, status: c.chave, desde: row.desde, limite_min: lim, alertado_em: agoraISO });
      }
      if (row.alertado_em) abertos++;
      upserts.push(row);
      if (amostra.length < 12 && amostra.filter((a) => a.st === x.status_solicitacao).length < 2) {
        amostra.push({ cidade: slug, st: x.status_solicitacao, sol: x.data_hora_solicitacao_utc || null, aceite: x.data_hora_aceite_utc || null,
          chegada: x.data_hora_chegada_local_utc || null, inicio: x.data_hora_inicio_utc || x.data_hora_inicio || null,
          pendencia: x.data_hora_pendencia_utc || null, chave: c.chave });
      }
    }
    for (const p of ant.values()) {
      if (p.cidade !== slug) continue;
      if (mapa.has(p.corrida_id) && classificar(mapa.get(p.corrida_id), agora)) continue;
      (apagar[slug] = apagar[slug] || []).push(p.corrida_id);
      if (p.alertado_em) pushFechar(slug, p.corrida_id);
    }
  }

  try {
    // 1) encerra alertas de corridas que mudaram de status ou terminaram
    for (const cid of Object.keys(fechar)) {
      for (let i = 0; i < fechar[cid].length; i += 150) {
        const ids = fechar[cid].slice(i, i + 150).join(',');
        await supa('alertas_atraso_log?cidade=eq.' + encodeURIComponent(cid) + '&corrida_id=in.(' + ids + ')&resolvido_em=is.null', {
          method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ resolvido_em: agoraISO }),
        });
      }
    }
    // 2) tira do monitor as corridas que terminaram
    for (const cid of Object.keys(apagar)) {
      for (let i = 0; i < apagar[cid].length; i += 150) {
        const ids = apagar[cid].slice(i, i + 150).join(',');
        await supa('alertas_atraso_estado?cidade=eq.' + encodeURIComponent(cid) + '&corrida_id=in.(' + ids + ')', {
          method: 'DELETE', headers: { Prefer: 'return=minimal' },
        });
      }
    }
    // 3) grava o estado atual
    for (let i = 0; i < upserts.length; i += 500) {
      await supa('alertas_atraso_estado?on_conflict=cidade,corrida_id', {
        method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(upserts.slice(i, i + 500)),
      });
    }
    // 4) histórico dos alertas novos
    if (novosLog.length) {
      await supa('alertas_atraso_log?on_conflict=cidade,corrida_id,status,desde', {
        method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(novosLog),
      });
    }
  } catch (e) {
    erros._banco = corta(e.message, 300);
  }

  // saúde do monitor (a extensão avisa se parar de rodar) + limpeza (guarda 2 dias)
  const min = new Date(agora).getUTCMinutes();
  try {
    await supa('alertas_atraso_execucoes', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ duracao_ms: Date.now() - inicio, ativos, abertos, novos, cidades, erros, amostra }),
    });
    if (min === 0) {
      await supa('alertas_atraso_execucoes?rodou_em=lt.' + encodeURIComponent(new Date(agora - 2 * 86400000).toISOString()), {
        method: 'DELETE', headers: { Prefer: 'return=minimal' },
      });
    }
  } catch (e) {
    console.error('[alertas-atraso] execucoes:', e.message);
  }
  if (Object.keys(erros).length) console.warn('[alertas-atraso] erros:', JSON.stringify(erros));
  return { statusCode: 200, body: JSON.stringify({ ativos, abertos, novos, cidades: cidades.length }) };
};
