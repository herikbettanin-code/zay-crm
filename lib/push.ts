import webpush from 'web-push';
import { query } from '@/lib/db';

// Web Push (VAPID). Liga só quando VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY existem no ambiente.
// Sem serviço pago: o próprio servidor envia direto para o navegador/PWA inscrito.

let iniciado = false;

export function vapidConfigured(): boolean {
  return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

function init(): boolean {
  if (iniciado) return true;
  if (!vapidConfigured()) return false;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:crm@truckfort.com.br',
    process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  iniciado = true;
  return true;
}

export interface Inscricao { endpoint: string; keys: { p256dh: string; auth: string } }

export async function salvarInscricao(usuarioId: number, sub: Inscricao): Promise<void> {
  if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) return;
  await query(
    `INSERT INTO crm_push_sub (endpoint, usuario_id, p256dh, auth) VALUES ($1,$2,$3,$4)
     ON CONFLICT (endpoint) DO UPDATE SET usuario_id=$2, p256dh=$3, auth=$4`,
    [sub.endpoint, usuarioId, sub.keys.p256dh, sub.keys.auth]);
}

export async function removerInscricao(endpoint: string): Promise<void> {
  await query(`DELETE FROM crm_push_sub WHERE endpoint=$1`, [endpoint]);
}

/** Notifica os usuários com acesso ao Atendimento (e o admin) sobre nova mensagem. */
export async function enviarPushAtendimento(negocioId: number, titulo: string, corpo: string): Promise<void> {
  if (!init()) return;
  const subs = await query<{ endpoint: string; p256dh: string; auth: string }>(
    `SELECT endpoint, p256dh, auth FROM crm_push_sub
     WHERE usuario_id = 0
        OR usuario_id IN (SELECT usuario_id FROM crm_usuario_areas WHERE area='atendimento')
        OR usuario_id IN (SELECT id FROM crm_usuarios WHERE admin=TRUE)`).catch(() => []);
  const payload = JSON.stringify({ titulo, corpo: corpo.slice(0, 140), negocioId });
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
    } catch (e) {
      const code = (e as { statusCode?: number })?.statusCode;
      if (code === 404 || code === 410) await removerInscricao(s.endpoint).catch(() => {}); // inscrição morta
    }
  }));
}
