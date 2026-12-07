-- =====================================================================
-- Usuários e permissões do CRM Truckfort 2.0 (acesso individual por setor).
-- ADITIVO e idempotente. Admin (Herik) continua pela senha-mestra (cookie atual);
-- funcionários (Henrique etc.) são usuários individuais com áreas liberadas.
-- Permissão verificada NO SERVIDOR (páginas, APIs, mídia), não só escondendo menu.
-- Preparado para futuro: escopo por empresa/carteira (colunas reservadas).
-- =====================================================================
CREATE TABLE IF NOT EXISTS crm_usuarios (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome          TEXT NOT NULL,
  login         TEXT NOT NULL UNIQUE,              -- usado no login individual
  senha_hash    TEXT,                              -- scrypt; NULL até o convite ser usado
  admin         BOOLEAN NOT NULL DEFAULT FALSE,    -- admin vê tudo
  ativo         BOOLEAN NOT NULL DEFAULT TRUE,
  vendedor_id   BIGINT REFERENCES vendedores(id) ON DELETE SET NULL,
  escopo        JSONB NOT NULL DEFAULT '{}',       -- futuro: {empresa_id, carteira, ...}
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Áreas (departamentos) que cada usuário pode acessar.
CREATE TABLE IF NOT EXISTS crm_usuario_areas (
  usuario_id BIGINT NOT NULL REFERENCES crm_usuarios(id) ON DELETE CASCADE,
  area       TEXT NOT NULL,          -- geral|funil|clientes|atendimento|tarefas|equipamentos|cruzamentos|oportunidades|marketing|desempenho|auditoria|config
  empresa_id BIGINT,                 -- futuro: restrição por empresa (NULL = todas)
  UNIQUE (usuario_id, area)
);
CREATE INDEX IF NOT EXISTS idx_crm_ua_user ON crm_usuario_areas (usuario_id);

-- Convites: link para o funcionário criar a própria senha (uso único).
CREATE TABLE IF NOT EXISTS crm_convites (
  token      TEXT PRIMARY KEY,
  usuario_id BIGINT NOT NULL REFERENCES crm_usuarios(id) ON DELETE CASCADE,
  expira_em  TIMESTAMPTZ NOT NULL,
  usado      BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_convites_user ON crm_convites (usuario_id);

-- Registro de ações (auditoria de quem fez o quê).
CREATE TABLE IF NOT EXISTS crm_acoes (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id BIGINT,
  usuario    TEXT,                   -- login/rótulo (admin quando senha-mestra)
  area       TEXT,
  acao       TEXT NOT NULL,
  detalhe    TEXT,
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_acoes_tempo ON crm_acoes (criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_crm_acoes_user ON crm_acoes (usuario_id, criado_em DESC);

DROP TRIGGER IF EXISTS trg_crm_usuarios_upd ON crm_usuarios;
CREATE TRIGGER trg_crm_usuarios_upd BEFORE UPDATE ON crm_usuarios
  FOR EACH ROW EXECUTE FUNCTION set_atualizado_em();

-- -------- Seed: Henrique (Comercial) --------
-- Acesso só a Clientes e leads + Atendimento. Inativo até criar a senha pelo convite.
INSERT INTO crm_usuarios (nome, login, admin, ativo)
SELECT 'Henrique', 'henrique', FALSE, FALSE
WHERE NOT EXISTS (SELECT 1 FROM crm_usuarios WHERE login='henrique');

INSERT INTO crm_usuario_areas (usuario_id, area)
SELECT u.id, a.area
FROM crm_usuarios u CROSS JOIN (VALUES ('clientes'),('atendimento')) AS a(area)
WHERE u.login='henrique'
ON CONFLICT (usuario_id, area) DO NOTHING;

-- Convite inicial do Henrique (uso único; expira em 30 dias). Token gerado fora do banco.
INSERT INTO crm_convites (token, usuario_id, expira_em)
SELECT 'eLymEc8GzFFLvykQPOVjEVNBpZMaClQb', u.id, now() + interval '30 days'
FROM crm_usuarios u WHERE u.login='henrique'
ON CONFLICT (token) DO NOTHING;

-- -------- Estado de leitura das conversas (não lidas estilo WhatsApp) --------
-- POR USUÁRIO (0 = administrador pela senha-mestra). Guarda até quando cada um já leu.
-- Não lidas = mensagens do cliente posteriores a ultima_lida_em. Separado do status de
-- atendimento (IA/vendedor). A IA nunca marca como lido; só a visualização do vendedor marca.
CREATE TABLE IF NOT EXISTS crm_leitura (
  usuario_id       BIGINT NOT NULL,       -- 0 = admin
  negocio_id       BIGINT NOT NULL REFERENCES negocios(id) ON DELETE CASCADE,
  ultima_lida_em   TIMESTAMPTZ,
  marcada_nao_lida BOOLEAN NOT NULL DEFAULT FALSE,
  atualizado_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, negocio_id)
);
CREATE INDEX IF NOT EXISTS idx_crm_leitura_user ON crm_leitura (usuario_id);

-- -------- Inscrições de Web Push (notificações no celular) --------
-- Por usuário (0 = admin). Guarda a inscrição do navegador/PWA. Push só liga com VAPID no ambiente.
CREATE TABLE IF NOT EXISTS crm_push_sub (
  endpoint   TEXT PRIMARY KEY,
  usuario_id BIGINT NOT NULL,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_user ON crm_push_sub (usuario_id);
