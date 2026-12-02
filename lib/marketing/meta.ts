// Cliente da API de Marketing do Meta (Facebook/Instagram). SÓ LEITURA.
// Lê saldo/gasto da conta, desempenho das campanhas e a Biblioteca de Anúncios (concorrentes).
// Credenciais só por variável de ambiente — nunca no código.

const API = 'https://graph.facebook.com';
const TIMEOUT_MS = 20_000;

function cfg(): { token: string; conta: string; versao: string } {
  return {
    token: process.env.META_TOKEN ?? '',
    conta: process.env.META_AD_ACCOUNT ?? '', // ex.: act_1234567890
    versao: process.env.META_API_VERSION ?? 'v21.0',
  };
}

export function metaConfigurada(): boolean {
  const c = cfg();
  return !!(c.token && c.conta);
}

interface GraphError { error?: { message?: string } }

async function get<T>(pathname: string, params: Record<string, string>): Promise<T> {
  const { token, versao } = cfg();
  const qs = new URLSearchParams({ ...params, access_token: token }).toString();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API}/${versao}/${pathname}?${qs}`, { signal: ctl.signal, cache: 'no-store' });
    const data = (await res.json().catch(() => null)) as (T & GraphError) | null;
    if (!res.ok || !data) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

const emReais = (v: unknown): number | null => (v == null || v === '' ? null : Number(v) / 100);

export interface ResumoConta { nome: string; moeda: string; saldo: number | null; gasto: number; limite: number | null; status: number | null }
interface ContaResp { name?: string; currency?: string; balance?: string; amount_spent?: string; spend_cap?: string; account_status?: number; is_prepay_account?: boolean }

/** Resumo da conta de anúncios: saldo, gasto e limite (valores já convertidos para a moeda da conta). */
export async function resumoConta(): Promise<ResumoConta> {
  const { conta } = cfg();
  const d = await get<ContaResp>(conta, { fields: 'name,currency,balance,amount_spent,spend_cap,account_status,is_prepay_account' });
  const gasto = emReais(d.amount_spent) ?? 0;
  const limite = emReais(d.spend_cap);     // limite de gasto da conta (0/ausente = sem limite)
  // Conta pré-paga (com saldo): a Meta expõe o saldo disponível como (limite de gasto − total gasto).
  // O campo "balance" é "valor devido/em aberto" e NÃO corresponde ao saldo do Gerenciador — por isso não o usamos.
  const saldo = d.is_prepay_account && limite != null
    ? Math.max(0, limite - gasto)
    : emReais(d.balance);                  // contas não pré-pagas: cai no campo balance
  return {
    nome: d.name ?? '',
    moeda: d.currency ?? 'BRL',
    saldo,
    gasto,
    limite,
    status: d.account_status ?? null,
  };
}

/** Diagnóstico: testa cada campo SEPARADAMENTE e diz se a Meta libera (valor) ou bloqueia (erro).
 *  SÓ LEITURA. Serve pra descobrir qual campo corresponde ao "saldo disponível" e o que o token alcança. */
export async function probarCamposConta(campos: string[]): Promise<Record<string, unknown>> {
  const { conta } = cfg();
  const saida: Record<string, unknown> = {};
  await Promise.all(
    campos.map(async (campo) => {
      try {
        const d = await get<Record<string, unknown>>(conta, { fields: campo });
        saida[campo] = d[campo] ?? null;
      } catch (e) {
        saida[campo] = { bloqueado: e instanceof Error ? e.message : 'falha' };
      }
    }),
  );
  return saida;
}

export interface CampanhaInsight { nome: string; gasto: number; impressoes: number; leads: number; cpl: number | null }
interface AcaoResp { action_type?: string; value?: string }
interface InsightLinha { campaign_name?: string; spend?: string; impressions?: string; actions?: AcaoResp[] }
interface InsightsResp { data?: InsightLinha[] }

function contarLeads(actions: AcaoResp[] | undefined): number {
  if (!actions) return 0;
  // leads por formulário OU conversas iniciadas no WhatsApp (click-to-WhatsApp)
  let max = 0;
  for (const a of actions) {
    if (/lead|leadgen|messaging_conversation_started|messaging_first_reply/i.test(a.action_type ?? '')) {
      max = Math.max(max, Number(a.value ?? 0));
    }
  }
  return max;
}

/** Desempenho por campanha (gasto, leads, custo por lead).
 *  Aceita um date_preset (ex.: 'last_7d', como antes) ou os parâmetros de período prontos
 *  (ex.: { time_range: '{"since":"2026-11-01","until":"2026-11-30"}' }). */
export async function campanhasDesempenho(periodo: string | Record<string, string> = 'last_7d'): Promise<CampanhaInsight[]> {
  const { conta } = cfg();
  const params = typeof periodo === 'string' ? { date_preset: periodo } : periodo;
  const d = await get<InsightsResp>(`${conta}/insights`, {
    level: 'campaign',
    fields: 'campaign_name,spend,impressions,actions',
    ...params,
    limit: '100',
  });
  return (d.data ?? []).map((r) => {
    const gasto = Number(r.spend ?? 0);
    const leads = contarLeads(r.actions);
    return { nome: r.campaign_name ?? '(sem nome)', gasto, impressoes: Number(r.impressions ?? 0), leads, cpl: leads > 0 ? gasto / leads : null };
  });
}

export interface AnuncioConcorrente { pagina: string; texto: string; link: string }
interface ArchiveItem { page_name?: string; ad_creative_bodies?: string[]; ad_snapshot_url?: string }
interface ArchiveResp { data?: ArchiveItem[] }

/** Biblioteca de Anúncios do Meta: anúncios ativos de concorrentes por termo. */
export async function bibliotecaConcorrentes(termo: string, pais = 'BR'): Promise<AnuncioConcorrente[]> {
  const d = await get<ArchiveResp>('ads_archive', {
    search_terms: termo,
    ad_reached_countries: `['${pais}']`,
    ad_active_status: 'ACTIVE',
    ad_type: 'ALL',
    fields: 'page_name,ad_creative_bodies,ad_snapshot_url',
    limit: '25',
  });
  return (d.data ?? []).map((r) => ({
    pagina: r.page_name ?? '',
    texto: (r.ad_creative_bodies ?? []).join(' | ').slice(0, 220),
    link: r.ad_snapshot_url ?? '',
  }));
}

// ───────────────────────── Anúncio por anúncio (Campanha → Conjunto → Anúncio) ─────────────────────────
// SÓ LEITURA. Duas consultas: (1) a estrutura (todos os anúncios não apagados, mesmo sem gasto)
// e (2) os números do período por anúncio. O painel junta as duas.

const MAX_PAGINAS = 10; // teto de segurança: no máximo 10 páginas por consulta

interface Pagina<T> { data?: T[]; paging?: { next?: string } }

/** Segue a paginação da Meta (link "next") até acabar ou até MAX_PAGINAS. */
async function getTudo<T>(pathname: string, params: Record<string, string>): Promise<{ itens: T[]; truncado: boolean }> {
  const itens: T[] = [];
  let pagina = await get<Pagina<T>>(pathname, params);
  itens.push(...(pagina.data ?? []));
  let n = 1;
  while (pagina.paging?.next && n < MAX_PAGINAS) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(pagina.paging.next, { signal: ctl.signal, cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as (Pagina<T> & GraphError) | null;
      if (!res.ok || !data) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      pagina = data;
    } finally {
      clearTimeout(timer);
    }
    itens.push(...(pagina.data ?? []));
    n++;
  }
  return { itens, truncado: !!pagina.paging?.next };
}

export interface AnuncioMeta {
  id: string;
  name?: string;
  status?: string;
  effective_status?: string;
  created_time?: string;
  campaign?: { id?: string; name?: string; status?: string; effective_status?: string; objective?: string };
  adset?: {
    id?: string; name?: string; status?: string; effective_status?: string;
    daily_budget?: string; lifetime_budget?: string; destination_type?: string;
    promoted_object?: { whatsapp_phone_number?: string; page_id?: string };
  };
  creative?: { id?: string; name?: string; thumbnail_url?: string; image_url?: string };
  issues_info?: { error_message?: string; error_summary?: string; level?: string }[];
  ad_review_feedback?: { global?: Record<string, string> };
}

/** Todos os anúncios da conta que não foram apagados nem arquivados, com campanha, conjunto e criativo.
 *  Inclui anúncios sem gasto e sem impressão (ex.: recém-publicados ou em análise). */
export async function listarAnuncios(): Promise<{ anuncios: AnuncioMeta[]; truncado: boolean }> {
  const { conta } = cfg();
  const { itens, truncado } = await getTudo<AnuncioMeta>(`${conta}/ads`, {
    fields: [
      'id', 'name', 'status', 'effective_status', 'created_time',
      'campaign{id,name,status,effective_status,objective}',
      'adset{id,name,status,effective_status,daily_budget,lifetime_budget,destination_type,promoted_object}',
      'creative{id,name,thumbnail_url,image_url}',
      'issues_info', 'ad_review_feedback',
    ].join(','),
    // tudo menos apagado e arquivado (parâmetro documentado da borda /ads)
    effective_status: JSON.stringify([
      'ACTIVE', 'PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED', 'IN_PROCESS', 'PENDING_REVIEW',
      'PREAPPROVED', 'DISAPPROVED', 'WITH_ISSUES', 'PENDING_BILLING_INFO',
    ]),
    thumbnail_width: '160',
    thumbnail_height: '160',
    limit: '200',
  });
  return { anuncios: itens, truncado };
}

export interface InsightAnuncio {
  ad_id?: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  ctr?: string;
  actions?: AcaoResp[];
}

/** Números do período por anúncio (só vêm anúncios que tiveram entrega no período). */
export async function insightsPorAnuncio(params: Record<string, string>): Promise<{ linhas: InsightAnuncio[]; truncado: boolean }> {
  const { conta } = cfg();
  const { itens, truncado } = await getTudo<InsightAnuncio>(`${conta}/insights`, {
    level: 'ad',
    fields: 'ad_id,spend,impressions,reach,clicks,ctr,actions',
    ...params,
    limit: '500',
  });
  return { linhas: itens, truncado };
}
