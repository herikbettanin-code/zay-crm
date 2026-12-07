// Recorrências financeiras: custos fixos e receitas recorrentes com datas.
// Geram OCORRÊNCIAS "previstas" (calculadas, não pré-gravadas → sem duplicidade);
// a confirmação ("paguei o aluguel") dá BAIXA na competência (idempotente) e vira realizado.
import { query, one } from '@/lib/db';

export interface Recorrencia {
  id: number; chave: string; descricao: string; tipo: 'despesa' | 'receita';
  categoria: string | null; negocio: string; valor: number; frequencia: string;
  dia_mes: number | null; dia_semana: number | null; observacao: string | null;
}
export interface Ocorrencia {
  chave: string; recorrenciaId: number; descricao: string; tipo: 'despesa' | 'receita';
  categoria: string; negocio: string; valor: number; data: string; dataISO: string;
  competencia: string; status: 'previsto' | 'pago' | 'recebido' | 'atrasado';
}

const pad = (n: number) => String(n).padStart(2, '0');
function hojeSP(): Date {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
}
// Palavras que identificam a recorrência numa frase (para confirmar por conversa).
const KEYWORDS: Record<string, RegExp> = {
  aluguel: /\baluguel\b/i,
  cartao: /\bcart[ãa]o|fatura\b/i,
  pro_labore: /pr[óo]-?\s?labore|pro\s*labore/i,
};

export async function listarRecorrencias(): Promise<Recorrencia[]> {
  const rows = await query<Recorrencia & { valor: string }>(
    `SELECT id, chave, descricao, tipo, categoria, negocio, valor, frequencia, dia_mes, dia_semana, observacao
     FROM fin_recorrencias WHERE ativo=TRUE ORDER BY frequencia, dia_mes NULLS LAST`);
  return rows.map((r) => ({ ...r, valor: Number(r.valor) }));
}

async function baixasDoMes(ano: number, mes: number): Promise<Set<string>> {
  const rows = await query<{ recorrencia_id: number; competencia: string }>(
    `SELECT recorrencia_id, competencia FROM fin_recorrencia_baixa
     WHERE competencia LIKE $1`, [`${ano}-${pad(mes)}%`]);
  return new Set(rows.map((r) => `${r.recorrencia_id}|${r.competencia}`));
}

/** Nº de ocorrências de um dia-da-semana em (ano,mes). */
function datasDoDiaSemana(ano: number, mes: number, dia_semana: number): number[] {
  const out: number[] = [];
  const ultimo = new Date(ano, mes, 0).getDate();
  for (let d = 1; d <= ultimo; d++) if (new Date(ano, mes - 1, d).getDay() === dia_semana) out.push(d);
  return out;
}

/** Todas as ocorrências de um mês, com status (previsto/pago/recebido/atrasado). */
export async function ocorrenciasDoMes(ano: number, mes: number): Promise<Ocorrencia[]> {
  const [recs, baixas] = await Promise.all([listarRecorrencias(), baixasDoMes(ano, mes)]);
  const hoje = hojeSP();
  const hojeISO = `${hoje.getFullYear()}-${pad(hoje.getMonth() + 1)}-${pad(hoje.getDate())}`;
  const out: Ocorrencia[] = [];

  for (const r of recs) {
    const dias: number[] = r.frequencia === 'semanal' && r.dia_semana != null
      ? datasDoDiaSemana(ano, mes, r.dia_semana)
      : (r.dia_mes != null ? [Math.min(r.dia_mes, new Date(ano, mes, 0).getDate())] : []);

    for (const d of dias) {
      const dataISO = `${ano}-${pad(mes)}-${pad(d)}`;
      const competencia = r.frequencia === 'semanal' ? dataISO : `${ano}-${pad(mes)}`;
      const baixado = baixas.has(`${r.id}|${competencia}`);
      let status: Ocorrencia['status'];
      if (baixado) status = r.tipo === 'receita' ? 'recebido' : 'pago';
      else if (r.tipo === 'despesa' && dataISO < hojeISO) status = 'atrasado';
      else status = 'previsto';
      out.push({
        chave: r.chave, recorrenciaId: r.id, descricao: r.descricao, tipo: r.tipo,
        categoria: r.categoria ?? r.chave, negocio: r.negocio, valor: r.valor,
        data: `${pad(d)}/${pad(mes)}/${ano}`, dataISO, competencia, status,
      });
    }
  }
  out.sort((a, b) => a.dataISO.localeCompare(b.dataISO));
  return out;
}

