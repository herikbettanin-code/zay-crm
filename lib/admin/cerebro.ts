// Cérebro do canal ADMINISTRATIVO: monta o contexto e pede a resposta ao Claude, como ZAY.
import { chamarClaude } from '@/lib/agente/claude';
import { PROMPT_ADMIN } from './prompt';
import type { MsgAdmin } from './repo';

export async function gerarRespostaAdmin(ctx: { mensagem: string; historico?: MsgAdmin[] }): Promise<string> {
  const transcript = (ctx.historico ?? [])
    .map((h) => `${h.direcao === 'enviada' ? 'ZAY' : 'Herik'}: ${h.texto}`)
    .join('\n');

  const user =
    `Histórico recente da conversa:\n${transcript || '(esta é a primeira mensagem)'}\n\n` +
    `Nova mensagem do Herik:\n${ctx.mensagem}\n\n` +
    `Responda como a ZAY (assistente dele), seguindo as regras. Apenas a resposta, sem aspas.`;

  return (await chamarClaude({ system: PROMPT_ADMIN, user, maxTokens: 600 })).trim();
}
