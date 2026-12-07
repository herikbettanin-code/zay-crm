import { query, one } from '@/lib/db';
import { criarAtividade } from '@/lib/crm/repo';
import type { DemandaExtraida } from '@/lib/agente/extrair';

// Inteligência comercial — TUDO por SQL (consulta ao banco), sem gastar tokens de IA.
// Lê as views criadas em schema-comercial.sql e entrega listas prontas para o painel do Henrique.

// --------- Compradores procurando / Vendedores oferecendo ---------
export async function compradores() {
  return query(
    `SELECT i.id, i.categoria, i.specs->>'comprimento_m' AS comprimento_m,
            i.preco_min, i.preco_max, i.regiao_uf, i.regiao_cidade, i.urgencia, i.status,
            i.origem, c.id AS contato_id, c.nome AS contato, c.whatsapp, c.telefone, e.nome_fantasia AS empresa
     FROM equip_itens i
     LEFT JOIN contatos c ON c.id = i.contato_id
     LEFT JOIN empresas e ON e.id = i.empresa_id
     WHERE i.papel='comprador' AND i.status NOT IN ('ganho','perdido')
     ORDER BY CASE i.urgencia WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END, i.criado_em DESC`);
}

export async function vendedores() {
  return query(
    `SELECT i.id, i.categoria, i.specs->>'comprimento_m' AS comprimento_m,
            i.preco_pedido, i.regiao_uf, i.regiao_cidade, i.urgencia, i.status,
            i.origem, c.id AS contato_id, c.nome AS contato, c.whatsapp, c.telefone, e.nome_fantasia AS empresa
     FROM equip_itens i
     LEFT JOIN contatos c ON c.id = i.contato_id
     LEFT JOIN empresas e ON e.id = i.empresa_id
     WHERE i.papel='vendedor' AND i.status NOT IN ('ganho','perdido')
     ORDER BY i.criado_em DESC`);
}

// --------- Cruzamentos compatíveis (qualificada + a confirmar) ---------
export async function matches() {
  return query(
    `SELECT m.comprador_id, m.vendedor_id, m.categoria, m.situacao, m.score,
            m.justificativa, m.faltando, m.proxima_acao,
            m.comp_c, m.comp_v, m.preco_pedido, m.preco_min, m.preco_max,
            m.uf_comprador, m.uf_vendedor,
            cc.nome AS comprador_nome, ec.nome_fantasia AS comprador_empresa, ec.id AS comprador_empresa_id,
            cv.nome AS vendedor_nome,  ev.nome_fantasia AS vendedor_empresa
     FROM equip_matches m
     LEFT JOIN contatos cc ON cc.id = m.comprador_contato
     LEFT JOIN empresas ec ON ec.id = (SELECT empresa_id FROM equip_itens WHERE id = m.comprador_id)
     LEFT JOIN contatos cv ON cv.id = m.vendedor_contato
     LEFT JOIN empresas ev ON ev.id = (SELECT empresa_id FROM equip_itens WHERE id = m.vendedor_id)
     ORDER BY (m.situacao='qualificada') DESC, m.score DESC`);
}

// Oportunidades prioritárias: qualificadas com maior score (top da lista).
export async function prioritarias() {
  return query(
    `SELECT m.comprador_id, m.vendedor_id, m.categoria, m.score, m.proxima_acao,
            cc.nome AS comprador_nome, cv.nome AS vendedor_nome
     FROM equip_matches m
     LEFT JOIN contatos cc ON cc.id = m.comprador_contato
     LEFT JOIN contatos cv ON cv.id = m.vendedor_contato
     WHERE m.situacao='qualificada'
     ORDER BY m.score DESC LIMIT 10`);
}

// --------- Compradores sem vendedor / vendedores sem comprador ---------
export async function compradoresSemVendedor() {
  return query(
    `SELECT i.id, i.categoria, i.specs->>'comprimento_m' AS comprimento_m, i.regiao_uf,
            c.nome AS contato, e.nome_fantasia AS empresa
     FROM equip_itens i
     LEFT JOIN contatos c ON c.id = i.contato_id
     LEFT JOIN empresas e ON e.id = i.empresa_id
     WHERE i.papel='comprador' AND i.status NOT IN ('ganho','perdido')
       AND NOT EXISTS (SELECT 1 FROM equip_matches m WHERE m.comprador_id = i.id)
     ORDER BY i.categoria, comprimento_m`);
}

