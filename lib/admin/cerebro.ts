// Cérebro do canal ADMINISTRATIVO: monta o contexto e pede a resposta ao Claude, como ZAY.
// Antes de responder, busca DADOS REAIS (CRM/Meta) quando a pergunta precisa — nunca de memória.
import { chamarClaude } from '@/lib/agente/claude';
import { PROMPT_ADMIN } from './prompt';
import { coletarContexto } from './ferramentas';
import { blocoMemoria } from '@/lib/memoria/zay';
import type { MsgAdmin } from './repo';

export async function gerarRespostaAdmin(ctx: { mensagem: string; historico?: MsgAdmin[] }): Promise<string> {
  const transcript = (ctx.historico ?? [])
    .map((h) => `${h.direcao === 'enviada' ? 'ZAY' : 'Herik'}: ${h.texto}`)
    .join('\n');

  // Dados reais consultados AGORA (vazio quando a pergunta não depende de dado).
  const dados = await coletarContexto(ctx.mensagem).catch(() => '');
  const blocoDados = dados
    ? `DADOS REAIS (consultados agora — use SÓ estes para números/saldos/leads):\n${dados}\n\n`
    : '';

  // Memória de longo prazo relevante (o que a ZAY já sabe — continuidade entre conversas).
  const memoria = await blocoMemoria(ctx.mensagem).catch(() => '');
  const blocoMem = memoria ? `${memoria}\n\n` : '';

  const user =
    `Histórico recente da conversa:\n${transcript || '(esta é a primeira mensagem)'}\n\n` +
    blocoMem +
    blocoDados +
    `Nova mensagem do Herik:\n${ctx.mensagem}\n\n` +
    `Responda como a ZAY (assistente dele), seguindo as regras. Apenas a resposta, sem aspas.`;

  return (await chamarClaude({ system: PROMPT_ADMIN, user, maxTokens: 1200 })).trim();
}
