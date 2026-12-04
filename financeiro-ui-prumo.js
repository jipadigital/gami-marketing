/* ============================================================
   🟢 FINANCEIRO · PRUMO (conferência) (UI)
   Dados automáticos da Prumo, lidos pela API dela (só leitura): saques dos motoboys
   (semanal), recargas das empresas, Pix, contas a pagar e contas a receber de cada cidade.
   CONFERÊNCIA: nada daqui é gravado no financeiro nem substitui os lançamentos manuais.
   Visão separada (botão "Ver versão Prumo"); a trava é TODA no servidor. Nada fica no navegador.
   ============================================================ */
(function(){
'use strict';
var U = window._FINUI; if(!U){ console.error('financeiro-ui-prumo: carregue financeiro-ui.js antes'); return; }
var api = U.api, esc = U.esc, moeda = U.moeda, dataBR = U.dataBR, dataHoraBR = U.dataHoraBR, nome = U.nome, hoje = U.hoje, $ = U.$;
var F = window._FIN;
var T = window._FIN_TELAS = window._FIN_TELAS || {};

function n(v){ return Number(v) || 0; }
function rs(c){ return moeda(n(c) / 100); }   // a API manda centavos (texto)
function addDias(iso, d){ var t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); }
function kpi(l, v, cor, sub){ return '<div class="fin-card"><div class="fin-kl">' + esc(l) + '</div><div class="fin-kv"' + (cor ? ' style="color:' + cor + '"' : '') + '>' + v + '</div>' + (sub ? '<div class="fin-sub" style="margin-top:2px">' + sub + '</div>' : '') + '</div>'; }
function carregando(el){ el.innerHTML = '<div class="fin-vazio">Carregando...</div>'; }
function erroEm(el, e){ el.innerHTML = '<div class="fin-erro">' + esc(e.message || e) + '</div>'; }
var ST = {
  concluido: ['Concluído', '#1D9E75'], quitado: ['Quitado', '#1D9E75'], recebido: ['Recebido', '#1D9E75'],
  aberto: ['Aberto', '#B7791F'], em_andamento: ['Em andamento', '#B7791F'],
  rejeitado: ['Rejeitado', '#C0392B'], falha: ['Falhou', '#C0392B'], devolvido: ['Devolvido', '#7F8C8D'],
  expirado: ['Expirado', '#7F8C8D'], cancelado: ['Cancelado', '#7F8C8D']
};
function chip(s){ var x = ST[s] || [s || '-', '#7F8C8D']; return '<span class="fin-chip" style="color:' + x[1] + ';background:rgba(127,127,127,.12)">' + esc(x[0]) + '</span>'; }
var ORIGEM = { saque: '💸 Saque do motoboy', recarga: '💰 Recarga da empresa', pix: '⚡ Pix' };
var AVISO = '<div class="fin-aviso"><b>Não substituem</b> os lançamentos manuais. Servem para conferir o histórico do financeiro com a Prumo. Toda consulta fica registrada (quem, quando, qual filtro).</div>';

async function cidades(){
  if(F.prumoCidades) return F.prumoCidades;
  var j = await api('prumo_cidades');
  F.prumoCidades = (j.cities || []).map(function(c){ return { id: c.centralId, nome: String(c.name || '').replace(/^Gami Delivery\s*/i, '') }; });
  return F.prumoCidades;
}
function nomeCidade(id, fallback){ var c = (F.prumoCidades || []).filter(function(x){ return x.id === id; })[0]; return c ? c.nome : String(fallback || '').replace(/^Gami Delivery\s*/i, ''); }
function optsCidades(lista, sel){ return '<option value="">Todas as cidades</option>' + lista.map(function(c){ return '<option value="' + esc(c.id) + '"' + (sel === c.id ? ' selected' : '') + '>' + esc(c.nome) + '</option>'; }).join(''); }
function filtroPeriodo(f, idp, rotulo){
  return '<span class="fin-sub">' + esc(rotulo || 'Período') + '</span><input type="date" id="' + idp + '-ini" value="' + (f.ini || '') + '"><input type="date" id="' + idp + '-fim" value="' + (f.fim || '') + '">';
}

/* ================= SEMANAL (motoboys e empresas, por cidade) ================= */
T.prumo_semanal = async function(el){
  var f = F.prumoSemanal = F.prumoSemanal || { ini: addDias(hoje(), -55), fim: hoje(), cidade: '' };
  carregando(el);
  var lista; try { lista = await cidades(); } catch(e){ erroEm(el, e); return; }
  el.innerHTML = AVISO + '<div class="fin-filtros"><select id="ps-cid">' + optsCidades(lista, f.cidade) + '</select>' + filtroPeriodo(f, 'ps') +
    '<button class="fin-bt" data-r="28">4 semanas</button><button class="fin-bt" data-r="56">8 semanas</button><button class="fin-bt pri" id="ps-ok">Aplicar</button></div><div id="ps-out"></div>';
  $('ps-ok').onclick = function(){ f.cidade = $('ps-cid').value; f.ini = $('ps-ini').value; f.fim = $('ps-fim').value; T.prumo_semanal(el); };
  el.querySelectorAll('[data-r]').forEach(function(b){ b.onclick = function(){ f.cidade = $('ps-cid').value; f.fim = hoje(); f.ini = addDias(f.fim, -(Number(b.getAttribute('data-r')) - 1)); T.prumo_semanal(el); }; });
  var out = $('ps-out'); carregando(out);
  try {
    var rows = (await api('prumo_semanal', { cidade: f.cidade || null, ini: f.ini, fim: f.fim })).rows || [];
    // agrupa: semana × cidade, com Prumo e espelho FLYP lado a lado
    var g = {}, tot = { prumo_saque: [0, 0, 0, 0], prumo_recarga: [0, 0, 0, 0], flyp_saque: [0, 0, 0, 0], flyp_recarga: [0, 0, 0, 0] };
    rows.forEach(function(r){
      var k = r.weekStart + '|' + r.centralId;
      var x = g[k] = g[k] || { semana: r.weekStart, cidade: nomeCidade(r.centralId, r.city) };
      var chave = r.source + '_' + r.kind; x[chave] = r;
      if(tot[chave]){ tot[chave][0] += n(r.count); tot[chave][1] += n(r.amountCents); tot[chave][2] += n(r.feeCents); tot[chave][3] += n(r.netCents); }
    });
    var linhas = Object.keys(g).map(function(k){ return g[k]; }).sort(function(a, b){ return a.semana < b.semana ? 1 : a.semana > b.semana ? -1 : a.cidade.localeCompare(b.cidade); });
    var h = '<div class="fin-kpis">' +
      kpi('Saques pagos pela Prumo', rs(tot.prumo_saque[1]), '#E24B4A', tot.prumo_saque[0] + ' saques · taxa ' + rs(tot.prumo_saque[2]) + ' · líquido ao motoboy ' + rs(tot.prumo_saque[3])) +
      kpi('Recargas creditadas pela Prumo', rs(tot.prumo_recarga[1]), '#1D9E75', tot.prumo_recarga[0] + ' recargas · taxa ' + rs(tot.prumo_recarga[2])) +
      kpi('Saques no FLYP (espelho)', rs(tot.flyp_saque[1]), '', tot.flyp_saque[0] + ' saques · taxa ' + rs(tot.flyp_saque[2])) +
      kpi('Recargas no FLYP (espelho)', rs(tot.flyp_recarga[1]), '', tot.flyp_recarga[0] + ' recargas') +
      '</div><div class="fin-sub" style="margin-bottom:8px">Semana = segunda a domingo (horário de Brasília). Saque conta pela data do pedido; recarga pela data em que foi paga. Só valores concluídos. “FLYP” = cópia automática das transações do FLYP que a Prumo guarda, para comparar enquanto as duas rodam juntas.</div>';
    if(!linhas.length) h += '<div class="fin-vazio">Nenhum saque ou recarga concluído no período.</div>';
    else {
      var cel = function(r){ return r ? rs(r.amountCents) + ' <span class="fin-sub">(' + n(r.count) + ')</span>' : '<span class="fin-sub">-</span>'; };
      h += '<div class="fin-card" style="overflow-x:auto;padding:0"><table class="fin-tbl"><thead><tr><th>Semana</th><th>Cidade</th>' +
        '<th style="text-align:right">Saques Prumo</th><th style="text-align:right">Taxa</th><th style="text-align:right">Líquido motoboys</th>' +
        '<th style="text-align:right">Recargas Prumo</th><th style="text-align:right">Saques FLYP</th><th style="text-align:right">Recargas FLYP</th></tr></thead><tbody>' +
        linhas.map(function(x){
          var s = x.prumo_saque;
          return '<tr><td style="white-space:nowrap"><b>' + dataBR(x.semana) + '</b> <span class="fin-sub">a ' + dataBR(addDias(x.semana, 6)) + '</span></td><td>' + esc(x.cidade) + '</td>' +
            '<td class="fin-sai" style="text-align:right">' + cel(s) + '</td><td style="text-align:right">' + (s ? rs(s.feeCents) : '') + '</td><td style="text-align:right">' + (s ? rs(s.netCents) : '') + '</td>' +
            '<td class="fin-ent" style="text-align:right">' + cel(x.prumo_recarga) + '</td><td style="text-align:right">' + cel(x.flyp_saque) + '</td><td style="text-align:right">' + cel(x.flyp_recarga) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    out.innerHTML = h;
  } catch(e){ erroEm(out, e); }
};

/* ================= lista com página por cursor (movimentações, pagar, receber) ================= */
function telaLista(cfg){
  return async function(el){
    var f = F[cfg.estado] = F[cfg.estado] || Object.assign({ cidade: '', ini: '', fim: '' }, cfg.padrao || {});
    carregando(el);
    var lista; try { lista = await cidades(); } catch(e){ erroEm(el, e); return; }
    el.innerHTML = AVISO + '<div class="fin-filtros"><select id="' + cfg.id + '-cid">' + optsCidades(lista, f.cidade) + '</select>' + cfg.filtros(f) +
      filtroPeriodo(f, cfg.id, cfg.rotuloPeriodo) + '<button class="fin-bt pri" id="' + cfg.id + '-ok">Filtrar</button></div><div id="' + cfg.id + '-out"></div>';
    var paginas = [], somaTotal = 0, qtdTotal = 0;
    var out = $(cfg.id + '-out');
    $(cfg.id + '-ok').onclick = function(){ f.cidade = $(cfg.id + '-cid').value; f.ini = $(cfg.id + '-ini').value; f.fim = $(cfg.id + '-fim').value; cfg.ler(f); T[cfg.tela](el); };
    async function carregar(cursor){
      var corpo = Object.assign({ cidade: f.cidade || null, ini: f.ini || null, fim: f.fim || null, limite: 100 }, cfg.corpo(f), cursor || {});
      var j = await api(cfg.acao, corpo);
      var rows = j.rows || [];
      paginas = paginas.concat(rows);
      rows.forEach(function(r){ somaTotal += n(r.amountCents) * (r.direction === 'out' ? -1 : 1); qtdTotal++; });
      var h = '<div class="fin-sub" style="margin-bottom:6px">' + qtdTotal + ' linha(s) carregada(s) · soma ' + rs(Math.abs(somaTotal)) + (cfg.temDirecao ? (somaTotal < 0 ? ' (saída)' : ' (entrada)') : '') + '</div>';
      if(!paginas.length) h += '<div class="fin-vazio">Nada encontrado com esse filtro.</div>';
      else h += '<div class="fin-card" style="overflow-x:auto;padding:0"><table class="fin-tbl"><thead><tr>' + cfg.cab.map(function(c){ return '<th' + (c[1] ? ' style="text-align:right"' : '') + '>' + esc(c[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        paginas.map(cfg.linha).join('') + '</tbody></table></div>';
      if(j.next) h += '<div class="fin-filtros" style="margin-top:8px;justify-content:center"><button class="fin-bt" id="' + cfg.id + '-mais">Carregar mais 100</button></div>';
      out.innerHTML = h;
      if(j.next) $(cfg.id + '-mais').onclick = async function(){ this.disabled = true; try { await carregar(j.next); } catch(e){ this.disabled = false; U.toast(e.message, 'erro'); } };
    }
    carregando(out);
    try { await carregar(null); } catch(e){ erroEm(out, e); }
  };
}

T.prumo_mov = telaLista({
  tela: 'prumo_mov', estado: 'prumoMov', id: 'pm', acao: 'prumo_movimentacoes', temDirecao: true, rotuloPeriodo: 'Criado entre',
  padrao: { origem: '', ini: addDias(hoje(), -6), fim: hoje() },
  filtros: function(f){ return '<select id="pm-org"><option value="">Saques, recargas e Pix</option>' + ['saque', 'recarga', 'pix'].map(function(k){ return '<option value="' + k + '"' + (f.origem === k ? ' selected' : '') + '>' + ORIGEM[k] + '</option>'; }).join('') + '</select>'; },
  ler: function(f){ f.origem = $('pm-org').value; },
  corpo: function(f){ return { origem: f.origem || null }; },
  cab: [['Criado'], ['Cidade'], ['Tipo'], ['Quem'], ['Valor', 1], ['Taxa', 1], ['Líquido', 1], ['Situação'], ['Pago em']],
  linha: function(r){
    return '<tr><td style="white-space:nowrap">' + dataHoraBR(r.createdAt) + '</td><td>' + esc(nomeCidade(r.centralId, r.city)) + '</td><td>' + (ORIGEM[r.origin] || esc(r.origin)) + '</td><td>' + esc(r.counterparty || '-') + '</td>' +
      '<td style="text-align:right" class="' + (r.direction === 'out' ? 'fin-sai' : 'fin-ent') + '">' + (r.direction === 'out' ? '-' : '') + rs(r.amountCents) + '</td>' +
      '<td style="text-align:right">' + rs(r.feeCents) + '</td><td style="text-align:right">' + rs(r.netCents) + '</td><td>' + chip(r.status) + '</td><td style="white-space:nowrap">' + (r.paidAt ? dataHoraBR(r.paidAt) : '<span class="fin-sub">-</span>') + '</td></tr>';
  }
});

T.prumo_pagar = telaLista({
  tela: 'prumo_pagar', estado: 'prumoPagar', id: 'pp', acao: 'prumo_pagar', rotuloPeriodo: 'Vencimento entre',
  padrao: { situacao: 'aberto', ini: addDias(hoje(), -90), fim: addDias(hoje(), 60) },   // vencimentos dos últimos 90 dias e próximos 60
  filtros: function(f){ return '<select id="pp-sit"><option value="">Abertas e quitadas</option><option value="aberto"' + (f.situacao === 'aberto' ? ' selected' : '') + '>Em aberto</option><option value="quitado"' + (f.situacao === 'quitado' ? ' selected' : '') + '>Quitadas</option></select>'; },
  ler: function(f){ f.situacao = $('pp-sit').value; },
  corpo: function(f){ return { situacao: f.situacao || null }; },
  cab: [['Vencimento'], ['Cidade'], ['Favorecido'], ['Descrição'], ['Categoria'], ['Valor', 1], ['Situação'], ['Quitada em']],
  linha: function(r){
    return '<tr><td style="white-space:nowrap">' + dataBR(r.dueOn) + '</td><td>' + esc(nomeCidade(r.centralId, r.city)) + '</td><td>' + esc(r.beneficiary || '-') + '</td><td>' + esc(r.description || '') + '</td><td class="fin-sub">' + esc(r.category || '') + '</td>' +
      '<td class="fin-sai" style="text-align:right">' + rs(r.amountCents) + '</td><td>' + chip(r.status) + '</td><td>' + (r.settledAt ? dataBR(r.settledAt) : '<span class="fin-sub">-</span>') + '</td></tr>';
  }
});

T.prumo_receber = telaLista({
  tela: 'prumo_receber', estado: 'prumoReceber', id: 'pr', acao: 'prumo_receber', rotuloPeriodo: 'Vencimento entre',
  padrao: { situacao: 'aberto', ini: addDias(hoje(), -90), fim: addDias(hoje(), 60) },   // vencimentos dos últimos 90 dias e próximos 60
  filtros: function(f){ return '<select id="pr-sit"><option value="">Todas</option>' + [['aberto', 'Em aberto'], ['recebido', 'Recebidas'], ['cancelado', 'Canceladas']].map(function(k){ return '<option value="' + k[0] + '"' + (f.situacao === k[0] ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select>'; },
  ler: function(f){ f.situacao = $('pr-sit').value; },
  corpo: function(f){ return { situacao: f.situacao || null }; },
  cab: [['Vencimento'], ['Cidade'], ['Cliente'], ['Descrição'], ['Período cobrado'], ['Valor', 1], ['Situação'], ['Boleto']],
  linha: function(r){
    var b = r.boleto;
    return '<tr><td style="white-space:nowrap">' + dataBR(r.dueOn) + '</td><td>' + esc(nomeCidade(r.centralId, r.city)) + '</td><td>' + esc(r.client || '-') + '</td><td>' + esc(r.description || '') + '</td>' +
      '<td class="fin-sub" style="white-space:nowrap">' + (r.periodStart ? dataBR(r.periodStart) + ' a ' + dataBR(r.periodEnd) : '-') + '</td>' +
      '<td class="fin-ent" style="text-align:right">' + rs(r.amountCents) + '</td><td>' + chip(r.status) + (r.settledOn ? ' <span class="fin-sub">' + dataBR(r.settledOn) + '</span>' : '') + '</td>' +
      '<td class="fin-sub">' + (b ? esc(b.status || '') + ' · venc ' + dataBR(b.dueOn) + ' · ' + rs(b.amountCents) : '-') + '</td></tr>';
  }
});

/* ================= QUEM CONSULTOU (só super) ================= */
var ACAO = { prumo_cidades: 'Lista de cidades', prumo_semanal: 'Semanal', prumo_movimentacoes: 'Movimentações', prumo_pagar: 'Contas a pagar', prumo_receber: 'Contas a receber' };
T.prumo_leituras = async function(el){
  el.innerHTML = '<div id="pl-out"></div>'; var out = $('pl-out'); carregando(out);
  try {
    var lei = (await api('prumo_leituras')).leituras || [];
    out.innerHTML = '<div class="fin-card" style="overflow-x:auto"><div style="font-weight:700;font-size:13px;margin-bottom:4px">Quem consultou os dados da Prumo (últimas 200)</div>' +
      '<div class="fin-sub" style="margin-bottom:8px">Quem vê: você (super), os gestores do financeiro e quem estiver liberado em FLYP › Quem vê e quem consultou. Este registro não pode ser apagado nem alterado.</div>' +
      (lei.length ? '<table class="fin-tbl"><thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Filtro</th><th style="text-align:right">Linhas</th><th>Resposta</th></tr></thead><tbody>' + lei.map(function(x){
        var fl = x.filtros || {};
        var filtro = [fl.cidade ? nomeCidade(fl.cidade, '') : '', fl.de ? dataBR(fl.de) + ' a ' + dataBR(fl.ate) : '', fl.situacao || '', fl.origem || ''].filter(Boolean).join(' · ');
        return '<tr><td>' + dataHoraBR(x.em) + '</td><td>' + esc(nome(x.pessoa_id)) + '</td><td>' + esc(ACAO[x.acao] || x.acao) + '</td><td class="fin-sub">' + esc(filtro || '-') + '</td>' +
          '<td style="text-align:right">' + (x.linhas == null ? '-' : x.linhas) + '</td><td>' + (x.status === 200 ? '✅' : '⚠️ ' + esc(String(x.status))) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="fin-vazio">Ninguém consultou ainda.</div>') + '</div>';
  } catch(e){ erroEm(out, e); }
};
})();