export async function vendedoresSemComprador() {
  return query(
    `SELECT i.id, i.categoria, i.specs->>'comprimento_m' AS comprimento_m, i.preco_pedido, i.regiao_uf,
            c.nome AS contato, e.nome_fantasia AS empresa
     FROM equip_itens i
     LEFT JOIN contatos c ON c.id = i.contato_id
     LEFT JOIN empresas e ON e.id = i.empresa_id
     WHERE i.papel='vendedor' AND i.status NOT IN ('ganho','perdido')
       AND NOT EXISTS (SELECT 1 FROM equip_matches m WHERE m.vendedor_id = i.id)
     ORDER BY i.categoria, comprimento_m`);
}

// --------- Abaixo do preço de referência (compra/revenda) ---------
export async function abaixoDoMercado() {
  return query(
    `SELECT v.id AS vendedor_id, v.categoria, v.specs->>'comprimento_m' AS comprimento_m,
            v.preco_pedido, r.preco_mercado,
            round((1 - v.preco_pedido / NULLIF(r.preco_mercado,0))*100) AS desconto_pct,
            c.nome AS contato, e.nome_fantasia AS empresa
     FROM equip_itens v
     JOIN equip_precos_ref r ON r.categoria = v.categoria
      AND (r.comprimento_m IS NULL OR r.comprimento_m = (v.specs->>'comprimento_m')::numeric)
     LEFT JOIN contatos c ON c.id = v.contato_id
     LEFT JOIN empresas e ON e.id = v.empresa_id
     WHERE v.papel='vendedor' AND v.status NOT IN ('ganho','perdido')
       AND v.preco_pedido IS NOT NULL AND v.preco_pedido < r.preco_mercado
     ORDER BY desconto_pct DESC`);
}

// --------- Inteligência de demanda (alimenta o Agency Machine) ---------
export async function demanda() {
  return query(
    `SELECT categoria, comprimento_m, regiao_uf, compradores, vendedores, deficit, recomendacao
     FROM v_demanda_recomendacao`);
}

// --------- Oportunidades vindas do Agency Machine (com fonte/link/preço/estimativa) ---------
// Diferencia FATO (preço anunciado, verificado na plataforma) de ESTIMATIVA (revenda/margem = hipótese),
// e DISPONÍVEL (anúncio ativo) de ENCERRADA (anúncio removido). Disponíveis primeiro.
export async function oportunidadesAM() {
  return query(
    `SELECT id, categoria, origem, criado_em,
            conteudo->'anuncio'->>'plataforma'       AS fonte,
            conteudo->'anuncio'->>'url'              AS link,
            conteudo->'anuncio'->>'consultado_em'    AS verificado_em,
            COALESCE(conteudo->'anuncio'->>'status','ativo') AS anuncio_status,
            conteudo->'anuncio'->>'preco_pedido_brl' AS preco,
            conteudo->'estimativa'->>'revenda_min_brl'      AS revenda_min,
            conteudo->'estimativa'->>'revenda_max_brl'      AS revenda_max,
            conteudo->'estimativa'->>'margem_bruta_min_brl' AS margem_min,
            conteudo->'estimativa'->>'margem_bruta_max_brl' AS margem_max,
            COALESCE(conteudo->'estimativa'->>'natureza','hipotese') AS natureza
     FROM am_resultados WHERE tipo='oportunidade'
     ORDER BY (COALESCE(conteudo->'anuncio'->>'status','ativo')='ativo') DESC, criado_em DESC
     LIMIT 30`);
}

// --------- Negociações em andamento (margem estimada × realizada) ---------
export async function negociacoes() {
  return query(
    `SELECT o.id, o.categoria, o.tipo, o.status, o.origem_campanha,
            o.lucro_liquido_est, o.custo_total_est, o.valor_venda_est,
            o.lucro_liquido_real, o.custo_total_real, o.valor_venda_real
     FROM v_operacoes_margem o
     WHERE o.status IN ('estimativa','em_andamento','concluida')
     ORDER BY o.status, o.id DESC`);
}

