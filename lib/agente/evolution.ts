// Cliente do WhatsApp COMERCIAL (Evolution API). Número SEPARADO do WhatsApp pessoal da ZAY.
// Tudo vem de variáveis de ambiente — nunca credenciais no código.

const TIMEOUT_MS = 20_000;

export function evoConfig(): { url: string; key: string; instance: string } {
  const url = (process.env.EVOLUTION_URL ?? '').replace(/\/+$/, '');
  const key = process.env.EVOLUTION_KEY ?? '';
  const instance = process.env.EVOLUTION_INSTANCE_COMERCIAL ?? '';
  return { url, key, instance };
}

export function evoConfigured(): boolean {
  const c = evoConfig();
  return !!(c.url && c.key && c.instance);
}

async function evo(method: 'GET' | 'POST', pathname: string, body?: unknown): Promise<{ status: number; data: unknown }> {
  const { url, key } = evoConfig();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${url}${pathname}`, {
      method,
      headers: { apikey: key, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    const data = await res.json().catch(() => null);
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------- Conexão da instância (QR / estado / webhook) ----------------
// Só para o WhatsApp COMERCIAL (instância separada). Não toca no número do Henrique.

/** Estado da conexão: 'open' (conectado), 'connecting', 'close' ou null (instância inexistente). */
export async function estadoConexao(): Promise<{ status: number; state: string | null }> {
  const { instance } = evoConfig();
  const r = await evo('GET', `/instance/connectionState/${instance}`);
  const d = r.data as { instance?: { state?: string }; state?: string } | null;
  return { status: r.status, state: d?.instance?.state ?? d?.state ?? null };
}

/** Pede o QR para parear o número. Devolve o base64 do QR (e o pairing code, quando houver). */
export async function conectarInstancia(): Promise<{ status: number; qrBase64: string | null; pairing: string | null }> {
  const { instance } = evoConfig();
  const r = await evo('GET', `/instance/connect/${instance}`);
  const d = r.data as { base64?: string; pairingCode?: string; qrcode?: { base64?: string } } | null;
  return { status: r.status, qrBase64: d?.base64 ?? d?.qrcode?.base64 ?? null, pairing: d?.pairingCode ?? null };
}

/** Cria a instância comercial se ainda não existir (idempotente: se já existe, a Evolution recusa e seguimos). */
export async function criarInstancia(): Promise<{ status: number }> {
  const { instance } = evoConfig();
  const r = await evo('POST', `/instance/create`, { instanceName: instance, qrcode: true, integration: 'WHATSAPP-BAILEYS' });
  return { status: r.status };
}

/** Aponta o webhook da instância comercial para a nossa URL (idempotente). Melhor-esforço. */
export async function definirWebhook(webhookUrl: string): Promise<{ status: number }> {
  const { instance } = evoConfig();
  const r = await evo('POST', `/webhook/set/${instance}`, {
    webhook: { enabled: true, url: webhookUrl, webhookByEvents: false, base64: true, events: ['MESSAGES_UPSERT'] },
  });
  return { status: r.status };
}

/** Envia uma mensagem de texto pelo WhatsApp comercial. Devolve o ID da mensagem (p/ não confundir o eco com um vendedor). */
export async function enviarTexto(numero: string, texto: string): Promise<{ status: number; messageId?: string }> {
  const { instance } = evoConfig();
  const n = (numero ?? '').replace(/\D/g, '');
  const r = await evo('POST', `/message/sendText/${instance}`, { number: n, text: texto });
  const data = r.data as { key?: { id?: string } } | null;
  return { status: r.status, messageId: data?.key?.id };
}

/** Envia uma mídia (foto por padrão) pelo WhatsApp comercial, em base64. Devolve o ID da mensagem. */
export async function enviarMidia(
  numero: string, base64: string, fileName: string, legenda?: string, mediatype: 'image' | 'video' | 'document' = 'image',
): Promise<{ status: number; messageId?: string }> {
  const { instance } = evoConfig();
  const n = (numero ?? '').replace(/\D/g, '');
  const r = await evo('POST', `/message/sendMedia/${instance}`, {
    number: n, mediatype, media: base64, fileName, caption: legenda || undefined,
  });
  const data = r.data as { key?: { id?: string } } | null;
  return { status: r.status, messageId: data?.key?.id };
}

/** Baixa a mídia de uma mensagem (ex.: áudio) em base64, usando a chave da mensagem. Só leitura. */
export async function obterBase64Midia(
  chave: { id: string; remoteJid?: string; fromMe?: boolean },
): Promise<{ status: number; base64: string | null; mimetype: string | null }> {
  const { instance } = evoConfig();
  const r = await evo('POST', `/chat/getBase64FromMediaMessage/${instance}`, {
    message: { key: { id: chave.id, remoteJid: chave.remoteJid, fromMe: !!chave.fromMe } },
    convertToMp4: false,
  });
  const d = r.data as { base64?: string; mimetype?: string } | null;
  return { status: r.status, base64: d?.base64 ?? null, mimetype: d?.mimetype ?? null };
}

/** Envia um áudio (nota de voz / PTT) pelo WhatsApp comercial, em base64. Devolve o ID da mensagem. */
export async function enviarAudio(numero: string, base64: string): Promise<{ status: number; messageId?: string }> {
  const { instance } = evoConfig();
  const n = (numero ?? '').replace(/\D/g, '');
  const r = await evo('POST', `/message/sendWhatsAppAudio/${instance}`, { number: n, audio: base64 });
  const data = r.data as { key?: { id?: string } } | null;
  return { status: r.status, messageId: data?.key?.id };
}
