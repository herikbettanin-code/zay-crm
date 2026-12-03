// Processa a mensagem ADMINISTRATIVA (só chega aqui se ehAdmin() já aprovou na infraestrutura).
// ISOLADO do comercial: usa admin_mensagens, NUNCA cria lead/negócio nem toca no CRM comercial.
import type { EventoWa } from '@/lib/agente/webhook';
import { enviarTexto, evoConfigured } from '@/lib/agente/evolution';
import { claudeConfigured } from '@/lib/agente/claude';
import { registrarMensagemAdmin, historicoAdmin } from './repo';
import { gerarRespostaAdmin } from './cerebro';

export interface ResultadoAdmin {
  ok: boolean;
  acao: 'respondido' | 'recebida' | 'ignorado' | 'erro';
  respondido?: boolean;
  motivo?: string;
}

export async function processarAdmin(evt: EventoWa): Promise<ResultadoAdmin> {
  if (evt.ehGrupo) return { ok: true, acao: 'ignorado', motivo: 'mensagem de grupo' };
  if (evt.fromMe) return { ok: true, acao: 'ignorado', motivo: 'eco da própria ZAY' };
  if (!evt.texto && !evt.temMidia) return { ok: true, acao: 'ignorado', motivo: 'sem conteúdo' };

  // Idempotência + registro na memória ISOLADA do admin.
  const nova = await registrarMensagemAdmin({
    messageId: evt.messageId, numero: evt.numero, direcao: 'recebida',
    texto: evt.texto || `[${evt.tipoMidia ?? 'mídia'}]`,
  });
  if (!nova) return { ok: true, acao: 'ignorado', motivo: 'mensagem repetida' };

  // Mídia/áudio do admin ainda não são tratados nesta etapa (entram numa etapa seguinte).
  if (!evt.texto) return { ok: true, acao: 'recebida', motivo: 'mídia recebida (tratamento na próxima etapa)' };

  if (!claudeConfigured()) return { ok: true, acao: 'recebida', motivo: 'IA não configurada' };

  const historico = await historicoAdmin(evt.numero, 20);
  let resposta: string;
  try {
    resposta = await gerarRespostaAdmin({ mensagem: evt.texto, historico });
  } catch (e) {
    console.error('[admin] cérebro falhou:', e);
    resposta = 'Opa mestre, tive um problema aqui pra montar a resposta agora. Pode mandar de novo daqui a pouco?';
  }

  let respondido = false;
  if (evoConfigured()) {
    const env = await enviarTexto(evt.numero, resposta);
    respondido = env.status >= 200 && env.status < 300;
    await registrarMensagemAdmin({ messageId: env.messageId, numero: evt.numero, direcao: 'enviada', texto: resposta });
  }
  return { ok: true, acao: 'respondido', respondido };
}