// --------- Marketing: de onde vêm os leads qualificados ---------
export async function marketing() {
  return query(
    `SELECT origem, leads, compradores, vendedores, qualificados, ganhos
     FROM v_marketing_origem`);
}

// --------- Oportunidade → tarefa comercial (responsável, prazo) ---------
export async function oportunidadeVirarTarefa(p: {
  empresa_id?: number; negocio_id?: number; descricao: string; responsavel_id?: number; prazo?: string;
}): Promise<number> {
  return criarAtividade({
    empresa_id: p.empresa_id,
    negocio_id: p.negocio_id,
    tipo: 'comercial',
    descricao: p.descricao,
    responsavel_id: p.responsavel_id,
    prazo: p.prazo,
    criado_por: 'humano',
  });
}

// --------- Resumo para o topo do painel ---------
export async function resumo() {
  const r = await one<{ qualificadas: number; a_confirmar: number; sem_vendedor: number; sem_comprador: number }>(
    `SELECT
       (SELECT count(*) FROM equip_matches WHERE situacao='qualificada')::int AS qualificadas,
       (SELECT count(*) FROM equip_matches WHERE situacao='a_confirmar')::int AS a_confirmar,
       (SELECT count(*) FROM equip_itens i WHERE i.papel='comprador' AND i.status NOT IN ('ganho','perdido')
          AND NOT EXISTS (SELECT 1 FROM equip_matches m WHERE m.comprador_id=i.id))::int AS sem_vendedor,
       (SELECT count(*) FROM equip_itens i WHERE i.papel='vendedor' AND i.status NOT IN ('ganho','perdido')
          AND NOT EXISTS (SELECT 1 FROM equip_matches m WHERE m.vendedor_id=i.id))::int AS sem_comprador`);
  return r ?? { qualificadas: 0, a_confirmar: 0, sem_vendedor: 0, sem_comprador: 0 };
}

// ---------------------------------------------------------------------
// PONTE conversa → motor de cruzamento (Etapa 2c).
// Grava/atualiza UM item de demanda (equip_itens) por negócio a partir do que
// a IA extraiu da conversa, e dispara notificação quando vira oportunidade
// QUALIFICADA. Dado dito pelo cliente entra como verificado=false (regra do schema).
// ---------------------------------------------------------------------

export interface ItemDemandaResult { id: number; papel: string | null; categoria: string | null; criado: boolean }

/** Item de demanda atual do negócio (para decidir se ainda vale gastar IA extraindo). */
export async function demandaDoNegocio(negocioId: number) {
  return one<{ id: number; status: string; papel: string | null; categoria: string | null }>(
    `SELECT id, status, papel, categoria FROM equip_itens WHERE negocio_id=$1 ORDER BY id LIMIT 1`, [negocioId]);
}

/**
 * Upsert de um item de demanda ligado ao negócio.
 * - Sem item ainda: só cria quando já há papel E categoria (senão não há o que cruzar).
 * - Com item: mescla os campos novos (não sobrescreve o que já havia com null).
 * Reaproveita equip_itens/equip_matches — não cria estrutura nova.
 */
