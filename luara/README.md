# Luara — Biblioteca de Inteligência Comercial (proprietária)

Esta pasta é a **base de conhecimento proprietária** do produto comercial **Luara**: cada
funcionalidade comercial relevante é documentada aqui, versionada no GitHub privado, e —
quando aplicável — descrita como **skill reutilizável e parametrizável** (pasta `skills/`).

O objetivo é que o conhecimento **não dependa de conversas** nem de skills internas de
terceiros: o repositório é a fonte da verdade.

## Índice
- [`ARQUITETURA-SAAS.md`](./ARQUITETURA-SAAS.md) — arquitetura técnica e plano do produto Luara
  como SaaS independente (multiempresa), reaproveitamento, etapas até os 5 primeiros clientes.
- [`DIRETRIZ.md`](./DIRETRIZ.md) — diretriz permanente de desenvolvimento da Luara (processo,
  padrões e gates obrigatórios antes de ativar clientes externos).
- [`AVALIACAO-PAGAMENTOS-WHATSAPP.md`](./AVALIACAO-PAGAMENTOS-WHATSAPP.md) — comparativo de
  gateways de pagamento e custos/requisitos do WhatsApp oficial (pesquisado em 07/12/2026).
- [`SEQUENCIA-EXECUCAO.md`](./SEQUENCIA-EXECUCAO.md) — sequência de execução para começar amanhã.
- [`INDICADORES.md`](./INDICADORES.md) — indicadores comerciais (definições + como medir).
- `conhecimento/` — inteligência comercial (o diferencial): metodologia de vendas, pacotes de
  conhecimento por segmento e exemplos.
  - [`METODOLOGIA-VENDAS.md`](./conhecimento/METODOLOGIA-VENDAS.md)
  - [`PACOTES-SEGMENTO.md`](./conhecimento/PACOTES-SEGMENTO.md) + `conhecimento/segmentos/`
- `skills/` — skills proprietárias, parametrizáveis por empresa:
  - [`skills/reaquecimento/SKILL.md`](./skills/reaquecimento/SKILL.md) — follow-up de conversas paradas.
  - [`skills/qualificacao-comercial/SKILL.md`](./skills/qualificacao-comercial/SKILL.md) — como a Luara atende e qualifica.
  - [`skills/avanco-funil/SKILL.md`](./skills/avanco-funil/SKILL.md) — avanço automático do funil por evidência.

## Como esta biblioteca cresce
Toda nova funcionalidade comercial relevante segue a [diretriz](./DIRETRIZ.md): é documentada
aqui, vira skill quando fizer sentido, ganha parâmetros por empresa, e seus indicadores entram
em `INDICADORES.md`. Ver a diretriz para o passo a passo e os gates de ativação.
