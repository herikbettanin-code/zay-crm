// Edição com histórico (INGRID): marcar ações do plano (pendente→andamento→feito) e alterar
// metas por negócio. Determinístico; toda mudança é registrada em fin_historico e é reversível
// ("desfaz"). Usado pelo WhatsApp, pelo chat do painel e pelos cliques no painel.
import { query, one } from '@/lib/db';

/* ---------- utils ---------- */
const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = (s: string) => semAcento((s || '').toLowerCase()).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const STATUS_LBL: Record<string, string> = { pendente: 'pendente', andamento: 'em andamento', feito: 'feito' };

/** Valor em reais a partir de texto: "20 mil", "20000", "20.000", "R$ 20.000", "12k", "1,5 mil". */
function parseValorMeta(t: string): number | null {
  const s = semAcento((t || '').toLowerCase()); // preserva . , $ (o milhar/decimal importa)
  let m = s.match(/(\d+(?:[.,]\d+)?)\s*(mil|k)\b/);
  if (m) return Math.round(parseFloat(m[1].replace(',', '.')) * 1000);
  m = s.match(/(\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?/); // 20.000 (milhar com ponto)
  if (m) return Math.round(parseFloat(m[1].replace(/\./g, '')));
  m = s.match(/\b(\d{3,7})(?:,\d{1,2})?\b/); // 20000
  if (m) return Math.round(parseFloat(m[1]));
  return null;
}

/* ---------- PLANO DE AÇÃO: status ---------- */
const STOP = new Set('a o as os de do da dos das e em no na nos nas para pra por com que como ao aos meu minha o os um uma marca marcar como ja já concluir conclui conclui finalizar finalizei terminei fiz feito feita pronto comecei iniciei andamento progresso reabre reabrir desmarca volta ainda nao não isso esse essa esta este plano acao ação'.split(' '));

function intentStatus(texto: string): string | null {
  const t = norm(texto);
  if (/\b(reabre|reabrir|desmarca|desmarcar|volta(r)? (pra|para) pendente|ainda nao fiz|ainda nao|pendente de novo|reverte(r)? pra pendente)\b/.test(t)) return 'pendente';
  if (/\b(comecei|iniciei|em andamento|andamento|em progresso|to fazendo|estou fazendo|comecando|comecando a)\b/.test(t)) return 'andamento';
  if (/\b(conclui|concluida|concluido|terminei|finalizei|finalizada|finalizado|feito|feita|pronto|prontinho|ja fiz|fiz a|fiz o|resolvido|resolvida|marca(r)?.*(feit|concluid)|da(r)? como feit|deu certo)\b/.test(t)) return 'feito';
  return null;
}

interface AcaoRow { id: number; acao: string; status: string; nome: string }
async function acoesAbertas(): Promise<AcaoRow[]> {
  return await query<AcaoRow>(
    `SELECT a.id, a.acao, a.status, n.nome
     FROM fin_plano_acao a JOIN fin_plano_negocio n ON n.negocio=a.negocio
     ORDER BY a.ordem, a.id`);
}

function pontua(acaoTexto: string, nome: string, msg: string): number {
  const alvo = `${acaoTexto} ${nome}`;
  const toks = new Set(norm(alvo).split(' ').filter((w) => w.length >= 3 && !STOP.has(w)));
  const msgToks = new Set(norm(msg).split(' ').filter((w) => w.length >= 3));
  let s = 0;
  for (const w of toks) if (msgToks.has(w)) s++;
  return s;
}

export interface DetPlano { tipo: 'plano'; acaoId: number; label: string; novoStatus: string }
export interface DetAmbiguo { tipo: 'ambiguo'; novoStatus: string; opcoes: { id: number; label: string }[] }

/** Detecta "marca X como feito", "concluí a reativação das campanhas", etc. */
export async function detectarEdicaoPlano(texto: string): Promise<DetPlano | DetAmbiguo | null> {
  const novoStatus = intentStatus(texto);
  if (!novoStatus) return null;
  const acoes = await acoesAbertas().catch(() => [] as AcaoRow[]);
  if (!acoes.length) return null;
  const marcadas = acoes.map((a) => ({ a, p: pontua(a.acao, a.nome, texto) })).sort((x, y) => y.p - x.p);
  const top = marcadas[0];
  if (!top || top.p < 2) return null; // precisa de evidência clara pra não marcar errado
  const empatados = marcadas.filter((m) => m.p === top.p);
  if (empatados.length > 1) {
    return { tipo: 'ambiguo', novoStatus, opcoes: empatados.slice(0, 5).map((m) => ({ id: m.a.id, label: `${m.a.nome}: ${m.a.acao}` })) };
  }
  return { tipo: 'plano', acaoId: top.a.id, label: `${top.a.nome}: ${top.a.acao}`, novoStatus };
}

/** Aplica o status numa ação e registra no histórico. Idempotente na prática. */
export async function aplicarStatusAcao(id: number, novoStatus: string, origem: string): Promise<string> {
  const atual = await one<{ acao: string; status: string; nome: string }>(
    `SELECT a.acao, a.status, n.nome FROM fin_plano_acao a JOIN fin_plano_negocio n ON n.negocio=a.negocio WHERE a.id=$1`, [id]);
  if (!atual) return 'Não achei essa ação.';
  if (atual.status === novoStatus) return `"${atual.acao}" já está como ${STATUS_LBL[novoStatus]}.`;
  await query(`UPDATE fin_plano_acao SET status=$1 WHERE id=$2`, [novoStatus, id]);
  await query(
    `INSERT INTO fin_historico (tipo, alvo, ref_id, campo, de, para, origem) VALUES ('plano',$1,$2,'status',$3,$4,$5)`,
    [`${atual.nome}: ${atual.acao}`, String(id), atual.status, novoStatus, origem]);
  return `Feito. "${atual.acao}" (${atual.nome}) agora está como ${STATUS_LBL[novoStatus]}. Registrei no histórico — manda "desfaz" se quiser reverter.`;
}

/* ---------- METAS por negócio ---------- */
const FONTE_KEYS: { fonte: string; rx: RegExp }[] = [
  { fonte: 'pro_labore', rx: /\bpro ?labore\b/ },
  { fonte: 'rdtruck', rx: /\brd ?truck\b|\brd\b/ },
  { fonte: 'ml_truckfort', rx: /\bml truckfort\b|\bmercado livre\b|\bml\b|\btruckfort\b/ },
  { fonte: 'hdigital_info', rx: /\binfoprodutos?\b|\binfo\b|\bhdigital info\b/ },
  { fonte: 'hdigital_fisicos', rx: /\bprodutos? fisicos?\b|\bfisicos?\b|\bhdigital fisic/ },
  { fonte: 'um', rx: /\bum entretenimento\b|\bentretenimento\b/ },
];
function nivelDe(t: string): 'minima' | 'alta' | 'maxima' | null {
  if (/\bminima\b/.test(t)) return 'minima';
  if (/\bmaxima\b/.test(t)) return 'maxima';
  if (/\balta\b/.test(t)) return 'alta';
  return null;
}

export interface DetMeta { tipo: 'meta'; fonte: string; nome: string; nivel: 'minima' | 'alta' | 'maxima'; valor: number; ano: number; mes: number }
export interface DetMetaIncompleta { tipo: 'meta_incompleta'; motivo: string }

/** Detecta "muda a meta mínima da rdtruck pra 20 mil". Exige a palavra "meta" + nível + negócio + valor. */
export async function detectarEdicaoMeta(texto: string): Promise<DetMeta | DetMetaIncompleta | null> {
  const t = norm(texto);
  if (!/\bmeta\b/.test(t)) return null;
  if (!/\b(muda|mudar|altera|alterar|ajusta|ajustar|troca|trocar|define|definir|coloca|poe|poe a|seta|atualiza|atualizar)\b/.test(t)) return null;
  const fonteHit = FONTE_KEYS.find((f) => f.rx.test(t));
  if (!fonteHit) return null; // sem negócio reconhecido → não é edição de meta
  const nivel = nivelDe(t);
  const valor = parseValorMeta(texto);
  if (!nivel) return { tipo: 'meta_incompleta', motivo: 'Qual nível? mínima, alta ou máxima?' };
  if (valor == null || valor <= 0) return { tipo: 'meta_incompleta', motivo: 'Qual o novo valor da meta?' };
  const per = await periodoRenda();
  const row = await one<{ nome: string }>(
    `SELECT nome FROM fin_metas_negocio WHERE fonte=$1 AND indicador='renda_pessoal' AND ano=$2 AND mes=$3`,
    [fonteHit.fonte, per.ano, per.mes]);
  if (!row) return null;
  return { tipo: 'meta', fonte: fonteHit.fonte, nome: row.nome, nivel, valor, ano: per.ano, mes: per.mes };
}

async function periodoRenda(): Promise<{ ano: number; mes: number }> {
  const r = await one<{ ano: number; mes: number }>(
    `SELECT ano, mes FROM fin_metas_negocio WHERE indicador='renda_pessoal' ORDER BY ano, mes LIMIT 1`);
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  return r ? { ano: Number(r.ano), mes: Number(r.mes) } : { ano: agora.getFullYear(), mes: agora.getMonth() + 1 };
}

/** Aplica a nova meta (renda_pessoal) e registra no histórico. */
export async function aplicarMetaNegocio(d: DetMeta, origem: string): Promise<string> {
  const atual = await one<Record<string, string | null>>(
    `SELECT minima, alta, maxima FROM fin_metas_negocio WHERE fonte=$1 AND indicador='renda_pessoal' AND ano=$2 AND mes=$3`,
    [d.fonte, d.ano, d.mes]);
  const de = atual && atual[d.nivel] != null ? Number(atual[d.nivel]) : 0;
  await query(`UPDATE fin_metas_negocio SET ${d.nivel}=$1 WHERE fonte=$2 AND indicador='renda_pessoal' AND ano=$3 AND mes=$4`,
    [d.valor, d.fonte, d.ano, d.mes]);
  await query(
    `INSERT INTO fin_historico (tipo, alvo, ref_id, campo, de, para, origem) VALUES ('meta',$1,$2,$3,$4,$5,$6)`,
    [`${d.nome} — meta ${d.nivel}`, `${d.fonte}|${d.ano}|${d.mes}`, d.nivel, String(de), String(d.valor), origem]);
  return `Atualizei a meta ${d.nivel} da ${d.nome} de ${brl(de)} para ${brl(d.valor)}. Registrei no histórico — manda "desfaz" se precisar reverter.`;
}

/* ---------- DESFAZER ---------- */
export function pedeDesfazer(texto: string): boolean {
  const t = texto || '';
  return /\b(desfaz|desfazer|desfa[çc]a|desfa[çc]o)\b/i.test(t)
    || /\breverte/i.test(t)
    || /\bvolta(r)?\s+(a\s+)?[úu]ltim/i.test(t);
}

/** Reverte a última alteração (plano ou meta) ainda não desfeita. */
export async function desfazerUltima(origem: string): Promise<string> {
  const h = await one<{ id: number; tipo: string; alvo: string; ref_id: string; campo: string; de: string; para: string }>(
    `SELECT id, tipo, alvo, ref_id, campo, de, para FROM fin_historico WHERE desfeito=FALSE ORDER BY criado_em DESC LIMIT 1`);
  if (!h) return 'Não há nenhuma alteração recente pra desfazer.';
  if (h.tipo === 'plano') {
    await query(`UPDATE fin_plano_acao SET status=$1 WHERE id=$2`, [h.de, Number(h.ref_id)]);
  } else if (h.tipo === 'meta') {
    const [fonte, ano, mes] = h.ref_id.split('|');
    await query(`UPDATE fin_metas_negocio SET ${h.campo}=$1 WHERE fonte=$2 AND indicador='renda_pessoal' AND ano=$3 AND mes=$4`,
      [Number(h.de), fonte, Number(ano), Number(mes)]);
  } else return 'Não consegui identificar o que desfazer.';
  await query(`UPDATE fin_historico SET desfeito=TRUE WHERE id=$1`, [h.id]);
  await query(
    `INSERT INTO fin_historico (tipo, alvo, ref_id, campo, de, para, origem) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [h.tipo, `${h.alvo} (desfeito)`, h.ref_id, h.campo, h.para, h.de, origem]);
  return `Desfeito: ${h.alvo} voltou de "${h.para}" para "${h.de}".`;
}

/* ---------- HISTÓRICO (painel) ---------- */
export interface ItemHistorico { id: number; tipo: string; alvo: string; campo: string | null; de: string | null; para: string | null; origem: string; data: string }
export async function historicoRecente(limite = 30): Promise<ItemHistorico[]> {
  const rows = await query<{ id: number; tipo: string; alvo: string; campo: string | null; de: string | null; para: string | null; origem: string; data: string }>(
    `SELECT id, tipo, alvo, campo, de, para, origem,
            to_char(criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM HH24:MI') AS data
     FROM fin_historico ORDER BY criado_em DESC LIMIT $1`, [limite]);
  return rows;
}