export async function upsertItemDemanda(p: {
  negocio_id: number; contato_id?: number; empresa_id?: number; origem?: string; demanda: DemandaExtraida;
}): Promise<ItemDemandaResult> {
  const d = p.demanda;
  const specs: Record<string, unknown> = {};
  if (d.comprimento_m !== null) specs.comprimento_m = d.comprimento_m;
  if (d.modelo) specs.modelo = d.modelo;
  if (d.ano !== null) specs.ano = d.ano;
  if (d.estado) specs.estado = d.estado;
  if (d.quantidade !== null) specs.quantidade = d.quantidade;
  const specsJson = JSON.stringify(specs);
  const cond = d.condicoes.length ? d.condicoes : null;

  const existente = await one<{ id: number }>(
    `SELECT id FROM equip_itens WHERE negocio_id=$1 ORDER BY id LIMIT 1`, [p.negocio_id]);

  if (existente?.id) {
    const row = await one<{ id: number; papel: string | null; categoria: string | null }>(
      `UPDATE equip_itens SET
         papel = COALESCE($2, papel),
         categoria = COALESCE($3, categoria),
         specs = specs || $4::jsonb,
         preco_min = COALESCE($5, preco_min),
         preco_max = COALESCE($6, preco_max),
         preco_pedido = COALESCE($7, preco_pedido),
         regiao_uf = COALESCE($8, regiao_uf),
         regiao_cidade = COALESCE($9, regiao_cidade),
         urgencia = COALESCE($10, urgencia),
         condicoes = COALESCE($11::text[], condicoes),
         contato_id = COALESCE(contato_id, $12),
         empresa_id = COALESCE(empresa_id, $13)
       WHERE id=$1 RETURNING id, papel, categoria`,
      [existente.id, d.papel, d.categoria, specsJson, d.preco_min, d.preco_max, d.preco_pedido, d.regiao_uf, d.regiao_cidade, d.urgencia, cond, p.contato_id ?? null, p.empresa_id ?? null]);
    return { id: row!.id, papel: row!.papel, categoria: row!.categoria, criado: false };
  }

  // Ainda não há item: só cria com papel + categoria (equip_itens exige categoria).
  if (!d.papel || !d.categoria) return { id: 0, papel: d.papel, categoria: d.categoria, criado: false };
  const row = await one<{ id: number; papel: string | null; categoria: string | null }>(
    `INSERT INTO equip_itens
       (contato_id, empresa_id, negocio_id, papel, categoria, specs, preco_min, preco_max, preco_pedido,
        regiao_uf, regiao_cidade, urgencia, condicoes, origem, criado_por, verificado)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,COALESCE($13::text[],'{}'::text[]),$14,'ia',false)
     RETURNING id, papel, categoria`,
    [p.contato_id ?? null, p.empresa_id ?? null, p.negocio_id, d.papel, d.categoria, specsJson,
     d.preco_min, d.preco_max, d.preco_pedido, d.regiao_uf, d.regiao_cidade, d.urgencia, cond, p.origem ?? 'atendimento']);
  return { id: row!.id, papel: row!.papel, categoria: row!.categoria, criado: true };
}

/**
 * Cria notificação de OPORTUNIDADE QUALIFICADA envolvendo este item, sem duplicar
 * (dedup por `referente_a` = match:comprador:vendedor). Fica na central/painel do
 * Henrique; a entrega ativa por WhatsApp permanece desligada até configurarmos.
 * Retorna quantas notificações novas criou.
 */
export async function notificarMatchesQualificados(itemId: number): Promise<number> {
  if (!itemId) return 0;
  const rows = (await query(
    `SELECT m.comprador_id, m.vendedor_id, m.categoria, m.score, m.proxima_acao,
            cc.nome AS comprador, cv.nome AS vendedor
     FROM equip_matches m
     LEFT JOIN contatos cc ON cc.id = m.comprador_contato
     LEFT JOIN contatos cv ON cv.id = m.vendedor_contato
     WHERE m.situacao='qualificada' AND $1 IN (m.comprador_id, m.vendedor_id)`,
    [itemId])) as Array<{ comprador_id: number; vendedor_id: number; categoria: string; score: number; proxima_acao: string | null; comprador: string | null; vendedor: string | null }>;
  let criadas = 0;
  for (const r of rows) {
    const ref = `match:${r.comprador_id}:${r.vendedor_id}`;
    const existe = await one<{ id: number }>(`SELECT id FROM notificacoes WHERE referente_a=$1 LIMIT 1`, [ref]);
    if (existe) continue;
    const msg = `Oportunidade qualificada (${r.categoria}, score ${r.score}): comprador ${r.comprador || '—'} × vendedor ${r.vendedor || '—'}. ${r.proxima_acao || 'Casar comprador e vendedor.'}`;
    await query(
      `INSERT INTO notificacoes (categoria, prioridade, urgencia, titulo, mensagem, status, requer_resposta, referente_a, canal)
       VALUES ('oportunidade','alta','hoje',$1,$2,'nova',false,$3,'whatsapp')`,
      [`Oportunidade: ${r.categoria}`, msg, ref]);
    criadas++;
  }
  return criadas;
}
