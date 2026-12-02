import { query } from '@/lib/db';

// Auditoria do banco comercial — SÓ LEITURA. Não apaga nem altera nada.
// Mostra a ORIGEM de cada registro (não recomenda exclusão só por conter "teste").
// Serve para o dono revisar antes de qualquer limpeza (com backup).

// ---------- Contagem por tabela ----------
export async function contagens() {
  return query(
    `SELECT 'empresas' AS tabela, count(*)::int AS total FROM empresas
     UNION ALL SELECT 'contatos', count(*)::int FROM contatos
     UNION ALL SELECT 'negocios', count(*)::int FROM negocios
     UNION ALL SELECT 'interacoes', count(*)::int FROM interacoes
     UNION ALL SELECT 'equip_itens', count(*)::int FROM equip_itens
     UNION ALL SELECT 'equip_operacoes', count(*)::int FROM equip_operacoes
     UNION ALL SELECT 'am_resultados', count(*)::int FROM am_resultados
     UNION ALL SELECT 'am_pacotes', count(*)::int FROM am_pacotes
     UNION ALL SELECT 'notificacoes', count(*)::int FROM notificacoes
     ORDER BY tabela`);
}

// ---------- equip_itens por origem / autoria ----------
export async function itensPorOrigem() {
  return query(
    `SELECT COALESCE(origem,'(sem origem)') AS origem, criado_por, verificado,
            count(*)::int AS total
     FROM equip_itens GROUP BY 1,2,3 ORDER BY total DESC`);
}

// ---------- Itens com a ORIGEM e pistas de teste (NÃO é recomendação de exclusão) ----------
// A coluna "suspeita" só marca o padrão encontrado; a decisão é do dono, olhando a origem.
const PADRAO_TESTE = `(teste|exemplo|fict|demo|fake|lorem|\\mxxx)`;
export async function itensComOrigem() {
  return query(
    `SELECT i.id, i.papel, i.categoria, i.status, COALESCE(i.origem,'(sem origem)') AS origem,
            i.criado_por, i.verificado, i.criado_em,
            e.nome_fantasia AS empresa, c.nome AS contato, c.whatsapp,
            (i.negocio_id IS NOT NULL) AS tem_negocio,
            nullif(concat_ws(', ',
              CASE WHEN e.nome_fantasia ~* '${PADRAO_TESTE}' THEN 'empresa' END,
              CASE WHEN c.nome ~* '${PADRAO_TESTE}' THEN 'contato' END,
              CASE WHEN i.origem ~* '${PADRAO_TESTE}' THEN 'origem' END
            ),'') AS suspeita
     FROM equip_itens i
     LEFT JOIN contatos c ON c.id=i.contato_id
     LEFT JOIN empresas e ON e.id=i.empresa_id
     ORDER BY (i.origem ~* '${PADRAO_TESTE}') DESC, i.id`);
}

// ---------- Duplicados ----------
export async function duplicados() {
  const empresasWa = await query(
    `SELECT whatsapp, count(*)::int AS n, array_agg(id ORDER BY id) AS ids
     FROM empresas WHERE whatsapp IS NOT NULL GROUP BY whatsapp HAVING count(*)>1`);
  const contatosWa = await query(
    `SELECT whatsapp, count(*)::int AS n, array_agg(id ORDER BY id) AS ids
     FROM contatos WHERE whatsapp IS NOT NULL GROUP BY whatsapp HAVING count(*)>1`);
  const itensIguais = await query(
    `SELECT papel, categoria, specs->>'comprimento_m' AS comprimento_m, regiao_uf,
            count(*)::int AS n, array_agg(id ORDER BY id) AS ids
     FROM equip_itens
     GROUP BY papel, categoria, specs->>'comprimento_m', regiao_uf
     HAVING count(*)>1`);
  const anunciosIguais = await query(
    `SELECT conteudo->'anuncio'->>'id_anuncio' AS id_anuncio,
            count(*)::int AS n, array_agg(id ORDER BY id) AS ids
     FROM am_resultados
     WHERE conteudo->'anuncio'->>'id_anuncio' IS NOT NULL
     GROUP BY conteudo->'anuncio'->>'id_anuncio' HAVING count(*)>1`);
  return { empresasWa, contatosWa, itensIguais, anunciosIguais };
}

// ---------- Pacotes do AM x registros no banco (ledger ↔ produção) ----------
export async function pacotesVsBanco() {
  return query(
    `SELECT p.id, p.tipo, p.origem, p.status, p.itens, p.arquivo, p.recebido_em,
            jsonb_array_length(p.ids_crm) AS ids_registrados,
            (SELECT count(*)::int FROM equip_itens e
               WHERE e.id IN (SELECT (jsonb_array_elements_text(p.ids_crm))::bigint)) AS ids_presentes
     FROM am_pacotes p ORDER BY p.recebido_em`);
}

// ---------- Oportunidades do AM com fonte, link, verificação, preço, custos e margem ----------
export async function oportunidadesAM() {
  return query(
    `SELECT id, categoria, origem, criado_em,
            conteudo->'anuncio'->>'plataforma'       AS fonte,
            conteudo->'anuncio'->>'url'              AS link,
            conteudo->'anuncio'->>'consultado_em'    AS verificado_em,
            conteudo->'anuncio'->>'status'           AS anuncio_status,
            conteudo->'anuncio'->>'preco_pedido_brl' AS preco_anunciado,
            conteudo->'estimativa'->>'revenda_min_brl'      AS revenda_min,
            conteudo->'estimativa'->>'revenda_max_brl'      AS revenda_max,
            conteudo->'estimativa'->>'custo_reforma_brl'    AS custo_reforma,
            conteudo->'estimativa'->>'margem_bruta_min_brl' AS margem_min,
            conteudo->'estimativa'->>'margem_bruta_max_brl' AS margem_max,
            COALESCE(conteudo->'estimativa'->>'natureza','hipotese') AS natureza
     FROM am_resultados WHERE tipo='oportunidade'
     ORDER BY criado_em DESC`);
}

// ---------- Notificações por status/categoria ----------
export async function notificacoesResumo() {
  return query(
    `SELECT categoria, status, count(*)::int AS total
     FROM notificacoes GROUP BY categoria, status ORDER BY categoria, status`);
}
