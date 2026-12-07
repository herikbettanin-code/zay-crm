import { query, one } from '@/lib/db';

// Central de Clientes e leads (CRM 2.0, Fase 1). SÓ LEITURA do que já existe
// (contatos, empresas, negocios, interacoes, equip_itens). Telefone vem de
// contatos.whatsapp/telefone — já gravado pelo agente a cada lead do WhatsApp.
// Não inventa telefone: mostra só o que está no banco.

export interface ClienteLista {
  id: number; nome: string | null; whatsapp: string | null; telefone: string | null;
  cargo: string | null; empresa_id: number | null; empresa: string | null;
  cidade: string | null; estado: string | null; origem: string | null;
  negocios_abertos: number; ultimo_contato: string | null; nao_contatar: boolean;
}

/** Lista de clientes/leads com telefone e último contato. Busca por nome, telefone, empresa, cidade. */
export async function listarClientes(busca = ''): Promise<ClienteLista[]> {
  const q = busca.trim();
  return await query<ClienteLista>(
    `SELECT c.id, c.nome, c.whatsapp, c.telefone, c.cargo, c.nao_contatar,
            e.id AS empresa_id, e.nome_fantasia AS empresa, e.cidade, e.estado,
            (SELECT count(*) FROM negocios n WHERE n.contato_id=c.id AND n.status='aberto')::int AS negocios_abertos,
            (SELECT origem FROM negocios n WHERE n.contato_id=c.id AND n.origem IS NOT NULL ORDER BY n.criado_em LIMIT 1) AS origem,
            to_char((SELECT max(i.criado_em) FROM interacoes i WHERE i.contato_id=c.id) AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS ultimo_contato
     FROM contatos c
     LEFT JOIN empresas e ON e.id = c.empresa_id
     WHERE ($1 = '' OR c.nome ILIKE '%'||$1||'%' OR c.whatsapp ILIKE '%'||$1||'%'
            OR c.telefone ILIKE '%'||$1||'%' OR e.nome_fantasia ILIKE '%'||$1||'%'
            OR e.cidade ILIKE '%'||$1||'%')
     ORDER BY (SELECT max(i.criado_em) FROM interacoes i WHERE i.contato_id=c.id) DESC NULLS LAST, c.criado_em DESC
     LIMIT 200`, [q]);
}

export interface FichaNegocio { id: number; titulo: string; etapa: string | null; status: string; valor_estimado: number | null; proxima_acao: string | null; proxima_acao_em: string | null; produto_interesse: string | null }
export interface FichaInteracao { canal: string | null; direcao: string | null; por: string; resumo: string | null; tem_anexo: boolean; criado_em: string }
export interface FichaItem { papel: string; categoria: string; comprimento_m: string | null; preco_min: number | null; preco_max: number | null; preco_pedido: number | null; regiao_uf: string | null; urgencia: string | null; status: string }
export interface FichaMidia { objeto: string; tipo: string | null; mime: string | null; criado_em: string }
export interface FichaCliente {
  id: number; nome: string | null; cargo: string | null; whatsapp: string | null; telefone: string | null; email: string | null; nao_contatar: boolean;
  empresa_id: number | null; empresa: string | null; cidade: string | null; estado: string | null; segmento: string | null; empresa_origem: string | null;
  criado_em: string; ultimo_contato: string | null;
  negocios: FichaNegocio[]; interacoes: FichaInteracao[]; itens: FichaItem[]; midias: FichaMidia[];
}

