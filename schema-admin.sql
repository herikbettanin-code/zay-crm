-- =====================================================================
-- Canal ADMINISTRATIVO da ZAY (isolado do comercial) — ADITIVO/idempotente.
-- Só o(s) número(s) em ADMIN_WHATSAPP falam aqui. NUNCA cria lead/negócio.
-- =====================================================================

CREATE TABLE IF NOT EXISTS admin_mensagens (
  id          BIGSERIAL PRIMARY KEY,
  message_id  TEXT UNIQUE,
  numero      TEXT NOT NULL,
  direcao     TEXT NOT NULL,            -- recebida | enviada
  texto       TEXT,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_mensagens_numero_tempo ON admin_mensagens (numero, criado_em DESC);
