// netlify/functions/login.js
// Login SERVER-SIDE: valida email/username + PIN com a SERVICE KEY, sem expor pin_hash
// ao navegador. Permite trancar a tabela usuarios_login pro anon (RLS).
// Replica exatamente a lógica do tentarLogin() antigo do index.html.
// ============================================================

const crypto = require('crypto');
const SUPA_URL = 'https://tdbyzsouhrhmhpctttps.supabase.co';
const SUPA_SERVICE_KEY = process.env.SUPA_SERVICE_KEY;

const ORIGENS_PERMITIDAS = [
  'https://gami-marketing.netlify.app',
  'http://localhost:8888',
  'http://localhost:3000'
];

// 🕵️ CONVIDADOS OCULTOS (auditoria/consultoria externa). NÃO entram em `pessoas`,
// então não aparecem em canto nenhum do painel (Pessoas, ranking, ponto). O login
// PROVISIONA o acesso no 1º uso com PIN inicial gami2026 (troca no 1º login). nome
// e e-mail aqui são NEUTROS de propósito — o convidado não expõe nome real. O nível
// de permissão é decidido no cliente pelo e-mail sentinela (ex.: 'auditor' vê todas
// as abas, read-only, sem R$). Aceita o username OU o e-mail sentinela como login.
const CONVIDADOS = {
  'auditor':          { pessoa_id: 'auditor-seg', nome: 'Auditor', email: 'auditor@seg.gami', username: 'auditor' },
  'auditor@seg.gami': { pessoa_id: 'auditor-seg', nome: 'Auditor', email: 'auditor@seg.gami', username: 'auditor' }
};

function corsHeaders(origin){
  var permitido = ORIGENS_PERMITIDAS.indexOf(origin) >= 0 ? origin : ORIGENS_PERMITIDAS[0];
  return {
    'Access-Control-Allow-Origin': permitido,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json'
  };
}

function hashPin(pin){
  return crypto.createHash('sha256').update(String(pin)).digest('hex');
}
function svcHeaders(extra){
  return Object.assign({ 'apikey': SUPA_SERVICE_KEY, 'Authorization': 'Bearer ' + SUPA_SERVICE_KEY }, extra || {});
}

