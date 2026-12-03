// Roda na aba da Machine. NÃO lê nem mexe em nada da página da Machine: só desenha, por cima,
// um quadro com os atrasos que o servidor Gâmi calculou (via service worker da extensão).
// Tudo dentro de Shadow DOM (o CSS da Machine não interfere e vice-versa) e só textContent
// (nome de motoboy/cliente nunca vira HTML).
(function () {
  if (window.top !== window) return; // só na janela principal (não em iframes)
  if (document.getElementById('gami-alertas-atraso')) return;

  var host = document.createElement('div');
  host.id = 'gami-alertas-atraso';
  host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;';
  var raiz = host.attachShadow({ mode: 'closed' });
  raiz.innerHTML =
    '<style>' +
    ':host{all:initial}' +
    '*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
    '.pill{display:inline-flex;align-items:center;gap:8px;padding:9px 14px;border-radius:999px;font-size:13px;font-weight:700;color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25);user-select:none;border:0}' +
    '.verde{background:#16A34A}.vermelho{background:#DC2626}.cinza{background:#475569}' +
    '.painel{width:360px;max-height:70vh;display:flex;flex-direction:column;background:#fff;border-radius:14px;box-shadow:0 10px 34px rgba(0,0,0,.3);overflow:hidden;border:2px solid #DC2626}' +
    '.topo{background:#DC2626;color:#fff;padding:10px 12px;display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:800}' +
    '.topo button{background:rgba(255,255,255,.2);color:#fff;border:0;border-radius:8px;padding:4px 10px;font-size:12px;font-weight:700;cursor:pointer}' +
    '.lista{overflow:auto;padding:8px}' +
    '.item{border:1px solid #FECACA;background:#FEF2F2;border-radius:10px;padding:9px 10px;margin-bottom:8px}' +
    '.item.visto{border-color:#E2E8F0;background:#F8FAFC}' +
    '.l1{display:flex;justify-content:space-between;align-items:center;gap:8px}' +
    '.cid{font-size:13px;font-weight:800;color:#0F172A}' +
    '.id{font-size:12px;font-weight:700;color:#1D4ED8;cursor:pointer;text-decoration:underline dotted}' +
    '.st{font-size:13px;font-weight:800;color:#B91C1C;margin-top:3px}.item.visto .st{color:#64748B}' +
    '.meta{font-size:12px;color:#475569;margin-top:2px}' +
    '.acao{margin-top:6px;display:flex;justify-content:space-between;align-items:center}' +
    '.acao button{background:#0B2542;color:#fff;border:0;border-radius:8px;padding:5px 12px;font-size:12px;font-weight:700;cursor:pointer}' +
    '.vt{font-size:11px;color:#64748B}' +
    '.aviso{background:#FEF3C7;color:#92400E;font-size:12px;padding:7px 10px}' +
    '.rodape{font-size:11px;color:#64748B;padding:6px 12px;border-top:1px solid #E2E8F0;display:flex;justify-content:space-between}' +
    '.rodape a{color:#1D4ED8;cursor:pointer}' +
    '</style><div id="c"></div>';
  (document.body || document.documentElement).appendChild(host);
  var caixa = raiz.getElementById('c');

  var aberto = true;          // painel expandido quando tem atraso
  var dados = null;
  var conhecidos = null;      // alertas já vistos nesta aba (pra tocar som só nos novos)
  var vivo = true;

  function el(tag, cls, texto) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (texto != null) e.textContent = texto;
    return e;
  }
  function chave(a) { return a.cidade + '|' + a.corrida_id + '|' + a.status + '|' + a.desde; }
  function minutos(a) { return Math.max(0, Math.floor((Date.now() - Date.parse(a.desde)) / 60000)); }

  function bip() {
    try {
      var C = window.AudioContext || window.webkitAudioContext;
      var ctx = new C();
      [0, 0.25].forEach(function (t) {
        var o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, ctx.currentTime + t);
        g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.2);
        o.connect(g); g.connect(ctx.destination);
        o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.22);
      });
      setTimeout(function () { ctx.close(); }, 800);
    } catch (e) { /* navegador bloqueou o som até o primeiro clique na página */ }
  }

  function pill(cls, texto, onclick) {
    var b = el('button', 'pill ' + cls, texto);
    b.onclick = onclick;
    return b;
  }

  function render() {
    // a Machine é uma página que se redesenha: se o quadro foi tirado da tela, põe de volta
    if (!host.isConnected) (document.body || document.documentElement).appendChild(host);
    caixa.textContent = '';
    var d = dados;
    if (!d) return;
    if (d.semSessao) {
      caixa.appendChild(pill('cinza', '⏱ Alertas Gâmi: entre no painel Gâmi pra conectar', function () { enviar({ tipo: 'abrirPainel' }); }));
      return;
    }
    if (d.erro) {
      caixa.appendChild(pill('cinza', '⏱ Alertas: ' + (d.proibido ? d.erro : 'sem conexão, tentando de novo'), function () { atualizar(true); }));
      return;
    }
    var lista = d.alertas || [];
    var pendentes = lista.filter(function (a) { return !a.visto_nome; }).length;
    var monitorParado = d.monitor && d.monitor.atrasado;
    if (!lista.length) {
      caixa.appendChild(pill(monitorParado ? 'cinza' : 'verde', monitorParado ? '⏱ Monitor de atrasos parado' : '⏱ Sem atrasos' + (d.monitorando != null ? ' · ' + d.monitorando + ' em andamento' : ''), function () { enviar({ tipo: 'abrirPainel', pagina: 'alertas' }); }));
      return;
    }
    if (!aberto) {
      caixa.appendChild(pill('vermelho', '⏱ ' + lista.length + (lista.length === 1 ? ' atraso' : ' atrasos') + (pendentes ? ' (' + pendentes + ' sem visto)' : ''), function () { aberto = true; render(); }));
      return;
    }
    var p = el('div', 'painel');
    var topo = el('div', 'topo');
    topo.appendChild(el('span', null, '⏱ ' + lista.length + (lista.length === 1 ? ' corrida atrasada' : ' corridas atrasadas')));
    var min = el('button', null, 'Minimizar');
    min.onclick = function () { aberto = false; render(); };
    topo.appendChild(min);
    p.appendChild(topo);
    if (monitorParado) p.appendChild(el('div', 'aviso', 'O monitor não roda desde ' + new Date(d.monitor.rodou_em).toLocaleTimeString('pt-BR') + '. Os tempos podem estar velhos.'));
    if (d.monitor && d.monitor.cidades_com_erro && d.monitor.cidades_com_erro.length) p.appendChild(el('div', 'aviso', 'A Machine não respondeu agora para: ' + d.monitor.cidades_com_erro.join(', ')));
    var l = el('div', 'lista');
    lista.forEach(function (a) {
      var it = el('div', 'item' + (a.visto_nome ? ' visto' : ''));
      var l1 = el('div', 'l1');
      l1.appendChild(el('span', 'cid', a.cidade_nome));
      var id = el('span', 'id', 'Corrida ' + a.corrida_id);
      id.title = 'Clique para copiar o número';
      id.onclick = function () {
        try { navigator.clipboard.writeText(String(a.corrida_id)); id.textContent = 'Copiado!'; setTimeout(function () { id.textContent = 'Corrida ' + a.corrida_id; }, 1200); } catch (e) {}
      };
      l1.appendChild(id);
      it.appendChild(l1);
      it.appendChild(el('div', 'st', a.status_rotulo + ' há ' + minutos(a) + ' min' + (a.limite ? ' (limite ' + a.limite + ')' : '')));
      var meta = [];
      if (a.condutor) meta.push('Motoboy: ' + a.condutor);
      if (a.cliente) meta.push('Cliente: ' + a.cliente);
      if (meta.length) it.appendChild(el('div', 'meta', meta.join(' · ')));
      var acao = el('div', 'acao');
      if (a.visto_nome) {
        acao.appendChild(el('span', 'vt', 'Visto por ' + a.visto_nome + (a.visto_em ? ' às ' + new Date(a.visto_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')));
      } else {
        acao.appendChild(el('span', 'vt', 'Ninguém viu ainda'));
        var b = el('button', null, 'Visto');
        b.onclick = function () {
          b.disabled = true; b.textContent = '…';
          enviar({ tipo: 'visto', cidade: a.cidade, corrida_id: a.corrida_id }, function (r) { if (r) { dados = r; render(); } });
        };
        acao.appendChild(b);
      }
      it.appendChild(acao);
      l.appendChild(it);
    });
    p.appendChild(l);
    var rod = el('div', 'rodape');
    rod.appendChild(el('span', null, 'Atualiza a cada 20 s'));
    var cfg = el('a', null, 'Limites e lista completa');
    cfg.onclick = function () { enviar({ tipo: 'abrirPainel', pagina: 'alertas' }); };
    rod.appendChild(cfg);
    p.appendChild(rod);
    caixa.appendChild(p);
  }

  function enviar(msg, cb) {
    if (!vivo) return;
    try {
      chrome.runtime.sendMessage(msg, function (r) {
        if (chrome.runtime.lastError) { if (cb) cb(null); return; }
        if (cb) cb(r);
      });
    } catch (e) {
      // extensão foi recarregada/atualizada: este script ficou órfão, para tudo
      vivo = false;
      clearInterval(timer);
      host.remove();
    }
  }

  function atualizar(forcar) {
    enviar({ tipo: 'buscar', forcar: !!forcar }, function (r) {
      if (!r) return;
      var novo = false;
      if (r.alertas) {
        var agora = {};
        r.alertas.forEach(function (a) {
          var k = chave(a);
          agora[k] = 1;
          if (conhecidos && !conhecidos[k] && !a.visto_nome) novo = true;
        });
        if (!conhecidos && r.alertas.some(function (a) { return !a.visto_nome; })) novo = true;
        conhecidos = agora;
      }
      dados = r;
      if (novo) { aberto = true; if (document.visibilityState === 'visible') bip(); }
      render();
    });
  }

  atualizar(false);
  var timer = setInterval(function () { atualizar(false); }, 20000);
})();
