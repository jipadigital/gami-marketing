// netlify/lib/fin-acoes-hoje.js
// ☀️ TELA "HOJE" (02/12/2026): o que a equipe precisa fazer hoje, numa tela só.
// Só leitura: junta contagens que já existem (pagar/receber, extrato, conciliação, alertas,
// controles, caixa de entrada, Kamino e fechamento) e devolve uma lista de tarefas com atalho.
// Tudo roda em paralelo para caber no limite de ~10 s da função.
// ============================================================
'use strict';

module.exports = function(h){
  const { rest, lerTodos, svc } = h;
  const PERM = { hoje: 'leitor' };

  const hojeBR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const mais = (d, n) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const contar = async (caminho) => { const r = await rest(caminho, { headers: svc({ 'Range-Unit': 'items', 'Range': '0-0', 'Prefer': 'count=exact' }) }); return Number(String(r.headers && r.headers.get('content-range') || '').split('/')[1]) || 0; };
  const somar = l => Math.round(l.reduce((a, x) => a + (Number(x.valor_final) || 0), 0) * 100) / 100;
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const seguro = (p, padrao) => p.catch(e => { console.error('[hoje]', e.message); return padrao; });   // um bloco que falha não derruba a tela

  const A = {
    async hoje(){
      const hoje = hojeBR(), sem7 = mais(hoje, 7), d30 = mais(hoje, -30), d14 = mais(hoje, -14), d60 = mais(hoje, -60);
      const iniMes = hoje.slice(0, 8) + '01';
      const mesAnt = (() => { const t = new Date(iniMes + 'T12:00:00Z'); t.setUTCMonth(t.getUTCMonth() - 1); return t.toISOString().slice(0, 10); })();
      const campos = 'id,tipo,vencimento,valor_final,pessoa_nome,descricao,classificacao_nome,unidade_nome,valor_a_confirmar,recorrencia_id,parcela_num,parcela_total';

      const [abertas, contas, extPend, saidas, alertas, ctlReg, entradas, kmnPagar] = await Promise.all([
        seguro(lerTodos('fin_v_lanc?status=eq.pendente&da_plataforma=is.true&vencimento=lte.' + sem7 + '&select=' + campos + '&order=vencimento.asc,id.asc', 5000), []),
        // contas que recebem extrato: ativas, que não são o "banco" Kamino (nunca tem extrato) nem de cidade desativada
        seguro(Promise.all([rest('fin_contas?ativo=is.true&select=id,nome,banco,unidade_id&order=nome.asc').then(r => r.data || []), rest('fin_unidades?ativo=is.false&select=id').then(r => (r.data || []).map(u => u.id))])
          .then(([cs, inativas]) => cs.filter(c => !/kamino/i.test(c.banco || '') && inativas.indexOf(c.unidade_id) < 0)), []),
        seguro(contar('fin_v_extrato?data=gte.' + d60 + '&status=in.(pendente,aguardando_2a,suspeito,divergente)&select=id'), 0),
        seguro(lerTodos('fin_extrato?data=gte.' + d30 + '&valor=lt.0&select=id,valor&order=id.asc', 20000), []),
        seguro(lerTodos('fin_alertas?status=eq.aberto&kmn_lanc_id=is.null&regra=not.like.KMN_*&select=severidade', 5000), []),   // sem os da cópia do Kamino
        seguro(contar('fin_ctl_v_registros?status=eq.ativo&or=(conf_status.is.null,conf_status.neq.ok)&data=gte.' + d14 + '&data=lte.' + hoje + '&select=id'), 0),
        seguro(contar('fin_entradas?status=eq.pendente&select=id'), 0),
        // (v16) recorrências do Kamino ainda sem decisão (confirmar como nossa ou descartar)
        seguro(Promise.all([rest('fin_kmn_v_rec_pagar?futuras=gt.0&frequencia=neq.' + encodeURIComponent('única') + '&select=serie').then(r => r.data || []), rest('fin_kmn_rec_decisoes?select=serie').then(r => (r.data || []).map(d => d.serie))])
          .then(([ss, ds]) => ss.filter(x => ds.indexOf(x.serie) < 0).length), 0),
      ]);

      // último extrato por conta (em paralelo)
      const ultimos = await Promise.all(contas.map(c => seguro(rest('fin_extrato?conta_id=eq.' + c.id + '&select=data&order=data.desc&limit=1').then(r => ((r.data || [])[0] || {}).data || null), null)));
      const limiteExt = mais(hoje, -3);
      const extAtras = contas.map((c, i) => ({ nome: c.nome, ultimo: ultimos[i] })).filter(x => !x.ultimo || x.ultimo < limiteExt);

      // saídas do banco dos últimos 30 dias sem lançamento ligado
      let semLanc = 0, valSem = 0;
      if(saidas.length){
        const conc = new Set((await seguro(lerTodos('fin_conciliacoes?ativo=is.true&extrato_id=gte.' + saidas[0].id + '&extrato_id=lte.' + saidas[saidas.length - 1].id + '&select=extrato_id', 50000), [])).map(x => x.extrato_id));
        saidas.forEach(e => { if(!conc.has(e.id)){ semLanc++; valSem += Math.abs(Number(e.valor)); } });
      }

      const pagar = abertas.filter(x => x.tipo === 'pagar'), receber = abertas.filter(x => x.tipo === 'receber');
      const grupo = (l, f) => { const g = l.filter(f); return { qtd: g.length, valor: somar(g) }; };
      const pAtr = grupo(pagar, x => x.vencimento < hoje), pHoje = grupo(pagar, x => x.vencimento === hoje), pSem = grupo(pagar, x => x.vencimento > hoje);
      const rAtr = grupo(receber, x => x.vencimento < hoje), rHoje = grupo(receber, x => x.vencimento === hoje);
      const confirmar = pagar.filter(x => x.valor_a_confirmar);
      const sev = { critico: 0, alto: 0, medio: 0, baixo: 0 }; alertas.forEach(a => { if(sev[a.severidade] != null) sev[a.severidade]++; });

      // lista de tarefas: nivel urgente | atencao | ok (ok = nada a fazer, aparece com ✓)
      const T = [];
      const t = (codigo, titulo, qtd, nivel, ir, detalhe, extra) => T.push(Object.assign({ codigo, titulo, qtd, nivel: qtd ? nivel : 'ok', ir, detalhe: detalhe || '' }, extra || {}));
      t('pagar_atrasado', 'Contas a pagar atrasadas', pAtr.qtd, 'urgente', 'pagar_lista', 'Pague e dê baixa, mude o vencimento ou cancele.', { valor: pAtr.valor, filtro: 'atrasado' });
      t('pagar_hoje', 'Contas a pagar que vencem hoje', pHoje.qtd, 'urgente', 'pagar_lista', 'Pague hoje e anexe o comprovante.', { valor: pHoje.valor, filtro: 'hoje' });
      t('confirmar_valor', 'Contas com valor a confirmar', confirmar.length, 'atencao', 'pagar_lista', 'Recorrências (luz, água, internet) que precisam do valor real da fatura.', { valor: somar(confirmar) });
      t('entradas', 'Documentos na caixa de entrada', entradas, 'atencao', 'entradas', 'Boletos e notas recebidos esperando virar lançamento.');
      t('extrato_enviar', 'Contas sem extrato recente', extAtras.length, 'atencao', 'importar', 'Último extrato com mais de 3 dias. Baixe no Cora e envie (ou desative a conta que não é usada).', { lista: extAtras.slice(0, 12).map(x => x.nome + (x.ultimo ? ' (até ' + x.ultimo.split('-').reverse().join('/') + ')' : ' (nunca enviado)')) });
      t('extrato_conferir', 'Linhas do extrato para conferir', extPend, 'atencao', 'extrato', 'Últimos 60 dias: pendentes, esperando a 2ª conferência ou suspeitas.');
      t('conciliar', 'Saídas do banco sem lançamento', semLanc, 'atencao', 'conciliacao', 'Últimos 30 dias. Ligue cada saída à conta paga (ou crie o lançamento).', { valor: Math.round(valSem * 100) / 100 });
      t('alertas', 'Alertas antifraude abertos', alertas.length, sev.critico || sev.alto ? 'urgente' : 'atencao', 'alertas', [sev.critico && sev.critico + ' crítico(s)', sev.alto && sev.alto + ' alto(s)', sev.medio && sev.medio + ' médio(s)', sev.baixo && sev.baixo + ' baixo(s)'].filter(Boolean).join(', '));
      t('controles', 'Controles sem confirmação', ctlReg, 'atencao', 'pl_motoboy_semanal', 'Últimos 14 dias: linhas de planilha (motoboys, bags, créditos...) sem a conferência de outra pessoa.');
      t('receber_atrasado', 'Cobranças atrasadas', rAtr.qtd, 'atencao', 'receber_lista', 'Lançadas aqui e não recebidas.', { valor: rAtr.valor });
      if(kmnPagar) t('kamino_rec', 'Recorrências do Kamino para confirmar', kmnPagar, 'atencao', 'kmn_rec_pagar', 'Contas que se repetem (salários, aluguel, sistemas). Confirme as que continuam: viram recorrência nossa. As outras contas do Kamino não vêm: lance de novo aqui.');

      // fechamento do mês anterior: a tela mostra do dia 1 ao 15 e busca o checklist numa chamada própria (fech_ver), pra não estourar o tempo
      const fechamento = +hoje.slice(8, 10) <= 15 ? { mes: mesAnt, nome: MESES[+mesAnt.slice(5, 7) - 1] + '/' + mesAnt.slice(0, 4) } : null;

      return {
        hoje, fechamento, tarefas: T,
        resumo: { pagar_atrasado: pAtr, pagar_hoje: pHoje, pagar_semana: pSem, receber_atrasado: rAtr, receber_hoje: rHoje },
        pagar: pagar.slice(0, 40),
      };
    },
  };
  return { acoes: A, perm: PERM };
};
