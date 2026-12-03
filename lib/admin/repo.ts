// Memória do canal ADMINISTRATIVO — tabela própria (admin_mensagens), isolada do comercial.
import { query } from '@/lib/db';

export interface MsgAdmin { direcao: string; texto: string }

/** Registra a mensagem. Com message_id, é idempotente (devolve false em reenvio). */
export async function registrarMensagemAdmin(p: {
  messageId?: string; numero: string; direcao: 'recebida' | 'enviada'; texto: string;
}): Promise<boolean> {
  if (p.messageId) {
    const r = await query<{ id: number }>(
      `INSERT INTO admin_mensagens (message_id, numero, direcao, texto)
       VALUES ($1,$2,$3,$4) ON CONFLICT (message_id) DO NOTHING RETURNING id`,
      [p.messageId, p.numero, p.direcao, p.texto]);
    return r.length > 0;
  }
  await query(
    `INSERT INTO admin_mensagens (numero, direcao, texto) VALUES ($1,$2,$3)`,
    [p.numero, p.direcao, p.texto]);
  return true;
}

/** Últimas mensagens dessa conversa admin, em ordem cronológica (para dar continuidade de contexto). */
export async function historicoAdmin(numero: string, limite = 20): Promise<MsgAdmin[]> {
  const rows = await query<MsgAdmin>(
    `SELECT direcao, texto FROM admin_mensagens
     WHERE numero=$1 ORDER BY criado_em DESC, id DESC LIMIT $2`,
    [numero, limite]);
  return rows.reverse();
}
