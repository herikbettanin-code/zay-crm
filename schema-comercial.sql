-- =====================================================================
-- CRM — Inteligência Comercial (engrenagem de oportunidades) — v2
-- ADITIVO: só CRIA coisas novas (IF NOT EXISTS). NÃO altera nem apaga o que já existe.
-- Escalável: serve para baús/siders hoje e carretas, peças, lonas, reformas depois
-- (o segmento é o campo `categoria`; as características ficam em `specs` JSONB).
-- Match e inteligência feitos por SQL (consulta ao banco), sem gastar tokens de IA.
-- Rode depois do schema.sql. Pode rodar de novo com segurança (idempotente).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Itens de interesse: o que cada contato QUER COMPRAR ou TEM PARA VENDER.
-- Um comprador e um vendedor são duas linhas aqui; o match cruza as duas.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS equip_itens (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  contato_id     BIGINT REFERENCES contatos(id) ON DELETE SET NULL,
  empresa_id     BIGINT REFERENCES empresas(id) ON DELETE SET NULL,
  negocio_id     BIGINT REFERENCES negocios(id) ON DELETE SET NULL,
  papel          TEXT NOT NULL,                 -- comprador | vendedor
  categoria      TEXT NOT NULL,                 -- bau_sider | bau_aluminio | carreta | peca | lona | reforma | equip_novo ...
  specs          JSONB NOT NULL DEFAULT '{}',   -- {comprimento_m, ano, modelo, eixos, estado, ...} — flexível por categoria
  -- comercial
  preco_min      NUMERIC(14,2),                 -- comprador: piso da faixa que aceita pagar
  preco_max      NUMERIC(14,2),                 -- comprador: teto da faixa
  preco_pedido   NUMERIC(14,2),                 -- vendedor: quanto pede
  regiao_uf      TEXT,
  regiao_cidade  TEXT,
  urgencia       TEXT,                          -- baixa | media | alta
  condicoes      TEXT[] NOT NULL DEFAULT '{}',  -- a_vista | consignacao | troca | financiamento
  -- controle do funil
  status         TEXT NOT NULL DEFAULT 'novo',  -- novo | qualificado | em_match | direcionado | negociacao | ganho | perdido
  origem         TEXT,                          -- campanha/anúncio de onde veio
  objecao        TEXT,
  motivo_perda   TEXT,
  -- resultado rápido (a operação detalhada fica em equip_operacoes)
  valor_negociado NUMERIC(14,2),
  custo          NUMERIC(14,2),
  margem         NUMERIC(14,2),
  -- qualidade do dado: dado dito pelo cliente começa NÃO verificado.
  -- Regras/preços de referência NUNCA mudam por dado não verificado.
  verificado     BOOLEAN NOT NULL DEFAULT FALSE,
  criado_por     TEXT NOT NULL DEFAULT 'ia',    -- ia | humano
  criado_em      TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_equip_papel_cat ON equip_itens (papel, categoria, status);
CREATE INDEX IF NOT EXISTS idx_equip_regiao ON equip_itens (regiao_uf);
CREATE INDEX IF NOT EXISTS idx_equip_comprimento ON equip_itens (((specs->>'comprimento_m')::numeric));

DROP TRIGGER IF EXISTS trg_equip_itens_upd ON equip_itens;
CREATE TRIGGER trg_equip_itens_upd BEFORE UPDATE ON equip_itens
  FOR EACH ROW EXECUTE FUNCTION set_atualizado_em();

-- ---------------------------------------------------------------------
-- Preços de referência de mercado — DEFINIDOS POR HUMANO (Herik/Henrique).
-- Servem para detectar "oportunidade abaixo do mercado".
-- Nunca são alterados automaticamente por dado de cliente.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS equip_precos_ref (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  categoria     TEXT NOT NULL,
  comprimento_m NUMERIC,                        -- opcional: referência por tamanho
  ano_min       INT,
  ano_max       INT,
  estado        TEXT,                           -- opcional
  preco_mercado NUMERIC(14,2) NOT NULL,
  definido_por  TEXT NOT NULL DEFAULT 'humano', -- sempre humano
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_precoref_cat ON equip_precos_ref (categoria);

-- ---------------------------------------------------------------------
-- CRITÉRIOS de compatibilidade por categoria (obrigatório × flexível).
-- Diz, para cada categoria, quais campos são OBRIGATÓRIOS (incompatível
-- bloqueia o direcionamento) e quais são FLEXÍVEIS (só pedem confirmação).
-- `tolerancia` vale para campos numéricos (ex.: comprimento ±0,5 m).
-- Definido por humano; a IA não cria critério sozinha.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS equip_criterios (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  categoria     TEXT NOT NULL,
  campo         TEXT NOT NULL,                  -- comprimento_m | preco | regiao | ano | estado ...
  obrigatorio   BOOLEAN NOT NULL DEFAULT FALSE,
  tolerancia    NUMERIC,                        -- para campos numéricos (ex. 0.5)
  observacao    TEXT,
  UNIQUE (categoria, campo)
);

-- Semente de critérios dos baús (idempotente). Comprimento é OBRIGATÓRIO
-- (medida errada não casa); preço e região são FLEXÍVEIS (confirmar).
INSERT INTO equip_criterios (categoria, campo, obrigatorio, tolerancia, observacao) VALUES
 ('bau_sider',    'comprimento_m', TRUE,  0.5, 'Medida define o encaixe; diferença > 0,5 m não casa.'),
 ('bau_sider',    'preco',         FALSE, NULL, 'Flexível: dá para negociar dentro de uma faixa.'),
 ('bau_sider',    'regiao',        FALSE, NULL, 'Flexível: frete pode viabilizar outra UF.'),
 ('bau_aluminio', 'comprimento_m', TRUE,  0.5, 'Medida define o encaixe; diferença > 0,5 m não casa.'),
 ('bau_aluminio', 'preco',         FALSE, NULL, 'Flexível: dá para negociar dentro de uma faixa.'),
 ('bau_aluminio', 'regiao',        FALSE, NULL, 'Flexível: frete pode viabilizar outra UF.')
ON CONFLICT (categoria, campo) DO NOTHING;

-- ---------------------------------------------------------------------
-- Resultados do Agency Machine (entrada padronizada e simples).
-- Importação manual/estruturada por enquanto (sem integração complexa).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS am_resultados (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo          TEXT NOT NULL,                  -- pesquisa | concorrente | referencia_anuncio | criativo | campanha | oportunidade
  categoria     TEXT,
  hipotese      TEXT,                           -- hipótese comercial por trás
  conteudo      JSONB NOT NULL DEFAULT '{}',    -- dados estruturados do que o AM produziu
  resultado     JSONB,                          -- métricas/resultado quando houver
  origem        TEXT,                           -- qual agente/skill do AM gerou
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_am_tipo ON am_resultados (tipo, categoria, criado_em);

-- ---------------------------------------------------------------------
-- OPERAÇÕES — a economia de cada negócio (margem estimada × realizada).
-- Lucro líquido = venda − TODOS os custos (compra, reforma, transporte,
-- impostos, comissão, outras). NUNCA venda − compra.
-- Liga à campanha/criativo que originou (aprendizado de marketing).
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS equip_operacoes (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  negocio_id         BIGINT REFERENCES negocios(id) ON DELETE SET NULL,
  comprador_item_id  BIGINT REFERENCES equip_itens(id) ON DELETE SET NULL,
  vendedor_item_id   BIGINT REFERENCES equip_itens(id) ON DELETE SET NULL,
  categoria          TEXT,
  tipo               TEXT,                       -- intermediacao | consignacao | compra_revenda | reforma_revenda | compra_direta
  -- ESTIMADO
  valor_compra_est   NUMERIC(14,2) NOT NULL DEFAULT 0,
  custo_reforma_est  NUMERIC(14,2) NOT NULL DEFAULT 0,
  transporte_est     NUMERIC(14,2) NOT NULL DEFAULT 0,
  impostos_est       NUMERIC(14,2) NOT NULL DEFAULT 0,
  comissao_est       NUMERIC(14,2) NOT NULL DEFAULT 0,
  outras_desp_est    NUMERIC(14,2) NOT NULL DEFAULT 0,
  valor_venda_est    NUMERIC(14,2) NOT NULL DEFAULT 0,
  -- REALIZADO (NULL enquanto não acontece)
  valor_compra_real  NUMERIC(14,2),
  custo_reforma_real NUMERIC(14,2),
  transporte_real    NUMERIC(14,2),
  impostos_real      NUMERIC(14,2),
  comissao_real      NUMERIC(14,2),
  outras_desp_real   NUMERIC(14,2),
  valor_venda_real   NUMERIC(14,2),
  -- marketing / aprendizado
  origem_campanha    TEXT,
  origem_criativo    TEXT,
  status             TEXT NOT NULL DEFAULT 'estimativa', -- estimativa | em_andamento | concluida | cancelada
  observacao         TEXT,
  criado_em          TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_oper_status ON equip_operacoes (status, categoria);
CREATE INDEX IF NOT EXISTS idx_oper_campanha ON equip_operacoes (origem_campanha);

DROP TRIGGER IF EXISTS trg_equip_oper_upd ON equip_operacoes;
CREATE TRIGGER trg_equip_oper_upd BEFORE UPDATE ON equip_operacoes
  FOR EACH ROW EXECUTE FUNCTION set_atualizado_em();

-- ---------------------------------------------------------------------
-- MATCH comprador × vendedor — tudo por SQL (sem IA).
-- Usa equip_criterios: comprimento OBRIGATÓRIO (±tolerância) para baús.
-- situacao:
--   'qualificada' = obrigatórios confirmados E compatíveis E preço na faixa → pode direcionar
--   'a_confirmar' = obrigatórios ok mas falta confirmar algo (medida ausente, preço fora/flexível)
--   'incompativel' = obrigatório comprovadamente diferente → NÃO direciona (fica fora da view)
-- A view só devolve 'qualificada' e 'a_confirmar' (incompatível não vira oportunidade).
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW equip_matches AS
WITH pares AS (
  SELECT
    c.id AS comprador_id, v.id AS vendedor_id, c.categoria,
    c.contato_id AS comprador_contato, v.contato_id AS vendedor_contato,
    v.preco_pedido, c.preco_min, c.preco_max,
    c.regiao_uf AS uf_comprador, v.regiao_uf AS uf_vendedor,
    (c.specs->>'comprimento_m')::numeric AS comp_c,
    (v.specs->>'comprimento_m')::numeric AS comp_v,
    c.urgencia AS urg_comprador,
    -- comprimento é obrigatório nesta categoria?
    COALESCE(cr.obrigatorio, FALSE) AS comp_obrigatorio,
    COALESCE(cr.tolerancia, 0.5)   AS comp_tol,
    -- preço cabe na faixa (faixa aberta conta como compatível)
    (v.preco_pedido IS NULL
       OR ((c.preco_min IS NULL OR v.preco_pedido >= c.preco_min)
       AND (c.preco_max IS NULL OR v.preco_pedido <= c.preco_max))) AS preco_ok,
    -- medidas presentes dos dois lados?
    (c.specs->>'comprimento_m' IS NOT NULL AND v.specs->>'comprimento_m' IS NOT NULL) AS comp_ambos,
    (c.regiao_uf IS NOT NULL AND c.regiao_uf = v.regiao_uf) AS mesma_uf
  FROM equip_itens c
  JOIN equip_itens v
    ON c.papel='comprador' AND v.papel='vendedor'
   AND c.categoria = v.categoria
  LEFT JOIN equip_criterios cr
    ON cr.categoria = c.categoria AND cr.campo = 'comprimento_m'
  WHERE c.status NOT IN ('ganho','perdido')
    AND v.status NOT IN ('ganho','perdido')
), avaliados AS (
  SELECT p.*,
    -- comprimento comprovadamente compatível (ambos presentes e dentro da tolerância)
    (comp_ambos AND abs(comp_c - comp_v) <= comp_tol) AS comp_confirmado,
    -- comprimento comprovadamente DIFERENTE (ambos presentes e fora da tolerância)
    (comp_ambos AND abs(comp_c - comp_v) >  comp_tol) AS comp_incompativel
  FROM pares p
), classificados AS (
  SELECT a.*,
    CASE
      WHEN comp_obrigatorio AND comp_incompativel THEN 'incompativel'
      WHEN comp_confirmado AND preco_ok           THEN 'qualificada'
      ELSE 'a_confirmar'
    END AS situacao
  FROM avaliados a
)
SELECT
  comprador_id, vendedor_id, categoria, comprador_contato, vendedor_contato,
  preco_pedido, preco_min, preco_max, uf_comprador, uf_vendedor, comp_c, comp_v,
  situacao,
  -- SCORE 0–100 (regras simples, explicáveis)
  LEAST(100,
      (CASE WHEN preco_ok THEN 40 ELSE 0 END)
    + (CASE WHEN comp_confirmado THEN 30 WHEN NOT comp_ambos THEN 10 ELSE 0 END)
    + (CASE WHEN mesma_uf THEN 20 ELSE 0 END)
    + (CASE WHEN urg_comprador='alta' THEN 10 WHEN urg_comprador='media' THEN 5 ELSE 0 END)
  ) AS score,
  -- JUSTIFICATIVA (por que casou / o que falta)
  concat_ws(' · ',
    'categoria igual',
    CASE WHEN comp_confirmado THEN 'comprimento compatível'
         WHEN NOT comp_ambos  THEN 'comprimento a confirmar'
         ELSE 'comprimento diferente' END,
    CASE WHEN preco_ok THEN 'preço dentro da faixa' ELSE 'preço a confirmar' END,
    CASE WHEN mesma_uf THEN 'mesma UF' ELSE 'UF diferente (ver frete)' END
  ) AS justificativa,
  -- INFORMAÇÕES FALTANTES (o que precisa confirmar)
  nullif(trim(both ', ' FROM concat_ws(', ',
    CASE WHEN comp_c IS NULL THEN 'comprimento do comprador' END,
    CASE WHEN comp_v IS NULL THEN 'comprimento do vendedor' END,
    CASE WHEN preco_pedido IS NULL THEN 'preço pedido' END,
    CASE WHEN preco_min IS NULL AND preco_max IS NULL THEN 'faixa de preço do comprador' END,
    CASE WHEN uf_comprador IS NULL THEN 'região do comprador' END,
    CASE WHEN uf_vendedor IS NULL THEN 'região do vendedor' END
  )), '') AS faltando,
  -- PRÓXIMA AÇÃO recomendada
  CASE
    WHEN situacao='qualificada' THEN 'Direcionar ao Henrique: casar comprador e vendedor'
    WHEN NOT comp_ambos        THEN 'Confirmar medidas antes de casar'
    WHEN NOT preco_ok          THEN 'Confirmar/negociar preço antes de casar'
    ELSE 'Confirmar dados antes de casar'
  END AS proxima_acao
FROM classificados
WHERE situacao <> 'incompativel';   -- incompatível NÃO vira oportunidade

-- ---------------------------------------------------------------------
-- MARGEM por operação — lucro líquido = venda − TODOS os custos.
-- Expõe também `dif_compra_venda` só para DEIXAR CLARO que isso NÃO é lucro.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_operacoes_margem AS
SELECT o.id, o.negocio_id, o.categoria, o.tipo, o.status,
       o.origem_campanha, o.origem_criativo,
       -- custo total estimado (soma de TODAS as despesas)
       (o.valor_compra_est + o.custo_reforma_est + o.transporte_est
        + o.impostos_est + o.comissao_est + o.outras_desp_est) AS custo_total_est,
       o.valor_venda_est,
       -- LUCRO LÍQUIDO ESTIMADO = venda − custo total
       (o.valor_venda_est
        - (o.valor_compra_est + o.custo_reforma_est + o.transporte_est
           + o.impostos_est + o.comissao_est + o.outras_desp_est)) AS lucro_liquido_est,
       -- custo total realizado (NULL se nada realizado ainda)
       CASE WHEN o.valor_venda_real IS NULL THEN NULL ELSE
         (COALESCE(o.valor_compra_real,0) + COALESCE(o.custo_reforma_real,0) + COALESCE(o.transporte_real,0)
          + COALESCE(o.impostos_real,0) + COALESCE(o.comissao_real,0) + COALESCE(o.outras_desp_real,0))
       END AS custo_total_real,
       o.valor_venda_real,
       -- LUCRO LÍQUIDO REALIZADO = venda real − custo total real
       CASE WHEN o.valor_venda_real IS NULL THEN NULL ELSE
         (o.valor_venda_real
          - (COALESCE(o.valor_compra_real,0) + COALESCE(o.custo_reforma_real,0) + COALESCE(o.transporte_real,0)
             + COALESCE(o.impostos_real,0) + COALESCE(o.comissao_real,0) + COALESCE(o.outras_desp_real,0)))
       END AS lucro_liquido_real,
       -- só informativo: diferença bruta compra→venda (NÃO é o lucro)
       (o.valor_venda_est - o.valor_compra_est) AS dif_compra_venda_est
FROM equip_operacoes o;

-- ---------------------------------------------------------------------
-- DEMANDA — quantos compradores × vendedores por categoria/medida/região.
-- Base da inteligência de demanda que alimenta o Agency Machine.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_demanda AS
SELECT
  categoria,
  (specs->>'comprimento_m')::numeric AS comprimento_m,
  regiao_uf,
  count(*) FILTER (WHERE papel='comprador' AND status NOT IN ('ganho','perdido')) AS compradores,
  count(*) FILTER (WHERE papel='vendedor' AND status NOT IN ('ganho','perdido')) AS vendedores
FROM equip_itens
GROUP BY categoria, (specs->>'comprimento_m')::numeric, regiao_uf;

-- Recomendações de demanda: onde há procura sem oferta suficiente.
-- Gera a frase pronta para virar tarefa do Agency Machine (pesquisa + campanha).
-- Gargalo = pelo menos 2 compradores e nenhum vendedor (configurável).
CREATE OR REPLACE VIEW v_demanda_recomendacao AS
SELECT
  categoria, comprimento_m, regiao_uf, compradores, vendedores,
  (compradores - vendedores) AS deficit,
  concat(
    compradores, ' comprador(es) para ', categoria,
    CASE WHEN comprimento_m IS NOT NULL THEN ' ' || comprimento_m || 'm' ELSE '' END,
    CASE WHEN regiao_uf IS NOT NULL THEN ' em ' || regiao_uf ELSE '' END,
    ' e ', vendedores, ' vendedor(es) disponível(is). ',
    'Recomendação: pesquisar fornecedores e preparar campanha para captar vendedores.'
  ) AS recomendacao
FROM v_demanda
WHERE compradores >= 2 AND vendedores = 0
ORDER BY compradores DESC, deficit DESC;

-- ---------------------------------------------------------------------
-- MARKETING / aprendizado — de onde vêm os leads e os resultados.
-- v_marketing_origem: volume e qualificação por origem (campanha/anúncio).
-- v_marketing_resultado: lucro líquido realizado por campanha (atribuição).
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW v_marketing_origem AS
SELECT
  origem,
  count(*) AS leads,
  count(*) FILTER (WHERE papel='comprador') AS compradores,
  count(*) FILTER (WHERE papel='vendedor')  AS vendedores,
  count(*) FILTER (WHERE status IN ('qualificado','em_match','direcionado','negociacao','ganho')) AS qualificados,
  count(*) FILTER (WHERE status='ganho') AS ganhos
FROM equip_itens
WHERE origem IS NOT NULL
GROUP BY origem
ORDER BY qualificados DESC, leads DESC;

CREATE OR REPLACE VIEW v_marketing_resultado AS
SELECT
  COALESCE(origem_campanha,'(sem campanha)') AS campanha,
  count(*) AS operacoes,
  sum(valor_venda_real) AS venda_real_total,
  sum(lucro_liquido_real) AS lucro_liquido_real_total,
  sum(lucro_liquido_est)  AS lucro_liquido_est_total
FROM v_operacoes_margem
GROUP BY COALESCE(origem_campanha,'(sem campanha)')
ORDER BY lucro_liquido_real_total DESC NULLS LAST;

-- ---------------------------------------------------------------------
-- INTEGRAÇÃO COM O AGENCY MACHINE (recebimento automático de pacotes).
-- am_pacotes: um registro por pacote JSON lido do AM. Controle de
-- duplicidade por `id` do pacote E por `sha256` do conteúdo. A confirmação
-- definitiva ('recebido') só é gravada após o cadastro no CRM dar certo.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS am_pacotes (
  id            TEXT PRIMARY KEY,               -- id do pacote (ex.: am-20261201-0001)
  sha256        TEXT NOT NULL,                  -- hash do arquivo (dedup por conteúdo)
  tipo          TEXT,                           -- oportunidades | demanda | status | ...
  origem        TEXT,                           -- agency-machine | zay
  status        TEXT NOT NULL,                  -- recebido | rejeitado | duplicado
  itens         INT NOT NULL DEFAULT 0,
  ids_crm       JSONB NOT NULL DEFAULT '[]',    -- ids de equip_itens cadastrados
  erros         JSONB NOT NULL DEFAULT '[]',    -- quando rejeitado
  arquivo       TEXT,                           -- nome do arquivo de origem
  recebido_em   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_am_pacotes_sha ON am_pacotes (sha256);
CREATE INDEX IF NOT EXISTS idx_am_pacotes_status ON am_pacotes (status, recebido_em);

-- ---------------------------------------------------------------------
-- NOTIFICAÇÕES / APROVAÇÕES (base da central; entrega pelo WhatsApp depois).
-- Cada notificação tem histórico, status, prioridade e a tarefa de origem.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notificacoes (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  categoria       TEXT NOT NULL,                -- oportunidade | tarefa_concluida | criativo_para_aprovacao | resultado_campanha | problema_operacional
  prioridade      TEXT NOT NULL DEFAULT 'normal', -- urgente | alta | normal | baixa
  urgencia        TEXT,                         -- agora | hoje | resumo_diario (do contrato)
  titulo          TEXT NOT NULL,
  mensagem        TEXT NOT NULL,                -- texto pronto pro WhatsApp (sem markdown)
  status          TEXT NOT NULL DEFAULT 'nova', -- nova | enviada | lida | respondida | arquivada
  requer_resposta BOOLEAN NOT NULL DEFAULT FALSE,
  opcoes_resposta JSONB NOT NULL DEFAULT '[]',
  anexos          JSONB NOT NULL DEFAULT '[]',
  origem_tarefa   TEXT,                         -- id da tarefa/pacote que originou (rastreio)
  referente_a     TEXT,                         -- id do item/oportunidade de origem
  canal           TEXT NOT NULL DEFAULT 'whatsapp',
  resposta        JSONB,                        -- {opcao, comentario, em}
  historico       JSONB NOT NULL DEFAULT '[]',  -- [{em, por, acao, detalhe}]
  negocio_id      BIGINT REFERENCES negocios(id) ON DELETE SET NULL,
  equip_item_id   BIGINT REFERENCES equip_itens(id) ON DELETE SET NULL,
  criado_em       TIMESTAMPTZ NOT NULL DEFAULT now(),
  atualizado_em   TIMESTAMPTZ NOT NULL DEFAULT now(),
  enviada_em      TIMESTAMPTZ,
  respondida_em   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_notif_status ON notificacoes (status, prioridade, criado_em DESC);
CREATE INDEX IF NOT EXISTS idx_notif_categoria ON notificacoes (categoria, criado_em DESC);

DROP TRIGGER IF EXISTS trg_notificacoes_upd ON notificacoes;
CREATE TRIGGER trg_notificacoes_upd BEFORE UPDATE ON notificacoes
  FOR EACH ROW EXECUTE FUNCTION set_atualizado_em();
