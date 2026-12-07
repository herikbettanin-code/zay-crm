// Memória persistente da ZAY: conhecimento durável que atravessa conversas, reinícios
// e o PC desligado (vive no Postgres do VPS). O histórico de CONVERSA continua em
// admin_mensagens; aqui ficam só FATOS que valem lembrar no futuro.
import { query } from '@/lib/db';

export type TipoMemoria = 'permanente' | 'estrategica' | 'operacional' | 'contextual';

export interface Memoria {
  id: number;
  tipo: TipoMemoria;
  assunto: string;
  conteudo: string;
  fonte: string;
  atualizado_em: string;
}

/**
 * Grava (ou atualiza) um fato durável. Se já existe um ativo com o MESMO assunto,
 * a versão anterior é preservada (valido=FALSE) e a nova entra — mantém o histórico,
 * sem transformar valor antigo em verdade permanente.
 */
export async function lembrar(p: {
  tipo?: TipoMemoria; assunto: string; conteudo: string; fonte?: string; confianca?: 'confirmado' | 'hipotese';
}): Promise<void> {
  const assunto = (p.assunto || '').trim().slice(0, 120);
  const conteudo = (p.conteudo || '').trim().slice(0, 1000);
  if (!assunto || !conteudo) return;
  await query(
    `UPDATE zay_memoria SET valido=FALSE, atualizado_em=now()
     WHERE valido=TRUE AND lower(assunto)=lower($1)`, [assunto]);
  await query(
    `INSERT INTO zay_memoria (tipo, assunto, conteudo, fonte, confianca)
     VALUES ($1,$2,$3,$4,$5)`,
    [p.tipo ?? 'permanente', assunto, conteudo, p.fonte ?? 'whatsapp', p.confianca ?? 'confirmado']);
}

/**
 * Recupera o que é relevante para a mensagem: sempre os fatos "permanente" (poucos,
 * sempre úteis) + correspondências por palavra em assunto/conteúdo. Seletivo, pra não
 * inflar tokens nem carregar todo o histórico.
 */
export async function recuperar(texto: string, limite = 12): Promise<Memoria[]> {
  const termos = (texto || '')
    .toLowerCase()
    .replace(/[^a-z0-9áàâãéêíóôõúüç\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 4)
    .slice(0, 8);

  // Base: fatos permanentes (sempre), mais recentes primeiro.
  const base = await query<Memoria>(
    `SELECT id, tipo, assunto, conteudo, fonte, atualizado_em
     FROM zay_memoria WHERE valido=TRUE AND tipo='permanente'
     ORDER BY atualizado_em DESC LIMIT $1`, [limite]);

  if (!termos.length) return base;

  // Relevantes por palavra (qualquer termo em assunto OU conteúdo).
  const likeArgs = termos.map((_t, i) => `(lower(assunto) LIKE $${i + 1} OR lower(conteudo) LIKE $${i + 1})`).join(' OR ');
  const params = termos.map((t) => `%${t}%`);
  const rel = await query<Memoria>(
    `SELECT id, tipo, assunto, conteudo, fonte, atualizado_em
     FROM zay_memoria WHERE valido=TRUE AND (${likeArgs})
     ORDER BY atualizado_em DESC LIMIT ${limite}`, params);

  // Junta sem duplicar (permanentes + relevantes).
  const vistos = new Set<number>(base.map((m) => m.id));
  const juntos: Memoria[] = [...base];
  for (const m of rel) if (!vistos.has(m.id)) { vistos.add(m.id); juntos.push(m); }
  return juntos.slice(0, limite + 8);
}

/** Marca como esquecido (histórico preservado). Devolve quantos itens saíram de vista. */
export async function esquecer(assunto: string): Promise<number> {
  const alvo = (assunto || '').trim();
  if (!alvo) return 0;
  const r = await query<{ id: number }>(
    `UPDATE zay_memoria SET valido=FALSE, atualizado_em=now()
     WHERE valido=TRUE AND lower(assunto) LIKE lower($1) RETURNING id`, [`%${alvo}%`]);
  return r.length;
}

/** Texto pronto pra injetar no contexto da ZAY. Vazio se não há nada relevante. */
export async function blocoMemoria(texto: string): Promise<string> {
  const mems = await recuperar(texto);
  if (!mems.length) return '';
  const linhas = mems.map((m) => `- (${m.tipo}) ${m.assunto}: ${m.conteudo}`);
  return 'MEMÓRIA (o que você já sabe — use para entender referências e não pedir que ele repita; valores/saldos/metas antigos aqui NÃO são a verdade atual):\n' + linhas.join('\n');
}
