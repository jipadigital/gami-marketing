// netlify/functions/alertas-atraso.js
// API do ALERTA DE ATRASO (03/12/2026). Quem chama: a extensão do Chrome (aba da Machine) e a
// página /alertas.html. Sessão do painel obrigatória (X-Gami-User + X-Gami-Token), validada no servidor.
//
// Quem vê:
//   super_admin, diretoria, gerência, e quem tem "Matriz" nas cidades (suporte operacional) -> todas as cidades
//   gestor de cidade / suporte                                                              -> só as cidades do cadastro
//   o resto (vendas, financeiro etc.)                                                       -> nada
// Quem muda os limites: super_admin, diretoria e gerência.
//
// POST { acao: 'listar' }                             -> alertas abertos + limites + saúde do monitor
// POST { acao: 'visto', cidade, corrida_id }          -> marca "visto por Fulano" (todos veem)
// POST { acao: 'config', limites: { status: { minutos, ativo } } }
'use strict';

const { validarSessao } = require('../lib/sessao');
const { supa, lerConfig, slugCidade, nomeCidade, cidadesMonitoradas } = require('../lib/alertas-atraso');

const ORIGENS = ['https://gami-marketing.netlify.app', 'http://localhost:8888'];
const SUPER_ADMIN_EMAIL = 'jipadigital@gmail.com';
const NIVEIS_TUDO = ['super_admin', 'diretoria', 'gerencia'];

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': ORIGENS.indexOf(origin) >= 0 ? origin : ORIGENS[0],
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Gami-User, X-Gami-Token',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
    Vary: 'Origin',
  };
}
const resp = (h, status, obj) => ({ statusCode: status, headers: h, body: JSON.stringify(obj) });

function listaCidades(v) {
  if (Array.isArray(v)) return v;
  const s = String(v || '').trim();
  if (s.startsWith('[')) { try { const a = JSON.parse(s); if (Array.isArray(a)) return a; } catch (e) { /* texto */ } }
  return s ? s.split(/[,;]/) : [];
}

// Devolve { nome, todas, cidades:[slug], configura } ou null (sem acesso)
async function escopo(usuario) {
  const rows = await supa('pessoas?id=eq.' + encodeURIComponent(usuario.pessoa_id) + '&select=nome,cargo,cidade,nivel_permissao&limit=1');
  const p = (Array.isArray(rows) && rows[0]) || {};
  const nivel = String(p.nivel_permissao || '').toLowerCase().trim();
  const cargo = String(p.cargo || '').toLowerCase();
  const nome = p.nome || usuario.nome || usuario.pessoa_id;
  const ehSuper = usuario.email === SUPER_ADMIN_EMAIL || nivel === 'super_admin';
  const cidades = listaCidades(p.cidade).map((c) => String(c).trim()).filter(Boolean);
  const matriz = cidades.some((c) => slugCidade(c) === 'matriz');
  const operacao = nivel === 'gestor' || /suporte|operac/.test(cargo);
  if (ehSuper || NIVEIS_TUDO.indexOf(nivel) >= 0) return { nome, todas: true, cidades: [], configura: true };
  if (!operacao) return null;
  if (matriz) return { nome, todas: true, cidades: [], configura: false };
  const slugs = cidades.map(slugCidade).filter(Boolean);
  return slugs.length ? { nome, todas: false, cidades: slugs, configura: false } : null;
}

const limpaId = (v) => String(v == null ? '' : v).replace(/[^0-9A-Za-z_-]/g, '').slice(0, 40);

