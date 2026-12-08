-- ---------------------------------------------------------------------
-- Reaquecimento de conversas paradas (follow-up da Luara).
-- Guarda, por negócio, de qual "episódio de silêncio" já mandamos reaquecimento,
-- pra não ficar cobrando o cliente mais de uma vez pela mesma parada, além de
-- registrar resposta recebida (oportunidade recuperada) e opt-out do cliente.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_seguimentos (
  negocio_id      BIGINT PRIMARY KEY REFERENCES negocios(id) ON DELETE CASCADE,
  base_cliente_em TIMESTAMPTZ,            -- horário da última fala do cliente quando reaquecemos (identifica o episódio)
  rodadas         INT NOT NULL DEFAULT 0, -- quantos reaquecimentos já mandamos neste episódio
  ultima_em       TIMESTAMPTZ,            -- quando mandamos o último reaquecimento
  respondido_em   TIMESTAMPTZ,            -- quando o cliente respondeu após um reaquecimento (oportunidade recuperada)
  optout          BOOLEAN NOT NULL DEFAULT FALSE, -- cliente encerrou ou pediu pra não ser contatado → nunca reaquecer
  optout_motivo   TEXT
);

-- Colunas adicionadas depois (idempotente em bancos que já tinham a tabela).
ALTER TABLE crm_seguimentos ADD COLUMN IF NOT EXISTS respondido_em TIMESTAMPTZ;
ALTER TABLE crm_seguimentos ADD COLUMN IF NOT EXISTS optout BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE crm_seguimentos ADD COLUMN IF NOT EXISTS optout_motivo TEXT;
