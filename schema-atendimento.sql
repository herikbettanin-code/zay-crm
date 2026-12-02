-- =====================================================================
-- Atendimento comercial pelo CRM (estilo WhatsApp Web) — ADITIVO.
-- Só acrescenta; não altera nem apaga nada. Idempotente.
-- Rode depois de schema.sql e schema-comercial.sql.
-- =====================================================================

-- Mídia recebida/enviada numa interação (foto principalmente).
-- Guardamos só a CHAVE do objeto no MinIO (bucket privado) + metadados;
-- o link temporário é gerado na hora de exibir (não vence no banco).
-- Ex.: {"tipo":"imagem","objeto":"atendimento/123/abc.jpg","mime":"image/jpeg","status":"ok"}
ALTER TABLE interacoes ADD COLUMN IF NOT EXISTS anexo JSONB;

-- Monta a lista de conversas e a thread rápido (última interação por negócio).
CREATE INDEX IF NOT EXISTS idx_interacoes_negocio_tempo ON interacoes (negocio_id, criado_em DESC);

-- Quando um vendedor assumiu (informativo; multi-vendedor usa negocios.vendedor_id).
ALTER TABLE negocios ADD COLUMN IF NOT EXISTS assumido_em TIMESTAMPTZ;
