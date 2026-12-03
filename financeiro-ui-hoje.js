/* ============================================================
   ☀️ HOJE: a primeira tela do Financeiro. Mostra só o que precisa ser feito hoje,
   cada item com o atalho pra resolver. Os números vêm do servidor (ação "hoje", só leitura).
   ============================================================ */
(function(){
'use strict';
var U = window._FINUI; if(!U){ console.error('financeiro-ui-hoje: carregue financeiro-ui.js antes'); return; }
var api = U.api, esc = U.esc, moeda = U.moeda, dataBR = U.dataBR, pode = U.pode, $ = U.$;
var F = window._FIN;
var T = window._FIN_TELAS = window._FIN_TELAS || {};
var DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
var COR = { urgente: '#C0392B', atencao: '#D68910', ok: '#1D9E75' };

function css(){
  if($('fin-css-hoje')) return;
  var s = document.createElement('style'); s.id = 'fin-css-hoje';
  s.textContent = '.hj-top{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:14px}.hj-ola{font-size:20px;font-weight:800}' +
    '.hj-acoes{display:flex;gap:8px;flex-wrap:wrap}.hj-fech{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 14px;border-radius:11px;background:rgba(14,122,184,.08);border:1px solid rgba(14,122,184,.3);margin-bottom:12px}' +
    '.hj-barra{height:6px;border-radius:4px;background:var(--border);margin-top:6px;overflow:hidden;min-width:160px}.hj-barra i{display:block;height:100%;background:#0E7AB8}' +
    '.hj-lista{display:flex;flex-direction:column;gap:8px}.hj-it{display:flex;gap:12px;align-items:center;padding:11px 13px;border-radius:11px;border:1px solid var(--border);background:var(--surface2);border-left:4px solid var(--c)}' +
    '.hj-it .hj-q{min-width:44px;text-align:center;font-size:20px;font-weight:800;color:var(--c)}.hj-it .hj-tx{flex:1;min-width:0}.hj-it .hj-tt{font-weight:700;font-size:14px}' +
    '.hj-ok{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.hj-ok span{font-size:12px;padding:4px 9px;border-radius:20px;background:rgba(29,158,117,.1);color:#1D9E75}' +
    '.hj-tab td{padding:6px 8px;font-size:13px}.hj-tab tr{cursor:pointer}.hj-tab tr:hover td{background:var(--surface2)}.hj-sec{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--text3);margin:18px 0 8px}' +
    '@media(max-width:600px){.hj-it{flex-wrap:wrap}.hj-it .fin-bt{width:100%}}';
  document.head.appendChild(s);
}
function ola(){
  var hr = new Date(Date.now() - 3 * 3600e3).getUTCHours();
  var u = (typeof getUsuarioLogado === 'function' && getUsuarioLogado()) || {};
  var nome = String(U.nome(u.id) || u.nome || '').split(' ')[0];
  return (hr < 12 ? 'Bom dia' : hr < 18 ? 'Boa tarde' : 'Boa noite') + (nome && nome !== '-' ? ', ' + nome : '');
}
function porExtenso(iso){ var d = new Date(iso + 'T12:00:00Z'); return DIAS[d.getUTCDay()] + ', ' + d.getUTCDate() + ' de ' + MESES[d.getUTCMonth()]; }

T.hoje = async function(el){
  css(); el.innerHTML = '<div class="fin-vazio">Vendo o que tem pra hoje...</div>';
  var V2 = window._FINV2 || {};
  try {
    var j = await api('hoje');
    var recarregar = function(){ T.hoje(el); };
    var ir = function(sub, filtro){ if(filtro) Object.keys(filtro).forEach(function(k){ F[k] = filtro[k]; }); U.irPara(sub); };
    var h = '<div class="hj-top"><div><div class="hj-ola">' + esc(ola()) + ' ☀️</div><div class="fin-sub">' + esc(porExtenso(j.hoje)) + '</div></div><div class="hj-acoes">' +
      (pode('conferente') ? '<button class="fin-bt pri" id="hj-np">+ Conta a pagar</button><button class="fin-bt ok" id="hj-nr">+ Conta a receber</button><button class="fin-bt" id="hj-ext">⬆️ Enviar extrato</button>' : '') +
      '<button class="fin-bt" id="hj-ia">✨ Perguntar</button></div></div>';

    if(j.fechamento) h += '<div class="hj-fech" id="hj-fech-box" style="display:none"></div>';

    var fazer = j.tarefas.filter(function(t){ return t.nivel !== 'ok'; }).sort(function(a, b){ return (a.nivel === 'urgente' ? 0 : 1) - (b.nivel === 'urgente' ? 0 : 1); });
    var ok = j.tarefas.filter(function(t){ return t.nivel === 'ok'; });
    h += '<div class="hj-sec">Para fazer' + (fazer.length ? ' (' + fazer.length + ')' : '') + '</div>';
    h += fazer.length ? '<div class="hj-lista">' + fazer.map(function(t, i){
      return '<div class="hj-it" style="--c:' + COR[t.nivel] + '"><div class="hj-q">' + t.qtd + '</div><div class="hj-tx"><div class="hj-tt">' + esc(t.titulo) +
        (t.valor ? ' <span style="color:' + COR[t.nivel] + '">· ' + moeda(t.valor) + '</span>' : '') + (t.nivel === 'urgente' ? ' <span class="fin-chip" style="background:#FDECEA;color:#C0392B">urgente</span>' : '') + '</div>' +
        '<div class="fin-sub">' + esc(t.detalhe) + '</div>' + (t.lista && t.lista.length ? '<div class="fin-sub" style="margin-top:3px">' + t.lista.map(esc).join(' · ') + '</div>' : '') + '</div>' +
        '<button class="fin-bt" data-i="' + i + '">Resolver →</button></div>';
    }).join('') + '</div>' : '<div class="fin-card" style="text-align:center;padding:22px"><div style="font-size:26px">🎉</div><b>Tudo em dia.</b><div class="fin-sub">Nada pendente agora.</div></div>';
    if(ok.length) h += '<div class="hj-ok">' + ok.map(function(t){ return '<span>✓ ' + esc(t.titulo) + '</span>'; }).join('') + '</div>';

    var r = j.resumo, cp = j.pagar || [];
    h += '<div class="hj-sec">Contas a pagar até ' + dataBR(addDias(j.hoje, 7)).slice(0, 5) + '</div><div class="fin-card">' +
      '<div class="fin-sub" style="margin-bottom:6px">Atrasadas ' + moeda(r.pagar_atrasado.valor) + ' · hoje ' + moeda(r.pagar_hoje.valor) + ' · próximos 7 dias ' + moeda(r.pagar_semana.valor) + '. Clique para ver, editar o valor ou dar baixa.</div>' +
      (cp.length ? '<table class="fin-tbl hj-tab"><tbody>' + cp.map(function(x){
        var atr = x.vencimento < j.hoje, hj = x.vencimento === j.hoje;
        return '<tr data-lid="' + x.id + '"><td style="width:84px"><b' + (atr ? ' style="color:#C0392B"' : '') + '>' + dataBR(x.vencimento).slice(0, 5) + '</b><div class="fin-sub">' + (atr ? 'atrasada' : hj ? 'hoje' : DIAS[new Date(x.vencimento + 'T12:00:00Z').getUTCDay()].slice(0, 3)) + '</div></td>' +
          '<td><b>' + esc(x.pessoa_nome || x.descricao || '-') + '</b>' + (x.valor_a_confirmar ? ' <span class="fin-chip" style="background:#FEF5E7;color:#D68910">confirmar valor</span>' : '') + (x.parcela_num ? ' <span class="fin-chip" style="background:var(--border)">' + x.parcela_num + '/' + x.parcela_total + '</span>' : '') +
          '<div class="fin-sub">' + esc([x.classificacao_nome, x.unidade_nome].filter(Boolean).join(' · ')) + '</div></td><td class="fin-num" style="font-weight:700">' + moeda(x.valor_final) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<div class="fin-vazio">Nenhuma conta a pagar lançada aqui até a próxima semana.' + (pode('conferente') ? ' Use <b>+ Conta a pagar</b>.' : '') + '</div>') + '</div>';
    el.innerHTML = h;

    // atalhos
    var ATALHO = {
      pagar_atrasado: function(){ ir('pagar_lista', { lista_pagar: { situacao: ['atrasado'], origem: 'aqui' } }); },
      pagar_hoje: function(){ ir('pagar_lista', { lista_pagar: { situacao: ['pendente', 'atrasado'], origem: 'aqui', venc_ate: j.hoje } }); },
      confirmar_valor: function(){ ir('pagar_lista', { lista_pagar: { situacao: ['pendente', 'atrasado'], origem: 'aqui' } }); },
      receber_atrasado: function(){ ir('receber_lista', { lista_receber: { situacao: ['atrasado'], origem: 'aqui' } }); },
      kamino: function(){ ir('pagar_lista', { lista_pagar: { situacao: ['pendente', 'atrasado'], origem: 'kamino' } }); },
      kamino_rec: function(){ ir('kmn_rec_pagar', { kmnRecpagar: { so: 'confirmar', busca: '', unidade: '', modalidade: '', pagina: 0 } }); }
    };
    el.querySelectorAll('.hj-it [data-i]').forEach(function(b){ b.onclick = function(){ var t = fazer[+b.getAttribute('data-i')]; (ATALHO[t.codigo] || function(){ ir(t.ir); })(); }; });
    el.querySelectorAll('tr[data-lid]').forEach(function(tr){ tr.onclick = function(){ if(V2.verLanc) V2.verLanc(Number(tr.getAttribute('data-lid')), recarregar); }; });
    if($('hj-np')) $('hj-np').onclick = function(){ if(V2.formLanc) V2.formLanc('pagar', null, { aoSalvar: recarregar }); };
    if($('hj-nr')) $('hj-nr').onclick = function(){ if(V2.formLanc) V2.formLanc('receber', null, { aoSalvar: recarregar }); };
    if($('hj-ext')) $('hj-ext').onclick = function(){ ir('importar'); };
    $('hj-ia').onclick = function(){ ir('ia_perguntar'); };
    // fechamento do mês anterior (chamada própria: o checklist é a parte mais lenta)
    if(j.fechamento) api('fech_ver', { mes: j.fechamento.mes.slice(0, 7) }).then(function(fv){
      var box = $('hj-fech-box'); if(!box || fv.status === 'fechado') return;
      var cids = fv.cidades || [], feitas = cids.filter(function(c){ return c.status === 'fechado'; }).length, total = cids.length, pct = Math.round(100 * feitas / Math.max(total, 1));
      var faltam = cids.filter(function(c){ return c.status !== 'fechado'; }).map(function(c){ return String(c.nome).replace(/^Gam[iy]\s+(Delivery\s+)?/i, ''); });
      box.innerHTML = '<div><b>✅ Fechamento de ' + esc(j.fechamento.nome) + '</b><div class="fin-sub">' + (fv.pode_fechar ? 'Todas as cidades fechadas: a gestora já pode fechar a empresa.' : feitas + ' de ' + total + ' cidades fechadas. Feche até o dia 5.' + (faltam.length && faltam.length <= 6 ? ' Faltam: ' + esc(faltam.join(', ')) + '.' : '')) + '</div>' +
        '<div class="hj-barra"><i style="width:' + pct + '%"></i></div></div><button class="fin-bt pri" id="hj-fech">Abrir fechamento</button>';
      box.style.display = '';
      $('hj-fech').onclick = function(){ ir('fechamento', { fech_mes: j.fechamento.mes.slice(0, 7) }); };
    }).catch(function(){});
  } catch(e){ el.innerHTML = '<div class="fin-erro">' + esc(e.message) + '</div>'; }
};
function addDias(iso, n){ var d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
})();
