// Metas por negócio (3 níveis: mínima/alta/máxima) + acompanhamento (realizado, %, falta, projeção,
// dias restantes, diário necessário). Base: fin_metas_negocio + realizado de fin_movimentacoes.
import { query, one } from '@/lib/db';

export interface IndicadorMeta { indicador: string; unidade: string; minima: number; alta: number; maxima: number }
export interface FonteMeta { fonte: string; nome: string; ordem: number; renda: IndicadorMeta | null; indicadores: IndicadorMeta[] }
export interface MetasPainel {
  ano: number; mes: number; temMetas: boolean; mesAtivo: boolean;
  fontes: FonteMeta[];
  consolidado: { minima: number; alta: number; maxima: number };
  diario: { minima: number; alta: number; maxima: number };
  diasNoMes: number; diasRestantes: number;
  realizado: number; percentMinima: number; faltaMinima: number; diarioNecessario: number;
}

const n = (v: string | number | null) => (v == null ? 0 : Number(v));

/** Período de metas vigente: o mês atual se tiver metas, senão o próximo mês com metas cadastradas. */
export async function periodoMetasVigente(): Promise<{ ano: number; mes: number }> {
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  const ano = agora.getFullYear(); const mes = agora.getMonth() + 1;
  const atual = await one<{ c: string }>(
    `SELECT count(*) c FROM fin_metas_negocio WHERE ano=$1 AND mes=$2`, [ano, mes]);
  if (atual && Number(atual.c) > 0) return { ano, mes };
  const prox = await one<{ ano: number; mes: number }>(
    `SELECT ano, mes FROM fin_metas_negocio
     WHERE (ano > $1) OR (ano=$1 AND mes>$2)
     ORDER BY ano, mes LIMIT 1`, [ano, mes]);
  return prox ? { ano: Number(prox.ano), mes: Number(prox.mes) } : { ano, mes };
}

/** Renda pessoal realizada (confirmada) num mês. */
export async function realizadoRendaMes(ano: number, mes: number): Promise<number> {
  const r = await one<{ v: string | null }>(
    `SELECT COALESCE(SUM(valor),0) v FROM fin_movimentacoes
     WHERE valido=TRUE AND direcao='receita' AND classificacao='confirmada'
       AND EXTRACT(YEAR FROM ref_data)=$1 AND EXTRACT(MONTH FROM ref_data)=$2`, [ano, mes]);
  return n(r?.v ?? 0);
}

export async function metasDoMes(ano: number, mes: number): Promise<MetasPainel> {
  const rows = await query<{ fonte: string; nome: string; indicador: string; unidade: string; minima: string; alta: string; maxima: string; ordem: number }>(
    `SELECT fonte, nome, indicador, unidade, minima, alta, maxima, ordem
     FROM fin_metas_negocio WHERE ano=$1 AND mes=$2 ORDER BY ordem, indicador`, [ano, mes]);

  const map = new Map<string, FonteMeta>();
  for (const r of rows) {
    if (!map.has(r.fonte)) map.set(r.fonte, { fonte: r.fonte, nome: r.nome, ordem: r.ordem, renda: null, indicadores: [] });
    const f = map.get(r.fonte)!;
    const ind: IndicadorMeta = { indicador: r.indicador, unidade: r.unidade, minima: n(r.minima), alta: n(r.alta), maxima: n(r.maxima) };
    if (r.indicador === 'renda_pessoal') f.renda = ind;
    else f.indicadores.push(ind);
  }
  const fontes = [...map.values()].sort((a, b) => a.ordem - b.ordem);

  const consolidado = fontes.reduce((s, f) => ({
    minima: s.minima + (f.renda?.minima ?? 0),
    alta: s.alta + (f.renda?.alta ?? 0),
    maxima: s.maxima + (f.renda?.maxima ?? 0),
  }), { minima: 0, alta: 0, maxima: 0 });

  const diasNoMes = new Date(ano, mes, 0).getDate();
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  const mesAtivo = agora.getFullYear() === ano && agora.getMonth() + 1 === mes;
  const diasRestantes = mesAtivo ? Math.max(1, diasNoMes - agora.getDate() + 1) : diasNoMes;

  const realizado = await realizadoRendaMes(ano, mes).catch(() => 0);
  const faltaMinima = Math.max(0, consolidado.minima - realizado);
  const percentMinima = consolidado.minima > 0 ? Math.round((realizado / consolidado.minima) * 100) : 0;
  const diarioNecessario = faltaMinima / diasRestantes;

  return {
    ano, mes, temMetas: fontes.length > 0, mesAtivo, fontes, consolidado,
    diario: { minima: consolidado.minima / diasNoMes, alta: consolidado.alta / diasNoMes, maxima: consolidado.maxima / diasNoMes },
    diasNoMes, diasRestantes, realizado, percentMinima, faltaMinima, diarioNecessario,
  };
}

/** Resumo curto das metas para o contexto/rotina da Ingrid. */
export async function resumoMetas(): Promise<string> {
  const { ano, mes } = await periodoMetasVigente();
  const m = await metasDoMes(ano, mes).catch(() => null);
  if (!m || !m.temMetas) return '';
  const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  return `METAS ${pad(mes)}/${ano} (renda pessoal) — mínima ${brl(m.consolidado.minima)}, alta ${brl(m.consolidado.alta)}, máxima ${brl(m.consolidado.maxima)}. ` +
    `Realizado ${brl(m.realizado)} (${m.percentMinima}% da mínima); diário necessário ~${brl(m.diarioNecessario)} em ${m.diasRestantes} dias.`;
}
const pad = (x: number) => String(x).padStart(2, '0');
