// Agregação dos dados do PAINEL da Ingrid — SEMPRE do banco (fin_*), nada fixo na interface.
import { query, one } from '@/lib/db';
import { disponibilidadeAtual, metaMes, receitaConfirmadaMes } from './dados';

export interface PontoTrajetoria { mes: number; meta: number; realizado: number; projecao: number }
export interface DadosPainel {
  ano: number; mes: number;
  disponibilidade: number;
  metaMes: number | null;
  receitaMes: number;
  falta: number;
  despesaProjetada: number;
  aReceber: { categoria: string; valor: number; descricao: string }[];
  dividas: { nome: string; principal: number | null; juros: number | null; pagamento: number | null }[];
  unidades: { slug: string; nome: string; ativo: boolean; receitaMes: number; despesaMes: number }[];
  trajetoria2027: PontoTrajetoria[];
  despesasCategoria: { categoria: string; valor: number }[];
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

  return {
    ano, mes,
    disponibilidade: disp,
    metaMes: meta,
    receitaMes: receita,
    falta: meta != null ? Math.max(0, meta - receita) : 0,
    despesaProjetada: despProj?.v != null ? Number(despProj.v) : 0,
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
  };
}