exports.handler = async (event) => {
  const h = cors((event.headers && (event.headers.origin || event.headers.Origin)) || '');
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: h, body: '' };
  if (event.httpMethod !== 'POST') return resp(h, 405, { ok: false, erro: 'Use POST.' });

  const v = await validarSessao(event);
  if (!v.ok) return resp(h, v.status, { ok: false, erro: v.erro, sessao_invalida: v.status === 401 });

  let b = {};
  try { b = JSON.parse(event.body || '{}') || {}; } catch (e) { return resp(h, 400, { ok: false, erro: 'Corpo inválido.' }); }

  let esc;
  try { esc = await escopo(v.usuario); } catch (e) { return resp(h, 503, { ok: false, erro: 'Não consegui conferir seu acesso agora.' }); }
  if (!esc) return resp(h, 403, { ok: false, erro: 'Seu usuário não recebe alertas de atraso. Fale com a gerência.' });

  const filtroCidade = esc.todas ? '' : '&cidade=in.(' + esc.cidades.map(encodeURIComponent).join(',') + ')';
  const acao = String(b.acao || 'listar');

  try {
    if (acao === 'listar') {
      const agora = Date.now();
      const [config, abertos, exec, contagem] = await Promise.all([
        lerConfig(),
        supa('alertas_atraso_estado?select=cidade,corrida_id,status,status_machine,desde,condutor,cliente,alertado_em,visto_nome,visto_em&alertado_em=not.is.null' + filtroCidade + '&order=desde.asc&limit=300'),
        supa('alertas_atraso_execucoes?select=rodou_em,erros&order=rodou_em.desc&limit=1'),
        supa('alertas_atraso_estado?select=cidade' + filtroCidade + '&limit=5000'),
      ]);
      const rotulo = {};
      const limite = {};
      config.forEach((c) => { rotulo[c.status] = c.rotulo; limite[c.status] = c.minutos; });
      const alertas = (abertos || []).map((a) => ({
        cidade: a.cidade,
        cidade_nome: nomeCidade(a.cidade),
        corrida_id: a.corrida_id,
        status: a.status,
        status_rotulo: rotulo[a.status] || a.status,
        desde: a.desde,
        minutos: Math.floor((agora - Date.parse(a.desde)) / 60000),
        limite: limite[a.status] || null,
        condutor: a.condutor,
        cliente: a.cliente,
        visto_nome: a.visto_nome,
        visto_em: a.visto_em,
      }));
      const ultima = Array.isArray(exec) && exec[0];
      const errosMonitor = ultima && ultima.erros ? Object.keys(ultima.erros).filter((k) => k !== '_banco' && (esc.todas || esc.cidades.indexOf(k) >= 0)).map(nomeCidade) : [];
      return resp(h, 200, {
        ok: true,
        agora: new Date(agora).toISOString(),
        alertas,
        monitorando: Array.isArray(contagem) ? contagem.length : null,
        monitor: ultima ? { rodou_em: ultima.rodou_em, atrasado: agora - Date.parse(ultima.rodou_em) > 4 * 60000, cidades_com_erro: errosMonitor } : null,
        config: config.map((c) => ({ status: c.status, rotulo: c.rotulo, minutos: c.minutos, ativo: c.ativo !== false })),
        eu: { nome: esc.nome, todas: esc.todas, cidades: esc.todas ? cidadesMonitoradas().map(nomeCidade) : esc.cidades.map(nomeCidade), configura: esc.configura },
      });
    }

    if (acao === 'visto') {
      const cidade = slugCidade(b.cidade);
      const id = limpaId(b.corrida_id);
      if (!cidade || !id) return resp(h, 400, { ok: false, erro: 'Alerta inválido.' });
      if (!esc.todas && esc.cidades.indexOf(cidade) < 0) return resp(h, 403, { ok: false, erro: 'Essa cidade não é sua.' });
      const quando = new Date().toISOString();
      const q = 'cidade=eq.' + encodeURIComponent(cidade) + '&corrida_id=eq.' + encodeURIComponent(id);
      await supa('alertas_atraso_estado?' + q + '&alertado_em=not.is.null', {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ visto_por: v.usuario.pessoa_id, visto_nome: String(esc.nome).slice(0, 80), visto_em: quando }),
      });
      await supa('alertas_atraso_log?' + q + '&resolvido_em=is.null&visto_em=is.null', {
        method: 'PATCH', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ visto_nome: String(esc.nome).slice(0, 80), visto_em: quando }),
      });
      return resp(h, 200, { ok: true });
    }

    if (acao === 'config') {
      if (!esc.configura) return resp(h, 403, { ok: false, erro: 'Só diretoria e gerência mudam os limites.' });
      const limites = b.limites && typeof b.limites === 'object' ? b.limites : {};
      const atuais = await lerConfig();
      let mudou = 0;
      for (const c of atuais) {
        const n = limites[c.status];
        if (!n || typeof n !== 'object') continue;
        const minutos = Math.round(Number(n.minutos));
        if (!Number.isFinite(minutos) || minutos < 1 || minutos > 240) return resp(h, 400, { ok: false, erro: 'Limite de "' + c.rotulo + '" precisa ser entre 1 e 240 minutos.' });
        await supa('alertas_atraso_config?status=eq.' + encodeURIComponent(c.status), {
          method: 'PATCH', headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ minutos, ativo: n.ativo !== false, atualizado_por: String(esc.nome).slice(0, 80), atualizado_em: new Date().toISOString() }),
        });
        mudou++;
      }
      return resp(h, 200, { ok: true, mudou });
    }

    return resp(h, 400, { ok: false, erro: 'Ação desconhecida.' });
  } catch (e) {
    console.error('[alertas-atraso]', e.message);
    return resp(h, 500, { ok: false, erro: 'Falha ao ler os alertas. Tente de novo em instantes.' });
  }
};