/** Ficha completa de um cliente/lead: dados, negociações, histórico e interesses. */
export async function fichaCliente(id: number): Promise<FichaCliente | null> {
  const c = await one<Omit<FichaCliente, 'negocios' | 'interacoes' | 'itens'>>(
    `SELECT c.id, c.nome, c.cargo, c.whatsapp, c.telefone, c.email, c.nao_contatar,
            e.id AS empresa_id, e.nome_fantasia AS empresa, e.cidade, e.estado, e.segmento, e.origem AS empresa_origem,
            to_char(c.criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY') AS criado_em,
            to_char((SELECT max(i.criado_em) FROM interacoes i WHERE i.contato_id=c.id) AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS ultimo_contato
     FROM contatos c LEFT JOIN empresas e ON e.id = c.empresa_id WHERE c.id = $1`, [id]);
  if (!c) return null;

  const negocios = await query<FichaNegocio>(
    `SELECT n.id, n.titulo, fe.nome AS etapa, n.status, n.valor_estimado, n.proxima_acao, n.produto_interesse,
            to_char(n.proxima_acao_em, 'DD/MM/YYYY') AS proxima_acao_em
     FROM negocios n LEFT JOIN funil_etapas fe ON fe.id = n.etapa_id
     WHERE n.contato_id = $1 ORDER BY (n.status='aberto') DESC, n.criado_em DESC`, [id]);

  const interacoes = await query<FichaInteracao>(
    `SELECT canal, direcao, por, resumo, (anexo IS NOT NULL) AS tem_anexo,
            to_char(criado_em AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') AS criado_em
     FROM interacoes WHERE contato_id = $1 ORDER BY criado_em DESC LIMIT 60`, [id]);

  const itens = await query<FichaItem>(
    `SELECT papel, categoria, specs->>'comprimento_m' AS comprimento_m, preco_min, preco_max, preco_pedido, regiao_uf, urgencia, status
     FROM equip_itens WHERE contato_id = $1 ORDER BY criado_em DESC`, [id]);

  const midias = await query<FichaMidia>(
    `SELECT anexo->>'objeto' AS objeto, anexo->>'tipo' AS tipo, anexo->>'mime' AS mime,
            to_char(criado_em AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY HH24:MI') AS criado_em
     FROM interacoes WHERE contato_id = $1 AND anexo IS NOT NULL AND anexo->>'objeto' IS NOT NULL
     ORDER BY criado_em DESC LIMIT 40`, [id]);

  return { ...c, negocios, interacoes, itens, midias };
}

const brl0 = (v: number | string | null) => (v == null || v === '' ? null : (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }));

/** Briefing determinístico (ZERO token): monta resumo, pendências e próxima ação a partir
 *  do que já está estruturado no banco. Atualiza sozinho conforme novos dados chegam. */
export function montarBriefing(f: FichaCliente): { texto: string; pendencias: string[]; proximaAcao: string } {
  const aberto = f.negocios.find((n) => n.status === 'aberto') ?? f.negocios[0];
  const partes: string[] = [];
  partes.push(`${f.nome || 'Lead'}${f.empresa && f.empresa !== f.nome ? ` (${f.empresa})` : ''}${f.cidade ? `, ${f.cidade}${f.estado ? '/' + f.estado : ''}` : ''}.`);
  if (f.empresa_origem) partes.push(`Origem: ${f.empresa_origem}.`);

  const compra = f.itens.filter((i) => i.papel === 'comprador');
  const venda = f.itens.filter((i) => i.papel === 'vendedor');
  for (const i of compra) {
    const faixa = brl0(i.preco_min) || brl0(i.preco_max) ? ` por ${[brl0(i.preco_min), brl0(i.preco_max)].filter(Boolean).join('–')}` : '';
    partes.push(`Procura ${i.categoria}${i.comprimento_m ? ` ${i.comprimento_m} m` : ''}${faixa}${i.regiao_uf ? ` (${i.regiao_uf})` : ''}.`);
  }
  for (const i of venda) {
    partes.push(`Oferece ${i.categoria}${i.comprimento_m ? ` ${i.comprimento_m} m` : ''}${brl0(i.preco_pedido) ? ` por ${brl0(i.preco_pedido)}` : ''}${i.regiao_uf ? ` (${i.regiao_uf})` : ''}.`);
  }
  if (!compra.length && !venda.length && aberto?.produto_interesse) partes.push(`Interesse: ${aberto.produto_interesse}.`);
  if (aberto?.etapa) partes.push(`Etapa atual: ${aberto.etapa}.`);
  if (f.interacoes.length) partes.push(`${f.interacoes.length} interação(ões); último contato em ${f.ultimo_contato || '—'}.`);

  // Pendências = dados que faltam para avançar.
  const pend: string[] = [];
  if (!f.whatsapp && !f.telefone) pend.push('telefone');
  const alvo = compra[0] || venda[0];
  if (alvo) {
    if (!alvo.comprimento_m) pend.push('medida do equipamento');
    if (alvo.papel === 'comprador' && alvo.preco_min == null && alvo.preco_max == null) pend.push('faixa de preço (orçamento)');
    if (alvo.papel === 'vendedor' && alvo.preco_pedido == null) pend.push('preço pedido');
    if (!alvo.regiao_uf) pend.push('localização (UF)');
    if (!alvo.urgencia) pend.push('urgência');
  }
  if (aberto && !aberto.proxima_acao) pend.push('próxima ação definida');

  const proximaAcao = aberto?.proxima_acao
    || (pend.length ? `Confirmar ${pend.filter((p) => p !== 'próxima ação definida').slice(0, 2).join(' e ') || 'os dados pendentes'} com o cliente.`
      : 'Retornar o contato e avançar a negociação.');

  return { texto: partes.join(' '), pendencias: pend, proximaAcao };
}
