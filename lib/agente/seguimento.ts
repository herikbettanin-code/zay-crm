// Reaquecimento de conversas paradas (follow-up da Luara).
// REGRAS (08/12/2026):
// - UMA ÚNICA vez por oportunidade. Avaliado o caso, nunca mais reaquece automaticamente.
// - Após ~20 min sem resposta, a Luara AVALIA se faz sentido retomar; se não fizer, não envia.
// - Respeita compromissos: cliente disse que ia mandar fotos / verificar / falar com alguém /
//   retornar depois → NÃO cobra. Pediu pra parar ou vendedor assumiu → nunca envia.
// - Não reinicia a contagem por mensagem da própria Luara, nem por nova mensagem do cliente.
// - Dedup persistente no banco (sobrevive a reinício) + claim ATÔMICO (execuções simultâneas).
// - Mensagem sutil, curta, contextualizada e sem pressão.

import { query, one } from '@/lib/db';
import { enviarTexto, evoConfigured } from './evolution';
import { chamarClaude, claudeConfigured } from './claude';
import { PROMPT_COMERCIAL } from './prompt';
import { historicoNegocio, registrarInteracao, registrarMensagemWa } from '@/lib/crm/repo';
import type { HistItem } from './cerebro';

const MIN_SILENCIO = Number(process.env.SEGUIMENTO_MIN_SILENCIO ?? 20); // minutos de silêncio
const JANELA_WA_H = Number(process.env.SEGUIMENTO_JANELA_WA_H ?? 24);   // janela do WhatsApp
const HORA_INI = Number(process.env.SEGUIMENTO_HORA_INI ?? 8);
const HORA_FIM = Number(process.env.SEGUIMENTO_HORA_FIM ?? 20);
const LIMITE_POR_CICLO = Number(process.env.SEGUIMENTO_LIMITE ?? 6);
const SENTINELA_NAO = 'NAO_ENVIAR';

export interface ResultadoSeguimento { ok: boolean; candidatos: number; enviados: number; naoEnviar: number; detalhe: string }

function horaBRT(): number {
  const s = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false });
  const h = parseInt(s, 10);
  return isNaN(h) ? new Date().getHours() : (h % 24);
}

/** Cliente respondeu depois de um reaquecimento → marca oportunidade recuperada (uma vez). */
export async function marcarRespostaCliente(negocioId: number): Promise<void> {
  await query(
    `UPDATE crm_seguimentos SET respondido_em = now()
       WHERE negocio_id = $1 AND ultima_em IS NOT NULL AND respondido_em IS NULL`,
    [negocioId]).catch(() => {});
}

interface Candidato { negocio_id: number; whatsapp: string; contato: string | null }

/** Gera a mensagem de reaquecimento (curta, sutil) ou devolve NAO_ENVIAR se não fizer sentido. */
async function textoReaquecimento(ctx: { nome: string | null; historico: HistItem[] }): Promise<string> {
  const transcript = (ctx.historico ?? [])
    .map((h) => `${h.direcao === 'enviada' ? 'Luara' : 'Cliente'}: ${h.resumo ?? ''}`)
    .join('\n');
  const user =
    `Cliente: ${ctx.nome || 'não informado'}\n\n` +
    `Conversa até agora:\n${transcript || '(sem histórico)'}\n\n` +
    `O cliente parou de responder há um tempo e a última mensagem foi sua.\n` +
    `ANTES de escrever, decida pelo contexto. Responda APENAS ${SENTINELA_NAO} (em maiúsculas, nada mais) se:\n` +
    `- o cliente disse que ia MANDAR FOTOS, VERIFICAR algo, FALAR com alguém ou RETORNAR depois (respeite o combinado);\n` +
    `- pediu pra não ser contatado, ou a conversa já se encerrou;\n` +
    `- não faz sentido retomar agora.\n` +
    `Caso contrário, mande UMA mensagem curta (uma frase), sutil, contextualizada e SEM pressão, retomando de onde parou.\n` +
    `Responda só com a mensagem (ou ${SENTINELA_NAO}), sem aspas.`;
  return (await chamarClaude({ system: PROMPT_COMERCIAL, user, maxTokens: 200 })).trim();
}

/** Marca o resultado da avaliação (não envio) pra não reavaliar. avaliado_em já foi setado no claim. */
async function marcarNaoEnviar(negocioId: number, motivo: string): Promise<void> {
  await query(`UPDATE crm_seguimentos SET optout = TRUE, optout_motivo = $2 WHERE negocio_id = $1`, [negocioId, motivo]).catch(() => {});
}

