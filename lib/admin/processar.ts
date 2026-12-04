// Processa a mensagem ADMINISTRATIVA (só chega aqui se ehAdmin() já aprovou na infraestrutura).
// ISOLADO do comercial: usa admin_mensagens, NUNCA cria lead/negócio nem toca no CRM comercial.
// Trata TEXTO e ÁUDIO: áudio é transcrito (ElevenLabs Scribe), entendido pelo cérebro, e respondido
// preferencialmente em áudio (ElevenLabs TTS) — com texto como garantia se a voz falhar.
import type { EventoWa } from '@/lib/agente/webhook';
import { enviarTexto, enviarAudio, obterBase64Midia, evoConfigured } from '@/lib/agente/evolution';
import { claudeConfigured } from '@/lib/agente/claude';
import { vozConfigurada, transcrever, sintetizar } from '@/lib/voz/elevenlabs';
import { registrarMensagemAdmin, historicoAdmin } from './repo';
import { gerarRespostaAdmin } from './cerebro';

export interface ResultadoAdmin {
  ok: boolean;
  acao: 'respondido' | 'recebida' | 'ignorado' | 'erro';
  respondido?: boolean;
  porAudio?: boolean;
  motivo?: string;
}

/** Baixa e transcreve o áudio recebido. Devolve '' se não der (sem voz, sem bytes ou falha). */
async function transcreverEntrada(evt: EventoWa): Promise<string> {
  if (!vozConfigurada()) return '';
  try {
    const midia = await obterBase64Midia({ id: evt.messageId, remoteJid: evt.remoteJid, fromMe: evt.fromMe });
    if (!midia.base64) return '';
    const bytes = Uint8Array.from(Buffer.from(midia.base64, 'base64'));
    return await transcrever(bytes, midia.mimetype ?? 'audio/ogg');
  } catch (e) {
    console.error('[admin] transcrição falhou:', e instanceof Error ? e.message : e);
    return '';
  }
}

/** Envia a resposta: em áudio quando a entrada foi áudio (com fallback texto). Sempre responde algo. */
async function responder(numero: string, texto: string, preferirAudio: boolean): Promise<{ respondido: boolean; porAudio: boolean }> {
  if (!evoConfigured()) return { respondido: false, porAudio: false };
  if (preferirAudio && vozConfigurada()) {
    try {
      const mp3 = await sintetizar(texto);
      const env = await enviarAudio(numero, Buffer.from(mp3).toString('base64'));
      if (env.status >= 200 && env.status < 300) {
        await registrarMensagemAdmin({ messageId: env.messageId, numero, direcao: 'enviada', texto: `[áudio] ${texto}` });
        return { respondido: true, porAudio: true };
      }
    } catch (e) {
      console.error('[admin] TTS/envio de áudio falhou, caindo para texto:', e instanceof Error ? e.message : e);
    }
  }
  const env = await enviarTexto(numero, texto);
  const ok = env.status >= 200 && env.status < 300;
  await registrarMensagemAdmin({ messageId: env.messageId, numero, direcao: 'enviada', texto });
  return { respondido: ok, porAudio: false };
}

export async function processarAdmin(evt: EventoWa): Promise<ResultadoAdmin> {
  if (evt.ehGrupo) return { ok: true, acao: 'ignorado', motivo: 'mensagem de grupo' };
  if (evt.fromMe) return { ok: true, acao: 'ignorado', motivo: 'eco da própria ZAY' };
  if (!evt.texto && !evt.temMidia) return { ok: true, acao: 'ignorado', motivo: 'sem conteúdo' };

  // Entrada: texto direto, ou áudio transcrito. Outras mídias ficam para etapa seguinte.
  const entradaFoiAudio = !evt.texto && evt.tipoMidia === 'audio';
  let texto = evt.texto;
  if (entradaFoiAudio) texto = await transcreverEntrada(evt);

  // Registro idempotente na memória ISOLADA do admin (guarda o texto real / transcrição).
  const nova = await registrarMensagemAdmin({
    messageId: evt.messageId, numero: evt.numero, direcao: 'recebida',
    texto: texto || (entradaFoiAudio ? '[áudio sem transcrição]' : `[${evt.tipoMidia ?? 'mídia'}]`),
  });
  if (!nova) return { ok: true, acao: 'ignorado', motivo: 'mensagem repetida' };

  // Áudio que não deu para transcrever: não deixa sem retorno.
  if (entradaFoiAudio && !texto) {
    await responder(evt.numero, 'Opa mestre, recebi seu áudio mas não consegui entender o que foi dito. Pode mandar de novo ou escrever?', false);
    return { ok: true, acao: 'respondido', respondido: true, porAudio: false, motivo: 'áudio sem transcrição' };
  }

  // Outras mídias (imagem/vídeo/documento) ainda não tratadas nesta etapa.
  if (!texto) return { ok: true, acao: 'recebida', motivo: 'mídia recebida (tratamento na próxima etapa)' };

  if (!claudeConfigured()) return { ok: true, acao: 'recebida', motivo: 'IA não configurada' };

  const historico = await historicoAdmin(evt.numero, 20);
  let resposta: string;
  try {
    resposta = await gerarRespostaAdmin({ mensagem: texto, historico });
  } catch (e) {
    console.error('[admin] cérebro falhou:', e);
    resposta = 'Opa mestre, tive um problema aqui pra montar a resposta agora. Pode mandar de novo daqui a pouco?';
  }

  const r = await responder(evt.numero, resposta, entradaFoiAudio);
  return { ok: true, acao: 'respondido', respondido: r.respondido, porAudio: r.porAudio };
}
