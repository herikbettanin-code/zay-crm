import { query } from '@/lib/db';
import { enviarTexto, evoConfigured } from '@/lib/agente/evolution';
import { marcarEnviada } from './notificacoes';

// Entrega das notificações/aprovações pelo WhatsApp (Evolution API, instância comercial).
// SÓ ENVIO (saída). A resposta do dono (aprovar/recusar) entra na fase de comunicação
// bidirecional. Reutiliza o cliente Evolution que já existe — sem serviço novo.
// Destino = NOTIF_WHATSAPP (número do dono/Henrique p/ RECEBER avisos). Não é o chip do Henrique.

function destino(): string {
  return (process.env.NOTIF_WHATSAPP ?? '').replace(/\D/g, '');
}

const ICONE: Record<string, string> = {
  urgente: '🔴', alta: '🟠', normal: '🔵', baixa: '⚪',
};

function formatar(n: { titulo: string; mensagem: string; prioridade: string; requer_resposta: boolean; opcoes_resposta: unknown; id: number }): string {
  const ic = ICONE[n.prioridade] ?? '🔵';
  let txt = `${ic} *${n.titulo}*\n${n.mensagem}`;
  const ops = Array.isArray(n.opcoes_resposta) ? (n.opcoes_resposta as string[]) : [];
  if (n.requer_resposta && ops.length) {
    txt += `\n\nResponda com o número:`;
    ops.forEach((o, i) => { txt += `\n${i + 1}) ${o}`; });
    txt += `\n(ref #${n.id})`;
  }
  return txt;
}

/** Envia as notificações ainda não enviadas (status 'nova') para o WhatsApp do dono. */
export async function enviarPendentes(limite = 10): Promise<{ enviadas: number; destino: string | null; erro?: string }> {
  const dest = destino();
  if (!dest) return { enviadas: 0, destino: null, erro: 'NOTIF_WHATSAPP não configurado' };
  if (!evoConfigured()) return { enviadas: 0, destino: dest, erro: 'WhatsApp comercial não configurado' };

  const novas = await query<{ id: number; titulo: string; mensagem: string; prioridade: string; requer_resposta: boolean; opcoes_resposta: unknown }>(
    `SELECT id, titulo, mensagem, prioridade, requer_resposta, opcoes_resposta
     FROM notificacoes WHERE status='nova'
     ORDER BY CASE prioridade WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, criado_em
     LIMIT $1`, [limite]);

  let enviadas = 0;
  for (const n of novas) {
    try {
      const r = await enviarTexto(dest, formatar(n));
      if (r.status < 300) { await marcarEnviada(n.id); enviadas++; }
    } catch (e) {
      console.error('[notif-whatsapp] falha ao enviar notificação', n.id, e);
    }
  }
  return { enviadas, destino: dest };
}
