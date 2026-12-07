// Plano de ação por negócio (view "Plano de ação" do painel e contexto da Ingrid).
// Base: fin_plano_negocio (foco/gargalo/meta de dezembro) + fin_plano_acao (lista de ações).
import { query } from '@/lib/db';

export interface AcaoPlano { id: number; acao: string; prioridade: string; prazo: string | null; status: string }
export interface NegocioPlano {
  negocio: string; nome: string;
  foco: string | null; gargalo: string | null; metaDez: string | null;
  acoes: AcaoPlano[];
}

/** Plano de ação completo, agrupado por negócio e ordenado. */
export async function planoDeAcao(): Promise<NegocioPlano[]> {
  const negs = await query<{ negocio: string; nome: string; foco: string | null; gargalo: string | null; meta_dez: string | null; ordem: number }>(
    `SELECT negocio, nome, foco, gargalo, meta_dez, ordem FROM fin_plano_negocio ORDER BY ordem, nome`);
  if (!negs.length) return [];
  const acoes = await query<{ id: number; negocio: string; acao: string; prioridade: string; prazo: string | null; status: string }>(
    `SELECT id, negocio, acao, prioridade, prazo, status FROM fin_plano_acao ORDER BY ordem, id`);
  return negs.map((n) => ({
    negocio: n.negocio, nome: n.nome, foco: n.foco, gargalo: n.gargalo, metaDez: n.meta_dez,
    acoes: acoes.filter((a) => a.negocio === n.negocio).map((a) => ({
      id: a.id, acao: a.acao, prioridade: a.prioridade, prazo: a.prazo, status: a.status,
    })),
  }));
}

/** Resumo curto do plano para o contexto/rotina da Ingrid (texto). */
export async function resumoPlano(): Promise<string> {
  const plano = await planoDeAcao().catch(() => [] as NegocioPlano[]);
  if (!plano.length) return '';
  const pend = plano.flatMap((n) => n.acoes.filter((a) => a.status !== 'feito' && a.prioridade === 'alta').map((a) => `${n.nome}: ${a.acao}${a.prazo ? ` (${a.prazo})` : ''}`));
  if (!pend.length) return '';
  return 'PLANO DE AÇÃO (prioridades altas em aberto): ' + pend.slice(0, 8).join('; ') + '.';
}