/** Pró-labore do mês = nº de sextas × valor (calculado, não fixo). */
export async function proLaboreDoMes(ano: number, mes: number): Promise<{ sextas: number; total: number }> {
  const r = await one<{ valor: string }>(`SELECT valor FROM fin_recorrencias WHERE chave='pro_labore' AND ativo=TRUE`);
  const valor = r ? Number(r.valor) : 0;
  const sextas = datasDoDiaSemana(ano, mes, 5).length;
  return { sextas, total: sextas * valor };
}

/** Dá baixa (confirma) numa recorrência na competência atual. Idempotente (não duplica). */
export async function confirmarRecorrencia(chave: string, valor?: number): Promise<string> {
  const r = await one<Recorrencia & { valor: string }>(
    `SELECT id, chave, descricao, tipo, categoria, negocio, valor, frequencia, dia_mes, dia_semana, observacao
     FROM fin_recorrencias WHERE chave=$1 AND ativo=TRUE`, [chave]);
  if (!r) return '';
  const hoje = hojeSP();
  const ano = hoje.getFullYear(); const mes = hoje.getMonth() + 1;
  const competencia = r.frequencia === 'semanal'
    ? `${ano}-${pad(mes)}-${pad(hoje.getDate())}` : `${ano}-${pad(mes)}`;
  const v = valor != null && valor > 0 ? valor : Number(r.valor);

  const ins = await query<{ id: number }>(
    `INSERT INTO fin_recorrencia_baixa (recorrencia_id, competencia, valor, status)
     VALUES ($1,$2,$3,$4) ON CONFLICT (recorrencia_id, competencia) DO NOTHING RETURNING id`,
    [r.id, competencia, v, r.tipo === 'receita' ? 'recebido' : 'pago']);

  if (!ins.length) {
    return `✅ O ${r.descricao} desta competência já estava confirmado — não dupliquei.`;
  }
  // Vira realizado (confirmada) para o painel/relatórios.
  await query(
    `INSERT INTO fin_movimentacoes (negocio, direcao, categoria, valor, classificacao, fonte, descricao)
     VALUES ($1,$2,$3,$4,'confirmada','whatsapp',$5)`,
    [r.negocio, r.tipo, r.categoria ?? r.chave, v, `Baixa recorrência: ${r.descricao} (${competencia})`]);
  const verbo = r.tipo === 'receita' ? 'Recebido' : 'Pago';
  return `✅ ${verbo}: ${r.descricao} — R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 0 })}. Compromisso atualizado (sem duplicar).`;
}

/** Detecta confirmação de recorrência por conversa: "paguei o aluguel", "recebi o pró-labore". */
export async function detectarConfirmacao(texto: string): Promise<{ chave: string; valor?: number } | null> {
  const t = texto || '';
  const pagou = /\b(paguei|pago|quitei|quit[ae]i)\b/i.test(t);
  const recebeu = /\b(recebi|recebido|caiu|entrou)\b/i.test(t);
  if (!pagou && !recebeu) return null;
  const recs = await listarRecorrencias();
  for (const r of recs) {
    const kw = KEYWORDS[r.chave] ?? new RegExp(`\\b${r.chave}\\b`, 'i');
    if (!kw.test(t)) continue;
    if (r.tipo === 'despesa' && !pagou) continue;
    if (r.tipo === 'receita' && !recebeu) continue;
    const m = t.match(/r\$\s*([\d.]+(?:,\d{1,2})?)|\b(\d{3,})\b/i);
    const raw = m ? (m[1] ?? m[2] ?? '') : '';
    const n = raw ? parseFloat(raw.replace(/\./g, '').replace(',', '.')) : NaN;
    return { chave: r.chave, valor: Number.isFinite(n) ? n : undefined };
  }
  return null;
}

/** Resumo de compromissos do mês para o contexto/rotina (vencimentos próximos + atrasados + projeção). */
export async function resumoCompromissos(): Promise<string> {
  const hoje = hojeSP();
  const ano = hoje.getFullYear(); const mes = hoje.getMonth() + 1;
  const ocs = await ocorrenciasDoMes(ano, mes);
  if (!ocs.length) return '';
  const hojeISO = `${ano}-${pad(mes)}-${pad(hoje.getDate())}`;
  const prox = ocs.filter((o) => o.status === 'previsto' && o.dataISO >= hojeISO).slice(0, 6);
  const atrasados = ocs.filter((o) => o.status === 'atrasado');
  const linhas: string[] = [];
  if (atrasados.length) linhas.push('ATRASADOS: ' + atrasados.map((o) => `${o.descricao} (${o.data})`).join(', '));
  if (prox.length) linhas.push('Próximos vencimentos: ' + prox.map((o) => `${o.descricao} R$ ${o.valor} em ${o.data}`).join('; '));
  return linhas.length ? 'CALENDÁRIO — ' + linhas.join('\n') : '';
}
