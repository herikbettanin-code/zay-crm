-- =====================================================================
-- ROLLBACK da Inteligência Comercial (desfaz schema-comercial.sql).
-- Remove SOMENTE os objetos NOVOS. NÃO toca em nada do CRM original
-- (empresas, contatos, negocios, atividades, interacoes, etc.).
-- Como a migração é 100% aditiva, isto devolve o banco ao estado anterior.
-- Rode só se precisar reverter. Faça backup antes (ver DEPLOY-COMERCIAL.md).
-- =====================================================================

BEGIN;

-- Views primeiro (dependem das tabelas)
DROP VIEW IF EXISTS v_marketing_resultado;
DROP VIEW IF EXISTS v_marketing_origem;
DROP VIEW IF EXISTS v_demanda_recomendacao;
DROP VIEW IF EXISTS v_demanda;
DROP VIEW IF EXISTS v_operacoes_margem;
DROP VIEW IF EXISTS equip_matches;

-- Tabelas novas (triggers caem junto)
DROP TABLE IF EXISTS notificacoes;
DROP TABLE IF EXISTS am_pacotes;
DROP TABLE IF EXISTS equip_operacoes;
DROP TABLE IF EXISTS am_resultados;
DROP TABLE IF EXISTS equip_criterios;
DROP TABLE IF EXISTS equip_precos_ref;
DROP TABLE IF EXISTS equip_itens;

COMMIT;

-- Conferência: estas devem voltar a NÃO existir.
-- SELECT to_regclass('public.equip_itens'); -- esperado: NULL
