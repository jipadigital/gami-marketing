// netlify/lib/alertas-atraso.js
// Peças comuns do ALERTA DE ATRASO DE ENTREGAS (03/12/2026).
// Usado pelo monitor agendado (alertas-atraso-check.js) e pela API da extensão (alertas-atraso.js).
// Tabelas (docs/alertas-atraso.sql) são fechadas: só a service key mexe.
'use strict';

const { SUPA_URL, chaveServico } = require('./sessao');
const { credenciais } = require('./machine-api');

// Cidades ENCERRADAS (mesma lista do disparo). Mesmo com chave no env, não monitora.
const CIDADES_EXCLUIDAS = ['cuiaba', 'vitoria'];

const STATUS_PADRAO = [
  { status: 'pendente', rotulo: 'Pendente (sem motoboy)', ordem: 1, minutos: 15, ativo: true },
  { status: 'a_caminho', rotulo: 'A caminho da coleta', ordem: 2, minutos: 15, ativo: true },
  { status: 'em_coleta', rotulo: 'Em coleta (no local)', ordem: 3, minutos: 15, ativo: true },
  { status: 'entregando', rotulo: 'Entregando', ordem: 4, minutos: 15, ativo: true },
];

function slugCidade(nome) {
  return String(nome || '').toLowerCase().trim().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Cidades com credencial Machine completa no env (api-key + usuário + senha), sem as encerradas.
function cidadesMonitoradas() {
  return Object.keys(process.env)
    .filter((k) => /^MACHINE_API_KEY_[A-Z0-9_]+$/.test(k))
    .map((k) => k.replace('MACHINE_API_KEY_', '').toLowerCase().replace(/_/g, '-'))
    .filter((slug) => !!credenciais(slug))
    .filter((slug) => CIDADES_EXCLUIDAS.indexOf(slug) < 0)
    .filter((v, i, a) => a.indexOf(v) === i)
    .sort();
}

function nomeCidade(slug) {
  const MAPA = {
    'sao-luis': 'São Luís', 'joao-pessoa': 'João Pessoa', maceio: 'Maceió', 'campo-grande': 'Campo Grande',
    fortaleza: 'Fortaleza', recife: 'Recife', natal: 'Natal', aracaju: 'Aracaju', teresina: 'Teresina',
  };
  return MAPA[slug] || String(slug || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// ---- Supabase (service key) -------------------------------------------------
async function supa(path, opts) {
  const k = chaveServico();
  if (!k) throw new Error('Servidor sem chave do banco.');
  const o = opts || {};
  const headers = Object.assign({ apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }, o.headers || {});
  const r = await fetch(SUPA_URL + '/rest/v1/' + path, { method: o.method || 'GET', headers, body: o.body });
  const txt = await r.text();
  if (!r.ok) throw new Error('Banco ' + r.status + ': ' + txt.slice(0, 200));
  if (!txt) return null;
  try { return JSON.parse(txt); } catch (e) { return null; }
}

async function lerConfig() {
  try {
    const rows = await supa('alertas_atraso_config?select=status,rotulo,ordem,minutos,ativo,atualizado_por,atualizado_em&order=ordem.asc');
    if (Array.isArray(rows) && rows.length) return rows;
  } catch (e) { /* tabela ainda não criada: usa o padrão */ }
  return STATUS_PADRAO.map((s) => Object.assign({}, s));
}

module.exports = { CIDADES_EXCLUIDAS, STATUS_PADRAO, slugCidade, cidadesMonitoradas, nomeCidade, supa, lerConfig };
