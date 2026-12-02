/* ============================================================
   ✅ FINANCEIRO v14: FECHAMENTO DO MÊS (checklist + trava do mês fechado)
   As checagens automáticas vêm do servidor; aqui só tela. Autorização é toda no servidor.
   ============================================================ */
(function(){
'use strict';
var U = window._FINUI; if(!U){ console.error('financeiro-ui-fech: carregue financeiro-ui.js antes'); return; }
var api = U.api, esc = U.esc, moeda = U.moeda, dataBR = U.dataBR, dataHoraBR = U.dataHoraBR, nome = U.nome, hoje = U.hoje, pode = U.pode, toast = U.toast, $ = U.$;
var F = window._FIN;
var T = window._FIN_TELAS = window._FIN_TELAS || {};
var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function mesAnterior(){ var h = hoje(), y = +h.slice(0, 4), m = +h.slice(5, 7) - 1; if(m < 1){ m = 12; y--; } return y + '-' + String(m).padStart(2, '0'); }
function nomeMes(ym){ return MESES[+ym.slice(5, 7) - 1] + '/' + ym.slice(0, 4); }
function css(){
  if($('fin-css-fech')) return;
  var s = document.createElement('style'); s.id = 'fin-css-fech';
  s.textContent = '.fc-t{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border:1px solid var(--border);border-radius:11px;margin-bottom:8px;background:var(--surface)}' +
    '.fc-t.ok{border-color:rgba(29,158,117,.45);background:rgba(29,158,117,.05)}.fc-ic{font-size:20px;line-height:1}.fc-b{flex:1;min-width:0}' +
    '.fc-tt{font-weight:700;font-size:14px}.fc-pend{display:inline-block;margin-top:4px;padding:2px 8px;border-radius:9px;font-size:12px;font-weight:700}' +
    '.fc-pend.r{background:rgba(192,57,43,.12);color:#C0392B}.fc-pend.g{background:rgba(29,158,117,.12);color:#1D9E75}' +
    '.fc-bar{height:10px;border-radius:6px;background:var(--surface2);overflow:hidden;margin:6px 0 2px}.fc-bar i{display:block;height:100%;background:#1D9E75}' +
    '.fc-acoes{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}' +
    '.fc-cids{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}.fc-cid{padding:6px 11px;border-radius:20px;border:1px solid var(--border);font-size:12px;cursor:pointer;background:var(--surface)}' +
    '.fc-cid.on{background:#0E7AB8;border-color:#0E7AB8;color:#fff;font-weight:700}.fc-cid.f{border-color:rgba(29,158,117,.5)}' +
    '.fc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px}.fc-gc{padding:11px 13px;border:1px solid var(--border);border-radius:11px;cursor:pointer;background:var(--surface)}' +
    '.fc-gc:hover{box-shadow:0 0 0 2px #0E7AB8}.fc-gc.f{border-color:rgba(29,158,117,.5);background:rgba(29,158,117,.05)}';
  document.head.appendChild(s);
}

// meses para o seletor (13 últimos) e as cidades (chips): "Todas" + uma por cidade
function opcoesMes(){ var o = [], h0 = hoje(), y = +h0.slice(0, 4), m = +h0.slice(5, 7); for(var k = 0; k < 13; k++){ o.push(y + '-' + String(m).padStart(2, '0')); m--; if(m < 1){ m = 12; y--; } } return o; }
function topo(ym, hist, cidades, un){
  var h = '<div class="fin-row" style="justify-content:space-between;margin-bottom:10px"><div class="fin-row"><b style="font-size:16px">Fechamento do mês</b>' +
    '<select class="fin-in" id="fc-mes" style="max-width:220px">' + opcoesMes().map(function(o){ return '<option value="' + o + '"' + (o === ym ? ' selected' : '') + '>' + nomeMes(o) + (hist[o] === 'fechado' ? ' 🔒' : '') + '</option>'; }).join('') + '</select></div></div>';
  h += '<div class="fc-cids"><div class="fc-cid' + (!un ? ' on' : '') + '" data-un="">🏢 Todas</div>' + (cidades || []).map(function(c){
    return '<div class="fc-cid' + (String(un) === String(c.id) ? ' on' : '') + (c.status === 'fechado' ? ' f' : '') + '" data-un="' + c.id + '">' + (c.status === 'fechado' ? '🔒 ' : '') + esc(curto(c.nome)) + '</div>'; }).join('') + '</div>';
  return h;
}
function curto(n){ return String(n || '').replace(/^Gam[iy]\s+(Delivery\s+)?/i, ''); }
function ligarTopo(el){
  $('fc-mes').onchange = function(){ F.fech_mes = this.value; T.fechamento(el); };
  el.querySelectorAll('.fc-cid').forEach(function(c){ c.onclick = function(){ F.fech_un = c.getAttribute('data-un') || null; T.fechamento(el); }; });
}

T.fechamento = async function(el){
  css();
  var ym = F.fech_mes || mesAnterior();
  el.innerHTML = '<div class="fin-vazio">Carregando o fechamento de ' + esc(nomeMes(ym)) + '...</div>';
  // as cidades vêm sempre da visão "Todas" (rápida); o checklist só da cidade escolhida
  var todas;
  try { todas = await api('fech_ver', { mes: ym }); } catch(e){ el.innerHTML = '<div class="fin-erro">' + esc(e.message) + '</div>'; return; }
  F.fech_cidades = todas.cidades;
  if(!F.fech_un || !todas.cidades.some(function(c){ return String(c.id) === String(F.fech_un); })){ F.fech_un = null; return telaTodas(el, ym, todas); }
  el.innerHTML = topo(ym, {}, todas.cidades, F.fech_un) + '<div class="fin-vazio">Calculando o checklist...</div>'; ligarTopo(el);
  var d;
  try { d = await api('fech_ver', { mes: ym, unidade: Number(F.fech_un) }); } catch(e){ el.innerHTML = '<div class="fin-erro">' + esc(e.message) + '</div>'; return; }
  var un = d.unidade.id, nomeCid = curto(d.unidade.nome);
  var feitas = d.tarefas.filter(function(t){ return t.concluida; }).length, tot = d.tarefas.length, fechado = d.status === 'fechado';
  var hist = {}; (d.historico || []).forEach(function(x){ hist[String(x.mes).slice(0, 7)] = x.status; });
  var h = topo(ym, hist, todas.cidades, un) + '<div class="fin-row" style="justify-content:space-between;margin-bottom:10px"><b style="font-size:15px">' + esc(d.unidade.nome) + '</b>' +
    (fechado ? '<span class="fin-chip" style="background:rgba(29,158,117,.15);color:#1D9E75;font-size:13px">🔒 Fechado por ' + esc(nome(d.info.fechado_por)) + ' em ' + esc(dataHoraBR(d.info.fechado_em)) + '</span>'
             : '<span class="fin-chip" style="background:rgba(214,137,16,.15);color:#B7791F;font-size:13px">Aberto</span>') + '</div>';
  h += '<div class="fin-card" style="margin-bottom:10px"><div class="fin-row" style="justify-content:space-between"><b>' + feitas + ' de ' + tot + ' itens concluídos</b><span class="fin-sub">' + esc(dataBR(d.mes)) + ' a ' + esc(dataBR(d.fim)) + '</span></div>' +
    '<div class="fc-bar"><i style="width:' + Math.round(feitas / tot * 100) + '%"></i></div>' +
    '<div class="fin-sub">' + (fechado ? 'Cidade fechada neste mês: ninguém lança, edita, cancela ou dá baixa de ' + esc(nomeCid) + ' com data neste mês. Para mudar algo, a gestora reabre (fica registrado e vira alerta).'
      : 'Só o que é de ' + esc(nomeCid) + ': lançamentos com esta cidade e as contas bancárias dela. Os itens com ⚙️ ficam verdes sozinhos quando zeram. Com tudo concluído, a gestora fecha a cidade.') + '</div></div>';
  d.tarefas.forEach(function(t){
    var ch = t.check, pend = ch && ch.pendencias > 0;
    h += '<div class="fc-t' + (t.concluida ? ' ok' : '') + '"><div class="fc-ic">' + (t.concluida ? '✅' : '⏳') + '</div><div class="fc-b">' +
      '<div class="fc-tt">' + (t.auto ? '⚙️ ' : '') + esc(t.titulo) + '</div><div class="fin-sub">' + esc(t.ajuda) + '</div>' +
      (t.auto && ch ? '<span class="fc-pend ' + (pend ? 'r' : 'g') + '">' + (pend ? ch.pendencias + ' pendência(s)' + (ch.valor ? ' · ' + moeda(ch.valor) : '') : 'nada pendente') + '</span>' +
        (pend && ch.detalhe ? '<div class="fin-sub" style="margin-top:4px">' + ch.detalhe.map(esc).join(' · ') + '</div>' : '') : '') +
      (t.status !== 'pendente' ? '<div class="fin-sub" style="margin-top:4px">' + (t.status === 'feito' ? 'Marcado como feito' : 'Não se aplica') + ' por <b>' + esc(nome(t.feito_por)) + '</b>' + (t.feito_em ? ' em ' + esc(dataHoraBR(t.feito_em)) : '') + (t.obs ? ': ' + esc(t.obs) : '') + '</div>' : '') +
      '<div class="fc-acoes">' + (t.ir ? '<button class="fin-bt" data-ir="' + esc(t.codigo) + '">Abrir</button>' : '') +
      (!fechado && pode(t.quem || 'conferente') ? (t.status === 'pendente' ? (t.ok_auto ? '' : '<button class="fin-bt ok" data-st="feito" data-c="' + esc(t.codigo) + '">' + (t.auto && pend ? 'Revisado, pode ficar assim' : 'Marcar como feito') + '</button>') +
        '<button class="fin-bt" data-st="nao_se_aplica" data-c="' + esc(t.codigo) + '">Não se aplica</button>' : '<button class="fin-bt" data-st="pendente" data-c="' + esc(t.codigo) + '">Voltar a pendente</button>') : '') +
      (t.quem === 'gestor' ? '<span class="fin-sub">marcado pela gestora</span>' : '') + '</div></div></div>';
  });
  if(pode('gestor')) h += '<div class="fin-row" style="justify-content:flex-end;margin-top:12px">' + (fechado ? (d.empresa_fechada ? '<span class="fin-sub">Para reabrir esta cidade, reabra antes o mês da empresa (em Todas).</span>' : '<button class="fin-bt sus" id="fc-reabrir">Reabrir ' + esc(nomeCid) + '</button>')
      : '<button class="fin-bt pri" id="fc-fechar"' + (d.pode_fechar ? '' : ' disabled title="Conclua todos os itens (e espere o mês terminar)"') + '>🔒 Fechar ' + esc(nomeCid) + ' em ' + esc(nomeMes(ym)) + '</button>') + '</div>';
  el.innerHTML = h; ligarTopo(el);
  var fim = d.fim, ini = d.mes;
  el.querySelectorAll('[data-ir]').forEach(function(b){ b.onclick = function(){
    var c = b.getAttribute('data-ir'), t = d.tarefas.filter(function(x){ return x.codigo === c; })[0];
    if(c === 'pagar_em_dia') F.lista_pagar = { situacao: ['pendente', 'atrasado'], origem: 'aqui', venc_de: ini, venc_ate: fim, unidade_id: String(un) };
    if(c === 'receber_revisado') F.lista_receber = { situacao: ['pendente', 'atrasado'], origem: 'aqui', venc_de: ini, venc_ate: fim, unidade_id: String(un) };
    if(c === 'comprovantes') F.lista_pagar = { situacao: ['pago'], origem: 'aqui', pag_de: ini, pag_ate: fim, anexo: 'nao', unidade_id: String(un) };
    if(c === 'classificados') F.lista_pagar = { situacao: [], origem: 'aqui', comp_de: ini, comp_ate: fim, unidade_id: String(un) };
    if(c === 'folha_impostos') F.lista_pagar = { situacao: [], origem: 'aqui', comp_de: ini, comp_ate: fim, unidade_id: String(un) };
    U.irPara(t.ir);
  }; });
  el.querySelectorAll('[data-st]').forEach(function(b){ b.onclick = async function(){
    var c = b.getAttribute('data-c'), st = b.getAttribute('data-st'), t = d.tarefas.filter(function(x){ return x.codigo === c; })[0], obs = '';
    if(st === 'nao_se_aplica' || (st === 'feito' && t.auto && t.check && t.check.pendencias > 0)){
      obs = await U.pedirTexto({ titulo: st === 'nao_se_aplica' ? 'Por que não se aplica neste mês?' : 'Por que pode ficar assim?', ajuda: st === 'feito' ? 'Ainda há ' + t.check.pendencias + ' pendência(s). Explique (ex.: inadimplência real, já cobrada).' : '', min: 10 });
      if(!obs) return;
    } else if(st === 'feito'){ obs = await U.pedirTexto({ titulo: 'Observação (opcional)', ajuda: 'Pode deixar em branco.' }); if(obs === null) return; }
    b.disabled = true;
    try { await api('fech_tarefa', { mes: ym, unidade: un, codigo: c, status: st, obs: obs || '' }); T.fechamento(el); } catch(e){ toast(e.message, 'erro'); b.disabled = false; }
  }; });
  if($('fc-fechar')) $('fc-fechar').onclick = async function(){
    if(!confirm('Fechar ' + nomeCid + ' em ' + nomeMes(ym) + '? Depois disso ninguém lança, edita ou dá baixa de ' + nomeCid + ' com data neste mês (só reabrindo, com motivo).')) return;
    var b = this; b.disabled = true;
    try { await api('fech_fechar', { mes: ym, unidade: un }); toast(nomeCid + ' fechada em ' + nomeMes(ym)); T.fechamento(el); } catch(e){ toast(e.message, 'erro'); b.disabled = false; }
  };
  if($('fc-reabrir')) $('fc-reabrir').onclick = async function(){
    var mo = await U.pedirTexto({ titulo: 'Reabrir ' + nomeCid + ' em ' + nomeMes(ym), ajuda: 'Fica registrado com o seu nome e vira um alerta. O que precisa ser corrigido?', min: 10 }); if(!mo) return;
    try { await api('fech_reabrir', { mes: ym, unidade: un, motivo: mo }); toast(nomeCid + ' reaberta'); T.fechamento(el); } catch(e){ toast(e.message, 'erro'); }
  };
};

// 🏢 TODAS: as cidades lado a lado e o fechamento da empresa
function telaTodas(el, ym, d){
  var hist = {}; (d.historico || []).forEach(function(x){ hist[String(x.mes).slice(0, 7)] = x.status; });
  var fechado = d.status === 'fechado', cids = d.cidades, nf = cids.filter(function(c){ return c.status === 'fechado'; }).length, E = d.empresa;
  var h = topo(ym, hist, cids, null);
  h += '<div class="fin-card" style="margin-bottom:10px"><div class="fin-row" style="justify-content:space-between"><b>' + nf + ' de ' + cids.length + ' cidades fechadas</b>' +
    (fechado ? '<span class="fin-chip" style="background:rgba(29,158,117,.15);color:#1D9E75;font-size:13px">🔒 Empresa fechada por ' + esc(nome(d.info.fechado_por)) + ' em ' + esc(dataHoraBR(d.info.fechado_em)) + '</span>'
             : '<span class="fin-chip" style="background:rgba(214,137,16,.15);color:#B7791F;font-size:13px">Empresa aberta</span>') + '</div>' +
    '<div class="fc-bar"><i style="width:' + Math.round(nf / Math.max(cids.length, 1) * 100) + '%"></i></div>' +
    '<div class="fin-sub">Cada cidade confere e fecha o próprio mês (clique nela). Quando todas estiverem fechadas, a gestora fecha o mês da empresa: aí trava tudo, inclusive o que não tem cidade.</div></div>';
  h += '<div class="fc-grid">' + cids.map(function(c){
    return '<div class="fc-gc' + (c.status === 'fechado' ? ' f' : '') + '" data-un="' + c.id + '"><div class="fin-row" style="justify-content:space-between"><b>' + esc(curto(c.nome)) + '</b><span>' + (c.status === 'fechado' ? '🔒' : '⏳') + '</span></div>' +
      '<div class="fin-sub" style="margin-top:4px">' + (c.status === 'fechado' ? 'Fechada por ' + esc(nome(c.fechado_por)) + ' em ' + esc(dataBR(String(c.fechado_em).slice(0, 10))) : (c.marcadas ? c.marcadas + ' item(ns) marcado(s) · abrir checklist' : 'Abrir checklist')) +
      (c.status !== 'fechado' && c.motivo_reabertura ? '<br>Reaberta: ' + esc(c.motivo_reabertura) : '') + '</div></div>';
  }).join('') + '</div>';
  var pend = [];
  if(E.lanc_sem_cidade) pend.push('<b>' + E.lanc_sem_cidade + ' lançamento(s) do mês sem cidade</b>: coloque a cidade (ou o rateio) antes de fechar a empresa. <a href="#" id="fc-semcid">ver</a>');
  if(E.contas_sem_cidade.length) pend.push('<b>Contas bancárias sem cidade</b>: ' + E.contas_sem_cidade.map(esc).join(', ') + '. Os extratos delas não entram no checklist de nenhuma cidade: ligue a uma cidade ou desative em Cadastros.');
  if(pend.length) h += '<div class="fin-card" style="margin-top:12px;border-color:rgba(214,137,16,.5)"><b>Da empresa toda</b>' + pend.map(function(x){ return '<div class="fin-sub" style="margin-top:6px">⚠️ ' + x + '</div>'; }).join('') + '</div>';
  if(pode('gestor')) h += '<div class="fin-row" style="justify-content:flex-end;margin-top:12px">' + (fechado ? '<button class="fin-bt sus" id="fc-reabrir-emp">Reabrir o mês da empresa</button>'
      : '<button class="fin-bt pri" id="fc-fechar-emp"' + (d.pode_fechar ? '' : ' disabled title="Feche todas as cidades e coloque cidade em todo lançamento do mês"') + '>🔒 Fechar a empresa em ' + esc(nomeMes(ym)) + '</button>') + '</div>';
  el.innerHTML = h; ligarTopo(el);
  el.querySelectorAll('.fc-gc').forEach(function(c){ c.onclick = function(){ F.fech_un = c.getAttribute('data-un'); T.fechamento(el); }; });
  if($('fc-semcid')) $('fc-semcid').onclick = function(e){ e.preventDefault(); F.lista_pagar = { situacao: [], origem: 'aqui', comp_de: d.mes, comp_ate: d.fim, unidade_id: 'sem' }; U.irPara('pagar_lista'); };
  if($('fc-fechar-emp')) $('fc-fechar-emp').onclick = async function(){
    if(!confirm('Fechar a empresa em ' + nomeMes(ym) + '? Trava o mês inteiro, inclusive lançamentos sem cidade (só reabrindo, com motivo).')) return;
    var b = this; b.disabled = true;
    try { await api('fech_fechar', { mes: ym }); toast(nomeMes(ym) + ' fechado na empresa'); T.fechamento(el); } catch(e){ toast(e.message, 'erro'); b.disabled = false; }
  };
  if($('fc-reabrir-emp')) $('fc-reabrir-emp').onclick = async function(){
    var mo = await U.pedirTexto({ titulo: 'Reabrir ' + nomeMes(ym) + ' na empresa', ajuda: 'As cidades continuam fechadas; depois reabra a cidade que precisa de correção. Fica registrado e vira alerta.', min: 10 }); if(!mo) return;
    try { await api('fech_reabrir', { mes: ym, motivo: mo }); toast('Mês da empresa reaberto'); T.fechamento(el); } catch(e){ toast(e.message, 'erro'); }
  };
}
})();
