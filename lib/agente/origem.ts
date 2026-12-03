// Identificação da ORIGEM do lead pelos códigos da campanha de compra de baús,
// definidos pelo Agency Machine (tarefa am-20261203-0004):
//   E1 = imagem oferta direta · E2 = imagem mesmo precisando de reforma
//   V1 = vídeo venda em 3 passos · V2 = vídeo baú parado
// Cada anúncio manda uma mensagem pronta com o código entre parênteses, ex.:
//   "Olá! Quero vender meu baú (E1). Tipo: / Medida: / Ano: / Cidade:"
// Reconhecemos o código na PRIMEIRA mensagem, com ou sem parênteses.

export type CodigoOrigem = 'E1' | 'E2' | 'V1' | 'V2';

// \b trata o parêntese como fronteira: "(E1)" casa; "ME1X" e "E12" não casam.
const RX = /\b(E1|E2|V1|V2)\b/;

/** Devolve o código (E1/E2/V1/V2) encontrado na mensagem, ou null. */
export function detectarCodigoOrigem(texto?: string | null): CodigoOrigem | null {
  if (!texto) return null;
  const m = texto.toUpperCase().match(RX);
  return m ? (m[1] as CodigoOrigem) : null;
}

export interface OrigemLead {
  codigo: CodigoOrigem | null;
  origem: string;  // texto gravado em empresas.origem / negocios.origem
}

/**
 * Origem para gravar no CRM a partir da primeira mensagem.
 * Com código → "Meta · Compra de baús · <código>"; sem código → "WhatsApp comercial sem código".
 */
export function origemDoLead(texto?: string | null): OrigemLead {
  const codigo = detectarCodigoOrigem(texto);
  return codigo
    ? { codigo, origem: `Meta · Compra de baús · ${codigo}` }
    : { codigo: null, origem: 'WhatsApp comercial sem código' };
}
