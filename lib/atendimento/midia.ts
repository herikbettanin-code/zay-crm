import { evoConfig, evoConfigured } from '@/lib/agente/evolution';
import { subirObjeto } from '@/lib/comercial/minio';

// Baixa a mídia de uma mensagem do WhatsApp (via Evolution, em base64) e guarda no MinIO (bucket privado).
// IMPORTANTE: o endpoint/contrato da Evolution para baixar mídia pode variar por versão —
// validar contra a instância real quando o número comercial estiver conectado.

const TIMEOUT_MS = 30_000;

export interface MidiaBaixada { bytes: Buffer; mime: string }

/** Pede à Evolution o base64 da mídia de uma mensagem recebida. Retorna null se não conseguir. */
export async function baixarMidiaEvolution(messageId: string, remoteJid: string): Promise<MidiaBaixada | null> {
  if (!evoConfigured() || !messageId) return null;
  const { url, key, instance } = evoConfig();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${url}/chat/getBase64FromMediaMessage/${instance}`, {
      method: 'POST',
      headers: { apikey: key, 'content-type': 'application/json' },
      body: JSON.stringify({ message: { key: { id: messageId, remoteJid } }, convertToMp4: false }),
      signal: ctl.signal,
    });
    const data = (await res.json().catch(() => null)) as { base64?: string; mimetype?: string } | null;
    if (!res.ok || !data?.base64) return null;
    return { bytes: Buffer.from(data.base64, 'base64'), mime: data.mimetype || 'image/jpeg' };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const extDe = (mime: string) =>
  mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp'
  : mime.includes('mp4') ? 'mp4' : mime.includes('ogg') ? 'ogg'
  : mime.includes('pdf') ? 'pdf' : 'jpg';

/** Guarda a mídia no MinIO em atendimento/<negocio>/<interacao>.<ext> (bucket privado). Devolve a chave. */
export async function guardarMidia(negocioId: number, interacaoId: number, m: MidiaBaixada): Promise<string> {
  const objeto = `atendimento/${negocioId}/${interacaoId}.${extDe(m.mime)}`;
  await subirObjeto(objeto, m.bytes, m.mime);
  return objeto;
}
