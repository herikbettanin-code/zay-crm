// Agregação dos dados do PAINEL da Ingrid — SEMPRE do banco (fin_*), nada fixo na interface.
import { query, one } from '@/lib/db';
import { disponibilidadeAtual, metaMes, receitaConfirmadaMes } from './dados';
import { ocorrenciasDoMes, proLaboreDoMes } from './recorrencias';
import { metasDoMes, periodoMetasVigente, type MetasPainel } from './metas';
import { planoDeAcao, type NegocioPlano } from './plano';
import { historicoRecente, type ItemHistorico } from './edicao';

export interface PontoTrajetoria { mes: number; meta: number; realizado: number; projecao: number }
export interface DadosPainel {
  ano: number; mes: number;
  disponibilidade: number;
  metaMes: number | null;
  receitaMes: number;
  falta: number;
  despesaProjetada: number;
  despesaAtual: number;        // projetada + pagamentos de dívida (R$ 36.600)
  despesaAposQuitacao: number; // projetada (R$ 27.100)
  despesaOtimizada: number;    // após quitação - economia planejada (R$ 22.600)
  despesaRealizadaMes: number; // confirmada no mês (0 = sem registros)
  aReceber: { categoria: string; valor: number; descricao: string }[];
  dividas: { nome: string; principal: number | null; juros: number | null; pagamento: number | null }[];
  unidades: { slug: string; nome: string; ativo: boolean; receitaMes: number; despesaMes: number }[];
  trajetoria2027: PontoTrajetoria[];
  despesasCategoria: { categoria: string; valor: number }[];
  movimentacoes: { id: number; negocio: string; direcao: string; categoria: string; valor: number; classificacao: string; data: string }[];
  calendario: { descricao: string; tipo: string; categoria: string; valor: number; data: string; dataISO: string; status: string }[];
  proLabore: { sextas: number; total: number };
  projecaoCaixa: number;
  metas: MetasPainel;
  plano: NegocioPlano[];
  historico: ItemHistorico[];
}

