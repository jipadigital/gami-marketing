// Roda SÓ no painel Gâmi (gami-marketing.netlify.app). Passa pra extensão a sessão que o
// painel já guarda no navegador (id + token de sessão). Ninguém digita PIN na extensão.
// O token só sai daqui pro service worker da própria extensão (chrome.storage.local).
(function () {
  var ultimo = '';
  function enviar() {
    var u = null, token = '';
    try { u = JSON.parse(localStorage.getItem('gami_usuario_logado') || 'null'); } catch (e) {}
    try { token = localStorage.getItem('gami_sessao_token') || ''; } catch (e) {}
    var sessao = u && u.id && token ? { user: String(u.id), token: String(token), nome: String(u.nome || '') } : null;
    var chave = sessao ? sessao.user + '|' + sessao.token : '-';
    if (chave === ultimo) return;
    ultimo = chave;
    try { chrome.runtime.sendMessage({ tipo: 'sessao', sessao: sessao }, function () { void chrome.runtime.lastError; }); }
    catch (e) { clearInterval(timer); }
  }
  enviar();
  var timer = setInterval(enviar, 15000);
})();
