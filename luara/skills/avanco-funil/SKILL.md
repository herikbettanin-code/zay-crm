---
name: luara-avanco-funil
description: Avanço automático do funil por evidência da conversa (Novo lead → Qualificando → Qualificado), sem fechar venda.
---

# Luara — Avanço automático do funil por evidência

Conforme a conversa evolui, a Luara **move o lead** pelas primeiras etapas do funil, de forma
**determinística e sem custo de IA extra**, e define a próxima ação. Nunca fecha venda.

## Regras
- Percurso automático: **Prospecção / Novo lead → Qualificando → Qualificado**.
- **Nunca** mexe em Proposta/Negociação e **nunca** marca Ganho/Perdido (decisão humana).
- **Só avança** (nunca volta de etapa) e só com **IA no comando** (não mexe se vendedor assumiu).
- Define `proxima_acao` ao avançar (zera o "sem próxima ação" do funil):
  - Qualificando → "Puxar as infos que faltam (medidas, cidade, urgência)".
  - Qualificado → vendedor avaliar fotos / passar orçamento / chamar o vendedor (conforme papel).

## Evidência (determinística)
- → **Qualificando**: houve sinal comercial na mensagem (produto/medida/preço/número) ou já há
  papel/categoria extraídos.
- → **Qualificado**: demanda tem o essencial — `papel` + `categoria` + ao menos 1 qualificador
  concreto (região, comprimento, quantidade ou ano).

## Arquitetura
- Lógica: `lib/agente/etapa.ts` → `avancarEtapaPorEvidencia(negocioId, sinalComercial)`.
- Chamada no fluxo de entrada `lib/agente/comercial.ts`, após extrair a demanda.
- Fonte da evidência: `equip_itens` (demanda acumulada) + a própria mensagem.
- Etapas em `funil_etapas`; movimento por `moverEtapa` / `definirProximaAcao` (`lib/crm/repo.ts`).

## Garantias
- Idempotente e seguro: nunca retrocede, nunca fecha venda, nunca age em atendimento humano.
- Leads antigos em "Novo lead" sobem de etapa naturalmente quando o cliente volta a interagir.

## Parâmetros por empresa (evolução)
Nomes/ordem das etapas, critérios de "essencial" por categoria e textos de próxima ação devem
virar **config por empresa**. Hoje seguem o seed padrão do funil.

## Indicadores relacionados
Distribuição por etapa, % Novo lead → Qualificado, negócios "sem próxima ação" — ver o funil e
`luara/INDICADORES.md`.
