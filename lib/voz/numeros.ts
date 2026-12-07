// Normalização de números por extenso em pt-BR — SÓ para preparar o texto do ÁUDIO.
// Determinístico, local, rápido, sem IA. O texto ESCRITO mantém os dígitos; códigos/senhas
// não passam por aqui (o Pix é entregue por texto, nunca por voz). Cobre moeda, %, medidas,
// horas e inteiros. Não altera o valor da informação — só a forma de falar.

const UNID = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const DEZ10 = ['dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const DEZ = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const CEM = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

/** 0..999 por extenso. */
function ate999(n: number): string {
  if (n === 0) return '';
  if (n === 100) return 'cem';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes: string[] = [];
  if (c > 0) partes.push(CEM[c]);
  if (resto > 0) {
    if (resto < 10) partes.push(UNID[resto]);
    else if (resto < 20) partes.push(DEZ10[resto - 10]);
    else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      partes.push(u > 0 ? `${DEZ[d]} e ${UNID[u]}` : DEZ[d]);
    }
  }
  return partes.join(' e ');
}

/** Inteiro (0 .. ~999 bilhões) por extenso em pt-BR. */
export function extenso(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  n = Math.trunc(Math.abs(n));
  if (n === 0) return 'zero';
  const grupos: { valor: number; sing: string; plur: string }[] = [
    { valor: 1_000_000_000, sing: 'bilhão', plur: 'bilhões' },
    { valor: 1_000_000, sing: 'milhão', plur: 'milhões' },
    { valor: 1_000, sing: 'mil', plur: 'mil' },
  ];
  const partes: string[] = [];
  let resto = n;
  for (const g of grupos) {
    const q = Math.floor(resto / g.valor);
    resto = resto % g.valor;
    if (q > 0) {
      if (g.valor === 1000) partes.push(q === 1 ? 'mil' : `${ate999(q)} mil`);
      else partes.push(`${ate999(q)} ${q === 1 ? g.sing : g.plur}`);
    }
  }
  if (resto > 0) partes.push(ate999(resto));
  // junta com " e " só antes do último grupo quando ele é < 100 ou múltiplo de 100 (regra usual pt-BR)
  if (partes.length === 1) return partes[0];
  const ultimo = partes.pop()!;
  const ultValor = n % 1000;
  const liga = (ultValor > 0 && (ultValor < 100 || ultValor % 100 === 0)) ? ' e ' : ' ';
  return partes.join(', ') + liga + ultimo;
}

/** Centavos / parte decimal de 2 casas por extenso (00..99). */
function centavos(cc: number): string {
  return extenso(cc);
}

const temCentavos = (cents: number) => (cents === 1 ? 'centavo' : 'centavos');
const umReal = (reais: number) => (reais === 1 ? 'real' : 'reais');
// pt-BR: "um milhão DE reais", "dois bilhões DE dólares" — só quando termina em milhão/bilhão.
const ligaDe = (ext: string) => (/(milh|bilh|trilh)(ão|ões)$/.test(ext) ? ' de ' : ' ');

/** "1.234,56" -> {reais:1234, cents:56} */
function parseValorBR(s: string): { inteiro: number; dec: number; decDigitos: number } {
  const limpo = s.replace(/\./g, '').replace(',', '.');
  const [intP, decP = ''] = limpo.split('.');
  return { inteiro: parseInt(intP || '0', 10), dec: decP ? parseInt(decP, 10) : 0, decDigitos: decP.length };
}

/** Converte um número decimal "X,Y" em "X vírgula Y" (Y lido como número até 2 dígitos). */
function decimalFalado(s: string): string {
  const { inteiro, dec, decDigitos } = parseValorBR(s);
  if (decDigitos === 0 || dec === 0) return extenso(inteiro);
  return `${extenso(inteiro)} vírgula ${extenso(dec)}`;
}

/**
 * Normaliza um texto para fala (pt-BR). Aplica, em ordem, moeda, porcentagem, medidas,
 * horas e, por fim, inteiros soltos. Sequências muito longas de dígitos (códigos/telefones)
 * são preservadas para não "inventar" leitura.
 */