export async function rodarSeguimentos(): Promise<ResultadoSeguimento> {
  if (!evoConfigured() || !claudeConfigured()) {
    return { ok: true, candidatos: 0, enviados: 0, naoEnviar: 0, detalhe: 'WhatsApp ou IA não configurados — reaquecimento desligado' };
  }
  const h = horaBRT();
  if (h < HORA_INI || h >= HORA_FIM) {
    return { ok: true, candidatos: 0, enviados: 0, naoEnviar: 0, detalhe: `fora do horário comercial (${h}h BRT) — nada enviado` };
  }

  // Candidatos: negócio aberto, IA no comando, última fala foi da Luara há >20min, cliente falou
  // dentro de 24h, e AINDA NÃO foi avaliado (uma vez por oportunidade) nem está em opt-out.
  const candidatos = await query<Candidato>(
    `SELECT n.id AS negocio_id, c.whatsapp, c.nome AS contato
       FROM negocios n
       JOIN contatos c ON c.id = n.contato_id AND c.whatsapp IS NOT NULL
       LEFT JOIN LATERAL (
         SELECT por, direcao, criado_em FROM interacoes i
          WHERE i.negocio_id = n.id ORDER BY criado_em DESC, id DESC LIMIT 1
       ) ult ON true
       LEFT JOIN LATERAL (
         SELECT criado_em FROM interacoes i
          WHERE i.negocio_id = n.id AND i.por = 'cliente' ORDER BY criado_em DESC, id DESC LIMIT 1
       ) cli ON true
       LEFT JOIN crm_seguimentos s ON s.negocio_id = n.id
      WHERE n.status = 'aberto'
        AND COALESCE(n.atendimento_humano, false) = false
        AND (s.negocio_id IS NULL OR (s.avaliado_em IS NULL AND COALESCE(s.optout,false) = false))
        AND ult.por = 'ia' AND ult.direcao = 'enviada'
        AND ult.criado_em < now() - ($1 * interval '1 minute')
        AND cli.criado_em IS NOT NULL
        AND cli.criado_em > now() - ($2 * interval '1 hour')
      ORDER BY ult.criado_em
      LIMIT $3`, [MIN_SILENCIO, JANELA_WA_H, LIMITE_POR_CICLO]);

  let enviados = 0;
  let naoEnviar = 0;
  for (const c of candidatos) {
    try {
      // CLAIM ATÔMICO: só UM processo consegue avaliar este negócio (uma vez por oportunidade).
      const claim = await one<{ negocio_id: number }>(
        `INSERT INTO crm_seguimentos (negocio_id, avaliado_em, rodadas) VALUES ($1, now(), 0)
         ON CONFLICT (negocio_id) DO UPDATE SET avaliado_em = now()
           WHERE crm_seguimentos.avaliado_em IS NULL AND crm_seguimentos.optout = FALSE
         RETURNING negocio_id`, [c.negocio_id]);
      if (!claim) continue; // outro processo já avaliou, ou já foi avaliado antes

      const hist = (await historicoNegocio(c.negocio_id)) as HistItem[];
      const msg = await textoReaquecimento({ nome: c.contato, historico: hist });
      if (!msg || msg.toUpperCase().includes(SENTINELA_NAO)) {
        await marcarNaoEnviar(c.negocio_id, 'avaliação: respeitar compromisso / encerrado / sem sentido retomar');
        naoEnviar++;
        continue;
      }

      const env = await enviarTexto(c.whatsapp, msg);
      if (env.messageId) {
        await registrarMensagemWa({ messageId: env.messageId, fromMe: true, texto: msg }).catch(() => {});
      }
      await registrarInteracao({ negocio_id: c.negocio_id, canal: 'whatsapp', direcao: 'enviada', por: 'ia', resumo: msg });
      await query(`UPDATE crm_seguimentos SET ultima_em = now(), rodadas = 1 WHERE negocio_id = $1`, [c.negocio_id]);
      enviados++;
    } catch (e) {
      console.error('[seguimento] falha ao reaquecer negócio', c.negocio_id, e);
    }
  }

  const detalhe = candidatos.length === 0
    ? 'nenhuma conversa parada pra avaliar'
    : `${enviados} reaquecida(s), ${naoEnviar} avaliada(s) sem envio, de ${candidatos.length} candidata(s)`;
  return { ok: true, candidatos: candidatos.length, enviados, naoEnviar, detalhe };
}