exports.handler = async function(event){
  const origin = event.headers.origin || event.headers.Origin || '';
  const cors = corsHeaders(origin);

  if(event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: cors, body: '' };
  if(event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Use POST' }) };

  if(!SUPA_SERVICE_KEY){
    return { statusCode: 500, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Servidor sem chave configurada' }) };
  }

  let body;
  try { body = JSON.parse(event.body || '{}'); }
  catch(e){ return { statusCode: 400, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Body inválido' }) }; }

  const identificador = String(body.identificador || '').toLowerCase().trim();
  const pin = String(body.pin || '');
  const userAgent = body.user_agent || null;

  if(!identificador || !pin){
    return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Preencha usuário e PIN' }) };
  }

  // SEGURANÇA (auditoria 13/11/2026): o identificador entrava cru no filtro or=() do PostgREST.
  // encodeURIComponent não protege: o PostgREST decodifica e trata vírgula/parênteses como
  // operadores e "*"/"%" como curinga. Dava pra (a) casar qualquer usuário com "*" e (b) usar
  // a resposta do login como oráculo pra extrair token de sessão e hash de PIN de qualquer conta.
  // Agora: caractere de filtro/curinga é recusado e, depois da busca, o registro só vale se o
  // email ou o username forem EXATAMENTE o que foi digitado (fecha também o "_" do ILIKE).
  const NAO_ACHOU = { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Email ou username não encontrado' }) };
  if(identificador.length > 120 || /[,()*%"\\]/.test(identificador)) return NAO_ACHOU;
  const _igual = function(v){ return String(v || '').toLowerCase().trim() === identificador; };

  try {
    // 1) Busca por email OU username (case-insensitive)
    const idEnc = encodeURIComponent(identificador);
    const query = SUPA_URL + '/rest/v1/usuarios_login?or=(email.ilike.' + idEnc + ',username.ilike.' + idEnc + ')&select=*&limit=5';
    const r = await fetch(query, { headers: svcHeaders() });
    if(!r.ok){
      return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Erro de conexão (HTTP ' + r.status + '). Tente novamente.' }) };
    }
    let lista = await r.json();
    // Confere igualdade exata no servidor (o ILIKE é só a busca sem diferenciar maiúsculas).
    if(Array.isArray(lista)) lista = lista.filter(function(u){ return u && (_igual(u.email) || _igual(u.username)); });
    if(!Array.isArray(lista) || !lista.length){
      // v32.12: AUTO-PROVISIONA o login no 1º acesso a partir do cadastro de Pessoas.
      // Se o identificador é um EMAIL de alguém já cadastrado em `pessoas` (mas sem
      // registro em usuarios_login), cria o acesso com o PIN inicial (gami2026) e segue.
      // Assim o onboarding funciona só cadastrando a pessoa com email, sem SQL manual.
      let novoUsuario = null;
      if(identificador.indexOf('@') > 0){
        try {
          const rPess = await fetch(SUPA_URL + '/rest/v1/pessoas?email=ilike.' + idEnc + '&select=id,nome,email&limit=1', { headers: svcHeaders() });
          if(rPess.ok){
            const lp = await rPess.json();
            if(Array.isArray(lp) && lp.length && lp[0] && lp[0].email && _igual(lp[0].email)){
              const p = lp[0];
              const rIns = await fetch(SUPA_URL + '/rest/v1/usuarios_login', {
                method: 'POST',
                headers: svcHeaders({ 'Content-Type':'application/json', 'Prefer':'return=representation' }),
                body: JSON.stringify([{
                  pessoa_id: p.id,
                  nome: p.nome,
                  email: String(p.email || '').toLowerCase(),
                  pin_hash: 'gami2026_init',
                  pin_trocado: false,
                  ativo: true,
                  tentativas_falhas: 0
                }])
              });
              if(rIns.ok){
                const li = await rIns.json();
                if(Array.isArray(li) && li.length) novoUsuario = li[0];
              } else {
                console.warn('[login] auto-provision falhou HTTP', rIns.status, (await rIns.text().catch(function(){return '';})).slice(0,150));
              }
            }
          }
        } catch(e){ console.warn('[login] auto-provision erro', e && e.message); }
      }
      // 🕵️ Convidado oculto (auditoria): não está em `pessoas`, provisiona aqui.
      if(!novoUsuario && CONVIDADOS[identificador]){
        const c = CONVIDADOS[identificador];
        try {
          const rIns = await fetch(SUPA_URL + '/rest/v1/usuarios_login', {
            method: 'POST',
            headers: svcHeaders({ 'Content-Type':'application/json', 'Prefer':'return=representation' }),
            body: JSON.stringify([{
              pessoa_id: c.pessoa_id,
              nome: c.nome,
              email: c.email,
              username: c.username,
              pin_hash: 'gami2026_init',
              pin_trocado: false,
              ativo: true,
              tentativas_falhas: 0
            }])
          });
          if(rIns.ok){
            const li = await rIns.json();
            if(Array.isArray(li) && li.length) novoUsuario = li[0];
          } else {
            console.warn('[login] convidado provision falhou HTTP', rIns.status, (await rIns.text().catch(function(){return '';})).slice(0,150));
          }
        } catch(e){ console.warn('[login] convidado provision erro', e && e.message); }
      }
      if(!novoUsuario){
        return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Email ou username não encontrado' }) };
      }
      lista = [novoUsuario];
    }
    const usuario = lista[0];

    if(!usuario.ativo){
      return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Usuário desativado' }) };
    }
    // 02/12/2026: quem é de OUTRA MARCA (ex.: vendedor da Juma, lista em crm_config
    // chave 'marca_juma') usa só o CRM da marca dele, com link próprio. O dashboard
    // não abre pra essa pessoa. Se a consulta falhar, segue o login normal.
    try {
      const rM = await fetch(SUPA_URL + '/rest/v1/crm_config?chave=eq.marca_juma&select=valor&limit=1', { headers: svcHeaders() });
      const dM = rM.ok ? await rM.json() : [];
      const listaM = (dM && dM[0] && dM[0].valor && Array.isArray(dM[0].valor.pessoas)) ? dM[0].valor.pessoas : [];
      if(listaM.indexOf(usuario.pessoa_id) >= 0){
        return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Email ou username não encontrado' }) };
      }
    } catch(e){}
    if(usuario.bloqueado_ate && new Date(usuario.bloqueado_ate) > new Date()){
      return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Conta bloqueada temporariamente. Tente em alguns minutos.' }) };
    }

    // 2) Valida PIN (mesma regra do cliente)
    let pinValido = false;
    if(!usuario.pin_hash || usuario.pin_hash === 'gami2026_init'){
      pinValido = (pin === 'gami2026');
    } else {
      pinValido = (hashPin(pin) === usuario.pin_hash);
    }

    if(!pinValido){
      // 13/11/2026: o contador não zerava quando o bloqueio vencia, então UM erro a cada 15 min
      // deixava a conta bloqueada pra sempre (dava pra travar o login de qualquer colega).
      // Bloqueio vencido = contagem recomeça do zero.
      const _bloqueioVencido = !!usuario.bloqueado_ate && new Date(usuario.bloqueado_ate) <= new Date();
      const tentativas = (_bloqueioVencido ? 0 : (usuario.tentativas_falhas || 0)) + 1;
      const bloquearAte = tentativas >= 5 ? new Date(Date.now() + 15*60*1000).toISOString() : null;
      try {
        await fetch(SUPA_URL + '/rest/v1/usuarios_login?pessoa_id=eq.' + encodeURIComponent(usuario.pessoa_id), {
          method: 'PATCH',
          headers: svcHeaders({ 'Content-Type':'application/json', 'Prefer':'return=minimal' }),
          body: JSON.stringify({ tentativas_falhas: tentativas, bloqueado_ate: bloquearAte })
        });
      } catch(e){}
      if(tentativas >= 5){
        return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Muitas tentativas. Conta bloqueada por 15 minutos.' }) };
      }
      return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'PIN incorreto (' + (5-tentativas) + ' tentativas restantes)' }) };
    }

    // 3) Sucesso — gera token de sessão e atualiza login
    const sessaoToken = crypto.randomUUID();
    // v31.40: token de sessao de 7 dias (era 24h). Evita que o servidor recuse a
    // escrita do ponto quando o cliente ainda se considera logado, e reduz re-logins.
    const sessaoExpira = new Date(Date.now() + 7*24*60*60*1000).toISOString();
    // 🔓 MULTI-DISPOSITIVO: antes guardava UM token por usuário (token_atual), então
    // logar no celular derrubava o notebook (e vice-versa) a cada troca de aparelho.
    // Agora mantemos a LISTA de sessões ativas: notebook + celular ficam logados juntos.
    // Tira as expiradas e limita às 10 mais recentes. token_atual segue gravado (compat).
    const _agora = Date.now();
    let _sessoes = [];
    try {
      if(Array.isArray(usuario.sessoes_ativas)){
        _sessoes = usuario.sessoes_ativas.filter(function(s){ return s && s.t && s.e && new Date(s.e).getTime() > _agora; });
      }
    } catch(e){}
    _sessoes.push({ t: sessaoToken, e: sessaoExpira, ua: userAgent || null, em: new Date().toISOString() });
    if(_sessoes.length > 10) _sessoes = _sessoes.slice(_sessoes.length - 10);
    // base SEM sessoes_ativas (sempre grava token_atual, mesmo se o SQL da coluna
    // ainda não rodou — senão o login quebraria até rodar o ALTER)
    const _patchBase = {
      ultimo_login: new Date().toISOString(),
      tentativas_falhas: 0,
      bloqueado_ate: null,
      token_atual: sessaoToken,
      token_expira_em: sessaoExpira,
      ultimo_user_agent: userAgent
    };
    const _patchUrl = SUPA_URL + '/rest/v1/usuarios_login?pessoa_id=eq.' + encodeURIComponent(usuario.pessoa_id);
    try {
      const rPatch = await fetch(_patchUrl, {
        method: 'PATCH',
        headers: svcHeaders({ 'Content-Type':'application/json', 'Prefer':'return=minimal' }),
        body: JSON.stringify(Object.assign({ sessoes_ativas: _sessoes }, _patchBase))
      });
      // se a coluna sessoes_ativas ainda não existe (ALTER não rodou), PostgREST
      // recusa o PATCH inteiro → refaz sem ela pra não deixar o usuário sem token.
      if(!rPatch.ok){
        await fetch(_patchUrl, {
          method: 'PATCH',
          headers: svcHeaders({ 'Content-Type':'application/json', 'Prefer':'return=minimal' }),
          body: JSON.stringify(_patchBase)
        });
      }
    } catch(e){}

    // 4) Busca dados completos da pessoa
    let pessoa = null;
    try {
      const rP = await fetch(SUPA_URL + '/rest/v1/pessoas?id=eq.' + encodeURIComponent(usuario.pessoa_id) + '&select=*&limit=1', { headers: svcHeaders() });
      if(rP.ok){ const lp = await rP.json(); if(Array.isArray(lp) && lp.length) pessoa = lp[0]; }
    } catch(e){}

    const usuarioFinal = {
      id: usuario.pessoa_id,
      nome: usuario.nome,
      email: usuario.email,
      username: usuario.username,
      foto_url: pessoa ? (pessoa.foto_url || pessoa.foto) : null,
      cargo: pessoa ? pessoa.cargo : null,
      cidade: pessoa ? pessoa.cidade : null,
      categoria: pessoa ? pessoa.categoria : null,
      nivel: pessoa ? pessoa.nivel : null,
      nivel_permissao: pessoa ? pessoa.nivel_permissao : null,
      tipo: pessoa ? pessoa.tipo : null,
      data_admissao: pessoa ? (pessoa.entrada || pessoa.data_admissao || pessoa.admissao) : null,
      aniversario: pessoa ? (pessoa.nascimento || pessoa.aniversario || pessoa.aniversario_dia) : null,
      telefone: pessoa ? (pessoa.tel || pessoa.telefone) : null,
      pin_trocado: usuario.pin_trocado,
      username_escolhido: usuario.username_escolhido
    };

    // NUNCA retorna pin_hash / tokens de recuperação ao cliente
    return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:true, usuario: usuarioFinal, sessao_token: sessaoToken }) };

  } catch(err){
    console.error('[login]', err);
    return { statusCode: 200, headers: cors, body: JSON.stringify({ sucesso:false, erro:'Erro: ' + (err.message || 'desconhecido') }) };
  }
};