export async function dadosPainel(): Promise<DadosPainel> {
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  const ano = agora.getFullYear();
  const mes = agora.getMonth() + 1;

  const [disp, meta, receita] = await Promise.all([
    disponibilidadeAtual(), metaMes(), receitaConfirmadaMes(),
  ]);

  const aReceberRows = await query<{ categoria: string; valor: string; descricao: string | null }>(
    `SELECT categoria, valor, descricao FROM fin_movimentacoes
     WHERE valido=TRUE AND direcao='a_receber' ORDER BY valor DESC`);

  const dividasRows = await query<{ nome: string; principal: string | null; juros_mes_pct: string | null; pagamento_mes: string | null }>(
    `SELECT nome, principal, juros_mes_pct, pagamento_mes FROM fin_dividas WHERE status='ativa' ORDER BY prioridade ASC`);

  const despProj = await one<{ v: string | null }>(
    `SELECT COALESCE(SUM(valor),0) AS v FROM fin_movimentacoes
     WHERE valido=TRUE AND negocio='pessoal' AND direcao='despesa' AND classificacao='projetada'`);
  const economiaRow = await one<{ v: string | null }>(`SELECT COALESCE(SUM(reducao),0) AS v FROM fin_cenario_despesa`);
  const despRealRow = await one<{ v: string | null }>(
    `SELECT COALESCE(SUM(valor),0) AS v FROM fin_movimentacoes
     WHERE valido=TRUE AND negocio='pessoal' AND direcao='despesa' AND classificacao='confirmada'
       AND date_trunc('month', ref_data) = date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo')::date)`);

  const neg = await query<{ slug: string; nome: string; ativo: boolean }>(
    `SELECT slug, nome, ativo FROM fin_negocios ORDER BY tipo DESC, nome`);
  const mov = await query<{ negocio: string; direcao: string; v: string }>(
    `SELECT negocio, direcao, COALESCE(SUM(valor),0) AS v FROM fin_movimentacoes
     WHERE valido=TRUE AND classificacao='confirmada'
       AND date_trunc('month', ref_data) = date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo')::date)
     GROUP BY negocio, direcao`);
  const unidades = neg.map((n) => ({
    slug: n.slug, nome: n.nome, ativo: n.ativo,
    receitaMes: Number(mov.find((m) => m.negocio === n.slug && m.direcao === 'receita')?.v ?? 0),
    despesaMes: Number(mov.find((m) => m.negocio === n.slug && m.direcao === 'despesa')?.v ?? 0),
  }));

  const metas2027 = await query<{ mes: number; valor: string }>(
    `SELECT mes, valor FROM fin_metas WHERE escopo='pessoal' AND tipo='renda' AND ano=2027 ORDER BY mes`);
  const real2027 = await query<{ mes: number; v: string }>(
    `SELECT EXTRACT(MONTH FROM ref_data)::int AS mes, COALESCE(SUM(valor),0) AS v
     FROM fin_movimentacoes
     WHERE valido=TRUE AND negocio='pessoal' AND direcao='receita' AND classificacao='confirmada'
       AND EXTRACT(YEAR FROM ref_data)=2027 GROUP BY 1`);
  const trajetoria2027: PontoTrajetoria[] = [];
  for (let m = 1; m <= 12; m++) {
    const metaV = Number(metas2027.find((x) => Number(x.mes) === m)?.valor ?? 0);
    const realV = Number(real2027.find((x) => Number(x.mes) === m)?.v ?? 0);
    trajetoria2027.push({ mes: m, meta: metaV, realizado: realV, projecao: realV > 0 ? realV : metaV });
  }

  const despCat = await query<{ categoria: string; v: string }>(
    `SELECT categoria, COALESCE(SUM(valor),0) AS v FROM fin_movimentacoes
     WHERE valido=TRUE AND negocio='pessoal' AND direcao='despesa'
     GROUP BY categoria ORDER BY SUM(valor) DESC`);

  // Histórico de movimentações reais (exclui o orçamento 'projetada').
  const movRows = await query<{ id: number; negocio: string; direcao: string; categoria: string | null; valor: string; classificacao: string; data: string }>(
    `SELECT id, negocio, direcao, categoria, valor, classificacao,
            to_char(ref_data, 'DD/MM/YYYY') AS data
     FROM fin_movimentacoes
     WHERE valido=TRUE AND classificacao <> 'projetada'
     ORDER BY ref_data DESC, criado_em DESC LIMIT 100`);

  const projetada = despProj?.v != null ? Number(despProj.v) : 0;
  const pagamentosDivida = dividasRows.reduce((s, d) => s + (d.pagamento_mes != null ? Number(d.pagamento_mes) : 0), 0);
  const economia = economiaRow?.v != null ? Number(economiaRow.v) : 0;

  // Metas por negócio (período vigente) + calendário + projeção de caixa.
  const periodoMetas = await periodoMetasVigente();
  const [ocs, proLabore, metas, plano, historico] = await Promise.all([
    ocorrenciasDoMes(ano, mes), proLaboreDoMes(ano, mes), metasDoMes(periodoMetas.ano, periodoMetas.mes), planoDeAcao(), historicoRecente(30),
  ]);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hojeISO = `${ano}-${pad(mes)}-${pad(agora.getDate())}`;
  let projecaoCaixa = disp;
  for (const o of ocs) {
    if (o.status === 'recebido' || o.status === 'pago') continue;
    if (o.tipo === 'receita' && o.dataISO >= hojeISO) projecaoCaixa += o.valor;
    if (o.tipo === 'despesa') projecaoCaixa -= o.valor; // previstas futuras + atrasadas ainda devidas
  }

  return {
    ano, mes,
    disponibilidade: disp,
    metaMes: meta,
    receitaMes: receita,
    falta: meta != null ? Math.max(0, meta - receita) : 0,
    despesaProjetada: projetada,
    despesaAtual: projetada + pagamentosDivida,
    despesaAposQuitacao: projetada,
    despesaOtimizada: Math.max(0, projetada - economia),
    despesaRealizadaMes: despRealRow?.v != null ? Number(despRealRow.v) : 0,
    aReceber: aReceberRows.map((r) => ({ categoria: r.categoria, valor: Number(r.valor), descricao: r.descricao ?? '' })),
    dividas: dividasRows.map((d) => ({
      nome: d.nome,
      principal: d.principal != null ? Number(d.principal) : null,
      juros: d.juros_mes_pct != null ? Number(d.juros_mes_pct) : null,
      pagamento: d.pagamento_mes != null ? Number(d.pagamento_mes) : null,
    })),
    unidades,
    trajetoria2027,
    despesasCategoria: despCat.map((c) => ({ categoria: c.categoria, valor: Number(c.v) })),
    movimentacoes: movRows.map((m) => ({
      id: m.id, negocio: m.negocio, direcao: m.direcao, categoria: m.categoria ?? '—',
      valor: Number(m.valor), classificacao: m.classificacao, data: m.data,
    })),
    calendario: ocs.map((o) => ({
      descricao: o.descricao, tipo: o.tipo, categoria: o.categoria, valor: o.valor,
      data: o.data, dataISO: o.dataISO, status: o.status,
    })),
    proLabore,
    projecaoCaixa,
    metas,
    plano,
    historico,
  };
}
