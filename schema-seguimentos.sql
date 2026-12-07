-- ---------------------------------------------------------------------
-- Reaquecimento de conversas paradas (follow-up da Luara).
-- Guarda, por negócio, de qual "episódio de silêncio" já mandamos reaquecimento,
-- pra não ficar cobrando o cliente mais de uma vez pela mesma parada.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_seguimentos (
  negocio_id      BIGINT PRIMARY KEY REFERENCES negocios(id) ON DELETE CASCADE,
  base_cliente_em TIMESTAMPTZ,            -- horário da última fala do cliente quando reaquecemos (identifica o episódio)
  rodadas         INT NOT NULL DEFAULT 0, -- quantos reaquecimentos já mandamos neste episódio
  ultima_em       TIMESTAMPTZ
);
