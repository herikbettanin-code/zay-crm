// Cérebro do atendimento comercial (Etapa 2b): monta o contexto da conversa e pede a resposta ao Claude.
// Garante que NENHUMA mensagem incompleta seja enviada: detecta truncamento e, se preciso, divide
// a resposta em mensagens curtas e COMPLETAS (a Luara usa "---" para separar quando manda duas).

import { chamarClaudeFull } from './claude';
import { PROMPT_COMERCIAL } from './prompt';

export interface HistItem { direcao?: string; resumo?: string }

/** Corta um texto até o fim da ÚLTIMA frase completa (., !, ?, …). Vazio se não houver fim de frase. */
function ateUltimaFraseCompleta(s: string): string {
  const m = s.match(/^[\s\S]*[.!?…](?=["')\]]?\s*$|["')\]]?\s)/);
  const corte = m ? m[0] : '';
  return corte.trim();
}

/** Divide a resposta da Luara em mensagens completas. Nunca devolve fragmento cortado no meio. */
export function dividirResposta(texto: string, truncado: boolean): string[] {
  const partes = texto.split(/\n\s*-{3,}\s*\n/).map((p) => p.trim()).filter(Boolean);
  if (partes.length === 0) return [];
  if (truncado) {
    // A última parte pode ter sido cortada no meio: mantém só até a última frase completa; se não
    // houver frase completa, descarta a parte (melhor não enviar do que enviar pela metade).
    const i = partes.length - 1;
    const completa = ateUltimaFraseCompleta(partes[i]);
    if (completa.length >= 2) partes[i] = completa; else partes.pop();
  }
  return partes.slice(0, 2).filter(Boolean); // no máximo 2 mensagens
}

/** Gera a resposta da Luara como 1 ou 2 mensagens curtas e completas. */
export async function gerarRespostaComercial(ctx: { nome?: string; mensagem: string; historico?: HistItem[] }): Promise<string[]> {
  const transcript = (ctx.historico ?? [])
    .map((h) => `${h.direcao === 'enviada' ? 'Luara' : 'Cliente'}: ${h.resumo ?? ''}`)
    .join('\n');

  const user =
    `Cliente: ${ctx.nome || 'não informado'}\n\n` +
    `Histórico recente da conversa:\n${transcript || '(esta é a primeira mensagem)'}\n\n` +
    `Nova mensagem do cliente:\n${ctx.mensagem}\n\n` +
    `Responda como a Luara, seguindo as regras (curta, uma pergunta por vez, sem repetir saudação). ` +
    `Apenas a resposta, sem aspas. Use "---" só se precisar mesmo de duas mensagens.`;

  const { texto, truncado } = await chamarClaudeFull({ system: PROMPT_COMERCIAL, user, maxTokens: 800 });
  return dividirResposta(texto, truncado);
}
