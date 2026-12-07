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

-- Projeto estratégico registrado a pedido do Herik (07/12/2026). Idempotente (sem UNIQUE em assunto).
INSERT INTO zay_memoria (tipo, assunto, conteudo, fonte, confianca)
SELECT 'estrategica', 'projeto crm truckfort 2.0',
  'Reformulação do CRM Truckfort/RD Truck em ferramenta comercial profissional (funil estilo Pipedrive, atendimento, equipamentos, cruzamentos, oportunidades/Agency, calculadora, marketing, auditoria, desempenho). Referência visual: Ingrid. Em fases, reaproveitando a base. Fase 1: telefones e fichas de clientes. Ingrid permanece privada; vendedores não veem finanças pessoais.',
  'claude', 'confirmado'
WHERE NOT EXISTS (SELECT 1 FROM zay_memoria WHERE lower(assunto)='projeto crm truckfort 2.0');
