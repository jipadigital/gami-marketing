// netlify/lib/fin-acoes-fech.js
// v14 (02/12/2026): FECHAMENTO DO MÊS. Checklist no estilo FloQast: as checagens automáticas são
// calculadas aqui na hora (só leitura); as tarefas manuais e o "fechar/reabrir" são RPC (auditados).
// Quando o mês é fechado, o banco trava lançamento/baixa com data naquele mês (fin_trg_*_mes_fechado).
// ============================================================
'use strict';

module.exports = function(h){
  const { rest, rpc, lerTodos, ErroUsuario, txt, NIVEL, svc } = h;

  const PERM = { fech_ver: 'leitor', fech_tarefa: 'conferente', fech_fechar: 'gestor', fech_reabrir: 'gestor' };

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
  async function checar(ini){
    const fim = fimMes(ini), r = {};
    // 1) extratos até o fim do mês, por conta ativa
    const contas = (await rest('fin_contas?ativo=is.true&select=id,nome&order=nome.asc')).data || [];
    const ult = await Promise.all(contas.map(c => rest('fin_extrato?conta_id=eq.' + c.id + '&data=lte.' + fim + '&select=data&order=data.desc&limit=1').then(r => (r.data || [])[0])));
    const faltam = [];
    contas.forEach((c, i) => { const u = ult[i]; if(!u || u.data < fim) faltam.push({ nome: c.nome, ultimo: u ? u.data : null }); });
    r.extratos = { pendencias: faltam.length, detalhe: faltam.slice(0, 20).map(x => x.nome + (x.ultimo ? ' (até ' + x.ultimo.split('-').reverse().join('/') + ')' : ' (nenhum)')) };
    // 2) extrato conferido
    r.extrato_conferido = { pendencias: await contar('fin_v_extrato?data=gte.' + ini + '&data=lte.' + fim + '&status=in.(pendente,aguardando_2a,suspeito,divergente)&select=id') };
    // 3) saídas sem lançamento
    const said = await lerTodos('fin_extrato?data=gte.' + ini + '&data=lte.' + fim + '&valor=lt.0&select=id,valor&order=id.asc', 50000);
    let semLanc = 0, valSem = 0;
    if(said.length){
      const conc = new Set((await lerTodos('fin_conciliacoes?ativo=is.true&extrato_id=gte.' + said[0].id + '&extrato_id=lte.' + said[said.length - 1].id + '&select=extrato_id', 100000)).map(x => x.extrato_id));
      said.forEach(e => { if(!conc.has(e.id)){ semLanc++; valSem += Math.abs(Number(e.valor)); } });
    }
    r.saidas_conciliadas = { pendencias: semLanc, valor: Math.round(valSem * 100) / 100 };
    // 4) a pagar vencido no mês e pendente; 5) a receber
    const pend = await lerTodos('fin_v_lanc?da_plataforma=is.true&status=eq.pendente&vencimento=gte.' + ini + '&vencimento=lte.' + fim + '&select=id,tipo,valor_final', 20000);
    const pp = pend.filter(x => x.tipo === 'pagar'), pr = pend.filter(x => x.tipo === 'receber');
    r.pagar_em_dia = { pendencias: pp.length, valor: somar(pp) };
    r.receber_revisado = { pendencias: pr.length, valor: somar(pr) };
    // 6) sem classificação (competência no mês)
    r.classificados = { pendencias: await contar('fin_v_lanc?da_plataforma=is.true&status=neq.cancelado&competencia=gte.' + ini + '&competencia=lte.' + fim + '&classificacao_id=is.null&select=id') };
    // 7) pagos sem comprovante
    r.comprovantes = { pendencias: await contar('fin_v_lanc?da_plataforma=is.true&tipo=eq.pagar&status=eq.pago&data_pagamento=gte.' + ini + '&data_pagamento=lte.' + fim + '&anexos=eq.0&select=id') };
    // 8) alertas abertos até o fim do mês
    r.alertas = { pendencias: await contar('fin_alertas?status=eq.aberto&criado_em=lte.' + fim + 'T23:59:59-03:00&select=id') };
    // 9) controles sem confirmação (registros pela data/semana; cobranças pela semana)
    const semConf = 'or=(conf_status.is.null,conf_status.neq.ok)';
    // (linha de motoboy semanal tem data = segunda da semana; cobrança do Kamino não entra: é cópia)
    const reg = await contar('fin_ctl_v_registros?status=eq.ativo&' + semConf + '&data=gte.' + ini + '&data=lte.' + fim + '&select=id');
    const cob = await contar('fin_ctl_v_cobrancas?status=eq.ativa&origem=neq.kamino&' + semConf + '&semana_ini=gte.' + ini + '&semana_ini=lte.' + fim + '&select=id');
    r.controles = { pendencias: reg + cob, detalhe: [reg + ' linha(s) de planilha', cob + ' cobrança(s) de empresa'] };
    return r;
  }

  const A = {
    async fech_ver(b){
      const ini = mesOk(b.mes);
      const [mes] = (await rest('fin_fech_meses?mes=eq.' + ini + '&select=*')).data || [];
      const salvas = (await rest('fin_fech_tarefas?mes=eq.' + ini + '&select=codigo,status,responsavel,obs,feito_por,feito_em')).data || [];
      const fechados = ((await rest('fin_fech_meses?select=mes,status,fechado_em,fechado_por&order=mes.desc&limit=24')).data || []);
      const fechado = !!(mes && mes.status === 'fechado');
      const auto = fechado && mes.resumo && mes.resumo.checagens ? mes.resumo.checagens : await checar(ini);
      const s = {}; salvas.forEach(x => { s[x.codigo] = x; });
      const tarefas = TAREFAS.map(t => {
        const sv = s[t.codigo] || { status: 'pendente' }, ch = t.auto ? auto[t.codigo] : null;
        const okAuto = t.auto && ch && ch.pendencias === 0;
        // concluída: checagem zerada, ou marcada como feita/não se aplica (auto com pendência exige observação)
        const concluida = okAuto || sv.status === 'nao_se_aplica' || (sv.status === 'feito' && (!t.auto || (sv.obs && sv.obs.length >= 10)));
        return Object.assign({}, t, { check: ch, ok_auto: okAuto, status: sv.status, responsavel: sv.responsavel || null, obs: sv.obs || null, feito_por: sv.feito_por || null, feito_em: sv.feito_em || null, concluida });
      });
      return { mes: ini, fim: fimMes(ini), status: fechado ? 'fechado' : 'aberto', info: mes || null, tarefas, historico: fechados,
        pode_fechar: !fechado && tarefas.every(t => t.concluida) && new Date(Date.UTC(+ini.slice(0, 4), +ini.slice(5, 7), 1)) <= new Date(Date.now() - 3 * 3600e3) };
    },
    async fech_tarefa(b, ctx){
      const ini = mesOk(b.mes), t = POR_COD[b.codigo]; if(!t) throw new ErroUsuario('Tarefa inválida');
      if(t.quem && NIVEL[ctx.papel] < NIVEL[t.quem] && b.status !== 'pendente') throw new ErroUsuario('Esta tarefa é marcada pela gestora');
      const st = ['pendente', 'feito', 'nao_se_aplica'].indexOf(b.status) >= 0 ? b.status : null; if(!st) throw new ErroUsuario('Situação inválida');
      const obs = txt(b.obs, 1000);
      if(t.auto && st === 'feito'){
        const ch = (await checar(ini))[t.codigo];
        if(ch && ch.pendencias > 0 && obs.length < 10) throw new ErroUsuario('Ainda há ' + ch.pendencias + ' pendência(s). Resolva, ou explique na observação por que pode ficar assim (mín. 10 letras).');
      }
      return rpc('fin_fech_tarefa_salvar', { p_ator: ctx.pessoaId, p_mes: ini, p_codigo: t.codigo, p_status: st, p_responsavel: txt(b.responsavel, 60) || null, p_obs: obs || null });
    },
    async fech_fechar(b, ctx){
      const v = await A.fech_ver(b);
      if(v.status === 'fechado') throw new ErroUsuario('Este mês já está fechado');
      const falta = v.tarefas.filter(t => !t.concluida).map(t => t.titulo);
      if(falta.length) throw new ErroUsuario('Falta concluir: ' + falta.join('; '));
      const checagens = {}; v.tarefas.forEach(t => { if(t.check) checagens[t.codigo] = t.check; });
      const tot = (await lerTodos('fin_v_lanc?da_plataforma=is.true&status=neq.cancelado&competencia=gte.' + v.mes + '&competencia=lte.' + v.fim + '&select=tipo,valor_final,status', 50000));
      const resumo = { checagens, tarefas: v.tarefas.map(t => ({ codigo: t.codigo, status: t.status, ok_auto: t.ok_auto, obs: t.obs, feito_por: t.feito_por })),
        totais: { pagar: somar(tot.filter(x => x.tipo === 'pagar')), receber: somar(tot.filter(x => x.tipo === 'receber')), pago: somar(tot.filter(x => x.tipo === 'pagar' && x.status === 'pago')), recebido: somar(tot.filter(x => x.tipo === 'receber' && x.status === 'pago')) } };
      return rpc('fin_fech_fechar', { p_ator: ctx.pessoaId, p_mes: v.mes, p_resumo: resumo });
    },
    async fech_reabrir(b, ctx){
      const ini = mesOk(b.mes), motivo = txt(b.motivo, 500);
      if(motivo.length < 10) throw new ErroUsuario('Diga o motivo (mínimo 10 letras)');
      return rpc('fin_fech_reabrir', { p_ator: ctx.pessoaId, p_mes: ini, p_motivo: motivo });
    },
  };
  return { acoes: A, perm: PERM, TAREFAS };
};
