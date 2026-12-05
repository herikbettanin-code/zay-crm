// Validador do código Pix "Copia e Cola" (BR Code / EMV MPM).
// Uso: conferir o código que a Meta gera na tela de "Adicionar fundos".
// NÃO gera, NÃO paga, NÃO consulta nada externo. É só leitura/validação do texto.
//
// Objetivo de segurança: a ZAY só entrega um código ao Herik depois de provar que
//  - é um BR Code bem-formado (CRC16 confere → não houve corte/alteração),
//  - está em BRL (moeda 986),
//  - o valor bate com o que foi pedido (quando o código traz valor),
//  - e expõe quem é o beneficiário, para ele conferir que é a Meta.
// Nunca "conserta" um código inválido nem inventa valor/beneficiário.

export interface PixCampo { id: string; valor: string }

export interface PixValidado {
  valido: boolean;                 // true só se CRC confere E é um Pix em BRL coerente
  crcConfere: boolean;             // o CRC16 recalculado bate com o do código
  moedaBRL: boolean;               // tag 53 == '986'
  valor: number | null;           // tag 54 em reais (null = código sem valor fixo)
  valorNoCodigo: boolean;         // o código traz valor fixo (54)? Pix dinâmico da Meta = false
  valorConfereCom: number | null; // valor esperado conferido (se informado)
  valorConfere: boolean | null;   // null quando não há valor esperado ou o código é dinâmico
  beneficiario: string | null;    // tag 59 (nome do recebedor)
  cidade: string | null;          // tag 60
  txid: string | null;            // tag 62 subcampo 05
  dinamico: boolean | null;       // tag 01: '12' = uso único (dinâmico) · '11' = reutilizável
  urlDinamico: string | null;     // tag 26 subcampo 25 (URL do payload dinâmico), se houver
  avisos: string[];               // observações que NÃO invalidam (ex.: valor confere na tela)
  problemas: string[];            // motivos pelos quais não está válido/coerente
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, sem reflexão) — o CRC do BR Code Pix. */
export function crc16ccitt(input: string): number {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1);
      crc &= 0xffff;
    }
  }
  return crc;
}

/** Quebra uma string EMV (TLV: 2 dígitos id + 2 dígitos tamanho + valor) em campos. */
export function parseEmv(s: string): PixCampo[] {
  const campos: PixCampo[] = [];
  let i = 0;
  while (i + 4 <= s.length) {
    const id = s.slice(i, i + 2);
    const tam = parseInt(s.slice(i + 2, i + 4), 10);
    if (!/^\d{2}$/.test(id) || Number.isNaN(tam)) break;
    const ini = i + 4;
    const fim = ini + tam;
    if (fim > s.length) break;
    campos.push({ id, valor: s.slice(ini, fim) });
    i = fim;
  }
  return campos;
}

function acha(campos: PixCampo[], id: string): string | null {
  const c = campos.find((x) => x.id === id);
  return c ? c.valor : null;
}

/**
 * Valida um código Pix Copia e Cola.
 * @param codigo  texto bruto, exatamente como copiado da tela da Meta
 * @param valorEsperado  valor em reais que o Herik pediu (ex.: 300). Opcional.
 */
export function validarPix(codigo: string, valorEsperado?: number): PixValidado {
  const problemas: string[] = [];
  const avisos: string[] = [];
  // Remove só quebras de linha/tabs do copiar-e-colar; preserva espaços internos
  // (o nome do beneficiário, ex.: "Fulano de Tal", faz parte do CRC).
  const bruto = (codigo ?? '').replace(/[\r\n\t]+/g, '').trim();

  // 1) CRC: o código deve terminar em '6304' + 4 hex. Recalcula sobre tudo até '6304'.
  let crcConfere = false;
  const m = bruto.match(/6304([0-9A-Fa-f]{4})$/);
  if (!m) {
    problemas.push('Não termina com o campo CRC (6304XXXX) — código incompleto ou cortado.');
  } else {
    const base = bruto.slice(0, bruto.length - 4);         // inclui os '6304'
    const calc = crc16ccitt(base).toString(16).toUpperCase().padStart(4, '0');
    crcConfere = calc === m[1].toUpperCase();
    if (!crcConfere) problemas.push(`CRC não confere (código ${m[1].toUpperCase()} ≠ calculado ${calc}) — não copie.`);
  }

  const campos = parseEmv(bruto);

  // 2) Formato
  const pfi = acha(campos, '00');
  if (pfi !== '01') problemas.push('Indicador de formato (00) ausente ou diferente de 01.');

  // 3) Moeda BRL
  const moeda = acha(campos, '53');
  const moedaBRL = moeda === '986';
  if (!moedaBRL) problemas.push(`Moeda não é BRL (53=${moeda ?? 'ausente'}, esperado 986).`);

  // 4) Tipo e URL dinâmica (vem antes do valor: Pix dinâmico não traz valor no código)
  const beneficiario = acha(campos, '59');
  const cidade = acha(campos, '60');
  const pim = acha(campos, '01');
  const dinamico = pim == null ? null : pim === '12';
  const mai = acha(campos, '26');
  const urlDinamico = mai ? acha(parseEmv(mai), '25') : null;
  const add = acha(campos, '62');
  const txid = add ? acha(parseEmv(add), '05') : null;

  // 5) Valor
  const valorStr = acha(campos, '54');
  const valorNoCodigo = valorStr != null;
  let valor: number | null = null;
  if (valorStr != null) {
    const v = Number(valorStr);
    valor = Number.isFinite(v) ? v : null;
    if (valor == null) problemas.push(`Valor (54) ilegível: "${valorStr}".`);
  }

  // 6) Confronto com o valor pedido (tolerância de centavo)
  let valorConfere: boolean | null = null;
  const valorConfereCom = (typeof valorEsperado === 'number' && Number.isFinite(valorEsperado)) ? valorEsperado : null;
  if (valorConfereCom != null) {
    if (valor != null) {
      valorConfere = Math.abs(valor - valorConfereCom) < 0.005;
      if (!valorConfere) problemas.push(`Valor do código (R$ ${valor.toFixed(2)}) ≠ pedido (R$ ${valorConfereCom.toFixed(2)}).`);
    } else if (urlDinamico) {
      // Pix dinâmico (o da Meta): o valor não vem no código, fica na URL/tela do pagamento.
      valorConfere = null;
      avisos.push(`Pix dinâmico: o valor não vem no código — confirme na tela da Meta que é R$ ${valorConfereCom.toFixed(2)}.`);
    } else {
      valorConfere = false;
      problemas.push('Valor esperado informado, mas o código não traz valor fixo (54) nem é dinâmico.');
    }
  }

  const valido = crcConfere && moedaBRL && (pfi === '01') && (valorConfere !== false);

  return {
    valido, crcConfere, moedaBRL, valor, valorNoCodigo, valorConfereCom, valorConfere,
    beneficiario, cidade, txid, dinamico, urlDinamico, avisos, problemas,
  };
}
