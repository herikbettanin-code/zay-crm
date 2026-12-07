// Voz da ZAY no WhatsApp — ElevenLabs, SÓ no servidor (VPS). A chave nunca vai ao cliente nem a log.
// Reaproveita o módulo já validado do zay-app (Scribe p/ transcrição + TTS p/ fala), enxuto para o que
// o WhatsApp precisa: transcrever o áudio recebido e gerar a resposta em áudio.
//   POST https://api.elevenlabs.io/v1/speech-to-text            (model_id scribe_v1) — transcrição
//   POST https://api.elevenlabs.io/v1/text-to-speech/{voice}    (xi-api-key)        — fala (MP3)

import { normalizarFala } from './numeros';

const BASE = 'https://api.elevenlabs.io';
const TIMEOUT_TTS_MS = 45_000;
const TIMEOUT_STT_MS = 45_000;
// Limite generoso: respostas do admin são curtas, mas NUNCA cortamos no meio de uma frase.
export const MAX_TTS_CHARS = 2500;
const VOICE_ID_RE = /^[A-Za-z0-9]{10,40}$/;

/** Corta em um limite SEM partir frase/palavra: recua até o último fim de frase (ou espaço). */
function cortarEmFrase(texto: string, max: number): string {
  if (texto.length <= max) return texto;
  const janela = texto.slice(0, max);
  const fim = Math.max(janela.lastIndexOf('. '), janela.lastIndexOf('! '), janela.lastIndexOf('? '), janela.lastIndexOf('\n'));
  if (fim > max * 0.5) return janela.slice(0, fim + 1).trim();
  const esp = janela.lastIndexOf(' ');
  return (esp > 0 ? janela.slice(0, esp) : janela).trim();
}

export function vozConfigurada(): boolean {
  const k = process.env.ELEVENLABS_API_KEY?.trim();
  const m = process.env.ELEVENLABS_MODEL?.trim();
  const v = process.env.ELEVENLABS_VOICE_ID?.trim();
  return !!(k && m && v && VOICE_ID_RE.test(v));
}

/** Só transcrição (STT) precisa apenas da chave — usada no comercial (Luara ouve, mas NUNCA fala). */
export function sttConfigurada(): boolean {
  return !!process.env.ELEVENLABS_API_KEY?.trim();
}

function key(): string {
  const k = process.env.ELEVENLABS_API_KEY?.trim();
  if (!k) throw new Error('ELEVENLABS_API_KEY não configurada');
  return k;
}

/** Transcreve um áudio (bytes) com o Scribe do ElevenLabs. Devolve o texto falado. */
export async function transcrever(bytes: Uint8Array, mime = 'audio/ogg'): Promise<string> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_STT_MS);
  try {
    const form = new FormData();
    form.append('model_id', 'scribe_v1');
    form.append('file', new Blob([bytes as BlobPart], { type: mime }), 'audio.ogg');
    const res = await fetch(`${BASE}/v1/speech-to-text`, {
      method: 'POST', headers: { 'xi-api-key': key() }, body: form, signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`STT HTTP ${res.status}`);
    const data = (await res.json()) as { text?: string };
    return (data.text ?? '').trim();
  } finally {
    clearTimeout(timer);
  }
}

/** Gera a fala (MP3) do texto. Devolve os bytes para enviar como áudio no WhatsApp. */
export async function sintetizar(texto: string): Promise<Uint8Array> {
  const voice = process.env.ELEVENLABS_VOICE_ID!.trim();
  const model = process.env.ELEVENLABS_MODEL!.trim();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_TTS_MS);
  try {
    const res = await fetch(`${BASE}/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'audio/mpeg', 'xi-api-key': key() },
      // Normaliza números por extenso (pt-BR) e corta só em fim de frase, nunca no meio.
      body: JSON.stringify({ text: cortarEmFrase(normalizarFala(texto), MAX_TTS_CHARS), model_id: model }),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}
