// Detecta pedidos EXPLÍCITOS de memória do Herik: "memoriza isso", "lembra disso",
// "esquece X". Determinístico (regex) — a estruturação do fato fica na captura.
export interface PedidoMemoria { ehMemorizar: boolean; ehEsquecer: boolean; conteudo: string }

const RX_MEMORIZAR = /\b(memoriz\w*|lembr[ae]\s+(disso|disto|que)|anota\s+(a[íi]|isso|que)|guarda\s+(isso|que|essa|na\s+mem[óo]ria)|registra\s+(isso|que))/i;
// "esqueci de te falar..." NÃO é comando — só formas imperativas / referência à memória.
const RX_ESQUECER = /\b(esque[çc]a|esquece\b|pode\s+esquecer|apaga\s+(isso|da\s+mem[óo]ria)|remove\s+da\s+mem[óo]ria|n[ãa]o\s+precisa\s+(mais\s+)?lembrar)/i;

export function detectarPedidoMemoria(texto: string): PedidoMemoria {
  const t = texto || '';
  const ehEsquecer = RX_ESQUECER.test(t);
  const ehMemorizar = !ehEsquecer && RX_MEMORIZAR.test(t);
  if (!ehEsquecer && !ehMemorizar) return { ehMemorizar: false, ehEsquecer: false, conteudo: '' };

  const conteudo = t
    .replace(/^\s*zay[,:\s]+/i, '')
    .replace(RX_MEMORIZAR, '')
    .replace(RX_ESQUECER, '')
    .replace(/^[\s:,\-–—]+/, '')
    .trim();

  return { ehMemorizar, ehEsquecer, conteudo };
}
