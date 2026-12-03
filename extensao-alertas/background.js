// Service worker da extensão: único lugar que fala com o servidor Gâmi.
// - guarda a sessão que o painel passou (content-gami.js)
// - busca os alertas (aba da Machine pede a cada 20s; alarme de 1 min cobre quando não tem aba aberta)
// - número no ícone + notificação do Windows quando chega alerta novo
var API = 'https://gami-marketing.netlify.app/.netlify/functions/alertas-atraso';
var PAINEL = 'https://gami-marketing.netlify.app/';
var CACHE_MS = 15000;
var emVoo = null;

function lerLocal(k) { return new Promise(function (ok) { chrome.storage.local.get(k, function (r) { ok(r[k]); }); }); }
function gravarLocal(o) { return new Promise(function (ok) { chrome.storage.local.set(o, ok); }); }
function lerSessaoMem(k) { return new Promise(function (ok) { chrome.storage.session.get(k, function (r) { ok(r[k]); }); }); }
function gravarSessaoMem(o) { return new Promise(function (ok) { chrome.storage.session.set(o, ok); }); }

async function chamar(corpo) {
  var s = await lerLocal('sessao');
  if (!s || !s.user || !s.token) return { semSessao: true };
  var r;
  try {
    r = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Gami-User': s.user, 'X-Gami-Token': s.token },
      body: JSON.stringify(corpo),
    });
  } catch (e) {
    return { erro: 'Sem conexão com o painel Gâmi.' };
  }
  var j = await r.json().catch(function () { return {}; });
  if (r.status === 401) {
    await gravarLocal({ sessao: null });
    return { semSessao: true, erro: j.erro || 'Sessão expirada.' };
  }
  if (!r.ok || !j.ok) return { erro: j.erro || ('Erro ' + r.status), proibido: r.status === 403 };
  return j;
}

async function atualizarIcone(d) {
  var n = d && d.alertas ? d.alertas.filter(function (a) { return !a.visto_nome; }).length : 0;
  var texto = d && d.semSessao ? '!' : n ? String(n) : '';
  chrome.action.setBadgeText({ text: texto });
  chrome.action.setBadgeBackgroundColor({ color: d && d.semSessao ? '#64748B' : '#DC2626' });
}

async function notificarNovos(d) {
  if (!d || !d.alertas) return;
  var ja = (await lerSessaoMem('notificados')) || {};
  var novos = d.alertas.filter(function (a) { return !a.visto_nome && !ja[a.cidade + '|' + a.corrida_id + '|' + a.status + '|' + a.desde]; });
  var agoraVivos = {};
  d.alertas.forEach(function (a) { var k = a.cidade + '|' + a.corrida_id + '|' + a.status + '|' + a.desde; agoraVivos[k] = 1; });
  novos.slice(0, 5).forEach(function (a) {
    chrome.notifications.create('atraso-' + a.cidade + '-' + a.corrida_id + '-' + Date.now(), {
      type: 'basic',
      iconUrl: 'icon128.png',
      title: 'Atraso · ' + a.cidade_nome,
      message: 'Corrida ' + a.corrida_id + ': ' + a.status_rotulo + ' há ' + a.minutos + ' min' + (a.condutor ? ' · ' + a.condutor : ''),
      priority: 2,
    });
  });
  if (novos.length > 5) {
    chrome.notifications.create('atraso-mais-' + Date.now(), { type: 'basic', iconUrl: 'icon128.png', title: 'Atrasos', message: 'E mais ' + (novos.length - 5) + ' corridas atrasadas.', priority: 2 });
  }
  await gravarSessaoMem({ notificados: agoraVivos });
}

async function buscar(forcar) {
  if (!forcar) {
    var c = await lerSessaoMem('ultimo');
    if (c && Date.now() - c.em < CACHE_MS) return c.dados;
  }
  if (emVoo) return emVoo;
  emVoo = (async function () {
    var d = await chamar({ acao: 'listar' });
    await gravarSessaoMem({ ultimo: { em: Date.now(), dados: d } });
    await atualizarIcone(d);
    await notificarNovos(d);
    return d;
  })();
  try { return await emVoo; } finally { emVoo = null; }
}

chrome.runtime.onMessage.addListener(function (msg, sender, responder) {
  if (!msg || !msg.tipo) return false;
  if (msg.tipo === 'sessao') {
    // só aceita sessão vinda do content script do painel Gâmi
    if (!sender.url || sender.url.indexOf(PAINEL) !== 0) return false;
    gravarLocal({ sessao: msg.sessao || null }).then(function () { return buscar(true); }).then(function () { responder({ ok: true }); });
    return true;
  }
  if (msg.tipo === 'buscar') {
    buscar(!!msg.forcar).then(responder);
    return true;
  }
  if (msg.tipo === 'visto') {
    chamar({ acao: 'visto', cidade: String(msg.cidade || ''), corrida_id: String(msg.corrida_id || '') })
      .then(function () { return buscar(true); })
      .then(responder);
    return true;
  }
  if (msg.tipo === 'abrirPainel') {
    chrome.tabs.create({ url: PAINEL + (msg.pagina === 'alertas' ? 'alertas.html' : '') });
    return false;
  }
  return false;
});

function garantirAlarme() { chrome.alarms.create('poll', { periodInMinutes: 1 }); }
chrome.runtime.onInstalled.addListener(garantirAlarme);
chrome.runtime.onStartup.addListener(garantirAlarme);
chrome.alarms.onAlarm.addListener(function (a) { if (a.name === 'poll') buscar(false); });
chrome.notifications.onClicked.addListener(function (id) { chrome.notifications.clear(id); });
