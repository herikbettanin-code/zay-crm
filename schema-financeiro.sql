-- INGRID — Diretoria Financeira e Estratégica da ZAY.
-- Registros financeiros estruturados no Postgres do VPS = fonte oficial (conforme diretriz).
-- Aditivo e idempotente. Separa pessoal de empresarial e CLASSIFICA cada informação
-- (confirmada | informada | estimada | projetada | meta | a_receber | a_pagar | pendente | cancelada).

CREATE TABLE IF NOT EXISTS fin_negocios (
  id          BIGSERIAL PRIMARY KEY,
  slug        TEXT UNIQUE NOT NULL,
  nome        TEXT NOT NULL,
  tipo        TEXT NOT NULL DEFAULT 'empresarial',  -- empresarial | pessoal
  ativo       BOOLEAN NOT NULL DEFAULT TRUE,
  observacao  TEXT,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fin_movimentacoes (
  id            BIGSERIAL PRIMARY KEY,
  negocio       TEXT NOT NULL DEFAULT 'pessoal',   -- slug (sem FK rígida p/ não quebrar)
  direcao       TEXT NOT NULL,                      -- receita|despesa|divida|amortizacao|juros|aporte|distribuicao|reinvestimento|saldo_inicial|a_receber
  categoria     TEXT,
  valor         NUMERIC(14,2) NOT NULL,
  moeda         TEXT NOT NULL DEFAULT 'BRL',
  classificacao TEXT NOT NULL DEFAULT 'confirmada',
  fonte         TEXT NOT NULL DEFAULT 'whatsapp',  -- whatsapp|claude|diagnostico|crm|...
  descricao     TEXT,
  ref_data      DATE NOT NULL DEFAULT (now() AT TIME ZONE 'America/Sao_Paulo')::date,
  chave_unica   TEXT UNIQUE,                        -- prevenção de duplicidade (opcional)
  valido        BOOLEAN NOT NULL DEFAULT TRUE,      -- false = estornado/corrigido (histórico preservado)
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fin_mov_negocio ON fin_movimentacoes (negocio, valido);
CREATE INDEX IF NOT EXISTS idx_fin_mov_data    ON fin_movimentacoes (ref_data DESC);
CREATE INDEX IF NOT EXISTS idx_fin_mov_dir     ON fin_movimentacoes (direcao, valido);

CREATE TABLE IF NOT EXISTS fin_metas (
  id          BIGSERIAL PRIMARY KEY,
  escopo      TEXT NOT NULL DEFAULT 'pessoal',  -- pessoal | <slug>
  ano         INT NOT NULL,
  mes         INT NOT NULL,                      -- 1..12
  tipo        TEXT NOT NULL DEFAULT 'renda',     -- renda | lucro | faturamento
  valor       NUMERIC(14,2) NOT NULL,
  observacao  TEXT,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (escopo, ano, mes, tipo)
);

-- Oportunidades (ex.: vindas do Espião do Agency Machine) para a Ingrid avaliar.
CREATE TABLE IF NOT EXISTS fin_oportunidades (
  id              BIGSERIAL PRIMARY KEY,
  fonte           TEXT NOT NULL DEFAULT 'agency_machine',
  titulo          TEXT NOT NULL,
  descricao       TEXT,
  capital         NUMERIC(14,2),
  margem_estimada TEXT,
  risco           TEXT,
  prazo_retorno   TEXT,
  status          TEXT NOT NULL DEFAULT 'nova',   -- nova|analisando|analisada|aprovada|rejeitada|executando|concluida
  analise         TEXT,
  recomendacao    TEXT,                            -- seguir | nao | pesquisar_mais | aguardar
  chave_unica     TEXT UNIQUE,
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fin_oport_status ON fin_oportunidades (status, criado_em DESC);

-- Metas por negócio com 3 níveis (mínima/alta/máxima), por indicador e competência. Aprovadas 07/12/2026.
CREATE TABLE IF NOT EXISTS fin_metas_negocio (
  id           BIGSERIAL PRIMARY KEY,
  fonte        TEXT NOT NULL,         -- rdtruck|ml_truckfort|hdigital_info|hdigital_fisicos|um|pro_labore
  nome         TEXT NOT NULL,
  ano          INT NOT NULL,
  mes          INT NOT NULL,
  indicador    TEXT NOT NULL,         -- renda_pessoal|lucro|faturamento|equipamentos|shows
  unidade      TEXT NOT NULL DEFAULT 'BRL', -- BRL|qtd|USD
  minima       NUMERIC(14,2),
  alta         NUMERIC(14,2),
  maxima       NUMERIC(14,2),
  negocio_slug TEXT,                  -- mapeia para fin_negocios (realizado)
  ordem        INT NOT NULL DEFAULT 0,
  UNIQUE (fonte, ano, mes, indicador)
);
CREATE INDEX IF NOT EXISTS idx_fin_metas_neg ON fin_metas_negocio (ano, mes, indicador);

-- Seed das metas de JANEIRO/2027 (renda pessoal + indicadores operacionais).
INSERT INTO fin_metas_negocio (fonte, nome, ano, mes, indicador, unidade, minima, alta, maxima, negocio_slug, ordem) VALUES
  ('pro_labore','Pró-labore',2027,1,'renda_pessoal','BRL',10000,10000,10000,'truckfort',1),
  ('rdtruck','RD Truck',2027,1,'renda_pessoal','BRL',18750,37500,56250,'rdtruck',2),
  ('ml_truckfort','ML Truckfort',2027,1,'renda_pessoal','BRL',4000,6000,10000,'truckfort',3),
  ('hdigital_info','Infoprodutos',2027,1,'renda_pessoal','BRL',10000,15000,20000,'hdigital',4),
  ('hdigital_fisicos','Produtos físicos',2027,1,'renda_pessoal','BRL',0,10000,20000,'hdigital',5),
  ('um','UM Entretenimento',2027,1,'renda_pessoal','BRL',0,10000,20000,'um_entretenimento',6),
  ('rdtruck','RD Truck',2027,1,'equipamentos','qtd',5,10,15,'rdtruck',2),
  ('rdtruck','RD Truck',2027,1,'lucro','BRL',50000,100000,150000,'rdtruck',2),
  ('hdigital_info','Infoprodutos',2027,1,'faturamento','BRL',40000,60000,80000,'hdigital',4),
  ('hdigital_info','Infoprodutos',2027,1,'lucro','BRL',10000,15000,20000,'hdigital',4),
  ('hdigital_fisicos','Produtos físicos',2027,1,'faturamento','BRL',20000,40000,80000,'hdigital',5),
  ('hdigital_fisicos','Produtos físicos',2027,1,'lucro','BRL',5000,10000,20000,'hdigital',5),
  ('um','UM Entretenimento',2027,1,'shows','qtd',4,8,12,'um_entretenimento',6),
  ('um','UM Entretenimento',2027,1,'publicidade','BRL',6000,12000,20000,'um_entretenimento',6)
ON CONFLICT (fonte, ano, mes, indicador) DO NOTHING;

-- Reduções planejadas por categoria (cenário otimizado de despesa pessoal).
CREATE TABLE IF NOT EXISTS fin_cenario_despesa (
  categoria  TEXT PRIMARY KEY,
  reducao    NUMERIC(14,2) NOT NULL DEFAULT 0,
  observacao TEXT
);
INSERT INTO fin_cenario_despesa (categoria, reducao, observacao) VALUES
  ('alimentacao', 1000, '4.000 -> 3.000'),
  ('lazer', 2000, '5.000 -> 3.000'),
  ('servicos_pessoais', 500, '2.000 -> 1.500'),
  ('familia', 1000, '3.000 -> 2.000')
ON CONFLICT (categoria) DO NOTHING;

-- Recorrências (custos fixos e receitas recorrentes) com datas. Geram "previstos"; baixa = confirmação.
CREATE TABLE IF NOT EXISTS fin_recorrencias (
  id          BIGSERIAL PRIMARY KEY,
  chave       TEXT UNIQUE NOT NULL,        -- aluguel | cartao | pro_labore | ...
  descricao   TEXT NOT NULL,
  tipo        TEXT NOT NULL,               -- despesa | receita
  categoria   TEXT,
  negocio     TEXT NOT NULL DEFAULT 'pessoal',
  valor       NUMERIC(14,2) NOT NULL,
  frequencia  TEXT NOT NULL DEFAULT 'mensal', -- mensal | semanal | anual
  dia_mes     INT,                         -- 1..31 (mensal/anual)
  dia_semana  INT,                         -- 0=domingo..6=sábado (semanal). 5=sexta
  ativo       BOOLEAN NOT NULL DEFAULT TRUE,
  observacao  TEXT,
  criado_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Baixas (pagamentos/recebimentos confirmados de uma ocorrência). Previne duplicidade por competência.
CREATE TABLE IF NOT EXISTS fin_recorrencia_baixa (
  id             BIGSERIAL PRIMARY KEY,
  recorrencia_id BIGINT NOT NULL,
  competencia    TEXT NOT NULL,            -- 'YYYY-MM' (mensal) ou 'YYYY-MM-DD' (semanal)
  valor          NUMERIC(14,2) NOT NULL,
  status         TEXT NOT NULL,            -- pago | recebido
  baixado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (recorrencia_id, competencia)
);

-- Seed das recorrências confirmadas (07/12/2026) — datas informadas pelo Herik.
INSERT INTO fin_recorrencias (chave, descricao, tipo, categoria, negocio, valor, frequencia, dia_mes, dia_semana, observacao) VALUES
  ('aluguel',    'Aluguel pessoal',       'despesa', 'aluguel', 'pessoal',   6800, 'mensal',  2,  NULL, 'vence todo dia 02'),
  ('cartao',     'Cartões antigos',       'despesa', 'cartao',  'pessoal',   5000, 'mensal',  26, NULL, 'vence todo dia 26; ~4 meses restantes'),
  ('pro_labore', 'Pró-labore Truckfort',  'receita', 'pro_labore','truckfort', 2000, 'semanal', NULL, 5, 'R$ 2.000 toda sexta; mês = nº de sextas')
ON CONFLICT (chave) DO NOTHING;

-- Aluguel de dezembro já foi pago em 02/12/2026 (informado) — baixa seed, evita cobrança duplicada.
INSERT INTO fin_recorrencia_baixa (recorrencia_id, competencia, valor, status)
  SELECT id, '2026-12', 6800, 'pago' FROM fin_recorrencias WHERE chave='aluguel'
ON CONFLICT (recorrencia_id, competencia) DO NOTHING;

-- Log de execução/envio das rotinas proativas (diário/semanal/mensal) — evidência e dedupe.
CREATE TABLE IF NOT EXISTS fin_rotina_log (
  id         BIGSERIAL PRIMARY KEY,
  tipo       TEXT NOT NULL,        -- diario | semanal | mensal
  enviado    BOOLEAN NOT NULL DEFAULT FALSE,
  pulado     BOOLEAN NOT NULL DEFAULT FALSE,
  detalhe    TEXT,
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fin_rotina_log ON fin_rotina_log (tipo, criado_em DESC);

CREATE TABLE IF NOT EXISTS fin_dividas (
  id            BIGSERIAL PRIMARY KEY,
  nome          TEXT UNIQUE NOT NULL,
  principal     NUMERIC(14,2),
  juros_mes_pct NUMERIC(6,2),
  pagamento_mes NUMERIC(14,2),
  status        TEXT NOT NULL DEFAULT 'ativa',     -- ativa | quitada | renegociada
  prioridade    INT NOT NULL DEFAULT 0,
  classificacao TEXT NOT NULL DEFAULT 'informada',
  observacao    TEXT,
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT now(),
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===== SEED do diagnóstico (06/12/2026) — idempotente. Valores INFORMADOS/META/A RECEBER, não confirmados. =====
INSERT INTO fin_negocios (slug, nome, tipo, ativo) VALUES
  ('pessoal',           'Financeiro Pessoal',  'pessoal',      TRUE),
  ('truckfort',         'Truckfort',           'empresarial',  TRUE),
  ('rdtruck',           'RD Truck',            'empresarial',  TRUE),
  ('um_entretenimento', 'UM Entretenimento',   'empresarial',  TRUE),
  ('hdigital',          'HDigital',            'empresarial',  TRUE),
  ('transporte',        'Transporte',          'empresarial',  FALSE)
ON CONFLICT (slug) DO NOTHING;

-- Metas pessoais de renda 2027 (Jan 40k, +20k/mês).
INSERT INTO fin_metas (escopo, ano, mes, tipo, valor, observacao) VALUES
  ('pessoal',2027,1,'renda',40000,'meta ambiciosa, não garantida'),
  ('pessoal',2027,2,'renda',60000,'meta ambiciosa'),
  ('pessoal',2027,3,'renda',80000,'meta ambiciosa'),
  ('pessoal',2027,4,'renda',100000,'meta ambiciosa'),
  ('pessoal',2027,5,'renda',120000,'meta ambiciosa'),
  ('pessoal',2027,6,'renda',140000,'meta ambiciosa'),
  ('pessoal',2027,7,'renda',160000,'meta ambiciosa'),
  ('pessoal',2027,8,'renda',180000,'meta ambiciosa'),
  ('pessoal',2027,9,'renda',200000,'meta ambiciosa'),
  ('pessoal',2027,10,'renda',220000,'meta ambiciosa'),
  ('pessoal',2027,11,'renda',240000,'meta ambiciosa'),
  ('pessoal',2027,12,'renda',260000,'meta ambiciosa')
ON CONFLICT (escopo, ano, mes, tipo) DO NOTHING;

-- Dívidas.
INSERT INTO fin_dividas (nome, principal, juros_mes_pct, pagamento_mes, prioridade, classificacao, observacao) VALUES
  ('Dívida prioritária (juros 20%/mês)', 12000, 20, 4500, 1, 'informada', 'pagava ~2500 só de juros; intenção de amortizar; confirmar saldo e condições com credor'),
  ('Cartões antigos', 20000, NULL, 5000, 2, 'informada', 'despesas antigas, ~4 meses restantes; confirmar cronograma')
ON CONFLICT (nome) DO NOTHING;

-- Liquidez inicial e a receber.
INSERT INTO fin_movimentacoes (negocio, direcao, categoria, valor, classificacao, fonte, descricao, ref_data, chave_unica) VALUES
  ('pessoal','saldo_inicial','caixa',14000,'informada','diagnostico','Espécie 4.000 + conta 10.000','2026-12-06','diag:saldo_inicial'),
  ('pessoal','a_receber','sony',30000,'a_receber','diagnostico','Adiantamento Sony (minha parte); não é caixa; verificar condições/impostos','2026-12-06','diag:sony')
ON CONFLICT (chave_unica) DO NOTHING;

-- Plano de despesas pessoais recorrentes (projetadas) — SEM as linhas de dívida (que vivem em fin_dividas), evitando duplicidade. Total 27.100.
INSERT INTO fin_movimentacoes (negocio, direcao, categoria, valor, classificacao, fonte, descricao, ref_data, chave_unica) VALUES
  ('pessoal','despesa','aluguel',6800,'projetada','diagnostico','Aluguel residencial','2026-12-01','diag:desp:aluguel'),
  ('pessoal','despesa','agua',300,'projetada','diagnostico','Água','2026-12-01','diag:desp:agua'),
  ('pessoal','despesa','energia',600,'projetada','diagnostico','Energia elétrica','2026-12-01','diag:desp:energia'),
  ('pessoal','despesa','internet',300,'projetada','diagnostico','Internet','2026-12-01','diag:desp:internet'),
  ('pessoal','despesa','alimentacao',4000,'projetada','diagnostico','Alimentação (faixa 3.000-4.000)','2026-12-01','diag:desp:alimentacao'),
  ('pessoal','despesa','veiculo',3500,'projetada','diagnostico','Locação do veículo + seguro','2026-12-01','diag:desp:veiculo'),
  ('pessoal','despesa','combustivel',600,'projetada','diagnostico','Combustível','2026-12-01','diag:desp:combustivel'),
  ('pessoal','despesa','servicos_pessoais',2000,'projetada','diagnostico','Serviços pessoais e trabalhos eventuais','2026-12-01','diag:desp:servicos'),
  ('pessoal','despesa','lazer',5000,'projetada','diagnostico','Lazer, viagens e festas','2026-12-01','diag:desp:lazer'),
  ('pessoal','despesa','ia',700,'projetada','diagnostico','Inteligência artificial','2026-12-01','diag:desp:ia'),
  ('pessoal','despesa','assinaturas',300,'projetada','diagnostico','Assinaturas gerais','2026-12-01','diag:desp:assinaturas'),
  ('pessoal','despesa','familia',3000,'projetada','diagnostico','Compromissos familiares','2026-12-01','diag:desp:familia')
ON CONFLICT (chave_unica) DO NOTHING;

-- ======================================================================
-- PLANO DE AÇÃO (view "Plano de ação" do painel Ingrid). Tudo do banco.
-- Dois níveis: contexto por negócio (foco/gargalo/meta de dezembro) e
-- a lista de ações com prioridade, prazo e status. A Ingrid lê e cobra.
-- ======================================================================
CREATE TABLE IF NOT EXISTS fin_plano_negocio (
  negocio    TEXT PRIMARY KEY,
  nome       TEXT NOT NULL,
  foco       TEXT,
  gargalo    TEXT,
  meta_dez   TEXT,
  ordem      INT NOT NULL DEFAULT 100
);

CREATE TABLE IF NOT EXISTS fin_plano_acao (
  id          SERIAL PRIMARY KEY,
  negocio     TEXT NOT NULL REFERENCES fin_plano_negocio(negocio) ON DELETE CASCADE,
  acao        TEXT NOT NULL,
  prioridade  TEXT NOT NULL DEFAULT 'media',   -- alta | media | baixa
  prazo       TEXT,                            -- ex.: dez/2026, jan/2027
  status      TEXT NOT NULL DEFAULT 'pendente',-- pendente | andamento | feito
  ordem       INT NOT NULL DEFAULT 100,
  chave_unica TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_plano_acao_neg ON fin_plano_acao (negocio, ordem);

-- Contexto por negócio (plano inicial aprovado 07/12/2026).
INSERT INTO fin_plano_negocio (negocio, nome, foco, gargalo, meta_dez, ordem) VALUES
  ('rdtruck','RD Truck (motor)','Comprar abaixo do mercado e girar rápido.','Capital de giro e tempo entre compra e venda.','Comprar +1 equipamento e montar pipeline para 5+ em janeiro.',1),
  ('infoprodutos','Infoprodutos (HDigital)','Reativar campanhas e validar ROAS antes de escalar.','CAC / ROAS.','Religar campanhas e medir o ROAS real.',2),
  ('fisicos','Produtos físicos (HDigital)','Avaliar o estoque Metafoco antes de anunciar.','Regularização e margem real.','Avaliar estoque e definir o que anunciar.',3),
  ('ml_truckfort','ML Truckfort','Levantar margens reais e participação.','Margem e posicionamento dos anúncios.','Mapear margens e identificar produtos rentáveis.',4),
  ('um','UM Entretenimento','Autossuficiência: cobrir os R$ 10k/mês de custo.','Precisa cobrir os custos antes de gerar renda pessoal.','Prospectar shows e publicidade para cobrir o custo.',5),
  ('divida','Dívida 20%/mês (ralo)','Prioridade absoluta: quitar com a Sony.','Juros de 20%/mês corroem o caixa.','Negociar/iniciar a quitação com a Sony.',6)
ON CONFLICT (negocio) DO NOTHING;

-- Ações iniciais.
INSERT INTO fin_plano_acao (negocio, acao, prioridade, prazo, status, ordem, chave_unica) VALUES
  ('rdtruck','Validar o lucro real por equipamento','alta','dez/2026','pendente',1,'plano:rdtruck:lucro-equip'),
  ('rdtruck','Usar o Espião (Agency) para achar oportunidades de compra','alta','dez/2026','pendente',2,'plano:rdtruck:espiao'),
  ('rdtruck','Comprar +1 equipamento e montar pipeline para 5+ em janeiro','alta','dez/2026','pendente',3,'plano:rdtruck:pipeline'),
  ('rdtruck','Integrar CRM/comercial para compradores e vendedores','media','jan/2027','pendente',4,'plano:rdtruck:crm'),
  ('infoprodutos','Reativar as campanhas','alta','dez/2026','pendente',1,'plano:info:reativar'),
  ('infoprodutos','Validar o ROAS antes de escalar','alta','dez/2026','pendente',2,'plano:info:roas'),
  ('infoprodutos','Melhorar oferta, página e criativo','media','dez/2026','pendente',3,'plano:info:oferta'),
  ('infoprodutos','Automatizar entrega e atendimento','media','jan/2027','pendente',4,'plano:info:automacao'),
  ('fisicos','Avaliar o estoque Metafoco: validade, regularização e margem','alta','dez/2026','pendente',1,'plano:fisicos:estoque'),
  ('fisicos','Pesquisar produtos via Agency','media','dez/2026','pendente',2,'plano:fisicos:pesquisa'),
  ('fisicos','Anunciar no Mercado Livre + TikTok Shop','media','jan/2027','pendente',3,'plano:fisicos:anuncios'),
  ('ml_truckfort','Levantar margens reais e participação','alta','dez/2026','pendente',1,'plano:ml:margens'),
  ('ml_truckfort','Melhorar anúncios e posicionamento','media','dez/2026','pendente',2,'plano:ml:anuncios'),
  ('ml_truckfort','Identificar os produtos mais rentáveis','media','jan/2027','pendente',3,'plano:ml:rentaveis'),
  ('um','Prospectar shows','alta','dez/2026','pendente',1,'plano:um:shows'),
  ('um','Prospectar publicidade para cobrir os R$ 10k/mês','alta','dez/2026','pendente',2,'plano:um:publicidade'),
  ('um','Contar renda pessoal só após custos e participações','baixa','jan/2027','pendente',3,'plano:um:renda-apos-custos'),
  ('divida','Quitar a dívida com a Sony (cada R$ 12k libera ~R$ 2,4k/mês)','alta','dez/2026','pendente',1,'plano:divida:quitar')
ON CONFLICT (chave_unica) DO NOTHING;

-- ======================================================================
-- HISTÓRICO DE ALTERAÇÕES (metas e plano de ação) — auditoria + "desfazer".
-- Registra toda mudança feita pelo WhatsApp, pelo chat do painel ou por clique.
-- ======================================================================
CREATE TABLE IF NOT EXISTS fin_historico (
  id         BIGSERIAL PRIMARY KEY,
  tipo       TEXT NOT NULL,            -- plano | meta
  alvo       TEXT NOT NULL,            -- rótulo legível do que mudou
  ref_id     TEXT,                     -- id da ação ou chave fonte/nivel da meta
  campo      TEXT,                     -- status | minima | alta | maxima
  de         TEXT,
  para       TEXT,
  origem     TEXT NOT NULL DEFAULT 'painel', -- whatsapp | chat | painel
  desfeito   BOOLEAN NOT NULL DEFAULT FALSE,
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fin_historico_data ON fin_historico (criado_em DESC);
