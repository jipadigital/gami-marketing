(function(){
'use strict';
var U = window._FINUI; if(!U) return;
var api = U.api, esc = U.esc, moeda = U.moeda, dataBR = U.dataBR, dataHoraBR = U.dataHoraBR, nome = U.nome, hoje = U.hoje, $ = U.$;
var F = window._FIN;
var T = window._FIN_TELAS = window._FIN_TELAS || {};

function css(){
  if($('pf-css')) return;
  var s = document.createElement('style'); s.id = 'pf-css';
  s.textContent = [
    '#fin-root{--pf-acc:#0E7AB8;--pf-acc-l:#E6F6FE;--pf-pos:#13795B;--pf-neg:#C0392B;--pf-warn:#94600F;--pf-off:#5F7896}',
    '[data-theme="dark"] #fin-root{--pf-acc:#4FC3F0;--pf-acc-l:rgba(26,184,240,.14);--pf-pos:#3CCB9A;--pf-neg:#F07170;--pf-warn:#E0A84A;--pf-off:#A6B3C2}',
    '.pf-nota{font-size:12.5px;line-height:1.5;color:var(--text2);margin:0 0 14px}',
    '.pf-barra{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:0 0 16px}',
    '.pf-barra select,.pf-barra input{height:36px;padding:0 10px;border-radius:8px;border:1px solid var(--border2);background:var(--surface);color:var(--text);font:inherit;font-size:13px}',
    '.pf-barra label{font-size:12px;font-weight:600;color:var(--text2);margin-left:4px}',
    '.pf-seg{display:inline-flex;border:1px solid var(--border2);border-radius:8px;overflow:hidden}',
    '.pf-seg button{height:34px;padding:0 12px;border:0;background:var(--surface);color:var(--text2);font:inherit;font-size:13px;font-weight:600;cursor:pointer}',
    '.pf-seg button+button{border-left:1px solid var(--border2)}',
    '.pf-seg button.on{background:var(--pf-acc-l);color:var(--pf-acc)}',
    '.pf-bt{height:36px;padding:0 16px;border-radius:8px;border:1px solid var(--pf-acc);background:var(--pf-acc);color:#fff;font:inherit;font-size:13px;font-weight:600;cursor:pointer}',
    '.pf-bt.sec{background:var(--surface);color:var(--text);border-color:var(--border2)}',
    '.pf-bt:disabled{opacity:.55;cursor:default}',
    '.pf-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:0 0 14px}',
    '.pf-kpi{--t:var(--pf-acc);position:relative;overflow:hidden;background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:18px 18px 14px;box-shadow:0 1px 2px rgba(11,37,66,.04),0 6px 16px rgba(11,37,66,.05);display:flex;flex-direction:column;min-width:0}',
    '.pf-kpi::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;background:var(--t)}',
    '.pf-kpi.verde{--t:var(--pf-pos)}.pf-kpi.ambar{--t:var(--pf-warn)}.pf-kpi.verm{--t:var(--pf-neg)}.pf-kpi.cinza{--t:var(--pf-off)}',
    '.pf-kpi .pf-kt{display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0;min-height:36px}',
    '.pf-kpi .pf-kt small{font-size:13px;font-weight:600;color:var(--text2);line-height:1.3;min-width:0}',
    '.pf-kpi .pf-ic{flex:none;width:32px;height:32px;border-radius:50%;display:grid;place-items:center;color:var(--t);background:color-mix(in srgb,var(--t) 12%,transparent)}',
    '.pf-kpi .pf-ic svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}',
    '.pf-kpi strong{display:flex;align-items:baseline;gap:5px;font-size:26px;line-height:1.15;font-weight:700;color:var(--text);margin:10px 0 12px;font-variant-numeric:tabular-nums;letter-spacing:-.4px;white-space:nowrap}',
    '.pf-kpi strong em{font-style:normal;font-size:15px;font-weight:600;color:var(--text2);letter-spacing:0}',
    '.pf-kpi .pf-ks{display:block;margin-top:auto;padding-top:10px;border-top:1px solid var(--border);font-size:12.5px;line-height:1.45;color:var(--text2)}',
    '.pf-tabela{background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow-x:auto}',
    '.pf-tabela table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}',
    '.pf-tabela th{background:var(--surface2);color:var(--text2);font-size:12px;font-weight:600;text-align:left;padding:10px 12px;white-space:nowrap;border-bottom:1px solid var(--border)}',
    '.pf-tabela td{padding:9px 12px;border-bottom:1px solid var(--border);color:var(--text);vertical-align:top}',
    '.pf-tabela tbody tr:last-child td{border-bottom:0}',
    '.pf-tabela tbody tr:not(.pf-sem):hover td{background:var(--bg)}',
    '.pf-tabela .n{text-align:right;white-space:nowrap}',
    '.pf-tabela td small{display:block;font-size:11.5px;color:var(--text2);margin-top:1px}',
    '.pf-sem td{background:var(--bg);color:var(--text2);font-size:12px;font-weight:700;padding:8px 12px}',
    '.pf-m{color:var(--text2)}',
    '.pf-pos{color:var(--pf-pos)}',
    '.pf-chip{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}',
    '.pf-chip.ok{color:var(--pf-pos);background:color-mix(in srgb,var(--pf-pos) 12%,transparent)}',
    '.pf-chip.and{color:var(--pf-warn);background:color-mix(in srgb,var(--pf-warn) 12%,transparent)}',
    '.pf-chip.err{color:var(--pf-neg);background:color-mix(in srgb,var(--pf-neg) 11%,transparent)}',
    '.pf-chip.off{color:var(--pf-off);background:color-mix(in srgb,var(--pf-off) 12%,transparent)}',
    '.pf-vazio{padding:40px 16px;text-align:center;color:var(--text2);font-size:13px}',
    '.pf-erro{border:1px solid color-mix(in srgb,var(--pf-neg) 35%,transparent);background:color-mix(in srgb,var(--pf-neg) 7%,transparent);color:var(--pf-neg);border-radius:12px;padding:12px 14px;font-size:13px}',
    '.pf-rodape{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin:0 0 10px;font-size:12.5px;color:var(--text2)}',
    '.pf-mais{display:flex;justify-content:center;margin:12px 0 0}',
    '.pf-skel{display:grid;gap:12px}',
    '.pf-skel i{display:block;height:14px;border-radius:6px;background:linear-gradient(90deg,var(--surface2) 25%,var(--bg) 50%,var(--surface2) 75%);background-size:200% 100%;animation:pfsk 1.1s linear infinite}',
    '.pf-skel .k{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}',
    '.pf-skel .k i{height:94px;border-radius:12px}',
    '.pf-skel .t{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:14px 16px;display:grid;gap:14px}',
    '@keyframes pfsk{to{background-position:-200% 0}}'
  ].join('\n');
  document.head.appendChild(s);
}

function n(v){ return Number(v) || 0; }
function rs(c){ return moeda(n(c) / 100); }
function addDias(iso, d){ var t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); }
function curto(iso){ var s = String(iso || '').slice(0, 10).split('-'); return s.length === 3 ? s[2] + '/' + s[1] : '-'; }
function nada(){ return '<span class="pf-m">–</span>'; }
function esqueleto(kpis){
  var linhas = ''; for(var i = 0; i < 8; i++) linhas += '<i style="width:' + (92 - (i % 3) * 9) + '%"></i>';
  return '<div class="pf-skel">' + (kpis ? '<div class="k"><i></i><i></i><i></i><i></i></div>' : '') + '<div class="t">' + linhas + '</div></div>';
}
function erroEm(el, e){ el.innerHTML = '<div class="pf-erro">' + esc(e.message || e) + '</div>'; }
var IC = {
  sai: '<path d="M7 17 17 7M9 7h8v8"/>', entra: '<path d="M17 7 7 17M15 17H7V9"/>', pix: '<path d="M13 3 5 14h6l-1 7 8-11h-6l1-7z"/>',
  alerta: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>', x: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>', copia: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>'
};
function kpi(rotulo, valor, sub, tom, icone){
  var m = String(valor).match(/^([−-]?)\s*R\$\s*(.*)$/);
  var num = m ? '<em>' + m[1] + 'R$</em>' + m[2] : valor;
  return '<div class="pf-kpi' + (tom ? ' ' + tom : '') + '"><div class="pf-kt"><small>' + esc(rotulo) + '</small><span class="pf-ic"><svg viewBox="0 0 24 24" aria-hidden="true">' + (IC[icone] || IC.doc) + '</svg></span></div><strong>' + num + '</strong>' + (sub ? '<span class="pf-ks">' + String(sub).replace(/R\$\s/g, 'R$$\u00a0') + '</span>' : '') + '</div>';
}
function conta(v, um, varios){ return n(v).toLocaleString('pt-BR') + ' ' + (n(v) === 1 ? um : varios); }
function somar(lista, filtro){ var q = 0, v = 0, t = 0; lista.forEach(function(r){ if(filtro(r)){ q++; v += n(r.amountCents); t += n(r.feeCents); } }); return { q: q, v: v, t: t }; }

var ST = {
  concluido: ['Concluído', 'ok'], quitado: ['Quitado', 'ok'], recebido: ['Recebido', 'ok'],
  aberto: ['Aberto', 'and'], em_andamento: ['Em andamento', 'and'],
  rejeitado: ['Rejeitado', 'err'], falha: ['Falhou', 'err'],
  devolvido: ['Devolvido', 'off'], expirado: ['Expirado', 'off'], cancelado: ['Cancelado', 'off']
};
function chip(s){ var x = ST[s] || [s || '-', 'off']; return '<span class="pf-chip ' + x[1] + '">' + esc(x[0]) + '</span>'; }
var ORIGEM = { saque: 'Saque do motoboy', recarga: 'Recarga da empresa', pix: 'Pix' };
var NOTA = '<p class="pf-nota">Dados lidos da Prumo para conferência. Não substituem os lançamentos manuais e cada consulta fica registrada.</p>';

var CACHE_MS = 60000;
function consultar(acao, corpo){
  var k = acao + JSON.stringify(corpo || {});
  F.pfCache = F.pfCache || {};
  var c = F.pfCache[k]; if(c && Date.now() - c.t < CACHE_MS) return c.p;
  var p = api(acao, corpo);
  F.pfCache[k] = { t: Date.now(), p: p };
  p.catch(function(){ if(F.pfCache[k] && F.pfCache[k].p === p) delete F.pfCache[k]; });
  return p;
}
function filtroSemanal(){ return F.prumoSemanal = F.prumoSemanal || { ini: addDias(hoje(), -55), fim: hoje(), cidade: '' }; }
window._FIN_PRUMO_PRE = function(){
  cidades().catch(function(){});
  var f = filtroSemanal();
  consultar('prumo_semanal', { cidade: f.cidade || null, ini: f.ini, fim: f.fim }).catch(function(){});
};
function cidades(){
  if(F.prumoCidades) return Promise.resolve(F.prumoCidades);
  if(!F.prumoCidadesP) F.prumoCidadesP = api('prumo_cidades').then(function(j){
    F.prumoCidades = (j.cities || []).map(function(c){ return { id: c.centralId, nome: String(c.name || '').replace(/^Gami Delivery\s*/i, '') }; })
      .sort(function(a, b){ return a.nome.localeCompare(b.nome); });
    return F.prumoCidades;
  }, function(e){ F.prumoCidadesP = null; throw e; });
  return F.prumoCidadesP;
}
function nomeCidade(id, fallback){ var c = (F.prumoCidades || []).filter(function(x){ return x.id === id; })[0]; return c ? c.nome : String(fallback || '').replace(/^Gami Delivery\s*/i, ''); }
function optsCidades(lista, sel){ return '<option value="">Todas as cidades</option>' + lista.map(function(c){ return '<option value="' + esc(c.id) + '"' + (sel === c.id ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join(''); }
function periodo(f, idp, rotulo){
  return '<label for="' + idp + '-ini">' + esc(rotulo || 'Período') + '</label><input type="date" id="' + idp + '-ini" value="' + (f.ini || '') + '"><input type="date" id="' + idp + '-fim" value="' + (f.fim || '') + '" aria-label="até">';
}

T.prumo_semanal = async function(el){
  css();
  var f = filtroSemanal();
  el.innerHTML = NOTA + esqueleto(true);
  var lista, rows;
  try {
    var r = await Promise.all([cidades(), consultar('prumo_semanal', { cidade: f.cidade || null, ini: f.ini, fim: f.fim })]);
    lista = r[0]; rows = r[1].rows || [];
  } catch(e){ el.innerHTML = NOTA; var d = document.createElement('div'); el.appendChild(d); erroEm(d, e); return; }
  var dias = Math.round((Date.parse(f.fim) - Date.parse(f.ini)) / 864e5) + 1;
  var g = {}, tot = { prumo_saque: [0, 0, 0, 0], prumo_recarga: [0, 0, 0, 0], flyp_saque: [0, 0, 0, 0], flyp_recarga: [0, 0, 0, 0] };
  rows.forEach(function(r){
    var k = r.weekStart + '|' + r.centralId;
    var x = g[k] = g[k] || { semana: r.weekStart, cidade: nomeCidade(r.centralId, r.city) };
    var chave = r.source + '_' + r.kind; x[chave] = r;
    if(tot[chave]){ tot[chave][0] += n(r.count); tot[chave][1] += n(r.amountCents); tot[chave][2] += n(r.feeCents); tot[chave][3] += n(r.netCents); }
  });
  var linhas = Object.keys(g).map(function(k){ return g[k]; }).sort(function(a, b){ return a.semana < b.semana ? 1 : a.semana > b.semana ? -1 : a.cidade.localeCompare(b.cidade); });
  var qtd = function(v, um, varios){ return n(v).toLocaleString('pt-BR') + ' ' + (n(v) === 1 ? um : varios); };
  var h = NOTA + '<div class="pf-barra"><select id="ps-cid" aria-label="Cidade">' + optsCidades(lista, f.cidade) + '</select>' +
    '<div class="pf-seg"><button data-r="28"' + (dias === 28 && f.fim === hoje() ? ' class="on"' : '') + '>4 semanas</button><button data-r="56"' + (dias === 56 && f.fim === hoje() ? ' class="on"' : '') + '>8 semanas</button></div>' +
    periodo(f, 'ps') + '<button class="pf-bt" id="ps-ok">Aplicar</button></div>';
  h += '<div class="pf-kpis">' +
    kpi('Saques pagos pela Prumo', rs(tot.prumo_saque[1]), qtd(tot.prumo_saque[0], 'saque', 'saques') + ' · taxa ' + rs(tot.prumo_saque[2]) + '<br>Líquido aos motoboys ' + rs(tot.prumo_saque[3]), '', 'sai') +
    kpi('Recargas creditadas pela Prumo', rs(tot.prumo_recarga[1]), qtd(tot.prumo_recarga[0], 'recarga', 'recargas') + ' · taxa ' + rs(tot.prumo_recarga[2]), 'verde', 'entra') +
    kpi('Saques no FLYP', rs(tot.flyp_saque[1]), qtd(tot.flyp_saque[0], 'saque', 'saques') + ' · taxa ' + rs(tot.flyp_saque[2]), 'cinza', 'copia') +
    kpi('Recargas no FLYP', rs(tot.flyp_recarga[1]), qtd(tot.flyp_recarga[0], 'recarga', 'recargas'), 'cinza', 'copia') +
    '</div><p class="pf-nota">Semana de segunda a domingo, horário de Brasília, só valores concluídos. Saque conta pela data do pedido e recarga pela data do pagamento. As colunas FLYP mostram a cópia das transações do FLYP guardada pela Prumo.</p>';
  if(!linhas.length) h += '<div class="pf-tabela"><div class="pf-vazio">Nenhum saque ou recarga concluído no período.</div></div>';
  else {
    var cel = function(r, um, varios){ return r ? rs(r.amountCents) + '<small>' + qtd(r.count, um, varios) + '</small>' : nada(); };
    var semana = null, corpo = '';
    linhas.forEach(function(x){
      if(x.semana !== semana){ semana = x.semana; corpo += '<tr class="pf-sem"><td colspan="7">Semana de ' + curto(x.semana) + ' a ' + dataBR(addDias(x.semana, 6)) + '</td></tr>'; }
      var s = x.prumo_saque;
      corpo += '<tr><td>' + esc(x.cidade) + '</td><td class="n">' + cel(s, 'saque', 'saques') + '</td><td class="n">' + (s ? rs(s.feeCents) : nada()) + '</td><td class="n">' + (s ? rs(s.netCents) : nada()) + '</td>' +
        '<td class="n">' + cel(x.prumo_recarga, 'recarga', 'recargas') + '</td><td class="n">' + cel(x.flyp_saque, 'saque', 'saques') + '</td><td class="n">' + cel(x.flyp_recarga, 'recarga', 'recargas') + '</td></tr>';
    });
    h += '<div class="pf-tabela"><table><thead><tr><th>Cidade</th><th class="n">Saques Prumo</th><th class="n">Taxa</th><th class="n">Líquido aos motoboys</th><th class="n">Recargas Prumo</th><th class="n">Saques FLYP</th><th class="n">Recargas FLYP</th></tr></thead><tbody>' + corpo + '</tbody></table></div>';
  }
  el.innerHTML = h;
  $('ps-ok').onclick = function(){ f.cidade = $('ps-cid').value; f.ini = $('ps-ini').value; f.fim = $('ps-fim').value; T.prumo_semanal(el); };
  $('ps-cid').onchange = function(){ f.cidade = this.value; T.prumo_semanal(el); };
  el.querySelectorAll('[data-r]').forEach(function(b){ b.onclick = function(){ f.cidade = $('ps-cid').value; f.fim = hoje(); f.ini = addDias(f.fim, -(Number(b.getAttribute('data-r')) - 1)); T.prumo_semanal(el); }; });
};

function telaLista(cfg){
  return async function(el){
    css();
    var f = F[cfg.estado] = F[cfg.estado] || Object.assign({ cidade: '', ini: '', fim: '' }, cfg.padrao || {});
    var corpoBase = function(){ return Object.assign({ cidade: f.cidade || null, ini: f.ini || null, fim: f.fim || null, limite: 200 }, cfg.corpo(f)); };
    el.innerHTML = NOTA + esqueleto(true);
    var lista, j, tot = null;
    try {
      var r = await Promise.all([cidades(), consultar(cfg.acao, corpoBase()), cfg.totais ? cfg.totais(f).catch(function(){ return null; }) : null]);
      lista = r[0]; j = r[1]; tot = r[2];
    } catch(e){ el.innerHTML = NOTA; var d = document.createElement('div'); el.appendChild(d); erroEm(d, e); return; }
    el.innerHTML = NOTA + '<div class="pf-barra"><select id="' + cfg.id + '-cid" aria-label="Cidade">' + optsCidades(lista, f.cidade) + '</select>' + cfg.filtros(f) +
      periodo(f, cfg.id, cfg.rotuloPeriodo) + '<button class="pf-bt" id="' + cfg.id + '-ok">Filtrar</button></div><div id="' + cfg.id + '-out"></div>';
    $(cfg.id + '-ok').onclick = function(){ f.cidade = $(cfg.id + '-cid').value; f.ini = $(cfg.id + '-ini').value; f.fim = $(cfg.id + '-fim').value; cfg.ler(f); T[cfg.tela](el); };
    var out = $(cfg.id + '-out'), linhas = [], soma = 0;
    function pintar(next){
      var h = '<div class="pf-kpis">' + cfg.cards(linhas, tot, f) + '</div>' + '<div class="pf-rodape"><span>' + linhas.length.toLocaleString('pt-BR') + (linhas.length === 1 ? ' linha' : ' linhas') + (next ? (tot ? ' carregadas · saques e recargas concluídos somam o período inteiro; os outros cards, as linhas carregadas' : ' carregadas · os cards somam só as linhas carregadas') : '') + '</span><span>Soma <b>' + (cfg.temDirecao && soma < 0 ? '−' : '') + rs(Math.abs(soma)) + '</b>' + (cfg.temDirecao ? (soma < 0 ? ' de saída' : ' de entrada') : '') + '</span></div>';
      if(!linhas.length) h += '<div class="pf-tabela"><div class="pf-vazio">Nada encontrado com esse filtro.</div></div>';
      else h += '<div class="pf-tabela"><table><thead><tr>' + cfg.cab.map(function(c){ return '<th' + (c[1] ? ' class="n"' : '') + '>' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' + linhas.map(cfg.linha).join('') + '</tbody></table></div>';
      if(next) h += '<div class="pf-mais"><button class="pf-bt sec" id="' + cfg.id + '-mais">Carregar mais 200</button></div>';
      out.innerHTML = h;
      if(next) $(cfg.id + '-mais').onclick = async function(){
        var b = this; b.disabled = true; b.textContent = 'Carregando…';
        try { receber(await api(cfg.acao, Object.assign(corpoBase(), next))); } catch(e){ b.disabled = false; b.textContent = 'Carregar mais 200'; U.toast(e.message, 'erro'); }
      };
    }
    function receber(res){
      var rows = res.rows || [];
      rows.forEach(function(r){ soma += n(r.amountCents) * (r.direction === 'out' ? -1 : 1); });
      linhas = linhas.concat(rows);
      pintar(res.next);
    }
    receber(j);
  };
}

T.prumo_mov = telaLista({
  tela: 'prumo_mov', estado: 'prumoMov', id: 'pm', acao: 'prumo_movimentacoes', temDirecao: true, rotuloPeriodo: 'Criado entre',
  padrao: { origem: '', ini: addDias(hoje(), -6), fim: hoje() },
  filtros: function(f){ return '<select id="pm-org" aria-label="Tipo"><option value="">Saques, recargas e Pix</option>' + ['saque', 'recarga', 'pix'].map(function(k){ return '<option value="' + k + '"' + (f.origem === k ? ' selected' : '') + '>' + ORIGEM[k] + '</option>'; }).join('') + '</select>'; },
  ler: function(f){ f.origem = $('pm-org').value; },
  corpo: function(f){ return { origem: f.origem || null }; },
  totais: function(f){
    if(!f.ini || !f.fim) return Promise.resolve(null);
    return consultar('prumo_semanal', { cidade: f.cidade || null, ini: f.ini, fim: f.fim }).then(function(j){
      var t = { saque: { q: 0, v: 0, t: 0 }, recarga: { q: 0, v: 0, t: 0 } };
      (j.rows || []).forEach(function(r){ var x = r.source === 'prumo' && t[r.kind]; if(x){ x.q += n(r.count); x.v += n(r.amountCents); x.t += n(r.feeCents); } });
      return t;
    });
  },
  cards: function(L, tot, f){
    var ok = function(r){ return r.status === 'concluido'; }, usa = function(k){ return tot && (!f.origem || f.origem === k); };
    var sq = usa('saque') ? tot.saque : somar(L, function(r){ return r.origin === 'saque' && ok(r); }), rc = usa('recarga') ? tot.recarga : somar(L, function(r){ return r.origin === 'recarga' && ok(r); }),
        px = somar(L, function(r){ return r.origin === 'pix' && ok(r); }), rj = somar(L, function(r){ return r.status === 'rejeitado' || r.status === 'falha'; }),
        an = somar(L, function(r){ return r.status === 'em_andamento' || r.status === 'aberto'; });
    return kpi('Saques concluídos', rs(sq.v), conta(sq.q, 'saque', 'saques') + ' · taxa ' + rs(sq.t), '', 'sai') +
      kpi('Recargas concluídas', rs(rc.v), conta(rc.q, 'recarga', 'recargas') + ' · taxa ' + rs(rc.t), 'verde', 'entra') +
      (px.q ? kpi('Pix concluídos', rs(px.v), conta(px.q, 'Pix', 'Pix'), '', 'pix') : '') +
      kpi('Em andamento', rs(an.v), conta(an.q, 'movimentação', 'movimentações'), 'ambar', 'relogio') +
      kpi('Recusados ou com falha', rs(rj.v), conta(rj.q, 'movimentação', 'movimentações'), rj.q ? 'verm' : 'cinza', 'alerta');
  },
  cab: [['Criado'], ['Cidade'], ['Tipo'], ['Quem'], ['Valor', 1], ['Taxa', 1], ['Líquido', 1], ['Situação'], ['Pago em']],
  linha: function(r){
    var sai = r.direction === 'out';
    return '<tr><td style="white-space:nowrap">' + dataHoraBR(r.createdAt) + '</td><td>' + esc(nomeCidade(r.centralId, r.city)) + '</td><td style="white-space:nowrap">' + esc(ORIGEM[r.origin] || r.origin) + '</td><td>' + esc(r.counterparty || '-') + '</td>' +
      '<td class="n' + (sai ? '' : ' pf-pos') + '">' + (sai ? '−' : '+') + rs(r.amountCents) + '</td>' +
      '<td class="n">' + rs(r.feeCents) + '</td><td class="n">' + rs(r.netCents) + '</td><td>' + chip(r.status) + '</td><td style="white-space:nowrap">' + (r.paidAt ? dataHoraBR(r.paidAt) : nada()) + '</td></tr>';
  }
});

T.prumo_pagar = telaLista({
  tela: 'prumo_pagar', estado: 'prumoPagar', id: 'pp', acao: 'prumo_pagar', rotuloPeriodo: 'Vencimento entre',
  padrao: { situacao: 'aberto', ini: addDias(hoje(), -90), fim: addDias(hoje(), 60) },
  filtros: function(f){ return '<select id="pp-sit" aria-label="Situação"><option value="">Abertas e quitadas</option><option value="aberto"' + (f.situacao === 'aberto' ? ' selected' : '') + '>Em aberto</option><option value="quitado"' + (f.situacao === 'quitado' ? ' selected' : '') + '>Quitadas</option></select>'; },
  ler: function(f){ f.situacao = $('pp-sit').value; },
  corpo: function(f){ return { situacao: f.situacao || null }; },
  cards: function(L){
    var h = hoje(), sete = addDias(h, 7), ab = function(r){ return r.status === 'aberto'; };
    var t = somar(L, ab), v = somar(L, function(r){ return ab(r) && r.dueOn < h; }), p = somar(L, function(r){ return ab(r) && r.dueOn >= h && r.dueOn <= sete; }), q = somar(L, function(r){ return r.status === 'quitado'; });
    return kpi('Em aberto', rs(t.v), conta(t.q, 'conta', 'contas'), '', 'doc') +
      kpi('Vencidas', rs(v.v), conta(v.q, 'conta', 'contas'), v.q ? 'verm' : 'cinza', 'alerta') +
      kpi('Vencem em 7 dias', rs(p.v), conta(p.q, 'conta', 'contas'), 'ambar', 'cal') +
      kpi('Quitadas', rs(q.v), conta(q.q, 'conta', 'contas'), 'verde', 'ok');
  },
  cab: [['Vencimento'], ['Cidade'], ['Favorecido'], ['Descrição'], ['Categoria'], ['Valor', 1], ['Situação'], ['Quitada em']],
  linha: function(r){
    return '<tr><td style="white-space:nowrap">' + dataBR(r.dueOn) + '</td><td>' + esc(nomeCidade(r.centralId, r.city)) + '</td><td>' + esc(r.beneficiary || '-') + '</td><td>' + esc(r.description || '') + '</td><td class="pf-m">' + esc(r.category || '') + '</td>' +
      '<td class="n">' + rs(r.amountCents) + '</td><td>' + chip(r.status) + '</td><td style="white-space:nowrap">' + (r.settledAt ? dataBR(r.settledAt) : nada()) + '</td></tr>';
  }
});

T.prumo_receber = telaLista({
  tela: 'prumo_receber', estado: 'prumoReceber', id: 'pr', acao: 'prumo_receber', rotuloPeriodo: 'Vencimento entre',
  padrao: { situacao: 'aberto', ini: addDias(hoje(), -90), fim: addDias(hoje(), 60) },
  filtros: function(f){ return '<select id="pr-sit" aria-label="Situação"><option value="">Todas</option>' + [['aberto', 'Em aberto'], ['recebido', 'Recebidas'], ['cancelado', 'Canceladas']].map(function(k){ return '<option value="' + k[0] + '"' + (f.situacao === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>'; },
  ler: function(f){ f.situacao = $('pr-sit').value; },
  corpo: function(f){ return { situacao: f.situacao || null }; },
  cards: function(L){
    var h = hoje(), ab = function(r){ return r.status === 'aberto'; };
    var t = somar(L, ab), v = somar(L, function(r){ return ab(r) && r.dueOn < h; }), rc = somar(L, function(r){ return r.status === 'recebido'; }), c = somar(L, function(r){ return r.status === 'cancelado'; });
    return kpi('A receber', rs(t.v), conta(t.q, 'cobrança', 'cobranças'), '', 'doc') +
      kpi('Vencidas', rs(v.v), conta(v.q, 'cobrança', 'cobranças'), v.q ? 'verm' : 'cinza', 'alerta') +
      kpi('Recebidas', rs(rc.v), conta(rc.q, 'cobrança', 'cobranças'), 'verde', 'ok') +
      kpi('Canceladas', rs(c.v), conta(c.q, 'cobrança', 'cobranças'), 'cinza', 'x');
  },
  cab: [['Vencimento'], ['Cidade'], ['Cliente'], ['Descrição'], ['Período cobrado'], ['Valor', 1], ['Situação'], ['Boleto']],
  linha: function(r){
    var b = r.boleto;
    return '<tr><td style="white-space:nowrap">' + dataBR(r.dueOn) + '</td><td>' + esc(nomeCidade(r.centralId, r.city)) + '</td><td>' + esc(r.client || '-') + '</td><td>' + esc(r.description || '') + '</td>' +
      '<td style="white-space:nowrap">' + (r.periodStart ? curto(r.periodStart) + ' a ' + dataBR(r.periodEnd) : nada()) + '</td>' +
      '<td class="n">' + rs(r.amountCents) + '</td><td style="white-space:nowrap">' + chip(r.status) + (r.settledOn ? '<small>' + dataBR(r.settledOn) + '</small>' : '') + '</td>' +
      '<td>' + (b ? esc(b.status || '') + '<small>vence ' + dataBR(b.dueOn) + ' · ' + rs(b.amountCents) + '</small>' : nada()) + '</td></tr>';
  }
});

var ACAO = { prumo_cidades: 'Lista de cidades', prumo_semanal: 'Semanal', prumo_movimentacoes: 'Movimentações', prumo_pagar: 'Contas a pagar', prumo_receber: 'Contas a receber' };
T.prumo_leituras = async function(el){
  css();
  el.innerHTML = esqueleto(false);
  try {
    var lei = (await api('prumo_leituras')).leituras || [];
    el.innerHTML = '<p class="pf-nota">Últimas 200 consultas aos dados da Prumo. Este registro não pode ser apagado nem alterado.</p>' +
      '<div class="pf-tabela">' + (lei.length ? '<table><thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Filtro</th><th class="n">Linhas</th><th>Resposta</th></tr></thead><tbody>' + lei.map(function(x){
        var fl = x.filtros || {};
        var filtro = [fl.cidade ? nomeCidade(fl.cidade, '') : '', fl.de ? dataBR(fl.de) + ' a ' + dataBR(fl.ate) : '', fl.situacao || '', fl.origem || ''].filter(Boolean).join(' · ');
        return '<tr><td style="white-space:nowrap">' + dataHoraBR(x.em) + '</td><td>' + esc(nome(x.pessoa_id)) + '</td><td>' + esc(ACAO[x.acao] || x.acao) + '</td><td class="pf-m">' + esc(filtro || '-') + '</td>' +
          '<td class="n">' + (x.linhas == null ? '–' : x.linhas) + '</td><td>' + (x.status === 200 ? '<span class="pf-chip ok">OK</span>' : '<span class="pf-chip err">' + esc(String(x.status)) + '</span>') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="pf-vazio">Ninguém consultou ainda.</div>') + '</div>';
  } catch(e){ erroEm(el, e); }
};
})();
