/* ============================================================
   ✨ PERGUNTE AO FINANCEIRO: chat em português sobre os números.
   A IA consulta os dados com ferramentas SÓ DE LEITURA no servidor. Aqui só tela.
   ============================================================ */
(function(){
'use strict';
var U = window._FINUI; if(!U){ console.error('financeiro-ui-ia: carregue financeiro-ui.js antes'); return; }
var api = U.api, esc = U.esc, toast = U.toast, $ = U.$;
var F = window._FIN;
var T = window._FIN_TELAS = window._FIN_TELAS || {};
var SUGESTOES = ['Quanto temos a pagar nos próximos 7 dias?', 'Quais as maiores despesas do mês passado?', 'Quanto pagamos de motoboys na última semana, por cidade?',
  'Quais contas a pagar estão atrasadas?', 'Compare as despesas deste mês com o mês passado por classificação', 'Quanto entrou e saiu no banco no mês passado?'];

function css(){
  if($('fin-css-ia')) return;
  var s = document.createElement('style'); s.id = 'fin-css-ia';
  s.textContent = '.ia-wrap{max-width:860px;margin:0 auto}.ia-msgs{display:flex;flex-direction:column;gap:10px;margin:12px 0}' +
    '.ia-m{padding:11px 14px;border-radius:12px;font-size:14px;line-height:1.55;max-width:92%}.ia-u{align-self:flex-end;background:#5b2be0;color:#fff}' +
    '.ia-a{align-self:flex-start;background:var(--surface2);border:1px solid var(--border)}.ia-a table{border-collapse:collapse;margin:6px 0;font-size:13px}' +
    '.ia-a th,.ia-a td{border:1px solid var(--border);padding:4px 8px;text-align:left}.ia-a td.n{text-align:right;white-space:nowrap}' +
    '.ia-sug{display:flex;gap:6px;flex-wrap:wrap}.ia-sug button{font-size:12px}.ia-in{display:flex;gap:8px;position:sticky;bottom:0;background:var(--surface);padding:10px 0}' +
    '.ia-in textarea{flex:1;min-height:44px;max-height:140px;resize:vertical}.ia-pensando{color:var(--text3);font-size:13px;font-style:italic}';
  document.head.appendChild(s);
}
// markdown simples: negrito, tabelas e quebras de linha (texto sempre escapado antes)
function md(t){
  var linhas = String(t || '').split('\n'), out = [], i = 0;
  var inline = function(x){ return esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'); };
  while(i < linhas.length){
    if(/^\s*\|.*\|\s*$/.test(linhas[i]) && i + 1 < linhas.length && /^\s*\|[\s:\-|]+\|\s*$/.test(linhas[i + 1])){
      var cel = function(l){ return l.trim().replace(/^\||\|$/g, '').split('|').map(function(c){ return c.trim(); }); };
      var cab = cel(linhas[i]); i += 2; var corpo = [];
      while(i < linhas.length && /^\s*\|.*\|\s*$/.test(linhas[i])){ corpo.push(cel(linhas[i])); i++; }
      out.push('<table><thead><tr>' + cab.map(function(c){ return '<th>' + inline(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        corpo.map(function(r){ return '<tr>' + r.map(function(c){ return '<td' + (/^-?R?\$?\s?[\d.,%]+$/.test(c) ? ' class="n"' : '') + '>' + inline(c) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>');
      continue;
    }
    out.push(/^\s*[-•]\s+/.test(linhas[i]) ? '• ' + inline(linhas[i].replace(/^\s*[-•]\s+/, '')) : inline(linhas[i]));
    i++;
  }
  return out.join('<br>').replace(/(<br>){3,}/g, '<br><br>').replace(/<br>(<table)/g, '$1').replace(/(<\/table>)<br>/g, '$1');
}

T.ia_perguntar = function(el){
  css();
  var st = F.ia = F.ia || { mensagens: [], conversa: [] };   // mensagens = formato da API (vai e volta do servidor); conversa = o que aparece na tela
  el.innerHTML = '<div class="ia-wrap"><div class="fin-row" style="justify-content:space-between"><div><b style="font-size:16px">✨ Pergunte ao financeiro</b>' +
    '<div class="fin-sub">Pergunte em português sobre contas a pagar e receber, despesas por classificação ou cidade, motoboys, controles e extrato. A IA só consulta: não altera nada.</div></div>' +
    '<button class="fin-bt" id="ia-nova">Nova conversa</button></div><div class="ia-msgs" id="ia-msgs"></div>' +
    '<div class="ia-sug" id="ia-sug"></div><div class="ia-in"><textarea class="fin-in" id="ia-q" maxlength="1000" placeholder="Ex.: quanto gastamos com aluguel em novembro?"></textarea><button class="fin-bt pri" id="ia-env">Perguntar</button></div>' +
    '<div class="fin-sub">As respostas usam o que foi lançado na plataforma. Confira os números importantes antes de decidir.</div></div>';
  var box = $('ia-msgs'), ocupado = false;
  function desenhar(extra){
    box.innerHTML = st.conversa.map(function(m){ return '<div class="ia-m ' + (m.q ? 'ia-u' : 'ia-a') + '">' + (m.q ? esc(m.q) : md(m.r)) + '</div>'; }).join('') + (extra || '');
    $('ia-sug').innerHTML = st.conversa.length ? '' : SUGESTOES.map(function(s){ return '<button class="fin-bt" data-s="' + esc(s) + '">' + esc(s) + '</button>'; }).join('');
    $('ia-sug').querySelectorAll('[data-s]').forEach(function(b){ b.onclick = function(){ perguntar(b.getAttribute('data-s')); }; });
    box.lastElementChild && box.lastElementChild.scrollIntoView({ block: 'nearest' });
  }
  async function perguntar(q){
    q = String(q || '').trim(); if(!q || ocupado) return;
    ocupado = true; $('ia-env').disabled = true; $('ia-q').value = '';
    st.conversa.push({ q: q }); desenhar('<div class="ia-m ia-a ia-pensando">Pensando...</div>');
    var msgs = st.mensagens, pergunta = q;
    try {
      for(var volta = 0; volta < 8; volta++){
        var j = await api('ia_perguntar', { mensagens: msgs, pergunta: pergunta });
        msgs = j.mensagens; pergunta = '';
        if(!j.continuar){ st.mensagens = msgs; st.conversa.push({ r: j.resposta }); break; }
        desenhar('<div class="ia-m ia-a ia-pensando">' + esc((j.consultando || []).join(', ') || 'consultando') + '...</div>');
      }
    } catch(e){ st.conversa.push({ r: '⚠️ ' + e.message }); }
    ocupado = false; $('ia-env').disabled = false; desenhar();
  }
  $('ia-env').onclick = function(){ perguntar($('ia-q').value); };
  $('ia-q').onkeydown = function(e){ if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); perguntar(this.value); } };
  $('ia-nova').onclick = function(){ F.ia = { mensagens: [], conversa: [] }; T.ia_perguntar(el); };
  desenhar();
};
})();
