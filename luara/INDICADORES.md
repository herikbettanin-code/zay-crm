# Indicadores comerciais da Luara

Indicadores registrados **separadamente**, conforme a diretriz. Abaixo, a definição de cada um,
a origem do dado e como medir hoje. Onde o dado cumulativo ainda não é registrado, está marcado
como **(precisa de adição)** — ver "Log append-only" no fim.

Tabelas usadas: `crm_seguimentos`, `interacoes`, `negocios`, `funil_etapas`, `equip_itens`.

## 1. Mensagens de reaquecimento enviadas
Quantas mensagens de follow-up a Luara disparou.
- Hoje (episódio atual por negócio): `SELECT count(*) FROM crm_seguimentos WHERE ultima_em IS NOT NULL;`
- Cumulativo preciso ao longo do tempo: **(precisa de adição)** — log append-only.

## 2. Clientes que responderam (ao reaquecimento)
Cliente voltou a falar depois de um reaquecimento = oportunidade recuperada no 1º nível.
- `SELECT count(*) FROM crm_seguimentos WHERE respondido_em IS NOT NULL;`
- Taxa de resposta: respondido / reaquecidas.

## 3. Interesse retomado
Respondeu **e** a conversa voltou a andar comercialmente (funil avançou após o reaquecimento).
```sql
SELECT count(*)
FROM crm_seguimentos s
JOIN negocios n ON n.id = s.negocio_id
JOIN funil_etapas fe ON fe.id = n.etapa_id
WHERE s.respondido_em IS NOT NULL
  AND lower(fe.nome) IN ('qualificando','qualificado','proposta enviada','negociação');
```

## 4. Orçamentos solicitados
Negócios que chegaram à etapa de proposta (pedido de orçamento ao vendedor).
```sql
SELECT count(*)
FROM negocios n JOIN funil_etapas fe ON fe.id = n.etapa_id
WHERE lower(fe.nome) IN ('proposta enviada','negociação') AND n.status = 'aberto';
```
Recortar "vindos de reaquecimento" juntando com `crm_seguimentos` (`s.ultima_em IS NOT NULL`).

## 5. Vendas recuperadas
Negócios **ganhos** que tiveram pelo menos um reaquecimento.
```sql
SELECT count(*), COALESCE(sum(n.valor_estimado),0) AS valor
FROM negocios n JOIN crm_seguimentos s ON s.negocio_id = n.id
WHERE n.status = 'ganho' AND s.ultima_em IS NOT NULL;
```

## Observações
- **Opt-out** (encerrou / pediu pra não ser contatado): `SELECT count(*) FROM crm_seguimentos WHERE optout;`
- `crm_seguimentos` guarda o **episódio atual** por negócio (upsert). Para séries históricas
  precisas de "enviadas/responderam por dia", criar um **log append-only** (ex.:
  `crm_seguimentos_log(negocio_id, evento, em)` com eventos `enviado | respondido | optout`),
  gravado em `lib/agente/seguimento.ts`. Planejado — não altera o comportamento atual.
- **Próximo build**: um painel/endpoint de indicadores (somente leitura) consolidando os itens
  acima por período, por empresa. Sem IA, SQL puro.
