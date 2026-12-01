// Netlify Function: publica um post Instagram via Graph API.
// Pode ser chamada manualmente (?id=…) ou pelo cron (?cron=1).
//
// 🆕 v2 (03/06/2026): LOCK ATÔMICO pra evitar duplicação.
// Em vez de SELECT-depois-UPDATE (race condition), usamos UPDATE-WHERE-RETURNING
// que serve como lock. Só uma execução pode marcar como 'publicando'.
//
// Fluxo Instagram Content Publishing API:
//   1) POST /{ig-user-id}/media         → cria container (recebe creation_id)
//   2) POST /{ig-user-id}/media_publish → publica usando creation_id

const META_USER_TOKEN = process.env.META_USER_TOKEN || '';
const { paginasDeTodos } = require('../lib/meta-tokens');
const SUPA_URL = process.env.SUPABASE_URL || '';
// Service key PRIMEIRO (ignora RLS), pra sobreviver à trava de leitura anon.
const SUPA_KEY = process.env.SUPA_SERVICE_KEY || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY || '';

const HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json',
};
const GRAPH = 'https://graph.facebook.com/v19.0';

function supaHeaders(){
  return { 'apikey': SUPA_KEY, 'Authorization': 'Bearer ' + SUPA_KEY, 'Content-Type': 'application/json' };
}

// ⚙️ Select genérico (mantido pra compatibilidade)
async function supaSelect(query){
  const r = await fetch(SUPA_URL + '/rest/v1/posts_agendados?' + query, { headers: supaHeaders() });
  if(!r.ok) throw new Error('Supa select: ' + r.status);
  return r.json();
}

// 🔒 LOCK ATÔMICO: tenta marcar como 'publicando' SE ainda estiver 'pendente'.
// Retorna o post atualizado SE conseguiu o lock, ou null se OUTRA execução já pegou.
async function tentarLockPost(id, tentativasAtuais){
  const r = await fetch(SUPA_URL + '/rest/v1/posts_agendados?id=eq.' + encodeURIComponent(id) + '&status=eq.pendente', {
    method: 'PATCH',
    headers: Object.assign({}, supaHeaders(), { 'Prefer': 'return=representation' }),
    body: JSON.stringify({
      status: 'publicando',
      tentativas: (tentativasAtuais || 0) + 1,
      lock_em: new Date().toISOString()  // 🆕 timestamp do lock
    }),
  });
  if(!r.ok) throw new Error('Lock falhou: ' + r.status + ' ' + await r.text());
  const arr = await r.json();
  // Se arr está vazio → status já não era 'pendente' (outra execução ganhou)
  return arr.length > 0 ? arr[0] : null;
}

// Update normal (pra marcar publicado/falho depois do lock)
async function supaUpdate(id, patch){
  const r = await fetch(SUPA_URL + '/rest/v1/posts_agendados?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: Object.assign({}, supaHeaders(), { 'Prefer': 'return=representation' }),
    body: JSON.stringify(patch),
  });
  if(!r.ok) throw new Error('Supa update: ' + r.status + ' ' + await r.text());
  return r.json();
}

// ---------- Token de Página específica ----------
let _pageTokenCache = null;
let _pageTokenCacheTs = 0;
async function getPageTokens(){
  if (_pageTokenCache && (Date.now() - _pageTokenCacheTs) < 300000) return _pageTokenCache;
  // 01/12/2026: junta as Páginas de TODOS os tokens (principal + META_TOKENS_EXTRA): a conta
  // de Natal fica em outro gerenciador e só o token de lá enxerga.
  const { paginas, erros } = await paginasDeTodos('id,name,access_token,instagram_business_account');
  if (!paginas.length) throw new Error('Falha ao buscar páginas: ' + JSON.stringify(erros));
  const map = {};
  paginas.forEach(p => {
    const igId = p.instagram_business_account && p.instagram_business_account.id;
    if (igId) map[igId] = { page_id: p.id, page_token: p.access_token, page_name: p.name };
  });
  _pageTokenCache = map; _pageTokenCacheTs = Date.now();
  return map;
}

// ---------- Status de um container (FINISHED | IN_PROGRESS | ERROR | EXPIRED | null) ----------
async function statusContainer(creationId, pageToken){
  try {
    const r = await fetch(GRAPH + '/' + creationId + '?fields=status_code&access_token=' + pageToken);
    const d = await r.json();
    if (d && d.error) return 'EXPIRED';      // objeto sumiu/expirou → tratar como morto
    return d.status_code || null;             // FINISHED | IN_PROGRESS | ERROR | PUBLISHED
  } catch(e){ return null; }
}
// ---------- Espera o container ficar PRONTO (curto, p/ caber no limite da function) ----------
async function aguardarPronto(creationId, pageToken, maxMs){
  const ini = Date.now();
  while (Date.now() - ini < maxMs) {
    const st = await statusContainer(creationId, pageToken);
    if (st === 'FINISHED' || st === 'PUBLISHED') return 'FINISHED';
    if (st === 'ERROR' || st === 'EXPIRED') return st;
    await new Promise(r => setTimeout(r, 2000));
  }
  return 'TIMEOUT';
}

