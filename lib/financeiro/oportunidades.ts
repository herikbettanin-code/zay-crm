// Oportunidades que chegam do Agency Machine (Espião) para a INGRID avaliar viabilidade financeira.
// O AM NUNCA lê o financeiro pessoal — ele só ENVIA a oportunidade; a Ingrid analisa do lado da ZAY.
import { query, one } from '@/lib/db';
import { chamarClaude, claudeConfigured } from '@/lib/agente/claude';
import { PROMPT_INGRID } from './ingrid';

export interface EntradaOportunidade {
  titulo: string; descricao?: string; capital?: number | null;
  margem_estimada?: string | null; risco?: string | null; prazo_retorno?: string | null;
  fonte?: string; chave_unica?: string | null;
}

/** Registra uma oportunidade (idempotente por chave_unica quando fornecida). Devolve o id (ou null se duplicada). */
export async function registrarOportunidade(e: EntradaOportunidade): Promise<number | null> {
  const titulo = (e.titulo || '').trim().slice(0, 200);
  if (!titulo) return null;
  const r = await query<{ id: number }>(
    `INSERT INTO fin_oportunidades (fonte, titulo, descricao, capital, margem_estimada, risco, prazo_retorno, chave_unica)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (chave_unica) DO NOTHING
     RETURNING id`,
    [e.fonte ?? 'agency_machine', titulo, e.descricao ?? null, e.capital ?? null,
     e.margem_estimada ?? null, e.risco ?? null, e.prazo_retorno ?? null, e.chave_unica ?? null]);
  return r[0]?.id ?? null;
}

/** Ingrid avalia a viabilidade financeira. Guarda análise + recomendação. Best-effort. */
export async function analisarOportunidade(id: number): Promise<{ recomendacao: string; analise: string } | null> {
  const o = await one<{ titulo: string; descricao: string | null; capital: string | null; margem_estimada: string | null; risco: string | null; prazo_retorno: string | null }>(
    `SELECT titulo, descricao, capital, margem_estimada, risco, prazo_retorno FROM fin_oportunidades WHERE id=$1`, [id]);
  if (!o) return null;
  if (!claudeConfigured()) return null;

  await query(`UPDATE fin_oportunidades SET status='analisando', atualizado_em=now() WHERE id=$1`, [id]);

  const user =
    `Oportunidade recebida (do Agency Machine):\n` +
    `- Título: ${o.titulo}\n- Descrição: ${o.descricao ?? '—'}\n- Capital necessário: ${o.capital ?? '—'}\n` +
    `- Margem estimada: ${o.margem_estimada ?? '—'}\n- Risco: ${o.risco ?? '—'}\n- Prazo de retorno: ${o.prazo_retorno ?? '—'}\n\n` +
    `Avalie a viabilidade financeira como INGRID. Responda em JSON: ` +
    `{"recomendacao":"seguir|nao|pesquisar_mais|aguardar","analise":"2-4 frases objetivas: investimento, margem, risco, liquidez, prazo e por quê"}. ` +
    `Não invente números que não foram dados; aponte o que falta confirmar.`;

  let recomendacao = 'pesquisar_mais';
  let analise = '';
  try {
    const txt = await chamarClaude({ system: PROMPT_INGRID, user, maxTokens: 500 });
    const i = txt.indexOf('{'); const j = txt.lastIndexOf('}');
    if (i >= 0 && j > i) {
      const p = JSON.parse(txt.slice(i, j + 1)) as { recomendacao?: unknown; analise?: unknown };
      if (typeof p.recomendacao === 'string') recomendacao = p.recomendacao;
      if (typeof p.analise === 'string') analise = p.analise;
    }
    if (!analise) analise = txt.slice(0, 600);
  } catch {
    return null;
  }

  await query(
    `UPDATE fin_oportunidades SET status='analisada', recomendacao=$2, analise=$3, atualizado_em=now() WHERE id=$1`,
    [id, recomendacao, analise]);
  return { recomendacao, analise };
}

/** Oportunidades abertas (para a Ingrid citar nas rotinas). */
export async function oportunidadesAbertas(limite = 5): Promise<string> {
  const rows = await query<{ id: number; titulo: string; status: string; recomendacao: string | null }>(
    `SELECT id, titulo, status, recomendacao FROM fin_oportunidades
     WHERE status NOT IN ('rejeitada','concluida') ORDER BY criado_em DESC LIMIT $1`, [limite]);
  if (!rows.length) return '';
  const linhas = rows.map((r) => `- #${r.id} ${r.titulo} [${r.status}${r.recomendacao ? ', rec: ' + r.recomendacao : ''}]`);
  return 'OPORTUNIDADES (Agency Machine — avaliar/priorizar):\n' + linhas.join('\n');
}
