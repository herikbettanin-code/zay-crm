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
export interface FichaItem { papel: string; categoria: string; comprimento_m: string | null; preco_min: number | null; preco_max: number | null; preco_pedido: number | null; regiao_uf: string | null; status: string }
export interface FichaCliente {
  id: number; nome: string | null; cargo: string | null; whatsapp: string | null; telefone: string | null; email: string | null; nao_contatar: boolean;
  empresa_id: number | null; empresa: string | null; cidade: string | null; estado: string | null; segmento: string | null; empresa_origem: string | null;
  criado_em: string; ultimo_contato: string | null;
  negocios: FichaNegocio[]; interacoes: FichaInteracao[]; itens: FichaItem[];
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
    `SELECT papel, categoria, specs->>'comprimento_m' AS comprimento_m, preco_min, preco_max, preco_pedido, regiao_uf, status
     FROM equip_itens WHERE contato_id = $1 ORDER BY criado_em DESC`, [id]);

  return { ...c, negocios, interacoes, itens };
}
