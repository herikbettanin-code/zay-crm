// Registro financeiro INSTANTÂNEO por conversa (INGRID). 100% DETERMINÍSTICO (regex, sem IA → custo ~zero).
// Entende: "30 mercado", "150 gasolina", "gastei 150 de gasolina e 80 de alimentação", "recebi 2 mil de pró-labore".
// Nunca paga nada — só registra o lançamento e devolve confirmação curta. Vários numa mensagem só.
import { query, one } from '@/lib/db';

export interface Lancamento { tipo: 'receita' | 'despesa'; valor: number; categoria: string }

const RX_DESPESA = /\b(gast(ei|o|ar)|paguei|pagamento\s+de|despesa\s+de|sa[íi]da\s+de|comprei)\b/i;
const RX_RECEITA = /\b(recebi|receita\s+de|entrou|caiu|ganhei|vendi\s+por|entrada\s+de|faturei)\b/i;

// Sinônimos → categoria canônica (bate com as categorias já existentes no banco).
const SINONIMOS: Record<string, string> = {
  alimentacao: 'mercado|supermercado|comida|restaurante|lanche|almo[çc]o|janta|jantar|padaria|ifood|alimenta[çc][ãa]o|feira',
  combustivel: 'gasolina|combust[íi]vel|posto|etanol|[áa]lcool|diesel',
  transporte: 'uber|99|transporte|[ôo]nibus|metr[ôo]|passagem|t[áa]xi',
  aluguel: 'aluguel|moradia|condom[íi]nio',
  agua: '[áa]gua',
  energia: 'energia|luz|el[ée]trica',
  internet: 'internet|wifi|wi-fi',
  lazer: 'lazer|cinema|\\bbar\\b|festa|viagem|\\bshow\\b|balada|rol[êe]',
  familia: 'fam[íi]lia|filho|filha|esposa|m[ãa]e|pai',
  servicos_pessoais: 'servi[çc]o|servi[çc]os|barbeiro|sal[ãa]o|academia|cabelo',
  tecnologia: 'ia|chatgpt|claude|openai|tecnologia|software|\\bapp\\b|assinatura',
  veiculo: 've[íi]culo|carro|seguro\\s+do\\s+carro',
  saude: 'sa[úu]de|farm[áa]cia|rem[ée]dio|m[ée]dico|consulta|exame',
  pro_labore: 'pr[óo]-?\\s?labore|pro\\s*labore',
  salario: 'sal[áa]rio',
};

function categoriaConhecida(txt: string): string | null {
  const t = txt.toLowerCase();
  for (const [canon, alt] of Object.entries(SINONIMOS)) {
    if (new RegExp(`\\b(${alt})`, 'i').test(t)) return canon;
  }
  return null;
}

/** Acha um valor em reais no trecho: "R$ 1.234,56", "2 mil", "30 reais", "150". */
function parseValor(txt: string): number | null {
  let m = txt.match(/r\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:,\d{1,2})?)/i);
  if (m) return toNum(m[1]);
  m = txt.match(/(\d+(?:[.,]\d+)?)\s*mil\b/i);
  if (m) { const n = parseFloat(m[1].replace(',', '.')) * 1000; return Number.isFinite(n) ? n : null; }
  m = txt.match(/\b(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:,\d{1,2})?)(?:\s*reais)?\b/i);
  if (m) return toNum(m[1]);
  return null;
}
function toNum(s: string): number | null {
  const n = parseFloat(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Categoria após "com/de/em ...", normalizada; senão a categoria conhecida no trecho. */
function categoriaDe(trecho: string): string | null {
  const conhecida = categoriaConhecida(trecho);
  if (conhecida) return conhecida;
  const m = trecho.match(/\b(?:com|de|em|no|na)\s+([a-zà-ú][\wà-ú]{2,20})/i);
  if (m) return m[1].trim().toLowerCase();
  return null;
}

/** Interpreta UM trecho. Sem verbo, só aceita se tiver valor E categoria conhecida (evita falso-positivo). */
function interpretarTrecho(trecho: string): Lancamento | null {
  const t = trecho.trim();
  if (!t) return null;
  const valor = parseValor(t);
  if (valor == null || valor <= 0) return null;
  const ehDespesa = RX_DESPESA.test(t);
  const ehReceita = !ehDespesa && RX_RECEITA.test(t);
  const temVerbo = ehDespesa || ehReceita;
  const categoria = categoriaDe(t);
  if (!temVerbo && !categoriaConhecida(t)) return null; // sem verbo e sem categoria conhecida → não é lançamento
  return { tipo: ehReceita ? 'receita' : 'despesa', valor, categoria: categoria ?? 'outros' };
}

/** Interpreta a mensagem inteira — pode conter vários lançamentos. */
export function detectarLancamentos(texto: string): Lancamento[] {
  const t = texto || '';
  const trechos = t.split(/\s+e\s+|[;\n]|\s+mais\s+|,(?!\d)/i);
  const out: Lancamento[] = [];
  for (const tr of trechos) {
    const l = interpretarTrecho(tr);
    if (l) out.push(l);
  }
  // Se a quebra não achou nada mas a frase inteira é um lançamento, tenta inteira.
  if (!out.length) { const l = interpretarTrecho(t); if (l) out.push(l); }
  return out;
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Grava os lançamentos confirmados e devolve UMA confirmação curta. */
export async function registrarLancamentos(lista: Lancamento[], fonte = 'whatsapp'): Promise<string> {
  if (!lista.length) return '';
  for (const l of lista) {
    await query(
      `INSERT INTO fin_movimentacoes (negocio, direcao, categoria, valor, classificacao, fonte, descricao)
       VALUES ('pessoal', $1, $2, $3, 'confirmada', $4, $5)`,
      [l.tipo, l.categoria, l.valor, fonte, `${l.tipo} ${l.categoria} ${brl(l.valor)}`]);
  }
  if (lista.length === 1) {
    const l = lista[0]!;
    return `✅ ${l.tipo === 'receita' ? 'Recebido' : 'Registrado'}: ${brl(l.valor)} em ${l.categoria}. ("estorna o último" se precisar)`;
  }
  const linhas = lista.map((l) => `• ${brl(l.valor)} — ${l.categoria}${l.tipo === 'receita' ? ' (receita)' : ''}`);
  return `✅ Registrei ${lista.length} lançamentos:\n${linhas.join('\n')}`;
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
  return `↩️ Estornei: ${r.direcao} de ${brl(Number(r.valor))}${cat}.`;
}
