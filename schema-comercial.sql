-- =====================================================================
-- CRM — Inteligência Comercial (engrenagem de oportunidades)
-- ADITIVO: só CRIA coisas novas (IF NOT EXISTS). NÃO altera nem apaga o que já existe.
-- Escalável: serve para baús/siders hoje e carretas, peças, lonas, reformas depois
-- (o segmento é o campo `categoria`; as características ficam em `specs` JSONB).
-- Match é feito por SQL (consulta ao banco), sem gastar tokens de IA.
-- Rode depois do schema.sql. Pode rodar de novo com segurança.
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
  -- resultado (preenchido à mão por enquanto; vem do ERP no futuro)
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
-- MATCH comprador × vendedor — tudo por SQL (sem IA).
-- Casa quando: mesma categoria, comprimento compatível (±0,5 m),
-- preço pedido dentro da faixa do comprador, e dá pontos extras por
-- mesma região e urgência. Score 0–100, com justificativa e dados faltantes.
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
    -- compatibilidade de preço: pedido cabe na faixa (faixa aberta conta como compatível)
    (v.preco_pedido IS NULL
       OR ((c.preco_min IS NULL OR v.preco_pedido >= c.preco_min)
       AND (c.preco_max IS NULL OR v.preco_pedido <= c.preco_max))) AS preco_ok,
    -- compatibilidade de comprimento: ±0,5 m (ou faltando = tolerado, mas marcado)
    (c.specs->>'comprimento_m' IS NULL OR v.specs->>'comprimento_m' IS NULL
       OR abs((c.specs->>'comprimento_m')::numeric - (v.specs->>'comprimento_m')::numeric) <= 0.5) AS comp_ok,
    (c.regiao_uf IS NOT NULL AND c.regiao_uf = v.regiao_uf) AS mesma_uf
  FROM equip_itens c
  JOIN equip_itens v
    ON c.papel='comprador' AND v.papel='vendedor'
   AND c.categoria = v.categoria
  WHERE c.status NOT IN ('ganho','perdido')
    AND v.status NOT IN ('ganho','perdido')
)
SELECT
  comprador_id, vendedor_id, categoria, comprador_contato, vendedor_contato,
  preco_pedido, preco_min, preco_max, uf_comprador, uf_vendedor, comp_c, comp_v,
  -- SCORE 0–100 (regras simples, explicáveis)
  LEAST(100,
      (CASE WHEN preco_ok THEN 40 ELSE 0 END)
    + (CASE WHEN comp_ok THEN 30 ELSE 0 END)
    + (CASE WHEN mesma_uf THEN 20 ELSE 0 END)
    + (CASE WHEN urg_comprador='alta' THEN 10 WHEN urg_comprador='media' THEN 5 ELSE 0 END)
  ) AS score,
  -- JUSTIFICATIVA (por que casou)
  concat_ws(' · ',
    'categoria igual',
    CASE WHEN preco_ok THEN 'preço dentro da faixa' ELSE 'preço FORA da faixa' END,
    CASE WHEN comp_ok THEN 'comprimento compatível' ELSE 'comprimento diferente' END,
    CASE WHEN mesma_uf THEN 'mesma UF' ELSE 'UF diferente' END
  ) AS justificativa,
  -- INFORMAÇÕES FALTANTES (o que precisa confirmar)
  nullif(trim(concat_ws(', ',
    CASE WHEN comp_c IS NULL THEN 'comprimento do comprador' END,
    CASE WHEN comp_v IS NULL THEN 'comprimento do vendedor' END,
    CASE WHEN preco_pedido IS NULL THEN 'preço pedido' END,
    CASE WHEN preco_min IS NULL AND preco_max IS NULL THEN 'faixa de preço do comprador' END,
    CASE WHEN uf_comprador IS NULL THEN 'região do comprador' END,
    CASE WHEN uf_vendedor IS NULL THEN 'região do vendedor' END
  )), '') AS faltando,
  -- PRÓXIMA AÇÃO recomendada
  CASE
    WHEN preco_ok AND comp_ok THEN 'Direcionar ao Henrique: casar comprador e vendedor'
    WHEN NOT preco_ok THEN 'Confirmar preço/negociar faixa antes de casar'
    ELSE 'Confirmar medidas antes de casar'
  END AS proxima_acao
FROM pares
WHERE preco_ok OR comp_ok;   -- mostra pares com pelo menos uma compatibilidade forte
