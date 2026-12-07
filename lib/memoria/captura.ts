// Captura de fatos duráveis para a memória da ZAY.
// - capturarMemoria: automático, 1 chamada barata ao Haiku por mensagem substantiva.
// - memorizarExplicito: quando o Herik pede "memoriza isso / lembra disso".
import { chamarClaude, claudeConfigured } from '@/lib/agente/claude';
import { lembrar, type TipoMemoria } from './zay';

const TIPOS: string[] = ['permanente', 'estrategica', 'operacional', 'contextual'];

const SYSTEM_EXTRATOR = `Você extrai FATOS DURÁVEIS de uma conversa entre o Herik e a assistente ZAY, para a memória de longo prazo dela.
Responda APENAS um array JSON (nada fora dele). Cada item: {"tipo","assunto","conteudo"}.
- tipo: "permanente" (preferências, objetivos, diretrizes), "estrategica" (decisões, planejamento, aprendizados), "operacional" (tarefas, ferramentas, resultados), "contextual" (assunto recente em andamento).
- assunto: chave curta (2 a 5 palavras) para recuperar depois.
- conteudo: o fato em 1 frase objetiva.
Regras: só o que vale lembrar no futuro. NÃO salve saudações, confirmações, perguntas, pedidos de Pix, nem valores voláteis (saldo do dia, preço do dia) como fato permanente. NÃO invente. Se nada for durável, responda [].
Máximo 4 itens.`;

function extrairArray(s: string): Array<{ tipo?: unknown; assunto?: unknown; conteudo?: unknown }> {
  const i = s.indexOf('['); const j = s.lastIndexOf(']');
  if (i < 0 || j <= i) return [];
  try { const v = JSON.parse(s.slice(i, j + 1)); return Array.isArray(v) ? v : []; }
  catch { return []; }
}

/** Captura automática a partir de uma troca (mensagem do Herik + resposta da ZAY). */
export async function capturarMemoria(mensagemHerik: string, respostaZay: string): Promise<number> {
  if (!claudeConfigured()) return 0;
  let txt: string;
  try {
    txt = await chamarClaude({
      system: SYSTEM_EXTRATOR,
      user: `Herik: ${mensagemHerik}\nZAY: ${respostaZay}\n\nExtraia os fatos duráveis (array JSON).`,
      maxTokens: 400,
    });
  } catch { return 0; }

  let n = 0;
  for (const it of extrairArray(txt)) {
    const assunto = typeof it.assunto === 'string' ? it.assunto : '';
    const conteudo = typeof it.conteudo === 'string' ? it.conteudo : '';
    if (!assunto || !conteudo) continue;
    const tipo: TipoMemoria = (typeof it.tipo === 'string' && TIPOS.includes(it.tipo)) ? (it.tipo as TipoMemoria) : 'contextual';
    try { await lembrar({ tipo, assunto, conteudo, fonte: 'whatsapp', confianca: 'confirmado' }); n++; }
    catch { /* ignora item ruim, segue nos outros */ }
  }
  return n;
}

/** Memoriza um pedido EXPLÍCITO do Herik. Estrutura com IA (barato) e cai pra um registro
 *  cru se a IA falhar. Devolve o 'assunto' guardado (ou '' se não deu). */
export async function memorizarExplicito(frase: string): Promise<string> {
  const limpa = (frase || '').trim();
  if (!limpa) return '';
  let assunto = limpa.split(/\s+/).slice(0, 6).join(' ');
  let conteudo = limpa;
  let tipo: TipoMemoria = 'permanente';

  if (claudeConfigured()) {
    try {
      const txt = await chamarClaude({
        system: `Transforme o pedido do Herik em UM item de memória de longo prazo da ZAY. Responda só JSON {"tipo","assunto","conteudo"}. tipo: permanente|estrategica|operacional|contextual. assunto: chave curta (2 a 5 palavras). conteudo: o fato em 1 frase objetiva.`,
        user: limpa,
        maxTokens: 200,
      });
      const i = txt.indexOf('{'); const j = txt.lastIndexOf('}');
      if (i >= 0 && j > i) {
        const o = JSON.parse(txt.slice(i, j + 1)) as { tipo?: unknown; assunto?: unknown; conteudo?: unknown };
        if (typeof o.assunto === 'string' && o.assunto.trim()) assunto = o.assunto.trim();
        if (typeof o.conteudo === 'string' && o.conteudo.trim()) conteudo = o.conteudo.trim();
        if (typeof o.tipo === 'string' && TIPOS.includes(o.tipo)) tipo = o.tipo as TipoMemoria;
      }
    } catch { /* usa o fallback cru */ }
  }

  await lembrar({ tipo, assunto, conteudo, fonte: 'whatsapp', confianca: 'confirmado' });
  return assunto;
}
