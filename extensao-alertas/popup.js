(function () {
  var c = document.getElementById('c');
  function el(tag, cls, texto) { var e = document.createElement(tag); if (cls) e.className = cls; if (texto != null) e.textContent = texto; return e; }
  function botao(texto, pagina) {
    var b = el('button', null, texto);
    b.onclick = function () { chrome.runtime.sendMessage({ tipo: 'abrirPainel', pagina: pagina }); window.close(); };
    return b;
  }
  chrome.runtime.sendMessage({ tipo: 'buscar', forcar: true }, function (d) {
    c.textContent = '';
    if (!d || d.semSessao) {
      c.appendChild(el('div', 'cinza', 'Não conectado. Abra o painel Gâmi logado neste Chrome: a extensão pega a sessão sozinha.'));
      c.appendChild(botao('Abrir o painel Gâmi'));
      return;
    }
    if (d.erro) { c.appendChild(el('div', 'cinza', d.erro)); return; }
    var n = d.alertas.length;
    c.appendChild(el('div', 'n ' + (n ? 'vermelho' : 'verde'), n ? n + (n === 1 ? ' atraso' : ' atrasos') : 'Sem atrasos'));
    if (d.monitorando != null) c.appendChild(el('div', 'muted', d.monitorando + ' corridas em andamento sendo acompanhadas'));
    d.alertas.slice(0, 6).forEach(function (a) {
      c.appendChild(el('div', 'item', a.cidade_nome + ' · ' + a.corrida_id + ' · ' + a.status_rotulo + ' há ' + a.minutos + ' min' + (a.visto_nome ? ' (visto)' : '')));
    });
    c.appendChild(botao('Abrir lista completa e limites', 'alertas'));
    c.appendChild(el('div', 'muted', 'Conectado como ' + (d.eu && d.eu.nome ? d.eu.nome : '?') + '. Cidades: ' + (d.eu ? d.eu.cidades.join(', ') : '')));
  });
})();
