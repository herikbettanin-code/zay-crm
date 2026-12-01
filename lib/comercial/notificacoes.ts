import { query, one } from '@/lib/db';

// Central de notificações/aprovações — base. Entrega pelo WhatsApp (Evolution) vem depois.
// Cada notificação guarda status, prioridade, histórico e a tarefa de origem.

export async function listar(filtro?: { status?: string; categoria?: string; limite?: number }) {
  const cond: string[] = [];
  const params: unknown[] = [];
  if (filtro?.status) { params.push(filtro.status); cond.push(`status = $${params.length}`); }
  if (filtro?.categoria) { params.push(filtro.categoria); cond.push(`categoria = $${params.length}`); }
  const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
  params.push(Math.min(filtro?.limite ?? 50, 200));
  return query(
    `SELECT id, categoria, prioridade, urgencia, titulo, mensagem, status, requer_resposta,
            opcoes_resposta, origem_tarefa, referente_a, resposta, criado_em, enviada_em, respondida_em
     FROM notificacoes ${where}
     ORDER BY CASE prioridade WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
              criado_em DESC
     LIMIT $${params.length}`, params);
}

export async function resumo() {
  const r = await one<{ novas: number; aguardando: number; urgentes: number }>(
    `SELECT
       count(*) FILTER (WHERE status='nova')::int AS novas,
       count(*) FILTER (WHERE requer_resposta AND status IN ('nova','enviada','lida'))::int AS aguardando,
       count(*) FILTER (WHERE prioridade='urgente' AND status NOT IN ('respondida','arquivada'))::int AS urgentes
     FROM notificacoes`);
  return r ?? { novas: 0, aguardando: 0, urgentes: 0 };
}

/** Registra a resposta do dono a uma notificação (base das aprovações). */
export async function responder(id: number, opcao: string, comentario?: string, por = 'dono') {
  const n = await one<{ historico: unknown[] }>(`SELECT historico FROM notificacoes WHERE id=$1`, [id]);
  if (!n) return false;
  const hist = Array.isArray(n.historico) ? n.historico : [];
  const em = new Date(Date.now() - 3 * 3600 * 1000).toISOString().replace(/\.\d{3}Z$/, '-03:00');
  hist.push({ em, por, acao: 'respondida', detalhe: comentario ? `${opcao} — ${comentario}` : opcao });
  await query(
    `UPDATE notificacoes SET status='respondida', resposta=$2::jsonb, respondida_em=now(), historico=$3::jsonb WHERE id=$1`,
    [id, JSON.stringify({ opcao, comentario: comentario ?? null, em }), JSON.stringify(hist)]);
  return true;
}

/** Marca como enviada ao WhatsApp (usado quando a entrega via Evolution for ligada). */
export async function marcarEnviada(id: number) {
  await query(`UPDATE notificacoes SET status='enviada', enviada_em=now() WHERE id=$1 AND status='nova'`, [id]);
}
