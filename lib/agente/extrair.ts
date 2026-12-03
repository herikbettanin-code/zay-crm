// Extração estruturada da demanda a partir da conversa (Etapa 2c).
// Lê o histórico + a nova mensagem e devolve os campos que alimentam o motor de
// cruzamento (equip_itens → equip_matches). Usa o Claude Haiku, UMA chamada curta
// por mensagem recebida. NUNCA inventa: o que não estiver claro volta null.
// A parte de parse/normalização é pura (normalizarDemanda) e testável sem IA.

import { chamarClaude } from './claude';
import type { HistItem } from './cerebro';

export interface DemandaExtraida {
  papel: 'comprador' | 'vendedor' | null;        // quer COMPRAR ou tem para VENDER
  categoria: string | null;                       // bau_sider | bau_aluminio | carreta | peca | lona | reforma | equip_novo
  comprimento_m: number | null;
  preco_min: number | null;                       // comprador: piso que aceita pagar
  preco_max: number | null;                       // comprador: teto
  preco_pedido: number | null;                    // vendedor: quanto pede
  regiao_uf: string | null;                       // UF (2 letras)
  regiao_cidade: string | null;
  urgencia: 'baixa' | 'media' | 'alta' | null;
  quantidade: number | null;
  condicoes: string[];                            // a_vista | consignacao | troca | financiamento
  modelo: string | null;
  ano: number | null;
  estado: string | null;                          // novo | seminovo | usado
}

const CATEGORIAS = ['bau_sider', 'bau_aluminio', 'carreta', 'peca', 'lona', 'reforma', 'equip_novo'];
const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const URGENCIAS = ['baixa', 'media', 'alta'] as const;
const CONDICOES = ['a_vista', 'consignacao', 'troca', 'financiamento'];
const ESTADOS = ['novo', 'seminovo', 'usado'];

export const PROMPT_EXTRATOR = `Você extrai, de uma conversa de WhatsApp de uma revenda de implementos rodoviários (Truckfort), o que o cliente quer. Responda APENAS com um objeto JSON válido, sem texto antes ou depois, sem markdown.

Campos (use null quando a conversa não deixar claro — NUNCA invente ou deduza o que não foi dito):
- papel: "comprador" se o cliente quer COMPRAR, "vendedor" se ele tem algo para VENDER, null se não der para saber.
- categoria: uma de ["bau_sider","bau_aluminio","carreta","peca","lona","reforma","equip_novo"] ou null.
- comprimento_m: número em metros (ex.: 8.5), com ponto decimal; null se não dito.
- preco_min, preco_max: faixa de preço do COMPRADOR, em reais, só números inteiros (ex.: 60000); null se não dito.
- preco_pedido: preço que o VENDEDOR pede, em reais, número inteiro; null se não dito.
- regiao_uf: sigla do estado em 2 letras (ex.: "SP"); null se não dito.
- regiao_cidade: nome da cidade; null se não dito.
- urgencia: "baixa" | "media" | "alta" | null.
- quantidade: número inteiro; null se não dito.
- condicoes: lista com zero ou mais de ["a_vista","consignacao","troca","financiamento"].
- modelo, estado ("novo"|"seminovo"|"usado"), ano (inteiro): null se não ditos.

Exemplo de saída: {"papel":"comprador","categoria":"bau_sider","comprimento_m":8.5,"preco_min":null,"preco_max":null,"preco_pedido":null,"regiao_uf":"SP","regiao_cidade":"Guarulhos","urgencia":"alta","quantidade":1,"condicoes":[],"modelo":null,"ano":null,"estado":"usado"}`;

// --------- normalização pura (testável sem IA) ---------
function num(v: unknown): number | null {
  if (typeof v === 'number' && isFinite(v)) return v;
  if (typeof v === 'string') {
    const s = v.replace(/[R$\s]/gi, '');
    if (!s) return null;
    let limpo: string;
    if (s.includes(',')) {
      // pt-BR: vírgula é o decimal, ponto é milhar. Ex.: "60.000,50" -> 60000.50
      limpo = s.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
      // só pontos agrupando milhar (ex.: "60.000", "1.234.567") -> tira os pontos
      limpo = s.replace(/\./g, '');
    } else {
      // número simples, com ou sem decimal (ex.: "8.5", "60000", "8")
      limpo = s;
    }
    const n = Number(limpo);
    return isFinite(n) ? n : null;
  }
  return null;
}
function inteiro(v: unknown): number | null {
  const n = num(v);
  return n === null ? null : Math.round(n);
}
function umDe<T extends string>(v: unknown, lista: readonly T[]): T | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  return (lista as readonly string[]).includes(s) ? (s as T) : null;
}

