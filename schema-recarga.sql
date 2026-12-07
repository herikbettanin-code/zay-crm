-- =====================================================================
-- Fila de recarga Pix via CONECTOR LOCAL (navegador do PC do Herik).
-- A Meta exige verificação de identidade (biometria) para o billing, o que
-- um navegador automático na VPS não faz. Então o pedido vai para uma fila e
-- o conector no PC do Herik (sessão confiável) gera o código e devolve.
-- ADITIVO/idempotente.
-- =====================================================================

CREATE TABLE IF NOT EXISTS pix_fila (
  id             BIGSERIAL PRIMARY KEY,
  numero         TEXT NOT NULL,                    -- quem pediu (admin)
  valor          NUMERIC(12,2) NOT NULL,           -- R$
  status         TEXT NOT NULL DEFAULT 'pendente', -- pendente|processando|concluido|erro
  codigo         TEXT,                             -- Pix Copia e Cola (quando ok)
  erro           TEXT,
  etapa          TEXT,
  tentativas     INT NOT NULL DEFAULT 0,
  criado_em      TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pix_fila_status ON pix_fila (status, criado_em);
