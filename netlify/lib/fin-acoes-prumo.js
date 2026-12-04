// netlify/lib/fin-acoes-prumo.js
// Read-only finance feed from the Prumo API (fin-api): driver withdrawals (weekly), company
// top-ups and Pix, payables and receivables of each city. Shown for RECONCILIATION only: nothing
// here writes into the manual fin_* data.
//
// Security:
//  * visible to super, to every finance 'gestor' and to people released for the FLYP data
//    (fin_flyp_acesso); a 'leitor' or 'conferente' needs that release (driver names + money).
//  * the API key is read server-side from Supabase Vault through public.prumo_fin_api_chave()
//    (service_role only); it never reaches the browser, the logs or git. Cached in memory 5 min.
//  * every read is appended to public.prumo_integracao_leitura (append-only by trigger): who,
//    which feed, which filters, how many rows, which HTTP status.
//  * every input is validated against a fixed shape before it becomes a query parameter; the
//    Prumo side validates again and rate-limits the key (120 calls/min).
// ============================================================
'use strict';

module.exports = function(h){
  const { rpc, restMain, svcMain, ErroUsuario, dataOk, uuidOk } = h;

  const BASE = 'https://boytueqlxzftnbmugtyv.supabase.co/functions/v1/fin-api/';
  const TIMEOUT_MS = 15000;
  const CHAVE_TTL_MS = 5 * 60 * 1000;
  const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})$/;

  const PERM = { prumo_pode: 'leitor', prumo_cidades: 'leitor', prumo_semanal: 'leitor', prumo_movimentacoes: 'leitor',
                 prumo_pagar: 'leitor', prumo_receber: 'leitor', prumo_leituras: 'super' };

  async function podeVer(ctx){
    // who sees the Prumo tab: super, every finance 'gestor' (fin_acesso), the Prumo-only QA account,
    // and whoever is released for the FLYP data (fin_flyp_acesso)
    if(ctx.papel === 'super' || ctx.papel === 'gestor' || ctx.soPrumo === true) return true;
    return (await rpc('fin_flyp_pode_ver', { p_pessoa: ctx.pessoaId })) === true;
  }
  async function exigir(ctx){ if(!(await podeVer(ctx))) throw new ErroUsuario('Sem acesso aos dados da Prumo', 403); }

  let cache = { chave: null, ate: 0 };
  async function chave(){
    if(cache.chave && Date.now() < cache.ate) return cache.chave;
    const v = (await restMain('rpc/prumo_fin_api_chave', { method: 'POST', body: '{}' })).data;
    if(typeof v !== 'string' || !/^prm_live_[0-9a-f]{64}$/.test(v)) throw new ErroUsuario('Integração com a Prumo não configurada', 503);
    cache = { chave: v, ate: Date.now() + CHAVE_TTL_MS };
    return v;
  }

  async function registrar(ctx, acao, filtros, linhas, status){
    try {
      await restMain('prumo_integracao_leitura', { method: 'POST', headers: svcMain({ 'Prefer': 'return=minimal' }),
        body: JSON.stringify({ pessoa_id: ctx.pessoaId, acao, filtros, linhas, status }) });
    } catch(e){ console.error('[financeiro] prumo: registro de leitura falhou', String(e && e.message || e).slice(0, 120)); }
  }

  const MENSAGEM = { 400: 'Filtro inválido', 401: 'Chave da Prumo recusada', 403: 'Cidade fora do acesso desta chave',
                     404: 'Rota da Prumo inexistente', 429: 'Muitas consultas em 1 minuto: espere e tente de novo' };

  // GET on the Prumo API; returns the parsed body. The key goes in a header, never in the URL.
  async function prumo(ctx, acao, rota, params){
    const qs = Object.keys(params).filter(k => params[k] != null && params[k] !== '').map(k => encodeURIComponent(k) + '=' + encodeURIComponent(params[k])).join('&');
    let r, j = null;
    try {
      r = await fetch(BASE + rota + (qs ? '?' + qs : ''), { headers: { 'x-prumo-key': await chave() }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      try { j = await r.json(); } catch(e){ j = null; }
    } catch(e){
      if(e instanceof ErroUsuario) throw e;
      await registrar(ctx, acao, params, null, 0);
      throw new ErroUsuario('A Prumo não respondeu em ' + (TIMEOUT_MS / 1000) + ' s. Tente de novo.', 504);
    }
    if(r.status === 401) cache = { chave: null, ate: 0 };
    const linhas = j && Array.isArray(j.rows) ? j.rows.length : (j && Array.isArray(j.cities) ? j.cities.length : null);
    await registrar(ctx, acao, params, linhas, r.status);
    if(!r.ok || !j || j.ok !== true){
      console.error('[financeiro] prumo', rota, r.status, j && j.trace);
      throw new ErroUsuario((MENSAGEM[r.status] || 'Prumo indisponível, tente de novo') + (j && j.trace ? ' (rastreio ' + String(j.trace).slice(0, 8) + ')' : ''), r.status >= 500 ? 502 : 400);
    }
    delete j.ok;
    return j;
  }

  function cidade(v){ if(v == null || v === '') return null; const u = uuidOk(v); if(!u) throw new ErroUsuario('Cidade inválida'); return u; }
  function periodo(b, obrigatorio, maxDias){
    const ini = dataOk(b.ini), fim = dataOk(b.fim);
    if(!ini && !fim && !obrigatorio) return { de: null, ate: null };
    if(!ini || !fim || fim < ini) throw new ErroUsuario('Período inválido');
    if((Date.parse(fim) - Date.parse(ini)) / 864e5 > maxDias) throw new ErroUsuario('Período grande demais (máx. ' + maxDias + ' dias)');
    return { de: ini, ate: fim };
  }
  function limite(v){ const n = parseInt(v, 10); return Number.isInteger(n) ? Math.min(Math.max(n, 1), 200) : 100; }
  function um(v, lista){ return lista.indexOf(v) >= 0 ? v : null; }

  const acoes = {
    async prumo_pode(b, ctx){ return { pode: await podeVer(ctx), super: ctx.papel === 'super' }; },

    async prumo_cidades(b, ctx){ await exigir(ctx); return prumo(ctx, 'prumo_cidades', 'cidades', {}); },

    async prumo_semanal(b, ctx){
      await exigir(ctx);
      const p = periodo(b, true, 400);
      return prumo(ctx, 'prumo_semanal', 'semanal', { cidade: cidade(b.cidade), de: p.de, ate: p.ate });
    },

    async prumo_movimentacoes(b, ctx){
      await exigir(ctx);
      const p = periodo(b, false, 400);
      const antesEm = typeof b.antesEm === 'string' && STAMP.test(b.antesEm) ? b.antesEm : null;
      const antesId = uuidOk(b.antesId);
      if(!!antesEm !== !!antesId) throw new ErroUsuario('Página inválida');
      return prumo(ctx, 'prumo_movimentacoes', 'movimentacoes', { cidade: cidade(b.cidade), origem: um(b.origem, ['saque', 'recarga', 'pix']),
        direcao: um(b.direcao, ['in', 'out']), de: p.de, ate: p.ate, antesEm, antesId, limite: limite(b.limite) });
    },

    async prumo_pagar(b, ctx){
      await exigir(ctx);
      const p = periodo(b, false, 400);
      const depoisVenc = dataOk(b.depoisVenc), depoisId = uuidOk(b.depoisId);
      if(!!depoisVenc !== !!depoisId) throw new ErroUsuario('Página inválida');
      return prumo(ctx, 'prumo_pagar', 'contas-pagar', { cidade: cidade(b.cidade), situacao: um(b.situacao, ['aberto', 'quitado']),
        de: p.de, ate: p.ate, depoisVenc, depoisId, limite: limite(b.limite) });
    },

    async prumo_receber(b, ctx){
      await exigir(ctx);
      const p = periodo(b, false, 400);
      const depoisVenc = dataOk(b.depoisVenc), depoisId = uuidOk(b.depoisId);
      if(!!depoisVenc !== !!depoisId) throw new ErroUsuario('Página inválida');
      return prumo(ctx, 'prumo_receber', 'contas-receber', { cidade: cidade(b.cidade), situacao: um(b.situacao, ['aberto', 'recebido', 'cancelado']),
        de: p.de, ate: p.ate, depoisVenc, depoisId, limite: limite(b.limite) });
    },

    // ---- só o super: quem consultou (últimas 200)
    async prumo_leituras(){
      const r = await restMain('prumo_integracao_leitura?select=id,pessoa_id,acao,filtros,linhas,status,em&order=em.desc,id.desc&limit=200');
      return { leituras: r.data || [] };
    }
  };

  return { acoes, perm: PERM };
};
