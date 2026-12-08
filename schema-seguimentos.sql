-- ---------------------------------------------------------------------
-- Reaquecimento de conversas paradas (follow-up da Luara).
-- Regra (08/12/2026): UMA ÚNICA avaliação/reaquecimento por oportunidade.
--   avaliado_em  = quando a Luara avaliou o caso (claim atômico; impede duplicidade e
--                  execuções simultâneas; não reinicia por mensagem da própria Luara nem do cliente).
--   ultima_em    = quando um reaquecimento foi REALMENTE enviado (métrica de enviados).
--   respondido_em= cliente voltou a responder depois (oportunidade recuperada).
--   optout       = cliente pediu pra parar / encerrou / compromisso respeitado → não contatar.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS crm_seguimentos (
  negocio_id      BIGINT PRIMARY KEY REFERENCES negocios(id) ON DELETE CASCADE,
  base_cliente_em TIMESTAMPTZ,
  rodadas         INT NOT NULL DEFAULT 0,
  avaliado_em     TIMESTAMPTZ,
  ultima_em       TIMESTAMPTZ,
  respondido_em   TIMESTAMPTZ,
  optout          BOOLEAN NOT NULL DEFAULT FALSE,
  optout_motivo   TEXT
);

-- Colunas adicionadas depois (idempotente em bancos que já tinham a tabela).
ALTER TABLE crm_seguimentos ADD COLUMN IF NOT EXISTS avaliado_em   TIMESTAMPTZ;
ALTER TABLE crm_seguimentos ADD COLUMN IF NOT EXISTS respondido_em TIMESTAMPTZ;
ALTER TABLE crm_seguimentos ADD COLUMN IF NOT EXISTS optout        BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE crm_seguimentos ADD COLUMN IF NOT EXISTS optout_motivo TEXT;
