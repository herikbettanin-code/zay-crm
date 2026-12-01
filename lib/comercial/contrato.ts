// Validação dos pacotes do contrato ZAY <-> Agency Machine (v1.0/v1.1).
// Checagem leve e explícita (sem dependências novas): envelope + itens de oportunidade,
// que é o que o recebimento automático processa hoje. Outros tipos passam no envelope
// e ficam registrados, sem cadastro no CRM, até termos o tratamento deles.

export interface PacoteAM {
  versao_contrato?: string;
  id?: string;
  tipo?: string;
  origem?: string;
  criado_em?: string;
  negocio?: string;
  projeto?: string | null;
  responde_a?: string | null;
  itens?: ItemAM[];
  [k: string]: unknown;
}
export interface ItemAM {
  id?: string;
  tipo_item?: string;
  oportunidade?: Oportunidade;
  hipoteses?: string[];
  [k: string]: unknown;
}
export interface Oportunidade {
  equipamento?: { tipo?: string; comprimento_m?: number | null; largura_m?: number | null; altura_m?: number | null; ano?: number | null; eixos?: number | null; piso?: string | null; estado_observado?: string | null; estado_declarado?: string | null };
  anuncio?: { plataforma?: string; id_anuncio?: string | null; url?: string; titulo?: string | null; consultado_em?: string; preco_pedido_brl?: number | null; status?: string };
  vendedor?: { nome_publico?: string | null; tipo?: string };
  localizacao?: { cidade?: string; uf?: string; bairro?: string | null };
  referencia_preco?: unknown;
  estimativa?: unknown;
  prioridade?: number;
  proximo_passo?: string | null;
  responsavel_sugerido?: string | null;
}

const TIPOS = ['oportunidades', 'demanda', 'criativos', 'campanhas', 'resultados', 'recomendacoes', 'tarefa', 'notificacao', 'confirmacao', 'status'];
const EQUIP_TIPOS = ['bau_sider', 'bau_aluminio', 'carreta_sider', 'carreta_bau', 'outro'];
const ANUNCIO_STATUS = ['ativo', 'preco_mudou', 'removido'];

function ehData(v: unknown): boolean {
  return typeof v === 'string' && !Number.isNaN(Date.parse(v));
}

/** Valida o pacote. Retorna lista de erros (vazia = válido). */
export function validarPacote(p: PacoteAM): string[] {
  const e: string[] = [];
  if (p.versao_contrato !== '1.0' && p.versao_contrato !== '1.1') e.push('versao_contrato: deve ser "1.0" ou "1.1"');
  if (!p.id || typeof p.id !== 'string') e.push('id: obrigatório');
  if (!p.tipo || !TIPOS.includes(p.tipo)) e.push(`tipo: inválido (${p.tipo})`);
  if (p.origem !== 'agency-machine' && p.origem !== 'zay') e.push('origem: deve ser "agency-machine" ou "zay"');
  if (!ehData(p.criado_em)) e.push('criado_em: data-hora inválida');
  if (!p.negocio || typeof p.negocio !== 'string') e.push('negocio: obrigatório');
  if (!Array.isArray(p.itens)) { e.push('itens: deve ser uma lista'); return e; }

  p.itens.forEach((it, i) => {
    const pre = `itens[${i}]`;
    if (!it.id) e.push(`${pre}.id: obrigatório`);
    if (!it.tipo_item) e.push(`${pre}.tipo_item: obrigatório`);
    if (p.tipo === 'oportunidades' && it.tipo_item === 'oportunidade') {
      const op = it.oportunidade;
      if (!op) { e.push(`${pre}.oportunidade: obrigatório`); return; }
      if (!op.equipamento?.tipo || !EQUIP_TIPOS.includes(op.equipamento.tipo)) e.push(`${pre}.oportunidade.equipamento.tipo: inválido`);
      const an = op.anuncio;
      if (!an) e.push(`${pre}.oportunidade.anuncio: obrigatório`);
      else {
        if (!an.plataforma) e.push(`${pre}.anuncio.plataforma: obrigatório`);
        if (!an.url) e.push(`${pre}.anuncio.url: obrigatório`);
        if (!ehData(an.consultado_em)) e.push(`${pre}.anuncio.consultado_em: data-hora inválida`);
        if (!('preco_pedido_brl' in an)) e.push(`${pre}.anuncio.preco_pedido_brl: obrigatório (pode ser null)`);
        if (!an.status || !ANUNCIO_STATUS.includes(an.status)) e.push(`${pre}.anuncio.status: inválido`);
      }
      if (!op.localizacao) e.push(`${pre}.oportunidade.localizacao: obrigatório`);
      if (op.prioridade != null && (op.prioridade < 1 || op.prioridade > 5)) e.push(`${pre}.oportunidade.prioridade: fora de 1..5`);
    }
    if (it.tipo_item === 'notificacao') {
      const n = (it as { notificacao?: { titulo?: string; mensagem?: string } }).notificacao;
      if (!n?.titulo) e.push(`${pre}.notificacao.titulo: obrigatório`);
      if (!n?.mensagem) e.push(`${pre}.notificacao.mensagem: obrigatório`);
    }
    if (it.tipo_item === 'campanha') {
      const c = (it as { campanha?: { nome?: string } }).campanha;
      if (!c?.nome) e.push(`${pre}.campanha.nome: obrigatório`);
    }
  });
  return e;
}

/** Só as oportunidades de um pacote (os itens que viram registro no CRM). */
export function oportunidadesDo(p: PacoteAM): ItemAM[] {
  if (p.tipo !== 'oportunidades' || !Array.isArray(p.itens)) return [];
  return p.itens.filter((it) => it.tipo_item === 'oportunidade' && it.oportunidade);
}
