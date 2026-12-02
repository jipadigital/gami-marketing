// netlify/lib/fin-acoes-ia.js
// (02/12/2026) ✨ IA no Financeiro: LER DOCUMENTO (boleto, nota fiscal, recibo, fatura) e devolver os
// campos para pré-preencher o lançamento. Só lê: nada é gravado aqui (o lançamento e o anexo são
// salvos pelo formulário, como sempre). A chave da Anthropic fica só no servidor (ANTHROPIC_API_KEY).
// Sugestão de pessoa/classificação/cidade vem do HISTÓRICO da plataforma, não da IA.
// ============================================================
'use strict';

module.exports = function(h){
  const { rest, lerTodos, ErroUsuario, txt } = h;
  const PERM = { ia_ler_documento: 'conferente' };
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
  };
  return { acoes: A, perm: PERM };
};