/** Converte a resposta crua do modelo num objeto validado. Descarta qualquer coisa fora do esperado. */
export function normalizarDemanda(raw: unknown): DemandaExtraida {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ufRaw = typeof o.regiao_uf === 'string' ? o.regiao_uf.trim().toUpperCase() : '';
  const condRaw = Array.isArray(o.condicoes) ? o.condicoes : [];
  const condicoes = condRaw
    .map((c) => umDe(c, CONDICOES))
    .filter((c): c is string => !!c);
  return {
    papel: umDe(o.papel, ['comprador', 'vendedor'] as const),
    categoria: umDe(o.categoria, CATEGORIAS),
    comprimento_m: num(o.comprimento_m),
    preco_min: inteiro(o.preco_min),
    preco_max: inteiro(o.preco_max),
    preco_pedido: inteiro(o.preco_pedido),
    regiao_uf: UFS.includes(ufRaw) ? ufRaw : null,
    regiao_cidade: typeof o.regiao_cidade === 'string' && o.regiao_cidade.trim() ? o.regiao_cidade.trim() : null,
    urgencia: umDe(o.urgencia, URGENCIAS),
    quantidade: inteiro(o.quantidade),
    condicoes: Array.from(new Set(condicoes)),
    modelo: typeof o.modelo === 'string' && o.modelo.trim() ? o.modelo.trim() : null,
    ano: inteiro(o.ano),
    estado: umDe(o.estado, ESTADOS),
  };
}

/** Extrai um objeto JSON de um texto que pode vir com cercas de código ou ruído em volta. */
export function parseJsonFrouxo(texto: string): unknown {
  if (!texto) return {};
  let t = texto.trim();
  // remove cercas ```json ... ```
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const ini = t.indexOf('{');
  const fim = t.lastIndexOf('}');
  if (ini === -1 || fim === -1 || fim < ini) return {};
  try {
    return JSON.parse(t.slice(ini, fim + 1));
  } catch {
    return {};
  }
}

/** True quando a demanda já tem o essencial para entrar no cruzamento (papel + categoria). */
export function demandaUtil(d: DemandaExtraida): boolean {
  return !!(d.papel && d.categoria);
}

// Controle de custo: só chama o modelo de extração quando a mensagem pode trazer
// informação comercial nova. Saudações/agradecimentos/respostas curtas são puladas.
const SAUDACOES = ['oi','ola','olá','opa','eai','e aí','bom dia','boa tarde','boa noite','tudo bem','td bem','blz','beleza','ok','okay','valeu','vlw','obrigado','obrigada','brigado','tchau','até','ate','sim','nao','não','isso','certo','entendi','👍','🙏','😀','😁'];
const PALAVRAS_COMERCIAIS = ['bau','baú','sider','carreta','aluminio','alumínio','lona','reforma','metro','pé','pe ','pallet','palet','eixo','comprar','compro','vender','vendo','venda','preç','prec','valor','orca','orça','medida','modelo','ano ','km','reais','mil','r$','financ','consig','troca','novo','usado','seminovo','implemento','cavalo','truck','3/4','toco'];

/** Vale a pena gastar uma chamada de IA para extrair desta mensagem? (heurística barata, pura) */
export function valePenaExtrair(mensagem: string): boolean {
  const s = (mensagem ?? '').trim().toLowerCase();
  if (!s) return false;
  if (/\d/.test(s)) return true;                                   // tem número (medida, preço, qtd, ano)
  if (PALAVRAS_COMERCIAIS.some((p) => s.includes(p))) return true; // fala de produto/negócio
  if (s.length >= 40) return true;                                 // mensagem longa provavelmente traz contexto
  if (SAUDACOES.some((g) => s === g || s.startsWith(g + ' ') || s.endsWith(' ' + g))) return false;
  return s.length >= 25;                                           // curta e sem sinal → pula
}

/** Chama o modelo e devolve a demanda estruturada. Em erro, devolve tudo null (não quebra o atendimento). */
export async function extrairDemanda(ctx: { mensagem: string; historico?: HistItem[] }): Promise<DemandaExtraida> {
  const transcript = (ctx.historico ?? [])
    .map((h) => `${h.direcao === 'enviada' ? 'ZAY' : 'Cliente'}: ${h.resumo ?? ''}`)
    .join('\n');
  const user =
    `Conversa até agora:\n${transcript || '(primeira mensagem)'}\n\n` +
    `Nova mensagem do cliente:\n${ctx.mensagem}\n\n` +
    `Extraia o JSON conforme as regras.`;
  const txt = await chamarClaude({ system: PROMPT_EXTRATOR, user, maxTokens: 300 });
  return normalizarDemanda(parseJsonFrouxo(txt));
}
