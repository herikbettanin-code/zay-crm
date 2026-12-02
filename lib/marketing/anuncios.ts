// Monta a árvore Campanha → Conjunto → Anúncio a partir de duas consultas à Meta
// (estrutura + números do período) e calcula a comparação "Agency Machine x anúncios antigos".
// Funções puras: não chamam a Meta, só transformam dados. Testadas em ferramentas/testes-marketing.

import type { AnuncioMeta, InsightAnuncio } from './meta';

export type StatusSimples = 'ativo' | 'pausado' | 'em_analise' | 'com_problema';

export interface Metricas {
  gasto: number;
  impressoes: number;
  alcance: number | null; // alcance não soma entre anúncios (a mesma pessoa conta 1 vez); null nos totais
  cliques: number;
  ctr: number | null; // em %, cliques / impressões
  conversas: number;
  custoConversa: number | null;
}

export interface LinhaAnuncio extends Metricas {
  id: string;
  nome: string;
  am: boolean; // criado pelo Agency Machine (nome começa com [AM])
  status: StatusSimples;
  statusMeta: string; // effective_status original, para conferência
  motivo: string | null; // texto do problema/reprovação, quando houver
  publicadoEm: string | null; // created_time da Meta
  imagem: string | null;
  criativo: string | null;
  whatsapp: string | null;
  semEntrega: boolean; // não teve impressão no período
}

export interface Comparacao {
  am: Metricas & { anuncios: number; fatiaVerba: number | null };
  antigos: Metricas & { anuncios: number; fatiaVerba: number | null };
}

export interface LinhaConjunto extends Metricas {
  id: string;
  nome: string;
  status: StatusSimples;
  orcamentoDiario: number | null;
  whatsapp: string | null;
  anuncios: LinhaAnuncio[];
  comparacao: Comparacao | null; // só quando o conjunto tem anúncio AM e antigo
}

export interface LinhaCampanha extends Metricas {
  id: string;
  nome: string;
  status: StatusSimples;
  conjuntos: LinhaConjunto[];
  temAM: boolean;
}

/** Critério do dono para declarar vencedor de teste (Protocolo-Meta-Ads do Agency Machine). */
export const CRITERIO_TESTE = { dias: 14, gasto: 150, conversas: 20 };

export const ehAgencyMachine = (nome: string | undefined): boolean => /^\s*\[AM\]/i.test(nome ?? '');

const ANALISE = new Set(['IN_PROCESS', 'PENDING_REVIEW', 'PREAPPROVED']);
const PROBLEMA = new Set(['DISAPPROVED', 'WITH_ISSUES', 'PENDING_BILLING_INFO']);
const PAUSADO = new Set(['PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED', 'ARCHIVED', 'DELETED']);

/** Traduz o effective_status da Meta para os 4 estados do painel. */
export function statusSimples(effective: string | undefined): StatusSimples {
  const s = (effective ?? '').toUpperCase();
  if (s === 'ACTIVE') return 'ativo';
  if (ANALISE.has(s)) return 'em_analise';
  if (PROBLEMA.has(s)) return 'com_problema';
  if (PAUSADO.has(s)) return 'pausado';
  return s ? 'com_problema' : 'pausado';
}

/** Conversas iniciadas no WhatsApp/Messenger. Prefere o evento de 7 dias (o mesmo do Gerenciador). */
export function contarConversas(actions: { action_type?: string; value?: string }[] | undefined): number {
  if (!actions?.length) return 0;
  const por = new Map(actions.map((a) => [a.action_type ?? '', Number(a.value ?? 0)]));
  for (const tipo of [
    'onsite_conversion.messaging_conversation_started_7d',
    'messaging_conversation_started_7d',
    'onsite_conversion.total_messaging_connection',
  ]) {
    if (por.has(tipo)) return por.get(tipo) ?? 0;
  }
  // mesmo critério do painel antigo: o maior entre leads e conversas
  let max = 0;
  for (const [tipo, v] of por) if (/lead|leadgen|messaging_conversation_started|messaging_first_reply/i.test(tipo)) max = Math.max(max, v);
  return max;
}

