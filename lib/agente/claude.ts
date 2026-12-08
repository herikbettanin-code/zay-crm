// Cliente da API do Claude (Anthropic) para o agente comercial.
// Reaproveita a mesma chave que a ZAY já usa — nada de credencial no código.

const API = 'https://api.anthropic.com/v1/messages';
const TIMEOUT_MS = 30_000;

function apiKey(): string {
  return process.env.ANTHROPIC_API_KEY ?? process.env.CLAUDE_API_KEY ?? '';
}

export function claudeConfigured(): boolean {
  return !!apiKey();
}

interface ClaudeResposta {
  content?: Array<{ type: string; text?: string }>;
  stop_reason?: string;
  error?: { message?: string };
}

/** Chama o Claude e devolve o texto + se a resposta foi TRUNCADA por limite de tokens
 *  (stop_reason === 'max_tokens'). Quem chama usa 'truncado' para nunca enviar frase pela metade. */
export async function chamarClaudeFull(opts: { system: string; user: string; maxTokens?: number }): Promise<{ texto: string; truncado: boolean }> {
  const key = apiKey();
  if (!key) throw new Error('ANTHROPIC_API_KEY não configurada');
  const model = process.env.CLAUDE_MODEL_COMERCIAL ?? process.env.CLAUDE_MODEL ?? 'claude-haiku-5-5';

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(API, {
      method: 'POST',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: opts.maxTokens ?? 800,
        system: opts.system,
        messages: [{ role: 'user', content: opts.user }],
      }),
      signal: ctl.signal,
    });
    const data = (await res.json().catch(() => null)) as ClaudeResposta | null;
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    const texto = (data?.content ?? [])
      .filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('')
      .trim();
    return { texto, truncado: data?.stop_reason === 'max_tokens' };
  } finally {
    clearTimeout(timer);
  }
}

/** Compatível: retorna só o texto. */
export async function chamarClaude(opts: { system: string; user: string; maxTokens?: number }): Promise<string> {
  return (await chamarClaudeFull(opts)).texto;
}
