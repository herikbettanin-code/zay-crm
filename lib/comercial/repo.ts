import { query, one } from '@/lib/db';
import { criarAtividade } from '@/lib/crm/repo';

// Inteligência comercial — TUDO por SQL (consulta ao banco), sem gastar tokens de IA.
// Lê as views criadas em schema-comercial.sql e entrega listas prontas para o painel do Henrique.

// --------- Compradores procurando / Vendedores oferecendo ---------
export async function compradores() {
  return query(
    `SELECT i.id, i.categoria, i.specs->>'comprimento_m' AS comprimento_m,
            i.preco_min, i.preco_max, i.regiao_uf, i.regiao_cidade, i.urgencia, i.status,
            i.origem, c.nome AS contato, e.nome_fantasia AS empresa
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
            i.origem, c.nome AS contato, e.nome_fantasia AS empresa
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

// --------- Oportunidades vindas do Agency Machine ---------
export async function oportunidadesAM() {
  return query(
    `SELECT id, categoria, hipotese, origem, conteudo, criado_em
     FROM am_resultados WHERE tipo='oportunidade'
     ORDER BY criado_em DESC LIMIT 20`);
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
