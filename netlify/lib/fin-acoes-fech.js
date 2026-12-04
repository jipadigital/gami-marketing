// netlify/lib/fin-acoes-fech.js
// v14 (02/12/2026): FECHAMENTO DO MÊS. Checklist no estilo FloQast: as checagens automáticas são
// calculadas aqui na hora (só leitura); as tarefas manuais e o "fechar/reabrir" são RPC (auditados).
// Quando o mês é fechado, o banco trava lançamento/baixa com data naquele mês (fin_trg_*_mes_fechado).
// ============================================================
'use strict';

module.exports = function(h){
  const { rest, rpc, lerTodos, ErroUsuario, txt, NIVEL, svc } = h;

  const PERM = { fech_ver: 'leitor', fech_tarefa: 'conferente', fech_fechar: 'gestor', fech_reabrir: 'gestor' };
  // v15: cada cidade fecha separada (unidade = id da fin_unidades); sem unidade = visão "Todas" (empresa)
  const unOk = v => { const n = Number(v); if(!Number.isInteger(n) || n <= 0) throw new ErroUsuario('Cidade inválida'); return n; };
  const inIds = ids => '(' + ids.map(encodeURIComponent).join(',') + ')';

  // catálogo do checklist. auto = checagem calculada (0 pendência = ok). quem: papel mínimo para marcar.
  const TAREFAS = [
    { codigo: 'extratos', titulo: 'Extratos do Cora importados até o último dia do mês', ajuda: 'Toda conta ativa precisa ter extrato até o fim do mês (Extrato › Enviar extrato).', auto: true, ir: 'importar' },
    { codigo: 'extrato_conferido', titulo: 'Linhas do extrato do mês conferidas', ajuda: 'Nenhuma linha do mês pendente, esperando a 2ª conferência ou marcada como suspeita.', auto: true, ir: 'extrato' },
    { codigo: 'saidas_conciliadas', titulo: 'Toda saída do banco tem lançamento (conciliação)', ajuda: 'Saídas do extrato do mês sem lançamento ligado (Extrato › Conciliação).', auto: true, ir: 'conciliacao' },
    { codigo: 'pagar_em_dia', titulo: 'Contas a pagar do mês resolvidas', ajuda: 'Contas a pagar que venceram no mês e continuam pendentes: dar baixa, mudar o vencimento ou cancelar.', auto: true, ir: 'pagar_lista' },
    { codigo: 'receber_revisado', titulo: 'Contas a receber do mês revisadas', ajuda: 'Cobranças que venceram no mês e não foram recebidas. Se for inadimplência real, marque como revisado com a observação.', auto: true, ir: 'receber_lista' },
    { codigo: 'classificados', titulo: 'Todo lançamento do mês tem classificação', ajuda: 'Lançamentos do mês sem classificação não aparecem certo no DRE.', auto: true, ir: 'pagar_lista' },
    { codigo: 'comprovantes', titulo: 'Pagamentos do mês com comprovante', ajuda: 'Contas pagas no mês sem nenhum anexo.', auto: true, ir: 'pagar_lista' },
    { codigo: 'alertas', titulo: 'Alertas antifraude resolvidos', ajuda: 'Alertas abertos criados até o fim do mês.', auto: true, ir: 'alertas' },
    { codigo: 'controles', titulo: 'Controles do mês confirmados', ajuda: 'Bags, camisetas, créditos, motoboys e empresas do mês sem a confirmação de outra pessoa.', auto: true, ir: 'pl_motoboy_semanal' },
    { codigo: 'dre_revisado', titulo: 'DRE do mês revisado e comparado com o mês anterior', ajuda: 'Abra Relatórios › DRE, compare com o mês anterior e anote o que variou muito.', auto: false, quem: 'gestor', ir: 'rel_dre' },
    { codigo: 'folha_impostos', titulo: 'Salários, encargos e impostos do mês lançados', ajuda: 'Folha, FGTS, INSS, impostos sobre a venda e o Simples do mês lançados (mesmo que vençam no mês seguinte).', auto: false, ir: 'pagar_lista' },
  ];
  const POR_COD = {}; TAREFAS.forEach(t => { POR_COD[t.codigo] = t; });

  const mesOk = v => { const m = String(v || '').match(/^(\d{4})-(\d{2})(-01)?$/); if(!m || +m[2] < 1 || +m[2] > 12) throw new ErroUsuario('Mês inválido'); return m[1] + '-' + m[2] + '-01'; };
  const fimMes = ini => { const d = new Date(Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7), 0)); return d.toISOString().slice(0, 10); };
  const contar = async (caminho) => { const r = await rest(caminho, { headers: svc({ 'Range-Unit': 'items', 'Range': '0-0', 'Prefer': 'count=exact' }) }); return Number(String(r.headers && r.headers.get('content-range') || '').split('/')[1]) || 0; };
  const somar = l => Math.round(l.reduce((a, x) => a + (Number(x.valor_final) || 0), 0) * 100) / 100;

  // todas as checagens automáticas de um mês (só leitura)
  async function checar(ini, un){
    const fim = fimMes(ini), r = {};
    // 1) extratos até o fim do mês, por conta ativa DA CIDADE
    const contas = (await rest('fin_contas?ativo=is.true&unidade_id=eq.' + un + '&select=id,nome&order=nome.asc')).data || [];
    const ids = contas.map(c => c.id), fC = ids.length ? 'conta_id=in.' + inIds(ids) + '&' : null, fU = 'unidade_id=eq.' + un + '&';
    const ult = await Promise.all(contas.map(c => rest('fin_extrato?conta_id=eq.' + c.id + '&data=lte.' + fim + '&select=data&order=data.desc&limit=1').then(r => (r.data || [])[0])));
    const faltam = [];
    contas.forEach((c, i) => { const u = ult[i]; if(!u || u.data < fim) faltam.push({ nome: c.nome, ultimo: u ? u.data : null }); });
    r.extratos = { pendencias: faltam.length, detalhe: contas.length ? faltam.slice(0, 20).map(x => x.nome + (x.ultimo ? ' (até ' + x.ultimo.split('-').reverse().join('/') + ')' : ' (nenhum)')) : ['Nenhuma conta bancária ligada a esta cidade'] };
    // 2) extrato conferido
    r.extrato_conferido = { pendencias: !fC ? 0 : await contar('fin_v_extrato?' + fC + 'data=gte.' + ini + '&data=lte.' + fim + '&status=in.(pendente,aguardando_2a,suspeito,divergente)&select=id') };
    // 3) saídas sem lançamento
    const said = !fC ? [] : await lerTodos('fin_extrato?' + fC + 'data=gte.' + ini + '&data=lte.' + fim + '&valor=lt.0&select=id,valor&order=id.asc', 50000);
    let semLanc = 0, valSem = 0;
    if(said.length){
      const conc = new Set((await lerTodos('fin_conciliacoes?ativo=is.true&extrato_id=gte.' + said[0].id + '&extrato_id=lte.' + said[said.length - 1].id + '&select=extrato_id', 100000)).map(x => x.extrato_id));
      said.forEach(e => { if(!conc.has(e.id)){ semLanc++; valSem += Math.abs(Number(e.valor)); } });
    }
    r.saidas_conciliadas = { pendencias: semLanc, valor: Math.round(valSem * 100) / 100 };
    // 4) a pagar vencido no mês e pendente; 5) a receber
    const pend = await lerTodos('fin_v_lanc?' + fU + 'da_plataforma=is.true&status=eq.pendente&vencimento=gte.' + ini + '&vencimento=lte.' + fim + '&select=id,tipo,valor_final', 20000);
    const pp = pend.filter(x => x.tipo === 'pagar'), pr = pend.filter(x => x.tipo === 'receber');
    r.pagar_em_dia = { pendencias: pp.length, valor: somar(pp) };
    r.receber_revisado = { pendencias: pr.length, valor: somar(pr) };
    // 6) sem classificação (competência no mês)
    r.classificados = { pendencias: await contar('fin_v_lanc?' + fU + 'da_plataforma=is.true&status=neq.cancelado&competencia=gte.' + ini + '&competencia=lte.' + fim + '&classificacao_id=is.null&select=id') };
    // 7) pagos sem comprovante
    r.comprovantes = { pendencias: await contar('fin_v_lanc?' + fU + 'da_plataforma=is.true&tipo=eq.pagar&status=eq.pago&data_pagamento=gte.' + ini + '&data_pagamento=lte.' + fim + '&anexos=eq.0&select=id') };
    // 8) alertas abertos até o fim do mês ligados à cidade (pela conta bancária ou pelo lançamento)
    const abertos = await lerTodos('fin_alertas?status=eq.aberto&kmn_lanc_id=is.null&regra=not.like.KMN_*&criado_em=lte.' + fim + 'T23:59:59-03:00&select=id,conta_id,lancamento_id', 5000);
    const lIds = [...new Set(abertos.filter(a => a.lancamento_id).map(a => a.lancamento_id))];
    const lDaCidade = new Set(lIds.length ? (await lerTodos('fin_lancamentos?' + fU + 'id=in.' + inIds(lIds) + '&select=id', 5000)).map(x => x.id) : []);
    r.alertas = { pendencias: abertos.filter(a => (a.conta_id && ids.indexOf(a.conta_id) >= 0) || (a.lancamento_id && lDaCidade.has(a.lancamento_id))).length };
    // 9) controles sem confirmação (registros pela data/semana; cobranças pela semana)
    const semConf = 'or=(conf_status.is.null,conf_status.neq.ok)';
    // (linha de motoboy semanal tem data = segunda da semana; cobrança do Kamino não entra: é cópia)
    const reg = await contar('fin_ctl_v_registros?' + fU + 'status=eq.ativo&' + semConf + '&data=gte.' + ini + '&data=lte.' + fim + '&select=id');
    const cob = await contar('fin_ctl_v_cobrancas?' + fU + 'status=eq.ativa&origem=neq.kamino&' + semConf + '&semana_ini=gte.' + ini + '&semana_ini=lte.' + fim + '&select=id');
    r.controles = { pendencias: reg + cob, detalhe: [reg + ' linha(s) de planilha', cob + ' cobrança(s) de empresa'] };
    return r;
  }

  // visão "Todas": as cidades lado a lado + o que é da empresa toda (só leitura, rápido: não calcula o checklist de cada cidade)
  async function verTodas(ini){
    const fim = fimMes(ini);
    const [unidades, fechs, tarefas, [mes], meses, contasSem, lancSem] = await Promise.all([
      rest('fin_unidades?ativo=is.true&select=id,nome&order=nome.asc').then(r => r.data || []),
      rest('fin_fech_cidades?mes=eq.' + ini + '&select=unidade_id,status,fechado_por,fechado_em,reaberto_por,reaberto_em,motivo_reabertura').then(r => r.data || []),
      rest('fin_fech_tarefas?mes=eq.' + ini + '&unidade_id=gt.0&status=neq.pendente&select=unidade_id').then(r => r.data || []),
      rest('fin_fech_meses?mes=eq.' + ini + '&select=*').then(r => r.data || []),
      rest('fin_fech_meses?select=mes,status&order=mes.desc&limit=24').then(r => r.data || []),
      rest('fin_contas?ativo=is.true&unidade_id=is.null&select=nome&order=nome.asc').then(r => r.data || []),
      contar('fin_v_lanc?da_plataforma=is.true&status=neq.cancelado&unidade_id=is.null&competencia=gte.' + ini + '&competencia=lte.' + fim + '&select=id'),
    ]);
    const F = {}; fechs.forEach(x => { F[x.unidade_id] = x; });
    const marc = {}; tarefas.forEach(x => { marc[x.unidade_id] = (marc[x.unidade_id] || 0) + 1; });
    const cidades = unidades.map(u => Object.assign({ id: u.id, nome: u.nome, status: (F[u.id] || {}).status || 'aberto', marcadas: marc[u.id] || 0 }, F[u.id] ? { fechado_por: F[u.id].fechado_por, fechado_em: F[u.id].fechado_em, motivo_reabertura: F[u.id].motivo_reabertura } : {}));
    const fechado = !!(mes && mes.status === 'fechado');
    const fechadas = cidades.filter(c => c.status === 'fechado').length;
    return { mes: ini, fim, visao: 'todas', status: fechado ? 'fechado' : 'aberto', info: mes || null, cidades, historico: meses,
      empresa: { contas_sem_cidade: contasSem.map(c => c.nome), lanc_sem_cidade: lancSem },
      pode_fechar: !fechado && cidades.length > 0 && fechadas === cidades.length && lancSem === 0 && new Date(Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7), 1)) <= new Date(Date.now() - 3 * 3600e3) };
  }

  async function verCidade(ini, un){
    const [[u], [fc], salvas, [mes], hist] = await Promise.all([
      rest('fin_unidades?id=eq.' + un + '&select=id,nome,ativo').then(r => r.data || []),
      rest('fin_fech_cidades?mes=eq.' + ini + '&unidade_id=eq.' + un + '&select=*').then(r => r.data || []),
      rest('fin_fech_tarefas?mes=eq.' + ini + '&unidade_id=eq.' + un + '&select=codigo,status,responsavel,obs,feito_por,feito_em').then(r => r.data || []),
      rest('fin_fech_meses?mes=eq.' + ini + '&select=status').then(r => r.data || []),
      rest('fin_fech_cidades?unidade_id=eq.' + un + '&select=mes,status&order=mes.desc&limit=24').then(r => r.data || []),
    ]);
    if(!u) throw new ErroUsuario('Cidade não encontrada');
    const fechado = !!(fc && fc.status === 'fechado');
    const auto = fechado && fc.resumo && fc.resumo.checagens ? fc.resumo.checagens : await checar(ini, un);
    const s = {}; salvas.forEach(x => { s[x.codigo] = x; });
    const tarefas = TAREFAS.map(t => {
      const sv = s[t.codigo] || { status: 'pendente' }, ch = t.auto ? auto[t.codigo] : null;
      const okAuto = t.auto && ch && ch.pendencias === 0;
      const concluida = okAuto || sv.status === 'nao_se_aplica' || (sv.status === 'feito' && (!t.auto || (sv.obs && sv.obs.length >= 10)));
      return Object.assign({}, t, { check: ch, ok_auto: okAuto, status: sv.status, responsavel: sv.responsavel || null, obs: sv.obs || null, feito_por: sv.feito_por || null, feito_em: sv.feito_em || null, concluida });
    });
    return { mes: ini, fim: fimMes(ini), visao: 'cidade', unidade: { id: u.id, nome: u.nome, ativo: u.ativo }, status: fechado ? 'fechado' : 'aberto', info: fc || null,
      empresa_fechada: !!(mes && mes.status === 'fechado'), tarefas, historico: hist,
      pode_fechar: !fechado && u.ativo && tarefas.every(t => t.concluida) && new Date(Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7), 1)) <= new Date(Date.now() - 3 * 3600e3) };
  }

  const A = {
    async fech_ver(b){
      const ini = mesOk(b.mes);
      return b.unidade ? verCidade(ini, unOk(b.unidade)) : verTodas(ini);
    },
    async fech_tarefa(b, ctx){
      const ini = mesOk(b.mes), un = unOk(b.unidade), t = POR_COD[b.codigo]; if(!t) throw new ErroUsuario('Tarefa inválida');
      if(t.quem && NIVEL[ctx.papel] < NIVEL[t.quem] && b.status !== 'pendente') throw new ErroUsuario('Esta tarefa é marcada pela gestora');
      const st = ['pendente', 'feito', 'nao_se_aplica'].indexOf(b.status) >= 0 ? b.status : null; if(!st) throw new ErroUsuario('Situação inválida');
      const obs = txt(b.obs, 1000);
      if(t.auto && st === 'feito'){
        const ch = (await checar(ini, un))[t.codigo];
        if(ch && ch.pendencias > 0 && obs.length < 10) throw new ErroUsuario('Ainda há ' + ch.pendencias + ' pendência(s). Resolva, ou explique na observação por que pode ficar assim (mín. 10 letras).');
      }
      return rpc('fin_fech_tarefa_salvar', { p_ator: ctx.pessoaId, p_mes: ini, p_unidade: un, p_codigo: t.codigo, p_status: st, p_responsavel: txt(b.responsavel, 60) || null, p_obs: obs || null });
    },
    async fech_fechar(b, ctx){
      const ini = mesOk(b.mes);
      if(b.unidade){
        const v = await verCidade(ini, unOk(b.unidade));
        if(v.status === 'fechado') throw new ErroUsuario('Esta cidade já fechou o mês');
        const falta = v.tarefas.filter(t => !t.concluida).map(t => t.titulo);
        if(falta.length) throw new ErroUsuario('Falta concluir: ' + falta.join('; '));
        const checagens = {}; v.tarefas.forEach(t => { if(t.check) checagens[t.codigo] = t.check; });
        const tot = await lerTodos('fin_v_lanc?unidade_id=eq.' + v.unidade.id + '&da_plataforma=is.true&status=neq.cancelado&competencia=gte.' + v.mes + '&competencia=lte.' + v.fim + '&select=tipo,valor_final,status', 50000);
        const resumo = { checagens, tarefas: v.tarefas.map(t => ({ codigo: t.codigo, status: t.status, ok_auto: t.ok_auto, obs: t.obs, feito_por: t.feito_por })),
          totais: { pagar: somar(tot.filter(x => x.tipo === 'pagar')), receber: somar(tot.filter(x => x.tipo === 'receber')), pago: somar(tot.filter(x => x.tipo === 'pagar' && x.status === 'pago')), recebido: somar(tot.filter(x => x.tipo === 'receber' && x.status === 'pago')) } };
        return rpc('fin_fech_cidade_fechar', { p_ator: ctx.pessoaId, p_mes: v.mes, p_unidade: v.unidade.id, p_resumo: resumo });
      }
      // empresa: todas as cidades fechadas e nenhum lançamento sem cidade
      const v = await verTodas(ini);
      if(v.status === 'fechado') throw new ErroUsuario('O mês da empresa já está fechado');
      const abertas = v.cidades.filter(c => c.status !== 'fechado').map(c => c.nome);
      if(abertas.length) throw new ErroUsuario('Ainda falta fechar: ' + abertas.join(', '));
      if(v.empresa.lanc_sem_cidade) throw new ErroUsuario(v.empresa.lanc_sem_cidade + ' lançamento(s) do mês sem cidade. Coloque a cidade antes de fechar.');
      const tot = await lerTodos('fin_v_lanc?da_plataforma=is.true&status=neq.cancelado&competencia=gte.' + v.mes + '&competencia=lte.' + v.fim + '&select=tipo,valor_final,status', 50000);
      const resumo = { cidades: v.cidades.map(c => ({ id: c.id, nome: c.nome, fechado_por: c.fechado_por, fechado_em: c.fechado_em })),
        totais: { pagar: somar(tot.filter(x => x.tipo === 'pagar')), receber: somar(tot.filter(x => x.tipo === 'receber')), pago: somar(tot.filter(x => x.tipo === 'pagar' && x.status === 'pago')), recebido: somar(tot.filter(x => x.tipo === 'receber' && x.status === 'pago')) } };
      return rpc('fin_fech_fechar', { p_ator: ctx.pessoaId, p_mes: v.mes, p_resumo: resumo });
    },
    async fech_reabrir(b, ctx){
      const ini = mesOk(b.mes), motivo = txt(b.motivo, 500);
      if(motivo.length < 10) throw new ErroUsuario('Diga o motivo (mínimo 10 letras)');
      if(b.unidade) return rpc('fin_fech_cidade_reabrir', { p_ator: ctx.pessoaId, p_mes: ini, p_unidade: unOk(b.unidade), p_motivo: motivo });
      return rpc('fin_fech_reabrir', { p_ator: ctx.pessoaId, p_mes: ini, p_motivo: motivo });
    },
  };
  return { acoes: A, perm: PERM, TAREFAS };
};
