// Leitura financeira (INGRID). SÓ consulta — nunca paga/transfere. Diferencia confirmado,
// projetado, meta e a receber. Base: fin_* no Postgres do VPS (fonte oficial).
import { query, one } from '@/lib/db';
import { resumoCompromissos } from './recorrencias';
import { resumoMetas } from './metas';
import { resumoPlano } from './plano';

const brl = (v: number | null | undefined): string =>
  v == null ? '—' : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Disponibilidade = saldo inicial informado + receitas confirmadas − despesas confirmadas (válidas). */
export async function disponibilidadeAtual(): Promise<number> {
  const r = await one<{ v: string | null }>(`
    SELECT
      COALESCE(SUM(valor) FILTER (WHERE direcao='saldo_inicial'),0)
      + COALESCE(SUM(valor) FILTER (WHERE direcao='receita' AND classificacao='confirmada'),0)
      - COALESCE(SUM(valor) FILTER (WHERE direcao='despesa' AND classificacao='confirmada'),0) AS v
    FROM fin_movimentacoes
    WHERE valido=TRUE AND negocio='pessoal'`);
  return r?.v != null ? Number(r.v) : 0;
}

/** Meta de renda pessoal do mês atual (ou do mês/ano pedido). */
export async function metaMes(ano?: number, mes?: number): Promise<number | null> {
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  const a = ano ?? agora.getFullYear();
  const m = mes ?? (agora.getMonth() + 1);
  const r = await one<{ valor: string }>(
    `SELECT valor FROM fin_metas WHERE escopo='pessoal' AND tipo='renda' AND ano=$1 AND mes=$2`, [a, m]);
  return r ? Number(r.valor) : null;
}

/** Receita pessoal CONFIRMADA no mês atual. */
export async function receitaConfirmadaMes(): Promise<number> {
  const r = await one<{ v: string | null }>(`
    SELECT COALESCE(SUM(valor),0) AS v FROM fin_movimentacoes
    WHERE valido=TRUE AND negocio='pessoal' AND direcao='receita' AND classificacao='confirmada'
      AND date_trunc('month', ref_data) = date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo')::date)`);
  return r?.v != null ? Number(r.v) : 0;
}

/** Bloco de contexto financeiro pronto pra Ingrid responder (texto). */
export async function resumoFinanceiro(): Promise<string> {
  try {
    const [disp, meta, receita] = await Promise.all([disponibilidadeAtual(), metaMes(), receitaConfirmadaMes()]);

    const aReceber = await query<{ categoria: string; valor: string; descricao: string }>(
      `SELECT categoria, valor, descricao FROM fin_movimentacoes
       WHERE valido=TRUE AND direcao='a_receber' ORDER BY valor DESC`);

    const dividas = await query<{ nome: string; principal: string | null; juros_mes_pct: string | null; pagamento_mes: string | null; status: string }>(
      `SELECT nome, principal, juros_mes_pct, pagamento_mes, status FROM fin_dividas
       WHERE status='ativa' ORDER BY prioridade ASC`);

    const despesasPlano = await one<{ v: string | null }>(
      `SELECT COALESCE(SUM(valor),0) AS v FROM fin_movimentacoes
       WHERE valido=TRUE AND negocio='pessoal' AND direcao='despesa' AND classificacao='projetada'`);

    const linhas: string[] = ['FINANCEIRO (dados reais da base Ingrid — classifique sempre: confirmado ≠ projetado ≠ meta ≠ a receber):'];
    linhas.push(`- Disponibilidade atual (caixa informado + receitas confirmadas − despesas confirmadas): ${brl(disp)}`);
    linhas.push(`- Meta de renda do mês: ${meta != null ? brl(meta) : '— (sem meta cadastrada p/ este mês; metas começam em jan/2027)'}`);
    if (meta != null) linhas.push(`- Receita pessoal confirmada no mês: ${brl(receita)} · faltam ${brl(Math.max(0, meta - receita))} p/ a meta`);
    linhas.push(`- Despesa pessoal recorrente (projetada): ${brl(despesasPlano?.v != null ? Number(despesasPlano.v) : 0)}/mês`);
    if (aReceber.length) linhas.push('- A receber (NÃO é caixa): ' + aReceber.map((x) => `${x.categoria} ${brl(Number(x.valor))}`).join(', '));
    if (dividas.length) {
      linhas.push('- Dívidas ativas:');
      for (const d of dividas) {
        const j = d.juros_mes_pct != null ? `, juros ${Number(d.juros_mes_pct)}%/mês` : '';
        const p = d.pagamento_mes != null ? `, pagando ~${brl(Number(d.pagamento_mes))}/mês` : '';
        linhas.push(`   • ${d.nome}: principal ${brl(d.principal != null ? Number(d.principal) : null)}${j}${p}`);
      }
    }
    const compromissos = await resumoCompromissos().catch(() => '');
    if (compromissos) linhas.push(compromissos);
    const metas = await resumoMetas().catch(() => '');
    if (metas) linhas.push(metas);
    const plano = await resumoPlano().catch(() => '');
    if (plano) linhas.push(plano);
    return linhas.join('\n');
  } catch (e) {
    return `Financeiro: não consegui consultar a base agora (${e instanceof Error ? e.message : 'falha'}).`;
  }
}

/** Resumo das despesas pessoais por categoria (para "quais despesas reduzir"). */
export async function despesasPorCategoria(): Promise<string> {
  const rows = await query<{ categoria: string; valor: string; classificacao: string }>(
    `SELECT categoria, SUM(valor) AS valor, min(classificacao) AS classificacao
     FROM fin_movimentacoes
     WHERE valido=TRUE AND negocio='pessoal' AND direcao='despesa'
     GROUP BY categoria ORDER BY SUM(valor) DESC`);
  if (!rows.length) return 'Sem despesas cadastradas.';
  return rows.map((r) => `- ${r.categoria}: ${brl(Number(r.valor))} (${r.classificacao})`).join('\n');
}
