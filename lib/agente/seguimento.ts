// Reaquecimento de conversas paradas (follow-up da Luara).
// Quando o cliente para de responder e a ÚLTIMA mensagem foi da Luara (IA no comando,
// negócio aberto), passados ~20 min a Luara manda UMA mensagem natural pra puxar de volta.
// Custo controlado: 1 chamada curta de IA só por conversa realmente parada, no máx 1 reaquecimento
// por episódio de silêncio, e só em horário comercial. Reaproveita Evolution + Claude já existentes.

import { query, one } from '@/lib/db';
import { enviarTexto, evoConfigured } from './evolution';
import { chamarClaude, claudeConfigured } from './claude';
import { PROMPT_COMERCIAL } from './prompt';
import { historicoNegocio, registrarInteracao, registrarMensagemWa } from '@/lib/crm/repo';
import type { HistItem } from './cerebro';

const MIN_SILENCIO = Number(process.env.SEGUIMENTO_MIN_SILENCIO ?? 20); // minutos de silêncio antes de reaquecer
const MAX_RODADAS = Number(process.env.SEGUIMENTO_MAX_RODADAS ?? 1);     // reaquecimentos por episódio
const HORA_INI = Number(process.env.SEGUIMENTO_HORA_INI ?? 8);          // horário comercial (BRT)
const HORA_FIM = Number(process.env.SEGUIMENTO_HORA_FIM ?? 20);
const LIMITE_POR_CICLO = 25;                                             // teto de envios por rodada (custo)

export interface ResultadoSeguimento { ok: boolean; candidatos: number; enviados: number; detalhe: string }

/** Hora atual no fuso de São Paulo (0–23). */
function horaBRT(): number {
  const s = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false });
  const h = parseInt(s, 10);
  return isNaN(h) ? new Date().getHours() : (h % 24);
}

interface Candidato {
  negocio_id: number; whatsapp: string; contato: string | null;
  cliente_em: string; rodadas: number | null; base_cliente_em: string | null;
}

/** Gera a mensagem de reaquecimento no jeito da Luara, a partir do histórico. */
async function textoReaquecimento(ctx: { nome: string | null; historico: HistItem[] }): Promise<string> {
  const transcript = (ctx.historico ?? [])
    .map((h) => `${h.direcao === 'enviada' ? 'Luara' : 'Cliente'}: ${h.resumo ?? ''}`)
    .join('\n');
  const user =
    `Cliente: ${ctx.nome || 'não informado'}\n\n` +
    `Conversa até agora:\n${transcript || '(sem histórico)'}\n\n` +
    `O cliente parou de responder há um tempo e a última mensagem foi sua. ` +
    `Mande UMA mensagem curta, leve e natural pra reaquecer a conversa, no seu jeito — ` +
    `retome de onde parou, sem cobrar e sem soar robótica. Se fizer sentido, ofereça ajuda ou faça uma perguntinha simples. ` +
    `Apenas a mensagem, sem aspas.`;
  return (await chamarClaude({ system: PROMPT_COMERCIAL, user, maxTokens: 200 })).trim();
}

/** Roda uma varredura de reaquecimento. Seguro pra chamar de novo (idempotente por episódio). */
export async function rodarSeguimentos(): Promise<ResultadoSeguimento> {
  if (!evoConfigured() || !claudeConfigured()) {
    return { ok: true, candidatos: 0, enviados: 0, detalhe: 'WhatsApp ou IA não configurados — reaquecimento desligado' };
  }
  const h = horaBRT();
  if (h < HORA_INI || h >= HORA_FIM) {
    return { ok: true, candidatos: 0, enviados: 0, detalhe: `fora do horário comercial (${h}h) — nada enviado` };
  }

  const candidatos = await query<Candidato>(
    `SELECT n.id AS negocio_id, c.whatsapp, c.nome AS contato,
            cli.criado_em AS cliente_em, s.rodadas, s.base_cliente_em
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
        AND ult.por = 'ia' AND ult.direcao = 'enviada'
        AND ult.criado_em < now() - ($1 * interval '1 minute')
        AND cli.criado_em IS NOT NULL
        AND ( s.negocio_id IS NULL
              OR s.base_cliente_em IS DISTINCT FROM cli.criado_em
              OR s.rodadas < $2 )
      ORDER BY ult.criado_em
      LIMIT $3`, [MIN_SILENCIO, MAX_RODADAS, LIMITE_POR_CICLO]);

  let enviados = 0;
  for (const c of candidatos) {
    try {
      const hist = (await historicoNegocio(c.negocio_id)) as HistItem[];
      const msg = await textoReaquecimento({ nome: c.contato, historico: hist });
      if (!msg) continue;
      const env = await enviarTexto(c.whatsapp, msg);
      if (env.messageId) {
        // registra o eco da própria ZAY pra o webhook NÃO confundir com um vendedor assumindo.
        await registrarMensagemWa({ messageId: env.messageId, fromMe: true, texto: msg }).catch(() => {});
      }
      await registrarInteracao({ negocio_id: c.negocio_id, canal: 'whatsapp', direcao: 'enviada', por: 'ia', resumo: msg });

      // Marca o episódio: mesmo cliente_em → soma rodada; cliente falou de novo → reinicia em 1.
      const mesmoEpisodio = c.base_cliente_em != null && c.base_cliente_em === c.cliente_em;
      const rodadas = mesmoEpisodio ? (c.rodadas ?? 0) + 1 : 1;
      await query(
        `INSERT INTO crm_seguimentos (negocio_id, base_cliente_em, rodadas, ultima_em)
         VALUES ($1,$2,$3,now())
         ON CONFLICT (negocio_id) DO UPDATE SET base_cliente_em=$2, rodadas=$3, ultima_em=now()`,
        [c.negocio_id, c.cliente_em, rodadas]);
      enviados++;
    } catch (e) {
      console.error('[seguimento] falha ao reaquecer negócio', c.negocio_id, e);
    }
  }

  return {
    ok: true,
    candidatos: candidatos.length,
    enviados,
    detalhe: candidatos.length === 0 ? 'nenhuma conversa parada pra reaquecer' : `${enviados}/${candidatos.length} reaquecidas`,
  };
}
