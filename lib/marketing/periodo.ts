// Períodos do painel de anúncios: hoje, ontem, 7 dias, 30 dias e personalizado (de/até).
// Converte o que vem da URL num parâmetro aceito pela API da Meta (date_preset ou time_range).

export type CodigoPeriodo = 'hoje' | 'ontem' | '7' | '30' | 'custom';

export interface Periodo {
  codigo: CodigoPeriodo;
  rotulo: string;
  /** chave estável para cache (inclui as datas no personalizado) */
  chave: string;
  /** parâmetros para /insights da Meta */
  params: Record<string, string>;
  /** true quando o período já terminou (ontem, ou personalizado que acaba antes de hoje): números não mudam mais */
  fechado: boolean;
}

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DIAS = 400; // a Meta guarda ~37 meses; limitamos o intervalo para não pesar a consulta

function dataValida(s: string): boolean {
  if (!DATA.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Data de hoje no fuso do Brasil (a conta de anúncios usa America/Sao_Paulo). */
export function hojeSP(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
}

/**
 * Lê ?periodo=hoje|ontem|7|30|custom (&de=AAAA-MM-DD&ate=AAAA-MM-DD).
 * Qualquer coisa inválida cai em 7 dias (o padrão de antes), nunca quebra.
 * Devolve também `erro` quando o personalizado veio errado, para o painel avisar.
 */
export function lerPeriodo(periodo: string | null, de?: string | null, ate?: string | null, agora: Date = new Date()): Periodo & { erro?: string } {
  switch (periodo) {
    case 'hoje':
      return { codigo: 'hoje', rotulo: 'hoje', chave: 'hoje', params: { date_preset: 'today' }, fechado: false };
    case 'ontem':
      return { codigo: 'ontem', rotulo: 'ontem', chave: 'ontem', params: { date_preset: 'yesterday' }, fechado: true };
    case '30':
      return { codigo: '30', rotulo: '30 dias', chave: '30', params: { date_preset: 'last_30d' }, fechado: false };
    case 'custom': {
      const hoje = hojeSP(agora);
      const ini = (de ?? '').trim();
      const fim = (ate ?? '').trim();
      let erro: string | undefined;
      if (!dataValida(ini) || !dataValida(fim)) erro = 'datas inválidas (use AAAA-MM-DD)';
      else if (fim < ini) erro = 'a data final é antes da inicial';
      else if (ini > hoje) erro = 'a data inicial está no futuro';
      else {
        const dias = (Date.parse(fim) - Date.parse(ini)) / 86_400_000 + 1;
        if (dias > MAX_DIAS) erro = `intervalo maior que ${MAX_DIAS} dias`;
      }
      if (erro) return { ...lerPeriodo('7'), erro };
      const fimReal = fim > hoje ? hoje : fim;
      return {
        codigo: 'custom',
        rotulo: `${ini.split('-').reverse().join('/')} a ${fimReal.split('-').reverse().join('/')}`,
        chave: `custom:${ini}:${fimReal}`,
        params: { time_range: JSON.stringify({ since: ini, until: fimReal }) },
        fechado: fimReal < hoje,
      };
    }
    default:
      // '7' e qualquer valor desconhecido: mantém o padrão antigo do painel
      return { codigo: '7', rotulo: '7 dias', chave: '7', params: { date_preset: 'last_7d' }, fechado: false };
  }
}