/** Número de WhatsApp de destino do conjunto, quando a Meta informa. Só dígitos com DDI, formatado. */
export function whatsappDoConjunto(a: AnuncioMeta): string | null {
  const bruto = a.adset?.promoted_object?.whatsapp_phone_number;
  if (!bruto) return null;
  const d = String(bruto).replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('55')) return `+55 ${d.slice(2, 4)} ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12 && d.startsWith('55')) return `+55 ${d.slice(2, 4)} ${d.slice(4, 8)}-${d.slice(8)}`;
  return `+${d}`;
}

function motivoDoAnuncio(a: AnuncioMeta): string | null {
  const issue = a.issues_info?.find((i) => i.error_summary || i.error_message);
  if (issue) return issue.error_summary || issue.error_message || null;
  const rev = a.ad_review_feedback?.global;
  if (rev) {
    const msgs = Object.values(rev).filter(Boolean);
    if (msgs.length) return msgs.join(' · ');
  }
  return null;
}

const vazio = (): Metricas => ({ gasto: 0, impressoes: 0, alcance: null, cliques: 0, ctr: null, conversas: 0, custoConversa: null });

function fechar(m: Metricas): Metricas {
  m.gasto = Math.round(m.gasto * 100) / 100;
  m.ctr = m.impressoes > 0 ? Math.round((m.cliques / m.impressoes) * 10000) / 100 : null;
  m.custoConversa = m.conversas > 0 ? Math.round((m.gasto / m.conversas) * 100) / 100 : null;
  return m;
}

function somar(alvo: Metricas, m: Metricas): void {
  alvo.gasto += m.gasto;
  alvo.impressoes += m.impressoes;
  alvo.cliques += m.cliques;
  alvo.conversas += m.conversas;
}

/** Peso de ordenação: ativo e em análise primeiro, depois problema, depois pausado. */
const ordemStatus: Record<StatusSimples, number> = { ativo: 0, em_analise: 1, com_problema: 2, pausado: 3 };

/** Status de um grupo (campanha ou conjunto) a partir do próprio effective_status da Meta. */
const statusGrupo = statusSimples;

export interface OpcoesArvore {
  /** mostrar também campanhas/conjuntos/anúncios pausados que não tiveram entrega no período */
  incluirPausadosSemEntrega?: boolean;
}

/**
 * Junta estrutura + números. Regras:
 * - Todo anúncio ativo, em análise ou com problema aparece, mesmo com R$ 0 e 0 impressões.
 * - Anúncio pausado aparece se teve entrega no período (ou se incluirPausadosSemEntrega).
 * - Anúncio que teve números mas não veio na estrutura (ex.: apagado depois) entra como "pausado" com o id.
 */
export function montarArvore(anuncios: AnuncioMeta[], insights: InsightAnuncio[], opcoes: OpcoesArvore = {}): LinhaCampanha[] {
  const numeros = new Map<string, Metricas>();
  for (const r of insights) {
    if (!r.ad_id) continue;
    const m = numeros.get(r.ad_id) ?? vazio();
    m.gasto += Number(r.spend ?? 0);
    m.impressoes += Number(r.impressions ?? 0);
    m.alcance = (m.alcance ?? 0) + Number(r.reach ?? 0);
    m.cliques += Number(r.clicks ?? 0);
    m.conversas += contarConversas(r.actions);
    numeros.set(r.ad_id, m);
  }

  const campanhas = new Map<string, LinhaCampanha>();
  const conjuntos = new Map<string, LinhaConjunto>();
  const vistos = new Set<string>();

  for (const a of anuncios) {
    vistos.add(a.id);
    const n = numeros.get(a.id);
    const status = statusSimples(a.effective_status);
    const teveEntrega = !!n && (n.impressoes > 0 || n.gasto > 0);
    if (status === 'pausado' && !teveEntrega && !opcoes.incluirPausadosSemEntrega) continue;

    const cId = a.campaign?.id ?? 'sem-campanha';
    let camp = campanhas.get(cId);
    if (!camp) {
      camp = { id: cId, nome: a.campaign?.name ?? '(sem campanha)', status: statusGrupo(a.campaign?.effective_status), conjuntos: [], temAM: false, ...vazio() };
      campanhas.set(cId, camp);
    }
    const sId = a.adset?.id ?? `${cId}:sem-conjunto`;
    let conj = conjuntos.get(sId);
    if (!conj) {
      const orc = a.adset?.daily_budget ? Number(a.adset.daily_budget) / 100 : null;
      conj = { id: sId, nome: a.adset?.name ?? '(sem conjunto)', status: statusGrupo(a.adset?.effective_status), orcamentoDiario: orc, whatsapp: whatsappDoConjunto(a), anuncios: [], comparacao: null, ...vazio() };
      conjuntos.set(sId, conj);
      camp.conjuntos.push(conj);
    }

    const m = fechar(n ? { ...n } : { ...vazio(), alcance: 0 });
    const linha: LinhaAnuncio = {
      ...m,
      id: a.id,
      nome: a.name ?? a.id,
      am: ehAgencyMachine(a.name),
      status,
      statusMeta: a.effective_status ?? '',
      motivo: status === 'com_problema' || status === 'em_analise' ? motivoDoAnuncio(a) : null,
      publicadoEm: a.created_time ?? null,
      imagem: a.creative?.thumbnail_url ?? a.creative?.image_url ?? null,
      criativo: a.creative?.name ?? null,
      whatsapp: conj.whatsapp,
      semEntrega: !n || n.impressoes === 0,
    };
    conj.anuncios.push(linha);
    if (linha.am) camp.temAM = true;
  }

  // anúncios com números no período que não estão mais na estrutura (apagados/arquivados)
  for (const [id, n] of numeros) {
    if (vistos.has(id)) continue;
    const cId = 'fora-da-estrutura';
    let camp = campanhas.get(cId);
    if (!camp) {
      camp = { id: cId, nome: 'Anúncios apagados ou arquivados', status: 'pausado', conjuntos: [], temAM: false, ...vazio() };
      campanhas.set(cId, camp);
    }
    let conj = conjuntos.get(cId);
    if (!conj) {
      conj = { id: cId, nome: '(sem conjunto)', status: 'pausado', orcamentoDiario: null, whatsapp: null, anuncios: [], comparacao: null, ...vazio() };
      conjuntos.set(cId, conj);
      camp.conjuntos.push(conj);
    }
    conj.anuncios.push({ ...fechar({ ...n }), id, nome: `Anúncio ${id}`, am: false, status: 'pausado', statusMeta: 'ARCHIVED_OR_DELETED', motivo: null, publicadoEm: null, imagem: null, criativo: null, whatsapp: null, semEntrega: n.impressoes === 0 });
  }

  // totais, comparação e ordenação
  for (const camp of campanhas.values()) {
    for (const conj of camp.conjuntos) {
      for (const ad of conj.anuncios) somar(conj, ad);
      fechar(conj);
      conj.comparacao = compararGrupo(conj.anuncios);
      conj.anuncios.sort((x, y) => ordemStatus[x.status] - ordemStatus[y.status] || Number(y.am) - Number(x.am) || y.gasto - x.gasto);
      somar(camp, conj);
    }
    fechar(camp);
    camp.conjuntos.sort((x, y) => ordemStatus[x.status] - ordemStatus[y.status] || y.gasto - x.gasto);
  }
  return [...campanhas.values()].sort((x, y) => ordemStatus[x.status] - ordemStatus[y.status] || Number(y.temAM) - Number(x.temAM) || y.gasto - x.gasto);
}

/** Comparação AM x antigos dentro de uma lista de anúncios (null se faltar um dos lados). */
export function compararGrupo(anuncios: LinhaAnuncio[]): Comparacao | null {
  const am = anuncios.filter((a) => a.am);
  const antigos = anuncios.filter((a) => !a.am && a.status !== 'pausado');
  if (!am.length || !antigos.length) return null;
  const lado = (lista: LinhaAnuncio[]) => {
    const m = vazio();
    for (const a of lista) somar(m, a);
    return { ...fechar(m), anuncios: lista.length, fatiaVerba: null as number | null };
  };
  const a = lado(am);
  const b = lado(antigos);
  const total = a.gasto + b.gasto;
  if (total > 0) {
    a.fatiaVerba = Math.round((a.gasto / total) * 1000) / 10;
    b.fatiaVerba = Math.round((b.gasto / total) * 1000) / 10;
  }
  return { am: a, antigos: b };
}

/** Comparação geral: só nos conjuntos que têm anúncio AM ao lado de antigo (comparação justa). */
export function compararGeral(campanhas: LinhaCampanha[]): (Comparacao & { conjuntos: number }) | null {
  const lista: LinhaAnuncio[] = [];
  let conjuntos = 0;
  for (const c of campanhas) for (const s of c.conjuntos) if (s.comparacao) { lista.push(...s.anuncios); conjuntos++; }
  const comp = compararGrupo(lista);
  return comp ? { ...comp, conjuntos } : null;
}

/** Diz se o teste já pode ter vencedor pelo critério do dono (por lado). */
export function testeMaduro(m: { gasto: number; conversas: number }, publicadoEm: string | null, agora: Date = new Date()): boolean {
  const dias = publicadoEm ? (agora.getTime() - Date.parse(publicadoEm)) / 86_400_000 : 0;
  return dias >= CRITERIO_TESTE.dias && m.gasto >= CRITERIO_TESTE.gasto && m.conversas >= CRITERIO_TESTE.conversas;
}

/** Primeira publicação entre os anúncios AM (para contar os dias do teste). */
export function inicioTesteAM(campanhas: LinhaCampanha[]): string | null {
  let ini: string | null = null;
  for (const c of campanhas) for (const s of c.conjuntos) for (const a of s.anuncios) {
    if (a.am && a.publicadoEm && (!ini || Date.parse(a.publicadoEm) < Date.parse(ini))) ini = a.publicadoEm;
  }
  return ini;
}
