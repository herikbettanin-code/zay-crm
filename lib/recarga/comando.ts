// Detecta o pedido de Pix de recarga na ZAY administrativa (texto ou áudio transcrito).
// Ex.: "gera um pix de R$ 300", "pix de 300 pra truckfort", "recarrega 500 de saldo", "coloca 300".
// Só aciona o fluxo de recarga quando há INTENÇÃO de recarga + VALOR. Nunca paga.

export interface PedidoPix {
  ehPix: boolean;
  valor: number | null;     // em reais
  dicaConta?: string;       // "truckfort" / "principal" / "02" (para resolverConta, se precisar)
}

// Intenção de recarga/pix (não confundir com pergunta sobre saldo).
const RX_INTENCAO = /\b(pix|recarreg\w*|recarga|adicionar?\s+(fundos|saldo)|coloca[r]?\s+(saldo|fundos|cr[ée]dito)|p[õo]r\s+saldo|botar\s+saldo|abastec\w+)\b/i;
// "qual meu saldo?" é CONSULTA, não recarga — não deve acionar.
const RX_SO_CONSULTA = /\b(qual|quanto|ver|mostra|consulta|checa)\b[^?]*\bsaldo\b/i;

const soDigitos = (s: string) => s.replace(/\D/g, '');

/** Extrai o primeiro valor em reais da mensagem (aceita 300, R$ 300, 300,00, 1.500, 1.500,00). */
function extrairValor(texto: string): number | null {
  // captura tokens monetários; prioriza o que vem perto de "pix/reais/R$/de"
  const re = /(?:r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?|\d+)/gi;
  const cands: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto)) !== null) {
    let raw = m[1];
    // formato BR: ponto é milhar, vírgula é decimal
    if (raw.includes(',')) raw = raw.replace(/\./g, '').replace(',', '.');
    else if (/\.\d{3}\b/.test(raw)) raw = raw.replace(/\./g, '');
    const v = Number(raw);
    if (Number.isFinite(v) && v > 0) cands.push(v);
  }
  if (!cands.length) return null;
  // ignora anos/ids improváveis como valor de recarga; prefere o maior valor plausível
  const plausiveis = cands.filter((v) => v >= 1 && v <= 100000);
  return (plausiveis.length ? plausiveis : cands)[0] ?? null;
}

function dicaConta(texto: string): string | undefined {
  const t = texto.toLowerCase();
  if (/\b0?2\b|truckfort\s*0?2|segunda\s*conta/.test(t)) {
    if (/truckfort\s*0?2|conta\s*0?2|\b02\b/.test(t)) return 'truckfort 02';
  }
  if (/principal/.test(t)) return 'truckfort principal';
  if (/truckfort/.test(t)) return 'truckfort';
  return undefined;
}

export function detectarPedidoPix(texto: string | null | undefined): PedidoPix {
  const t = (texto || '').trim();
  if (!t) return { ehPix: false, valor: null };
  if (!RX_INTENCAO.test(t)) return { ehPix: false, valor: null };
  // "qual é meu saldo?" não é recarga, a menos que também peça pix/recarga explícito com valor
  const valor = extrairValor(t);
  if (RX_SO_CONSULTA.test(t) && !/\bpix\b|recarreg|recarga/i.test(t)) return { ehPix: false, valor: null };
  if (valor == null) return { ehPix: false, valor: null }; // sem valor não gera (evita disparo acidental)
  return { ehPix: true, valor, dicaConta: dicaConta(t) };
}

// usado só em teste/sanidade
export const _interno = { extrairValor, dicaConta };