// ---------- Cria container de mídia (sempre NOVO; reúso é decidido no publicarUmPost) ----------
async function criarContainer(igId, pageToken, post){
  const url = GRAPH + '/' + igId + '/media';
  const params = new URLSearchParams();
  params.set('access_token', pageToken);

  if (post.legenda) params.set('caption', post.legenda);

  const midias = post.midia_urls;
  const primeiraMidia = midias[0];

  if (post.tipo === 'feed') {
    params.set('image_url', primeiraMidia);
  } else if (post.tipo === 'story') {
    params.set('media_type', 'STORIES');
    if (/\.(mp4|mov)$/i.test(primeiraMidia)) params.set('video_url', primeiraMidia);
    else params.set('image_url', primeiraMidia);
  } else if (post.tipo === 'reel') {
    params.set('media_type', 'REELS');
    params.set('video_url', primeiraMidia);
    params.set('share_to_feed', 'true');
  } else if (post.tipo === 'carousel') {
    const childIds = [];
    for (const midiaUrl of midias) {
      const subParams = new URLSearchParams();
      subParams.set('access_token', pageToken);
      subParams.set('is_carousel_item', 'true');
      if (/\.(mp4|mov)$/i.test(midiaUrl)) subParams.set('video_url', midiaUrl);
      else subParams.set('image_url', midiaUrl);
      const subR = await fetch(url, { method: 'POST', body: subParams });
      const subD = await subR.json();
      if (subD.error) throw new Error('Sub-container falhou: ' + subD.error.message);
      childIds.push(subD.id);
    }
    params.set('media_type', 'CAROUSEL');
    params.set('children', childIds.join(','));
  } else {
    throw new Error('Tipo não suportado: ' + post.tipo);
  }

  const r = await fetch(url, { method: 'POST', body: params });
  const d = await r.json();
  if (d.error) throw new Error('Container falhou: ' + d.error.message);
  return d.id;
}

// ---------- Publica container ----------
async function publicarContainer(igId, pageToken, creationId){
  const url = GRAPH + '/' + igId + '/media_publish';
  const params = new URLSearchParams();
  params.set('access_token', pageToken);
  params.set('creation_id', creationId);
  const r = await fetch(url, { method: 'POST', body: params });
  const d = await r.json();
  if (d.error) throw new Error('Publish falhou: ' + d.error.message);
  return d.id;
}

// ---------- Pega permalink ----------
async function getPermalink(postId, pageToken){
  try {
    const r = await fetch(GRAPH + '/' + postId + '?fields=permalink&access_token=' + pageToken);
    const d = await r.json();
    return d.permalink || null;
  } catch(e) { return null; }
}

// ---------- Publica UM post (já com lock garantido) ----------
async function publicarUmPost(post){
  if (!META_USER_TOKEN) throw new Error('META_USER_TOKEN não configurado');
  const tokens = await getPageTokens();
  const t = tokens[post.ig_id];
  if (!t) throw new Error('Página não encontrada pro ig_id ' + post.ig_id + ' (token sem acesso?)');

  // Parse midia_urls se veio como string
  if (typeof post.midia_urls === 'string') {
    try { post.midia_urls = JSON.parse(post.midia_urls); } catch(e){ post.midia_urls = [post.midia_urls]; }
  }

  // 1. Reusa o container da tentativa anterior SÓ se ainda estiver vivo; senão recria do zero.
  //    (Era isto que travava: reusava um container que deu ERROR/expirou → "Media ID is not available".)
  let creationId = post.ig_creation_id || null;
  if (creationId) {
    const st = await statusContainer(creationId, t.page_token);
    if (st === 'ERROR' || st === 'EXPIRED' || st === null) creationId = null; // morto → recria
  }
  if (!creationId) {
    creationId = await criarContainer(post.ig_id, t.page_token, post);
    await supaUpdate(post.id, { ig_creation_id: creationId });
  }

  // 2. Espera o container ficar PRONTO antes de publicar (publicar cedo = "Media ID is not available").
  const pronto = await aguardarPronto(creationId, t.page_token, 7000);
  if (pronto !== 'FINISHED') {
    if (pronto === 'ERROR' || pronto === 'EXPIRED') {
      await supaUpdate(post.id, { ig_creation_id: null }); // próxima tentativa recria do zero
      throw new Error('O Instagram não preparou a mídia (status ' + pronto + '). Confira se a imagem está acessível; o próximo "Tentar" recria do zero.');
    }
    throw new Error('Mídia ainda processando (status ' + pronto + '). Tenta de novo em instantes.');
  }

  // 3. Publica
  const igPostId = await publicarContainer(post.ig_id, t.page_token, creationId);

  // 4. Pega permalink
  const permalink = await getPermalink(igPostId, t.page_token);

  // 5. Status: publicado
  await supaUpdate(post.id, {
    status: 'publicado',
    ig_post_id: igPostId,
    ig_permalink: permalink,
    publicado_em: new Date().toISOString(),
    erro: null,
  });
  return { id: post.id, ig_post_id: igPostId, permalink };
}

