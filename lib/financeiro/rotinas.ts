// Rotinas PROATIVAS da INGRID: resumo diário, planejamento semanal e fechamento mensal.
// Não são só número — trazem recomendações acionáveis (iniciativa). Rodam no VPS (independem do PC).
// Consolidação (sem duplicar): segunda-feira envia só a SEMANAL; dia 1º envia só a MENSAL
// (as maiores já contêm a situação do dia). Cada execução/envio é registrada em fin_rotina_log.
import { query } from '@/lib/db';
import { chamarClaude, claudeConfigured } from '@/lib/agente/claude';
import { enviarAoDono } from '@/lib/autonomia/alerta';
import { PROMPT_INGRID } from './ingrid';
import { resumoFinanceiro, despesasPorCategoria } from './dados';
import { oportunidadesAbertas } from './oportunidades';

export type TipoRotina = 'diario' | 'semanal' | 'mensal';

async function briefing(instrucao: string, extra = ''): Promise<string> {
  const [fin, oport] = await Promise.all([
    resumoFinanceiro().catch(() => ''),
    oportunidadesAbertas().catch(() => ''),
  ]);
  const contexto = `${fin}${oport ? `\n\n${oport}` : ''}${extra}`;
  if (!claudeConfigured()) return contexto || 'Financeiro indisponível agora.';
  return (await chamarClaude({ system: PROMPT_INGRID, user: `${contexto}\n\n${instrucao}`, maxTokens: 1000 })).trim();
}

export async function resumoDiario(): Promise<string> {
  return briefing(
    'Monte o RESUMO FINANCEIRO DIÁRIO da Ingrid, curto e acionável: (1) situação em 1 linha; ' +
    '(2) o que fazer HOJE pra ganhar mais ou destravar crescimento — 2 a 3 ações priorizadas; ' +
    '(3) vencimentos/compromissos próximos; (4) alertas de risco; (5) oportunidade do dia, se houver. ' +
    'Sem enrolação. Comece com "☀️ Bom dia, mestre.".',
  );
}

export async function planejamentoSemanal(): Promise<string> {
  return briefing(
    'Monte o PLANEJAMENTO ESTRATÉGICO SEMANAL da Ingrid (é segunda-feira; este resumo substitui o diário de hoje, então inclua a situação do dia): ' +
    '(1) situação atual em 1 linha + vencimentos/alertas de hoje; (2) resultado da semana vs meta; ' +
    '(3) por negócio, onde avançar; (4) 3 a 5 prioridades da semana focadas em ganhar mais e cortar desperdício; (5) riscos a vigiar. ' +
    'Comece com "📅 Segunda, mestre — plano da semana.".',
  );
}

export async function fechamentoMensal(): Promise<string> {
  const desp = await despesasPorCategoria().catch(() => '');
  return briefing(
    'Monte o FECHAMENTO FINANCEIRO MENSAL + plano do próximo mês da Ingrid (é dia 1º; este resumo substitui o diário/semanal de hoje, inclua a situação do dia): ' +
    '(1) situação atual + vencimentos de hoje; (2) realizado vs meta e lucro por negócio; (3) economia; (4) dívidas; ' +
    '(5) o que funcionou e o que travou; (6) plano do mês que começa, com metas por negócio. ' +
    'Comece com "📊 Fechamento do mês, mestre.".',
    desp ? `\n\nDespesas pessoais por categoria:\n${desp}` : '',
  );
}

async function registrarLog(tipo: TipoRotina, enviado: boolean, pulado: boolean, detalhe: string): Promise<void> {
  try {
    await query(`INSERT INTO fin_rotina_log (tipo, enviado, pulado, detalhe) VALUES ($1,$2,$3,$4)`,
      [tipo, enviado, pulado, detalhe.slice(0, 500)]);
  } catch { /* log é best-effort */ }
}

export interface ResultadoRotina { ok: boolean; tipo: TipoRotina; enviado: boolean; pulado: boolean; detalhe: string }

/**
 * Executa uma rotina com CONSOLIDAÇÃO e REGISTRO. Decide por data (fuso America/Sao_Paulo):
 * - diário: pulado se for segunda (semanal consolida) ou dia 1º (mensal consolida)
 * - semanal: pulado se for dia 1º (mensal consolida)
 * - mensal: sempre envia
 */
export async function executarRotina(tipo: TipoRotina): Promise<ResultadoRotina> {
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
  const dow = agora.getDay(); // 0=domingo, 1=segunda
  const dom = agora.getDate();

  const pular =
    (tipo === 'diario' && (dow === 1 || dom === 1)) ||
    (tipo === 'semanal' && dom === 1);
  if (pular) {
    const motivo = tipo === 'diario'
      ? (dom === 1 ? 'consolidado no fechamento mensal' : 'consolidado no planejamento semanal')
      : 'consolidado no fechamento mensal';
    await registrarLog(tipo, false, true, motivo);
    return { ok: true, tipo, enviado: false, pulado: true, detalhe: motivo };
  }

  let texto: string;
  try {
    texto = tipo === 'semanal' ? await planejamentoSemanal()
      : tipo === 'mensal' ? await fechamentoMensal()
      : await resumoDiario();
  } catch (e) {
    const det = `falha ao gerar: ${e instanceof Error ? e.message : 'erro'}`;
    await registrarLog(tipo, false, false, det);
    return { ok: false, tipo, enviado: false, pulado: false, detalhe: det };
  }

  const env = await enviarAoDono(texto);
  await registrarLog(tipo, env.ok, false, env.ok ? 'enviado no WhatsApp' : (env.erro ?? 'falha no envio'));
  return { ok: env.ok, tipo, enviado: env.ok, pulado: false, detalhe: env.ok ? 'enviado' : (env.erro ?? 'falha no envio') };
}
