// Rotinas PROATIVAS da INGRID: resumo diário, planejamento semanal e fechamento mensal.
// Não são só relatórios de número — trazem recomendações práticas (iniciativa).
// PREPARADAS aqui; a ativação (agendamento no cron-job.org chamando /api/autonomia/ciclo?financeiro=...)
// acontece só depois dos testes. Entrega pelo WhatsApp via enviarAoDono (infra existente).
import { chamarClaude, claudeConfigured } from '@/lib/agente/claude';
import { PROMPT_INGRID } from './ingrid';
import { resumoFinanceiro, despesasPorCategoria } from './dados';
import { oportunidadesAbertas } from './oportunidades';

async function briefing(instrucao: string, extra = ''): Promise<string> {
  const [fin, oport] = await Promise.all([
    resumoFinanceiro().catch(() => ''),
    oportunidadesAbertas().catch(() => ''),
  ]);
  const contexto = `${fin}${oport ? `\n\n${oport}` : ''}${extra}`;
  if (!claudeConfigured()) return contexto || 'Financeiro indisponível agora.';
  const user = `${contexto}\n\n${instrucao}`;
  return (await chamarClaude({ system: PROMPT_INGRID, user, maxTokens: 900 })).trim();
}

/** Resumo financeiro diário (proposta: 8h). Curto e acionável. */
export async function resumoDiario(): Promise<string> {
  return briefing(
    'Monte o RESUMO FINANCEIRO DIÁRIO da Ingrid, curto e acionável: (1) situação em 1 linha; ' +
    '(2) o que fazer HOJE pra ganhar mais ou destravar crescimento — 2 a 3 ações práticas, priorizadas; ' +
    '(3) vencimentos/compromissos próximos; (4) alertas de risco; (5) oportunidade do dia, se houver. ' +
    'Nada de enrolação nem repetir número que ele já sabe. Comece com "☀️ Bom dia, mestre.".',
  );
}

/** Planejamento estratégico semanal (proposta: segunda). */
export async function planejamentoSemanal(): Promise<string> {
  return briefing(
    'Monte o PLANEJAMENTO ESTRATÉGICO SEMANAL da Ingrid: resultado da semana vs meta; por negócio, onde avançar; ' +
    '3 a 5 prioridades da semana focadas em aumentar renda e cortar desperdício; riscos a vigiar. Objetivo, com próximos passos claros.',
  );
}

/** Fechamento financeiro mensal + plano do mês seguinte. */
export async function fechamentoMensal(): Promise<string> {
  const desp = await despesasPorCategoria().catch(() => '');
  return briefing(
    'Monte o FECHAMENTO FINANCEIRO MENSAL + plano do próximo mês da Ingrid: realizado vs meta; lucro por negócio; ' +
    'economia realizada; situação das dívidas; o que funcionou e o que travou; plano do mês seguinte com metas por negócio.',
    desp ? `\n\nDespesas pessoais por categoria:\n${desp}` : '',
  );
}
