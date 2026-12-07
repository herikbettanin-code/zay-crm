// Cérebro da INGRID: monta o contexto financeiro real + memória e pede a resposta ao Claude.
import { chamarClaude } from '@/lib/agente/claude';
import { PROMPT_INGRID } from './ingrid';
import { resumoFinanceiro, despesasPorCategoria } from './dados';
import { pedeDespesas } from './roteador';
import { blocoMemoria } from '@/lib/memoria/zay';
import type { MsgAdmin } from '@/lib/admin/repo';

export async function gerarRespostaIngrid(ctx: { mensagem: string; historico?: MsgAdmin[] }): Promise<string> {
  const transcript = (ctx.historico ?? [])
    .map((h) => `${h.direcao === 'enviada' ? 'ZAY/Ingrid' : 'Herik'}: ${h.texto}`)
    .join('\n');

  const [fin, memoria] = await Promise.all([
    resumoFinanceiro().catch(() => ''),
    blocoMemoria(ctx.mensagem).catch(() => ''),
  ]);

  let detalhe = '';
  if (pedeDespesas(ctx.mensagem)) {
    const d = await despesasPorCategoria().catch(() => '');
    if (d) detalhe = `\n\nDespesas pessoais por categoria:\n${d}`;
  }

  const user =
    `Histórico recente:\n${transcript || '(primeira mensagem)'}\n\n` +
    (memoria ? `${memoria}\n\n` : '') +
    (fin ? `${fin}${detalhe}\n\n` : '') +
    `Nova mensagem do Herik:\n${ctx.mensagem}\n\n` +
    `Responda como a INGRID, seguindo as regras. Só a resposta, sem aspas.`;

  return (await chamarClaude({ system: PROMPT_INGRID, user, maxTokens: 1200 })).trim();
}
