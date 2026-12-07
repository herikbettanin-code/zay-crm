-- Memória persistente da ZAY: conhecimento durável que atravessa conversas e reinícios.
-- Vive no Postgres do VPS → sobrevive a nova conversa, reinício do servidor e PC desligado.
-- Aditivo e idempotente (só cria o que falta, nunca apaga).
CREATE TABLE IF NOT EXISTS zay_memoria (
  id             BIGSERIAL PRIMARY KEY,
  tipo           TEXT NOT NULL DEFAULT 'permanente',  -- permanente | estrategica | operacional | contextual
  assunto        TEXT NOT NULL,                        -- chave curta p/ recuperar e atualizar (ex.: "meta janeiro")
  conteudo       TEXT NOT NULL,                        -- o fato em si, em 1 frase
  fonte          TEXT NOT NULL DEFAULT 'whatsapp',     -- whatsapp | claude | app | ...
  confianca      TEXT NOT NULL DEFAULT 'confirmado',   -- confirmado | hipotese
  valido         BOOLEAN NOT NULL DEFAULT TRUE,        -- false = superada/esquecida (histórico preservado)
  criado_em      TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_zay_memoria_valido  ON zay_memoria (valido, tipo);
CREATE INDEX IF NOT EXISTS idx_zay_memoria_assunto ON zay_memoria (lower(assunto));
CREATE INDEX IF NOT EXISTS idx_zay_memoria_recente ON zay_memoria (atualizado_em DESC);
