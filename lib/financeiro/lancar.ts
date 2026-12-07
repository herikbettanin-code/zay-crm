// Registro financeiro por conversa (INGRID): "gastei R$350 com alimentação", "recebi R$5.000".
// Nunca paga nada — só registra o lançamento (bookkeeping) e devolve o que gravou pra conferência.
import { query, one } from '@/lib/db';

export interface Lancamento { tipo: 'receita' | 'despesa' | null; valor: number | null; categoria: string | null; descricao: string }

const RX_DESPESA = /\b(gast(ei|o|ar)|paguei|pagamento\s+de|despesa\s+de|sa[íi]da\s+de|comprei)\b/i;
const RX_RECEITA = /\b(recebi|receita\s+de|entrou|caiu|ganhei|vendi\s+por|entrada\s+de|faturei)\b/i;
// valor em R$: aceita 1.234,56 / 350 / 5000 / 5 mil
const RX_VALOR = /r\$\s*([\d.]+(?:,\d{1,2})?)|(\d+(?:[.,]\d+)?)\s*mil\b|\b(\d{2,})\b/i;

function parseValor(texto: string): number | null {
  const m = texto.match(RX_VALOR);
  if (!m) return null;
  if (m[1] != null) { // R$ explícito
    const n = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  if (m[2] != null) { // "5 mil"
    const n = parseFloat(m[2].replace(',', '.')) * 1000;
    return Number.isFinite(n) ? n : null;
  }
  if (m[3] != null) { const n = parseInt(m[3], 10); return Number.isFinite(n) ? n : null; }
  return null;
}

/** Categoria após "com/de/em": "gastei 350 com alimentação" -> "alimentação". */
function parseCategoria(texto: string): string | null {
  const m = texto.match(/\b(?:com|de|em|no|na|para|pra)\s+([a-zà-ú][\wà-ú\s]{2,30})/i);
  if (!m) return null;
  return m[1].trim().replace(/\s+/g, ' ').replace(/[.,;!?].*$/, '').slice(0, 30).toLowerCase() || null;
}

export function detectarLancamento(texto: string): Lancamento {
  const t = texto || '';
  const ehDespesa = RX_DESPESA.test(t);
  const ehReceita = !ehDespesa && RX_RECEITA.test(t);
  if (!ehDespesa && !ehReceita) return { tipo: null, valor: null, categoria: null, descricao: '' };
  return {
    tipo: ehDespesa ? 'despesa' : 'receita',
    valor: parseValor(t),
    categoria: parseCategoria(t),
    descricao: t.slice(0, 200),
  };
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Grava um lançamento confirmado e devolve a mensagem de conferência. */
export async function registrarLancamento(l: Lancamento, fonte = 'whatsapp'): Promise<string> {
  if (!l.tipo || l.valor == null) return '';
  await query(
    `INSERT INTO fin_movimentacoes (negocio, direcao, categoria, valor, classificacao, fonte, descricao)
     VALUES ('pessoal', $1, $2, $3, 'confirmada', $4, $5)`,
    [l.tipo, l.categoria, l.valor, fonte, l.descricao]);
  const cat = l.categoria ? ` em ${l.categoria}` : '';
  return `Registrei: ${l.tipo} de ${brl(l.valor)}${cat}. Se estiver errado, me fala "estorna o último".`;
}

/** Estorna (valido=FALSE) o último lançamento confirmado — histórico preservado. */
export async function estornarUltimo(): Promise<string> {
  const r = await one<{ id: number; direcao: string; valor: string; categoria: string | null }>(
    `UPDATE fin_movimentacoes SET valido=FALSE, atualizado_em=now()
     WHERE id = (SELECT id FROM fin_movimentacoes
                 WHERE valido=TRUE AND fonte IN ('whatsapp','claude') AND classificacao='confirmada'
                 ORDER BY criado_em DESC LIMIT 1)
     RETURNING id, direcao, valor, categoria`);
  if (!r) return 'Não achei lançamento recente pra estornar.';
  const cat = r.categoria ? ` em ${r.categoria}` : '';
  return `Estornei: ${r.direcao} de ${brl(Number(r.valor))}${cat}.`;
}
