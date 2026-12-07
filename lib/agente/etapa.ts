// Avanço automático do funil por EVIDÊNCIA da conversa (determinístico, sem custo de IA).
// A Luara só empurra o lead pelas primeiras etapas conforme as informações vão aparecendo:
//   Prospecção / Novo lead  →  Qualificando  →  Qualificado
// NUNCA mexe em Proposta/Negociação e NUNCA marca Ganho/Perdido — isso é decisão humana.
// Regra de ouro: só avança (nunca volta) e nunca fecha venda sozinha.

import { one } from '@/lib/db';
import { moverEtapa, definirProximaAcao } from '@/lib/crm/repo';

// Etapas que a IA PODE ajustar sozinha (tudo daqui pra frente é do vendedor).
const ETAPAS_IA = new Set(['prospecção', 'prospeccao', 'novo lead', 'qualificando']);

interface DemandaNeg {
  papel: string | null; categoria: string | null;
  regiao_uf: string | null; regiao_cidade: string | null;
  specs: Record<string, unknown> | null;
}

/** Tem o essencial coletado pra passar pro vendedor? (papel + categoria + ao menos 1 qualificador concreto) */
function temEssencial(d: DemandaNeg | null): boolean {
  if (!d || !d.papel || !d.categoria) return false;
  const s = d.specs || {};
  return !!(d.regiao_uf || d.regiao_cidade || s.comprimento_m != null || s.quantidade != null || s.ano != null);
}

/** Próxima ação sugerida ao chegar em cada etapa (zera o "sem próxima ação" do funil). */
function proximaAcaoDe(etapa: string, papel: string | null): { acao: string; hoje: boolean } {
  if (etapa === 'Qualificado') {
    if (papel === 'vendedor') return { acao: 'Vendedor avaliar as fotos e retornar', hoje: true };
    if (papel === 'comprador') return { acao: 'Vendedor passar o orçamento', hoje: true };
    return { acao: 'Chamar o vendedor pra fechar', hoje: true };
  }
  return { acao: 'Puxar as infos que faltam (medidas, cidade, urgência)', hoje: false };
}

/**
 * Avança a etapa do negócio conforme a evidência da conversa.
 * @param sinalComercial  a última mensagem do cliente trouxe sinal comercial (produto/medida/preço/número)?
 * @returns a etapa pra onde moveu, ou null se não mexeu.
 */
export async function avancarEtapaPorEvidencia(negocioId: number, sinalComercial: boolean): Promise<string | null> {
  const neg = await one<{ etapa: string | null; ordem: number | null; status: string }>(
    `SELECT fe.nome AS etapa, fe.ordem, n.status
       FROM negocios n LEFT JOIN funil_etapas fe ON fe.id = n.etapa_id
      WHERE n.id = $1`, [negocioId]);
  if (!neg || neg.status !== 'aberto') return null;              // fechado → nunca mexe

  const etapaAtual = (neg.etapa || 'novo lead').toLowerCase();
  if (!ETAPAS_IA.has(etapaAtual)) return null;                   // já está em etapa do vendedor → não mexe
  const ordemAtual = neg.ordem ?? 0;

  const d = await one<DemandaNeg>(
    `SELECT papel, categoria, regiao_uf, regiao_cidade, specs
       FROM equip_itens WHERE negocio_id = $1 ORDER BY id LIMIT 1`, [negocioId]);

  // Decide o alvo (só pra frente).
  let alvo: 'Qualificando' | 'Qualificado' | null = null;
  if (temEssencial(d)) alvo = 'Qualificado';
  else if (sinalComercial || (d && (d.papel || d.categoria))) alvo = 'Qualificando';
  if (!alvo) return null;

  const ordemAlvo = alvo === 'Qualificado' ? 4 : 3;              // ordens do seed (Qualificando=3, Qualificado=4)
  if (ordemAlvo <= ordemAtual) return null;                      // nunca volta nem repete

  await moverEtapa(negocioId, alvo);
  const pa = proximaAcaoDe(alvo, d?.papel ?? null);
  const hoje = pa.hoje ? new Date().toISOString().slice(0, 10) : undefined;
  await definirProximaAcao(negocioId, pa.acao, hoje).catch(() => {});
  return alvo;
}