const { exigirSessao } = require('../lib/sessao');
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: HEADERS, body: '' };
  // SEGURANÇA (auditoria 13/11/2026): esta função era pública. Agora exige a sessão do
  // painel (X-Gami-User + X-Gami-Token) ou chamada interna de outra function.
  const _acesso = await exigirSessao(event);
  if (!_acesso.ok) return _acesso.resposta(HEADERS);

  const params = event.queryStringParameters || {};

  try {
    // ===== MODO CRON =====
    if (params.cron === '1') {
      const agora = new Date().toISOString();
      // Busca pendentes (até 10)
      const pendentes = await supaSelect('select=*&status=eq.pendente&agendado_para=lte.' + encodeURIComponent(agora) + '&limit=10&order=agendado_para.asc');
      const resultados = [];
      
      for (const post of pendentes) {
        // 🔒 TENTA LOCK ATÔMICO. Se outra execução já pegou esse post, pula.
        const lockado = await tentarLockPost(post.id, post.tentativas);
        if (!lockado) {
          console.log('[cron] post ' + post.id + ' já estava sendo processado por outra execução. Pulando.');
          resultados.push({ id: post.id, skipped: true, motivo: 'lock' });
          continue;
        }
        
        try {
          const r = await publicarUmPost(lockado);
          resultados.push({ id: post.id, ok: true, ig_post_id: r.ig_post_id });
        } catch (e) {
          console.error('[cron] post ' + post.id + ' falhou:', e.message);
          await supaUpdate(post.id, { status: 'falho', erro: e.message });
          resultados.push({ id: post.id, ok: false, erro: e.message });
        }
      }
      return { statusCode: 200, headers: HEADERS, body: JSON.stringify({ ok: true, processados: resultados.length, resultados }) };
    }

    // ===== MODO MANUAL =====
    const id = params.id;
    if (!id) return { statusCode: 400, headers: HEADERS, body: JSON.stringify({ error: 'id obrigatório (ou use ?cron=1)' }) };
    
    const lista = await supaSelect('select=*&id=eq.' + encodeURIComponent(id) + '&limit=1');
    if (!lista.length) return { statusCode: 404, headers: HEADERS, body: JSON.stringify({ error: 'post não encontrado' }) };
    
    const post = lista[0];
    
    // 🆕 Idempotência: se já foi publicado, NÃO publica de novo
    if (post.status === 'publicado') {
      return { statusCode: 200, headers: HEADERS, body: JSON.stringify({ ok: true, ja_publicado: true, ig_post_id: post.ig_post_id, permalink: post.ig_permalink }) };
    }
    
    // 🆕 Se está 'publicando' (outra execução em andamento), bloqueia
    if (post.status === 'publicando') {
      // Verifica se o lock é recente (< 5 minutos) — se for, sai. Se for antigo, deixa tentar de novo (lock travado)
      const lockEm = post.lock_em ? new Date(post.lock_em).getTime() : 0;
      const agora = Date.now();
      if (lockEm && (agora - lockEm) < 300000) {
        return { statusCode: 202, headers: HEADERS, body: JSON.stringify({ ok: false, em_publicacao: true, motivo: 'Outra execução em andamento (lock ativo)' }) };
      }
      console.log('[manual] post ' + id + ' tinha lock antigo (' + Math.round((agora - lockEm)/1000) + 's), liberando...');
    }
    
    // 🔒 TENTA LOCK ATÔMICO (só permite UPDATE se status era 'pendente' OU lock antigo)
    let lockado;
    if (post.status === 'pendente') {
      lockado = await tentarLockPost(id, post.tentativas);
    } else if (post.status === 'publicando' || post.status === 'falho') {
      // Permite re-tentar: força volta pra pendente + nova tentativa de lock
      await supaUpdate(id, { status: 'pendente' });
      lockado = await tentarLockPost(id, post.tentativas);
    }
    
    if (!lockado) {
      return { statusCode: 409, headers: HEADERS, body: JSON.stringify({ ok: false, conflito: true, motivo: 'Não conseguiu obter lock — post está sendo processado em paralelo' }) };
    }

    try {
      const r = await publicarUmPost(lockado);
      return { statusCode: 200, headers: HEADERS, body: JSON.stringify({ ok: true, ig_post_id: r.ig_post_id, permalink: r.permalink }) };
    } catch (e) {
      await supaUpdate(post.id, { status: 'falho', erro: e.message });
      return { statusCode: 500, headers: HEADERS, body: JSON.stringify({ ok: false, erro: e.message }) };
    }
  } catch (err) {
    return { statusCode: 500, headers: HEADERS, body: JSON.stringify({ error: err.message }) };
  }
};
