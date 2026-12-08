// Reaquecimento de conversas paradas (follow-up da Luara).
// Quando o cliente para de responder e a ÚLTIMA mensagem foi da Luara (IA no comando,
// negócio aberto), passados ~20 min a Luara ANALISA O CONTEXTO e, se fizer sentido, manda
// UMA mensagem natural pra puxar de volta.
//
// Garantias (produto Luara):
// - Só reaquecimento (esta função não dispara monitor/alertas).
// - Luara lê o histórico antes de enviar e decide; se o cliente encerrou ou pediu pra não
//   ser contatado, ela NÃO envia e o negócio entra em opt-out (nunca mais reaquece).
// - Nunca mexe em conversa assumida por vendedor (atendimento_humano = true).
// - Sem duplicar: no máx 1 reaquecimento por episódio de silêncio; estado no Postgres
//   (sobrevive a reinício) + o próprio reaquecimento vira a última msg (reinicia a janela).
// - Respeita horário comercial de Brasília e a janela de 24h do WhatsApp.
// - Registra reaquecimentos (interação + crm_seguimentos) e opt-outs. A resposta do cliente
//   (oportunidade recuperada) é marcada no fluxo de entrada (lib/agente/comercial.ts).

import { query } from '@/lib/db';
import { enviarTexto, evoConfigured } from './evolution';
import { chamarClaude, claudeConfigured } from './claude';
import { PROMPT_COMERCIAL } from './prompt';
import { historicoNegocio, registrarInteracao, registrarMensagemWa } from '@/lib/crm/repo';
import type { HistItem } from './cerebro';

const MIN_SILENCIO = Number(process.env.SEGUIMENTO_MIN_SILENCIO ?? 20); // minutos de silêncio antes de reaquecer
const MAX_RODADAS = Number(process.env.SEGUIMENTO_MAX_RODADAS ?? 1);     // reaquecimentos por episódio
const JANELA_WA_H = Number(process.env.SEGUIMENTO_JANELA_WA_H ?? 24);    // janela do WhatsApp (não falar livre após isso)
const HORA_INI = Number(process.env.SEGUIMENTO_HORA_INI ?? 8);          // horário comercial (BRT)
const HORA_FIM = Number(process.env.SEGUIMENTO_HORA_FIM ?? 20);
// Teto de envios por rodada: cada envio faz 1 chamada de IA + Evolution (~3-5s). O cron corta em 30s,
// então mantemos o lote pequeno pra caber na janela; o que sobrar entra na próxima rodada (10 min), sem duplicar.
const LIMITE_POR_CICLO = Number(process.env.SEGUIMENTO_LIMITE ?? 6);
const SENTINELA_NAO = 'NAO_ENVIAR';

export interface ResultadoSeguimento { ok: boolean; candidatos: number; enviados: number; optout: number; detalhe: string }

/** Hora atual no fuso de São Paulo (0–23). */
function horaBRT(): number {
  const s = new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false });
  const h = parseInt(s, 10);
  return isNaN(h) ? new Date().getHours() : (h % 24);
}

// Opt-out DURO e inequívoco (determinístico, barato). Casos nuançados de "encerrou a conversa"
// ficam para a Luara decidir no contexto (sentinela NAO_ENVIAR).
const OPTOUT_FRASES = [
  'nao quero mais', 'não quero mais', 'nao me manda', 'não me manda', 'nao me mande', 'não me mande',
  'para de me', 'pare de me', 'parem de me', 'nao me liga', 'não me liga', 'nao me chama', 'não me chama',
  'descadastr', 'sair da lista', 'me tira da lista', 'nao tenho interesse', 'não tenho interesse',
  'sem interesse', 'nao contate', 'não contate', 'nao me perturbe', 'não me perturbe', 'ja comprei', 'já comprei',
  'ja resolvi', 'já resolvi', 'ja consegui', 'já consegui',
];
function ehOptout(texto: string): boolean {
  const s = (texto ?? '').toLowerCase();
  return OPTOUT_FRASES.some((f) => s.includes(f));
}

interface Candidato {
  negocio_id: number; whatsapp: string; contato: string | null;
  cliente_em: string; rodadas: number | null; base_cliente_em: string | null;
}

/** Cliente respondeu depois de um reaquecimento → marca a oportunidade recuperada (uma vez). */
export async function marcarRespostaCliente(negocioId: number): Promise<void> {
  await query(
    `UPDATE crm_seguimentos SET respondido_em = now()
       WHERE negocio_id = $1 AND ultima_em IS NOT NULL AND respondido_em IS NULL`,
    [negocioId]).catch(() => {});
}

