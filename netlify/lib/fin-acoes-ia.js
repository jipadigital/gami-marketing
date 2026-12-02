// netlify/lib/fin-acoes-ia.js
// (02/12/2026) ✨ IA no Financeiro: LER DOCUMENTO (boleto, nota fiscal, recibo, fatura) e devolver os
// campos para pré-preencher o lançamento. Só lê: nada é gravado aqui (o lançamento e o anexo são
// salvos pelo formulário, como sempre). A chave da Anthropic fica só no servidor (ANTHROPIC_API_KEY).
// Sugestão de pessoa/classificação/cidade vem do HISTÓRICO da plataforma, não da IA.
// ============================================================
'use strict';

module.exports = function(h){
  const { rest, lerTodos, ErroUsuario, txt } = h;
  const PERM = { ia_ler_documento: 'conferente', ia_perguntar: 'leitor' };
  const MIMES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
  const MODELO = 'claude-opus-5-5';

  // esquema da resposta (structured outputs: o JSON sempre vem nesse formato)
  const ESQUEMA = {
    type: 'object', additionalProperties: false,
    required: ['tipo_documento', 'beneficiario_nome', 'beneficiario_documento', 'valor', 'vencimento', 'data_emissao', 'linha_digitavel',
               'pix_copia_cola', 'numero_nf', 'descricao', 'confianca', 'avisos'],
    properties: {
      tipo_documento: { type: 'string', enum: ['boleto', 'nota_fiscal', 'recibo', 'fatura', 'outro'] },
      beneficiario_nome: { type: 'string', description: 'Quem RECEBE o dinheiro (cedente/emitente/prestador). Nunca a Gâmi (pagadora).' },
      beneficiario_documento: { type: 'string', description: 'CNPJ ou CPF de quem recebe, só dígitos; vazio se não aparecer.' },
      valor: { type: 'number', description: 'Valor a pagar em reais (do documento, sem juros futuros). 0 se não der para ler.' },
      vencimento: { type: 'string', description: 'AAAA-MM-DD; vazio se não houver.' },
      data_emissao: { type: 'string', description: 'AAAA-MM-DD; vazio se não houver.' },
      linha_digitavel: { type: 'string', description: 'Linha digitável do boleto, só dígitos (47 ou 48); vazio se não houver.' },
      pix_copia_cola: { type: 'string', description: 'Código Pix copia e cola completo, se estiver no documento; senão vazio.' },
      numero_nf: { type: 'string', description: 'Número da nota fiscal; vazio se não houver.' },
      descricao: { type: 'string', description: 'Descrição curta do que está sendo pago, até 80 caracteres (ex.: "Internet fibra novembro/2026").' },
      confianca: { type: 'string', enum: ['alta', 'media', 'baixa'] },
      avisos: { type: 'array', items: { type: 'string' }, description: 'Problemas para a pessoa conferir (ex.: valor ilegível, documento vencido, dois valores diferentes).' },
    },
  };
  const INSTRUCAO = 'Você lê documentos de contas a pagar da Gâmi Delivery (empresa de entregas, Brasil). ' +
    'Extraia os campos do documento anexado. Regras: o beneficiário é quem RECEBE o pagamento (cedente do boleto, emitente da nota, prestador); a Gâmi é a pagadora e nunca é o beneficiário. ' +
    'Não invente: se um campo não estiver legível, deixe vazio (ou 0 no valor) e explique em "avisos". Datas em AAAA-MM-DD. Valor em reais como número (1234.56). ' +
    'Linha digitável e CNPJ/CPF só com dígitos. Em "avisos", aponte qualquer coisa que a pessoa precise conferir antes de lançar.';

  let cliente = null;
  function anthropic(){
    if(!process.env.ANTHROPIC_API_KEY) throw new ErroUsuario('A IA não está configurada no servidor (falta a chave).', 503);
    if(!cliente){ const Anthropic = require('@anthropic-ai/sdk'); cliente = new (Anthropic.default || Anthropic)({ maxRetries: 0, timeout: 24000 }); }
    return cliente;
  }
  const dig = s => String(s || '').replace(/\D/g, '');
  const dataOk = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s + 'T12:00:00Z')) ? s : '';
  const moda = arr => { const c = {}; let best = null; arr.filter(v => v != null && v !== '').forEach(v => { c[v] = (c[v] || 0) + 1; if(best === null || c[v] > c[best]) best = v; }); return best; };

  // sugestão pelo histórico: quem é o fornecedor e como ele costuma ser lançado
  async function sugerir(leitura){
    let pessoa = null;
    const doc = dig(leitura.beneficiario_documento);
    if(doc.length === 11 || doc.length === 14) pessoa = ((await rest('fin_pessoas?documento=eq.' + doc + '&ativo=is.true&select=id,nome&limit=1')).data || [])[0] || null;
    const nome = txt(leitura.beneficiario_nome, 120).replace(/[%*,()]/g, ' ').trim();
    if(!pessoa && nome.length >= 3) pessoa = ((await rest('fin_pessoas?nome=ilike.' + encodeURIComponent(nome) + '&ativo=is.true&select=id,nome&limit=1')).data || [])[0] || null;
    const s = { pessoa_id: pessoa ? pessoa.id : null, pessoa_nome: pessoa ? pessoa.nome : null, classificacao_id: null, unidade_id: null, centro_custo_id: null, forma: null, conta_id: null, base: 0 };
    if(pessoa){
      const hist = await lerTodos('fin_v_lanc?pessoa_id=eq.' + pessoa.id + '&tipo=eq.pagar&status=neq.cancelado&select=classificacao_id,unidade_id,centro_custo_id,forma,conta_id&order=id.desc', 30);
      s.base = hist.length;
      ['classificacao_id', 'unidade_id', 'centro_custo_id', 'forma', 'conta_id'].forEach(k => { s[k] = moda(hist.map(x => x[k])); });
    }
    return s;
  }


  // ---------------- PERGUNTE AO FINANCEIRO: ferramentas (todas SÓ LEEM) ----------------
  const DESC_FERR = { somar_lancamentos: 'somando lançamentos', listar_lancamentos: 'procurando lançamentos', somar_controles: 'consultando os controles', resumo_extrato: 'consultando o extrato do banco' };
  const FILTROS = {
    tipo: { type: 'string', enum: ['pagar', 'receber'], description: 'Contas a pagar (despesas) ou a receber (receitas). Omita para os dois.' },
    situacao: { type: 'string', enum: ['pendente', 'atrasado', 'pago', 'cancelado', 'em_aberto'], description: 'em_aberto = pendente + atrasado. Omita para tudo menos cancelado.' },
    data_campo: { type: 'string', enum: ['vencimento', 'competencia', 'pagamento'], description: 'Qual data o período usa. Despesa/receita do mês = competencia; o que vence = vencimento; o que foi pago = pagamento.' },
    de: { type: 'string', description: 'Início do período AAAA-MM-DD' },
    ate: { type: 'string', description: 'Fim do período AAAA-MM-DD' },
    cidade_id: { type: 'integer', description: 'id da cidade/unidade (lista no sistema)' },
    classificacao_id: { type: 'integer', description: 'id da classificação do plano de contas (lista no sistema)' },
    texto: { type: 'string', description: 'Procura no nome da pessoa/empresa, na descrição e na classificação (ex.: "aluguel", "Energisa")' },
    incluir_kamino: { type: 'boolean', description: 'true só se a pessoa pedir dados do Kamino. Padrão: só o que foi lançado na plataforma.' },
  };
  const FERRAMENTAS = [
    { name: 'somar_lancamentos', description: 'Soma e conta contas a pagar/receber com filtros, opcionalmente agrupando. Use para "quanto", "total", "maiores despesas", comparações entre meses ou cidades.',
      input_schema: { type: 'object', properties: Object.assign({}, FILTROS, { agrupar_por: { type: 'string', enum: ['nenhum', 'classificacao', 'cidade', 'mes', 'pessoa', 'situacao', 'linha_dre'] } }), required: ['agrupar_por'] } },
    { name: 'listar_lancamentos', description: 'Lista lançamentos (até 30) com pessoa, valor, datas e situação. Use para "quais", "quem", "o que vence", detalhes.',
      input_schema: { type: 'object', properties: Object.assign({}, FILTROS, { ordenar: { type: 'string', enum: ['vencimento', 'maior_valor', 'pagamento_recente'] } }), required: [] } },
    { name: 'somar_controles', description: 'Soma as planilhas de Controles: motoboys semanal (faturamento e parte da Gâmi), motoboys novos, bags, camisetas, descontos e a cobrança semanal das empresas.',
      input_schema: { type: 'object', properties: {
        planilha: { type: 'string', enum: ['motoboy_semanal', 'moto_novo', 'bag', 'camiseta', 'desconto_banco', 'desconto_fora', 'cobranca_empresas'] },
        de: { type: 'string', description: 'AAAA-MM-DD' }, ate: { type: 'string', description: 'AAAA-MM-DD' },
        cidade_id: { type: 'integer' }, agrupar_por: { type: 'string', enum: ['nenhum', 'cidade', 'semana', 'mes', 'nome'] } }, required: ['planilha', 'de', 'ate'] } },
    { name: 'resumo_extrato', description: 'Entradas e saídas do extrato do banco (Cora) importado, por conta e período. Use para "quanto entrou/saiu no banco".',
      input_schema: { type: 'object', properties: { de: { type: 'string' }, ate: { type: 'string' }, conta: { type: 'string', description: 'parte do nome da conta (ex.: "Maceió")' } }, required: ['de', 'ate'] } },
  ];
  const dOk = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? s : null;
  const iOk = v => Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;
  const limpa = s => String(s || '').replace(/[^\p{L}\p{N} .\-]/gu, ' ').trim().slice(0, 60);
  const r2 = n => Math.round(n * 100) / 100;
  function filtroIA(i){
    const f = [];
    if(i.tipo === 'pagar' || i.tipo === 'receber') f.push('tipo=eq.' + i.tipo);
    if(i.situacao === 'em_aberto') f.push('status=eq.pendente');
    else if(['pendente', 'atrasado', 'pago', 'cancelado'].indexOf(i.situacao) >= 0) f.push('situacao_calc=eq.' + i.situacao);
    else f.push('status=neq.cancelado');
    const col = i.data_campo === 'competencia' ? 'competencia' : i.data_campo === 'pagamento' ? 'data_pagamento' : 'vencimento';
    if(dOk(i.de)) f.push(col + '=gte.' + i.de); if(dOk(i.ate)) f.push(col + '=lte.' + i.ate);
    if(iOk(i.cidade_id)) f.push('unidade_id=eq.' + iOk(i.cidade_id));
    if(iOk(i.classificacao_id)) f.push('classificacao_id=eq.' + iOk(i.classificacao_id));
    const q = limpa(i.texto); if(q.length >= 2) f.push('or=(pessoa_nome.ilike.*' + encodeURIComponent(q) + '*,descricao.ilike.*' + encodeURIComponent(q) + '*,classificacao_nome.ilike.*' + encodeURIComponent(q) + '*)');
    if(i.incluir_kamino !== true) f.push('da_plataforma=is.true');
    return f.join('&');
  }
  async function executarFerramenta(nome, i){
    if(nome === 'somar_lancamentos' || nome === 'listar_lancamentos'){
      const cols = 'id,tipo,status,situacao_calc,pessoa_nome,descricao,classificacao_nome,dre_linha,unidade_nome,valor_final,vencimento,competencia,data_pagamento';
      const ord = i.ordenar === 'maior_valor' ? 'valor_final.desc' : i.ordenar === 'pagamento_recente' ? 'data_pagamento.desc.nullslast' : 'vencimento.asc';
      const LIM = 20000;
      const linhas = await lerTodos('fin_v_lanc?select=' + cols + '&' + filtroIA(i) + '&order=' + ord + ',id.asc', LIM);
      const total = r2(linhas.reduce((a, x) => a + Number(x.valor_final || 0), 0));
      if(nome === 'listar_lancamentos') return { quantidade_total: linhas.length, soma_total: total, mostrando: Math.min(30, linhas.length), itens: linhas.slice(0, 30).map(x => ({ id: x.id, tipo: x.tipo, situacao: x.situacao_calc, pessoa: x.pessoa_nome, descricao: x.descricao, classificacao: x.classificacao_nome, cidade: x.unidade_nome, valor: Number(x.valor_final), vencimento: x.vencimento, pago_em: x.data_pagamento })) };
      const chave = { classificacao: x => x.classificacao_nome || '(sem classificação)', cidade: x => x.unidade_nome || '(sem cidade)', mes: x => String(x[i.data_campo === 'competencia' ? 'competencia' : i.data_campo === 'pagamento' ? 'data_pagamento' : 'vencimento'] || '').slice(0, 7) || '(sem data)',
                      pessoa: x => x.pessoa_nome || '(sem pessoa)', situacao: x => x.situacao_calc, linha_dre: x => x.dre_linha || '(sem linha)' }[i.agrupar_por];
      const out = { quantidade: linhas.length, total, parcial: linhas.length >= LIM };
      if(chave){ const g = {}; linhas.forEach(x => { const k = chave(x); g[k] = g[k] || { grupo: k, quantidade: 0, total: 0 }; g[k].quantidade++; g[k].total += Number(x.valor_final || 0); });
        out.grupos = Object.values(g).map(x => Object.assign(x, { total: r2(x.total) })).sort((a, b) => i.agrupar_por === 'mes' ? a.grupo.localeCompare(b.grupo) : b.total - a.total).slice(0, 40); }
      return out;
    }
    if(nome === 'somar_controles'){
      const de = dOk(i.de), ate = dOk(i.ate); if(!de || !ate) throw new Error('Período obrigatório');
      const un = iOk(i.cidade_id);
      let linhas;
      if(i.planilha === 'cobranca_empresas'){
        linhas = (await lerTodos('fin_ctl_v_cobrancas?status=eq.ativa&semana_ini=gte.' + de + '&semana_ini=lte.' + ate + (un ? '&unidade_id=eq.' + un : '') + '&select=unidade_nome,semana_ini,empresa,liquido,recebido,saldo,origem', 30000))
          .map(x => ({ cidade: x.unidade_nome, data: x.semana_ini, nome: x.empresa, valor: Number(x.liquido || 0), recebido: Number(x.recebido || 0), em_aberto: Number(x.saldo || 0), origem: x.origem }));
      } else {
        const tipos = ['motoboy_semanal', 'moto_novo', 'bag', 'camiseta', 'desconto_banco', 'desconto_fora']; if(tipos.indexOf(i.planilha) < 0) throw new Error('Planilha inválida');
        linhas = (await lerTodos('fin_ctl_v_registros?tipo=eq.' + i.planilha + '&status=eq.ativo&data=gte.' + de + '&data=lte.' + ate + (un ? '&unidade_id=eq.' + un : '') + '&select=unidade_nome,data,nome,valor,valor_gami', 30000))
          .map(x => ({ cidade: x.unidade_nome, data: x.data, nome: x.nome, valor: Number(x.valor || 0), gami: Number(x.valor_gami || 0) }));
      }
      const soma = k => r2(linhas.reduce((a, x) => a + (x[k] || 0), 0));
      const out = { linhas: linhas.length, valor: soma('valor') };
      if(i.planilha === 'motoboy_semanal') out.parte_gami = soma('gami');
      if(i.planilha === 'cobranca_empresas'){ out.recebido = soma('recebido'); out.em_aberto = soma('em_aberto'); out.observacao = 'Cobranças com origem "kamino" são cópia do Kamino, que parou de receber baixa em set/2026: o "em aberto" delas não é confiável.'; }
      const chave = { cidade: x => x.cidade, semana: x => x.data, mes: x => String(x.data).slice(0, 7), nome: x => x.nome }[i.agrupar_por];
      if(chave){ const g = {}; linhas.forEach(x => { const k = chave(x) || '-'; g[k] = g[k] || { grupo: k, linhas: 0, valor: 0 }; g[k].linhas++; g[k].valor += x.valor; if(x.gami != null) g[k].gami = (g[k].gami || 0) + x.gami; });
        out.grupos = Object.values(g).map(x => Object.assign(x, { valor: r2(x.valor), gami: x.gami != null ? r2(x.gami) : undefined })).sort((a, b) => b.valor - a.valor).slice(0, 40); }
      return out;
    }
    if(nome === 'resumo_extrato'){
      const de = dOk(i.de), ate = dOk(i.ate); if(!de || !ate) throw new Error('Período obrigatório');
      const linhas = await lerTodos('fin_v_extrato?data=gte.' + de + '&data=lte.' + ate + '&select=conta_nome,valor', 50000);
      const q = limpa(i.conta).toLowerCase();
      const g = {}; linhas.filter(x => !q || String(x.conta_nome || '').toLowerCase().includes(q)).forEach(x => { const k = x.conta_nome || '-'; g[k] = g[k] || { conta: k, entradas: 0, saidas: 0, linhas: 0 }; g[k].linhas++; if(Number(x.valor) > 0) g[k].entradas += Number(x.valor); else g[k].saidas += Number(x.valor); });
      const contas = Object.values(g).map(x => ({ conta: x.conta, linhas: x.linhas, entradas: r2(x.entradas), saidas: r2(x.saidas) }));
      return { contas, observacao: contas.length ? undefined : 'Nenhum extrato importado nesse período (as meninas sobem o OFX do Cora).' };
    }
    throw new Error('Ferramenta desconhecida');
  }
  let cacheCad = null, cacheCadEm = 0;
  async function sistemaPergunta(){
    if(!cacheCad || Date.now() - cacheCadEm > 10 * 60e3){
      const [un, cl] = await Promise.all([rest('fin_unidades?ativo=is.true&select=id,nome&order=nome.asc').then(r => r.data || []), rest('fin_classificacoes?ativo=is.true&select=id,nome,grupo&order=ordem.asc').then(r => r.data || [])]);
      cacheCad = 'Cidades/unidades (id: nome): ' + un.map(u => u.id + ': ' + u.nome).join('; ') + '\nClassificações (id: nome [grupo]): ' + cl.map(c => c.id + ': ' + c.nome + ' [' + c.grupo + ']').join('; ');
      cacheCadEm = Date.now();
    }
    const hoje = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
    return 'Você é o assistente do Financeiro da Gâmi Delivery (empresa de entregas por motoboy em 8 cidades do Nordeste). Responde perguntas da equipe financeira em português do Brasil, consultando os dados com as ferramentas (todas só leem; você não altera nada).\n' +
      'Regras: use sempre as ferramentas antes de afirmar número; nunca invente valores. Valores em R$ no formato brasileiro (R$ 1.234,56). Diga o período e o critério usados (por competência, vencimento ou pagamento). Seja direto e CURTO (no máximo umas 120 palavras): comece pela resposta, depois um detalhe curto; use tabela simples (markdown, no máximo 10 linhas) quando houver vários itens. Peça os dados que precisar de uma vez só (várias ferramentas na mesma rodada). Não use travessão.\n' +
      'Os totais vêm do que foi LANÇADO NA PLATAFORMA. A cópia do Kamino tem milhares de contas sem baixa (o Kamino parou de receber baixa em set/2026), então só inclua dados do Kamino se a pessoa pedir, avisando que não são confiáveis. Se a resposta vier zerada porque ainda não há lançamentos na plataforma, diga isso claramente.\n' +
      'Se a pergunta for ambígua (ex.: período não dito), assuma o mais provável (mês atual ou anterior), diga o que assumiu e responda.\n' +
      'Hoje é ' + hoje + '.\n' + cacheCad;
  }

  const A = {
    async ia_ler_documento(b){
      const mime = String(b.mime || '').toLowerCase();
      if(MIMES.indexOf(mime) < 0) throw new ErroUsuario('Mande um PDF ou uma foto (PNG, JPG ou WEBP)');
      const b64 = String(b.base64 || '').replace(/\s/g, '');
      if(!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw new ErroUsuario('Arquivo inválido');
      if(b64.length * 0.75 > 4 * 1024 * 1024) throw new ErroUsuario('Arquivo maior que 4 MB');
      const bloco = mime === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } }
        : { type: 'image', source: { type: 'base64', media_type: mime, data: b64 } };
      let resp;
      try {
        resp = await anthropic().beta.messages.create({
          model: MODELO, max_tokens: 4000,
          betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',   // se o modelo recusar, outro modelo tenta na mesma chamada
          output_config: { effort: 'low', format: { type: 'json_schema', schema: ESQUEMA } },
          system: INSTRUCAO,
          messages: [{ role: 'user', content: [bloco, { type: 'text', text: 'Leia este documento e devolva os campos.' }] }],
        });
      } catch(e){
        const st = e && e.status;
        if(st === 429) throw new ErroUsuario('A IA está ocupada agora. Tente de novo em 1 minuto.', 429);
        if(st === 400) throw new ErroUsuario('A IA não conseguiu abrir este arquivo. Tente uma foto mais nítida ou o PDF original.');
        throw new ErroUsuario('Não consegui falar com a IA agora. Preencha à mão ou tente de novo.', 502);
      }
      if(resp.stop_reason === 'refusal') throw new ErroUsuario('A IA não leu este documento. Preencha à mão.');
      const texto = (resp.content || []).filter(x => x.type === 'text').map(x => x.text).join('');
      let l; try { l = JSON.parse(texto); } catch(e){ throw new ErroUsuario('A IA devolveu uma leitura incompleta. Tente de novo.'); }
      // limpeza/validação do que voltou (a IA pode errar: a pessoa sempre confere)
      const leitura = {
        tipo_documento: l.tipo_documento, beneficiario_nome: txt(l.beneficiario_nome, 200), beneficiario_documento: dig(l.beneficiario_documento).slice(0, 14),
        valor: Number(l.valor) > 0 && Number(l.valor) < 1e8 ? Math.round(Number(l.valor) * 100) / 100 : 0,
        vencimento: dataOk(l.vencimento), data_emissao: dataOk(l.data_emissao),
        linha_digitavel: [47, 48].indexOf(dig(l.linha_digitavel).length) >= 0 ? dig(l.linha_digitavel) : '',
        pix_copia_cola: txt(l.pix_copia_cola, 600), numero_nf: txt(l.numero_nf, 40), descricao: txt(l.descricao, 120),
        confianca: ['alta', 'media', 'baixa'].indexOf(l.confianca) >= 0 ? l.confianca : 'baixa',
        avisos: (Array.isArray(l.avisos) ? l.avisos : []).slice(0, 6).map(a => txt(a, 200)),
      };
      if(dig(l.linha_digitavel) && !leitura.linha_digitavel) leitura.avisos.push('A linha digitável lida não tem 47/48 dígitos: confira no boleto.');
      return { leitura, sugestao: await sugerir(leitura) };
    },

    // ✨ PERGUNTE AO FINANCEIRO: assistente que responde em português consultando os dados com ferramentas SÓ DE LEITURA.
    // Cada chamada faz UMA rodada da IA (o navegador repete enquanto "continuar" vier true), pra caber no limite do Netlify.
    async ia_perguntar(b, ctx){
      let msgs = Array.isArray(b.mensagens) ? b.mensagens : [];
      if(JSON.stringify(msgs).length > 300000 || msgs.length > 60) throw new ErroUsuario('Conversa muito longa: comece uma nova.');
      // só aceita o formato que o próprio servidor devolveu (user/assistant e blocos conhecidos)
      const TIPOS = ['text', 'tool_use', 'tool_result', 'thinking', 'redacted_thinking', 'fallback'];
      msgs.forEach(m => {
        if(!m || ['user', 'assistant'].indexOf(m.role) < 0) throw new ErroUsuario('Conversa inválida: comece uma nova.');
        if(Array.isArray(m.content) && m.content.some(c => !c || TIPOS.indexOf(c.type) < 0)) throw new ErroUsuario('Conversa inválida: comece uma nova.');
      });
      const pergunta = txt(b.pergunta, 1000);
      if(pergunta) msgs = msgs.concat([{ role: 'user', content: pergunta }]);
      if(!msgs.length) throw new ErroUsuario('Faça uma pergunta');
      const sys = await sistemaPergunta();
      let resp;
      try {
        resp = await anthropic().beta.messages.create({
          model: MODELO, max_tokens: 1500,
          betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
          output_config: { effort: 'low' },
          system: sys, tools: FERRAMENTAS, messages: msgs,
        }, { timeout: 8500 });   // o Netlify corta a função em ~10 s: melhor avisar do que cair num erro genérico
      } catch(e){
        if(e && (e.name === 'APIConnectionTimeoutError' || /timed? ?out/i.test(e.message || ''))) throw new ErroUsuario('A resposta demorou demais. Tente uma pergunta mais específica (ex.: um mês e uma cidade).', 504);
        if(e && e.status === 429) throw new ErroUsuario('A IA está ocupada agora. Tente de novo em 1 minuto.', 429);
        throw new ErroUsuario('Não consegui falar com a IA agora. Tente de novo.', 502);
      }
      if(resp.stop_reason === 'refusal') return { mensagens: msgs, continuar: false, resposta: 'Não consigo responder essa pergunta. Tente perguntar de outro jeito.' };
      msgs = msgs.concat([{ role: 'assistant', content: resp.content }]);
      const usos = resp.content.filter(c => c.type === 'tool_use');
      if(resp.stop_reason === 'tool_use' && usos.length){
        const resultados = [];
        const saidas = await Promise.all(usos.map(u => executarFerramenta(u.name, u.input || {}, ctx).then(out => ({ out, erro: false }), e => ({ out: { erro: e.message || 'falhou' }, erro: true }))));
        for(let i = 0; i < usos.length; i++){
          const u = usos[i], out = saidas[i].out, erro = saidas[i].erro;
          resultados.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 60000), is_error: erro });
        }
        msgs = msgs.concat([{ role: 'user', content: resultados }]);
        const rodadas = msgs.filter(m => m.role === 'assistant').length;
        if(rodadas >= 8) return { mensagens: msgs, continuar: false, resposta: 'A pergunta ficou complexa demais para uma resposta só. Tente dividir em perguntas menores.' };
        return { mensagens: msgs, continuar: true, consultando: usos.map(u => DESC_FERR[u.name] || u.name) };
      }
      const resposta = resp.content.filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
      return { mensagens: msgs, continuar: false, resposta: resposta || 'Não encontrei uma resposta.' };
    },
  };
  return { acoes: A, perm: PERM, _teste: { executarFerramenta, filtroIA, sistemaPergunta } };
};
