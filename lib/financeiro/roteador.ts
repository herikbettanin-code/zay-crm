// Roteador: a ZAY reconhece quando o assunto é da INGRID (financeiro) — seja pelo nome
// "Ingrid" ou pelo tema — sem roubar perguntas de anúncios do Meta (que continuam na ZAY).
// Por isso NÃO usa "saldo"/"meta"/"gasto"/"investimento" soltos (ambíguos com marketing).

const RX_INGRID = /\bingrid\b/i;

const RX_FINANCEIRO = new RegExp(
  [
    'dispon[íi]vel', 'disponibilidade',
    'quanto\\s+(eu\\s+)?tenho', 'quanto\\s+falta', 'quanto\\s+posso\\s+(gastar|investir)',
    '\\bdespesas?\\b', '\\bgast(ei|ar|o)\\b', '\\bpaguei\\b', '\\bcomprei\\b',
    '\\brecebi\\b', '\\bfaturei\\b', '\\bganhei\\b', 'entrou\\s+r\\$', 'caiu\\s+r\\$',
    '\\bd[íi]vidas?\\b', '\\bjuros\\b', '\\bamortiz', '\\bquita[cç]',
    'economi[az]', '\\bpatrim[óo]nio', '\\brenda\\b', 'capital\\s+de\\s+giro', 'reinvest',
    'bater\\s+a\\s+meta', 'minha\\s+meta', 'meta\\s+do\\s+m[êe]s', 'meta\\s+de\\s+renda', 'bater\\s+minha',
    'lucro', 'faturamento', 'fluxo\\s+de\\s+caixa', 'financeir',
  ].join('|'),
  'i',
);

export function ehParaIngrid(texto: string): boolean {
  const t = texto || '';
  return RX_INGRID.test(t) || RX_FINANCEIRO.test(t);
}

/** Pergunta de "quais despesas posso reduzir" / detalhamento de despesas. */
export function pedeDespesas(texto: string): boolean {
  return /\bdespesas?\b/i.test(texto || '') && /\breduz|cortar|economi|quais|detalh|onde/i.test(texto || '');
}

/** Pedido de estorno/correção do último lançamento. */
export function pedeEstorno(texto: string): boolean {
  return /\b(estorn|cancela(r)?\s+(o\s+)?[úu]ltimo|corrig\w*\s+(o\s+)?[úu]ltimo|apaga(r)?\s+(o\s+)?[úu]ltimo)/i.test(texto || '');
}