/** Marca o negócio como opt-out — nunca mais reaquecer. */
async function marcarOptout(negocioId: number, clienteEm: string, motivo: string): Promise<void> {
  await query(
    `INSERT INTO crm_seguimentos (negocio_id, base_cliente_em, rodadas, ultima_em, optout, optout_motivo)
     VALUES ($1,$2,0,now(),true,$3)
     ON CONFLICT (negocio_id) DO UPDATE SET optout=true, optout_motivo=$3`,
    [negocioId, clienteEm, motivo]).catch(() => {});
}

/** Gera a mensagem de reaquecimento no jeito da Luara, a partir do histórico.
 *  Se o cliente encerrou ou pediu pra não ser contatado, a Luara devolve só NAO_ENVIAR. */
async function textoReaquecimento(ctx: { nome: string | null; historico: HistItem[] }): Promise<string> {
  const transcript = (ctx.historico ?? [])
    .map((h) => `${h.direcao === 'enviada' ? 'Luara' : 'Cliente'}: ${h.resumo ?? ''}`)
    .join('\n');
  const user =
    `Cliente: ${ctx.nome || 'não informado'}\n\n` +
    `Conversa até agora:\n${transcript || '(sem histórico)'}\n\n` +
    `O cliente parou de responder há um tempo e a última mensagem foi sua.\n` +
    `ANTES de escrever, decida pelo contexto:\n` +
    `- Se o cliente JÁ ENCERROU a conversa (se despediu, agradeceu e encerrou, disse que resolveu/comprou) ` +
    `ou pediu pra não ser contatado, responda APENAS com ${SENTINELA_NAO} (em maiúsculas, nada mais).\n` +
    `- Caso contrário, mande UMA mensagem curta, leve e natural pra reaquecer, no seu jeito: retome de onde ` +
    `parou, sem cobrar e sem soar robótica; se fizer sentido, ofereça ajuda ou faça uma perguntinha simples.\n` +
    `Responda só com a mensagem (ou ${SENTINELA_NAO}), sem aspas.`;
  return (await chamarClaude({ system: PROMPT_COMERCIAL, user, maxTokens: 200 })).trim();
}

/** Roda uma varredura de reaquecimento. Seguro pra chamar de novo (idempotente por episódio). */
export async function rodarSeguimentos(): Promise<ResultadoSeguimento> {
  if (!evoConfigured() || !claudeConfigured()) {
    return { ok: true, candidatos: 0, enviados: 0, optout: 0, detalhe: 'WhatsApp ou IA não configurados — reaquecimento desligado' };
  }
  const h = horaBRT();
  if (h < HORA_INI || h >= HORA_FIM) {
    return { ok: true, candidatos: 0, enviados: 0, optout: 0, detalhe: `fora do horário comercial (${h}h BRT) — nada enviado` };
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
        AND COALESCE(s.optout, false) = false
        AND ult.por = 'ia' AND ult.direcao = 'enviada'
        AND ult.criado_em < now() - ($1 * interval '1 minute')
        AND cli.criado_em IS NOT NULL
        AND cli.criado_em > now() - ($2 * interval '1 hour')
        AND ( s.negocio_id IS NULL
              OR s.base_cliente_em IS DISTINCT FROM cli.criado_em
              OR s.rodadas < $3 )
      ORDER BY ult.criado_em
      LIMIT $4`, [MIN_SILENCIO, JANELA_WA_H, MAX_RODADAS, LIMITE_POR_CICLO]);

  let enviados = 0;
  let optout = 0;
  for (const c of candidatos) {
    try {
      const hist = (await historicoNegocio(c.negocio_id)) as HistItem[];

      // Opt-out duro pela última fala do cliente (barato, sem IA).
      const ultimaDoCliente = [...hist].reverse().find((x) => x.direcao !== 'enviada')?.resumo ?? '';
      if (ehOptout(ultimaDoCliente)) {
        await marcarOptout(c.negocio_id, c.cliente_em, 'cliente pediu pra não ser contatado / encerrou (regra)');
        optout++;
        continue;
      }

      // Luara analisa o contexto e decide.
      const msg = await textoReaquecimento({ nome: c.contato, historico: hist });
      if (!msg) continue;
      if (msg.toUpperCase().includes(SENTINELA_NAO)) {
        await marcarOptout(c.negocio_id, c.cliente_em, 'contexto indica conversa encerrada (Luara)');
        optout++;
        continue;
      }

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
         ON CONFLICT (negocio_id) DO UPDATE SET base_cliente_em=$2, rodadas=$3, ultima_em=now(), respondido_em=NULL`,
        [c.negocio_id, c.cliente_em, rodadas]);
      enviados++;
    } catch (e) {
      console.error('[seguimento] falha ao reaquecer negócio', c.negocio_id, e);
    }
  }

  const detalhe = candidatos.length === 0
    ? 'nenhuma conversa parada pra reaquecer'
    : `${enviados} reaquecida(s), ${optout} em opt-out, de ${candidatos.length} candidata(s)`;
  return { ok: true, candidatos: candidatos.length, enviados, optout, detalhe };
}
