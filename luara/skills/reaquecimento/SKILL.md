---
name: luara-reaquecimento
description: Reaquecimento automático da Luara — follow-up de conversas paradas no WhatsApp, parametrizável por empresa.
---

# Luara — Reaquecimento de conversas paradas

Quando o cliente para de responder e a última mensagem foi da Luara (IA no comando, negócio
aberto), passados ~20 min a Luara **analisa o contexto** e, se fizer sentido, manda **uma**
mensagem natural pra reaquecer. Objetivo: recuperar leads que esfriariam, sem incomodar.

## Garantias (não quebrar)
- **Só reaquecimento**: o gatilho agendado chama exclusivamente o follow-up, nunca outras rotinas.
- **Contexto antes de enviar**: a Luara lê o histórico e decide. Se o cliente **encerrou** ou
  **pediu pra não ser contatado**, NÃO envia e o negócio entra em **opt-out** (nunca mais reaquece).
  Opt-out determinístico por frases óbvias (sem gastar IA) + decisão da Luara (sentinela `NAO_ENVIAR`).
- **Não dispara em conversas antigas**: só reaquece se a última fala do cliente foi dentro da
  **janela de 24h do WhatsApp** (`SEGUIMENTO_JANELA_WA_H`).
- **Intervenção humana interrompe**: pula conversa assumida por vendedor (`atendimento_humano=true`).
- **Nova mensagem do cliente interrompe**: ao chegar msg do cliente, a última interação passa a ser
  dele e a varredura (que só pega quando a última foi da IA) não seleciona o negócio; o estado é
  recalculado a cada rodada, sem fila pendente.
- **Sem duplicar** (inclusive em falha/reinício): no máx 1 reaquecimento por episódio; estado em
  `crm_seguimentos` (Postgres); lote por rodada limitado — o excedente entra na próxima rodada.
- **Horário comercial** (fuso da empresa) respeitado.
- **Registra**: reaquecimento (interação + `crm_seguimentos`), opt-out e resposta do cliente.

## Arquitetura
- Lógica: `lib/agente/seguimento.ts` → `rodarSeguimentos()` (idempotente).
- Resposta: Claude (Haiku) com a persona (`lib/agente/prompt.ts`); contexto encerrado → `NAO_ENVIAR` → opt-out.
- Recuperação: `marcarRespostaCliente()` chamada no fluxo de entrada (`lib/agente/comercial.ts`).
- Endpoint: `POST /api/autonomia/ciclo?seguimentos=1` (só reaquecimento).
- Auth: header `x-autonomia-key: <AUTONOMIA_SECRET>` (preferir header; nunca segredo na URL/log).
- Dados: `crm_seguimentos(negocio_id PK, base_cliente_em, rodadas, ultima_em, respondido_em, optout, optout_motivo)` — `schema-seguimentos.sql`.

## Agendamento (cron-job.org)
`POST https://<host>/api/autonomia/ciclo?seguimentos=1`, header `x-autonomia-key`, intervalo
`*/10 * * * *` (ajustável), fuso da empresa, "salvar respostas no histórico" ligado. Lote pequeno
pra caber no timeout do cron (30s no plano grátis).

## Parâmetros por empresa
| Variável | Default | Controla |
|---|---|---|
| `SEGUIMENTO_MIN_SILENCIO` | 20 | minutos de silêncio antes de reaquecer |
| `SEGUIMENTO_MAX_RODADAS` | 1 | reaquecimentos por episódio |
| `SEGUIMENTO_JANELA_WA_H` | 24 | janela do WhatsApp |
| `SEGUIMENTO_HORA_INI` | 8 | início do horário comercial (hora local) |
| `SEGUIMENTO_HORA_FIM` | 20 | fim do horário comercial (hora local) |
| `SEGUIMENTO_LIMITE` | 6 | envios por rodada |
+ intervalo do cron e fuso (no agendador).

## Multi-empresa (evolução)
Mover os parâmetros das variáveis globais para **config por empresa**; `rodarSeguimentos()` lê a
config da empresa dona de cada negócio. Opt-out e registro permanecem por negócio.

## Checklist de ativação
1. `schema-seguimentos.sql` aplicado. 2. Parâmetros definidos. 3. Cron dedicado (POST, header,
intervalo, fuso, histórico). 4. Teste controlado fora do horário → "nada enviado". 5. Em horário
comercial, validar 1 envio real + registro. 6. Indicadores conferidos (`luara/INDICADORES.md`).
