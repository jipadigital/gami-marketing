// Tokens da Meta usados pelo agendamento de posts (01/12/2026).
//
// O token principal (META_USER_TOKEN) só enxerga as Páginas/Instagram do gerenciador de
// negócios de quem gerou o token. Conta que está em OUTRO gerenciador (caso Natal) não aparecia
// pra agendar. Agora dá pra somar tokens extras na variável META_TOKENS_EXTRA do Netlify
// (vários separados por vírgula), gerados por quem administra aquele outro gerenciador.
// As contas de todos os tokens são juntas; se a mesma Página aparece em dois, vale a 1ª.
//
// Segurança: os tokens ficam SÓ no servidor (variáveis do Netlify). Nada aqui devolve token
// pro navegador: quem chama recebe as Páginas com o token anexado só pra uso interno.
const GRAPH = 'https://graph.facebook.com/v19.0';

function tokensMeta() {
  const lista = [process.env.META_USER_TOKEN || ''];
  String(process.env.META_TOKENS_EXTRA || '').split(',').forEach((t) => { t = t.trim(); if (t) lista.push(t); });
  return lista.filter((t, i, a) => t && a.indexOf(t) === i);
}

// Páginas de TODOS os tokens. Cada página vem com _userToken (o token que a enxerga).
// erros: um por token que falhou (sem expor o token).
async function paginasDeTodos(campos) {
  const paginas = [];
  const vistas = {};
  const erros = [];
  const tokens = tokensMeta();
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    let url = GRAPH + '/me/accounts?fields=' + encodeURIComponent(campos) + '&limit=100&access_token=' + encodeURIComponent(tk);
    // segue a paginação da Graph API (passa de 100 páginas só em caso raro)
    for (let volta = 0; url && volta < 10; volta++) {
      let d;
      try { d = await (await fetch(url)).json(); } catch (e) { d = { error: { message: String(e && e.message || e) } }; }
      if (!d || !Array.isArray(d.data)) {
        erros.push({ token: i === 0 ? 'principal' : 'extra ' + i, erro: (d && d.error && d.error.message) || 'resposta inválida' });
        break;
      }
      d.data.forEach((p) => {
        if (vistas[p.id]) return;
        vistas[p.id] = true;
        paginas.push(Object.assign({}, p, { _userToken: tk }));
      });
      url = d.paging && d.paging.next ? d.paging.next : null;
    }
  }
  return { paginas, erros };
}

module.exports = { tokensMeta, paginasDeTodos, GRAPH };