export function normalizarFala(texto: string): string {
  let t = texto;

  // Real (R$) com centavos: R$ 1.234,56
  t = t.replace(/R\$\s?(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})\b/g, (_m, intPart, dec) => {
    const inteiro = parseInt(String(intPart).replace(/\./g, ''), 10);
    const cc = parseInt(dec, 10);
    const base = `${extenso(inteiro)} ${umReal(inteiro)}`;
    return cc > 0 ? `${base} e ${centavos(cc)} ${temCentavos(cc)}` : base;
  });
  // Real sem centavos: R$ 1.000.000  /  R$ 300
  t = t.replace(/R\$\s?(\d{1,3}(?:\.\d{3})*|\d+)\b/g, (_m, intPart) => {
    const inteiro = parseInt(String(intPart).replace(/\./g, ''), 10);
    const ext = extenso(inteiro);
    return `${ext}${ligaDe(ext)}${umReal(inteiro)}`;
  });
  // Dólar: US$ 500 / U$ 500
  t = t.replace(/US?\$\s?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{2}))?\b/g, (_m, intPart, dec) => {
    const inteiro = parseInt(String(intPart).replace(/\./g, ''), 10);
    const ext = extenso(inteiro);
    const moeda = inteiro === 1 ? 'dólar' : 'dólares';
    if (dec && parseInt(dec, 10) > 0) return `${ext} ${moeda} e ${centavos(parseInt(dec, 10))} centavos`;
    return `${ext}${ligaDe(ext)}${moeda}`;
  });

  // Porcentagem: 2,5% / 10%
  t = t.replace(/(\d{1,3}(?:\.\d{3})*|\d+)(,\d+)?\s?%/g, (_m, intPart, dec) => {
    const s = String(intPart).replace(/\./g, '') + (dec || '');
    return `${decimalFalado(s)} por cento`;
  });

  // Horas: 08h30 / 8h30 / 8h
  t = t.replace(/\b(\d{1,2})h(\d{2})\b/g, (_m, h, min) => {
    const hh = parseInt(h, 10); const mm = parseInt(min, 10);
    const hpart = `${extenso(hh)} ${hh === 1 ? 'hora' : 'horas'}`;
    return mm > 0 ? `${hpart} e ${extenso(mm)} ${mm === 1 ? 'minuto' : 'minutos'}` : hpart;
  });
  t = t.replace(/\b(\d{1,2})h\b/g, (_m, h) => { const hh = parseInt(h, 10); return `${extenso(hh)} ${hh === 1 ? 'hora' : 'horas'}`; });

  // Medida em metros: 1,90 m / 2 m
  t = t.replace(/\b(\d+),(\d{2})\s?m\b/g, (_m, mt, cm) => {
    const metros = parseInt(mt, 10); const cent = parseInt(cm, 10);
    const base = `${extenso(metros)} ${metros === 1 ? 'metro' : 'metros'}`;
    return cent > 0 ? `${base} e ${extenso(cent)} ${cent === 1 ? 'centímetro' : 'centímetros'}` : base;
  });
  t = t.replace(/\b(\d+)\s?m\b/g, (_m, mt) => { const metros = parseInt(mt, 10); return `${extenso(metros)} ${metros === 1 ? 'metro' : 'metros'}`; });

  // Decimais soltos restantes: 2,5 -> dois vírgula cinco
  t = t.replace(/\b(\d{1,3}(?:\.\d{3})*|\d+),(\d+)\b/g, (_m, intPart, dec) => decimalFalado(`${String(intPart).replace(/\./g, '')},${dec}`));

  // Inteiros soltos (com separador de milhar opcional), até 12 dígitos. Preserva sequências maiores (códigos).
  t = t.replace(/\b(\d{1,3}(?:\.\d{3})+|\d{1,12})\b/g, (_m, num) => {
    const limpo = String(num).replace(/\./g, '');
    if (limpo.length > 12) return num; // código/telefone longo: não mexe
    return extenso(parseInt(limpo, 10));
  });

  return t;
}
