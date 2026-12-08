---
name: luara-reaquecimento
description: Reaquecimento automático da Luara — follow-up de conversas paradas no WhatsApp, UMA única vez por oportunidade, parametrizável por empresa.
---

# Luara — Reaquecimento de conversas paradas

Quando o cliente para de responder e a última mensagem foi da Luara (IA no comando, negócio
aberto), depois de ~20 min a Luara **avalia UMA ÚNICA vez** se faz sentido retomar. Se fizer, manda
**uma** mensagem curta, sutil e sem pressão. Objetivo: recuperar quem esfriaria, sem incomodar.

## Regras (08/12/2026 — não quebrar)
- **Uma única vez por oportunidade.** Avaliado o caso, **nunca reaquece de novo** — nem por mensagem
  da própria Luara, nem por nova mensagem do cliente. Não reinicia contagem.
- **Avalia antes de enviar.** Após ~20 min, a Luara decide pelo contexto. Responde só a mensagem, ou
  o sentinela `NAO_ENVIAR` quando não deve enviar.
- **Respeita compromissos.** Se o cliente disse que ia **mandar fotos, verificar algo, falar com
  alguém ou retornar depois** → **não cobra** (NAO_ENVIAR). Pediu pra parar/encerrou → nunca envia.
- **Nunca mexe em atendimento humano** (`atendimento_humano = true`) nem fora da **janela de 24h**
  do WhatsApp, nem fora do **horário comercial**.
- **Mensagem sutil, curta (uma frase), contextualizada e sem pressão.**
- **Sem duplicar — à prova de reinício e execuções simultâneas.** Estado persistente em
  `crm_seguimentos` (Postgres) + **claim atômico** (`INSERT ... ON CONFLICT DO UPDATE ... WHERE
  avaliado_em IS NULL RETURNING`): só um processo avalia cada negócio.

## Modelo de dados (`crm_seguimentos`)
`avaliado_em` (quando a Luara avaliou — claim; uma vez por oportunidade) · `ultima_em` (quando um
reaquecimento foi REALMENTE enviado) · `respondido_em` (cliente voltou = recuperado) · `optout`
(parar/compromisso respeitado/encerrado) · `base_cliente_em`, `rodadas`.

## Arquitetura
- Lógica: `lib/agente/seguimento.ts` → `rodarSeguimentos()` (idempotente; claim atômico).
- Resposta/decisão: Claude com a persona (`lib/agente/prompt.ts`); contexto de compromisso/encerrado → `NAO_ENVIAR`.
- Recuperação: `marcarRespostaCliente()` no fluxo de entrada (`lib/agente/comercial.ts`).
- Endpoint: `POST /api/autonomia/ciclo?seguimentos=1` (auth por header `x-autonomia-key`).

## Agendamento (cron-job.org)
`*/10 * * * *`, método POST, header `x-autonomia-key`, fuso da empresa, histórico ligado. Lote
pequeno por rodada (`SEGUIMENTO_LIMITE`, default 6) pra caber no timeout de 30s do cron.

## Parâmetros por empresa
| Variável | Default | Controla |
|---|---|---|
| `SEGUIMENTO_MIN_SILENCIO` | 20 | minutos de silêncio antes de avaliar |
| `SEGUIMENTO_JANELA_WA_H` | 24 | janela do WhatsApp |
| `SEGUIMENTO_HORA_INI` / `SEGUIMENTO_HORA_FIM` | 8 / 20 | horário comercial (local) |
| `SEGUIMENTO_LIMITE` | 6 | avaliações por rodada |
(Não há "máximo de rodadas": é sempre **uma vez por oportunidade**.)

## Checklist de ativação
1. `schema-seguimentos.sql` aplicado (com `avaliado_em`). 2. Cron POST + header. 3. Teste fora do
horário → "nada enviado". 4. Testes: cliente que promete fotos (não cobra), cliente que não responde
ao 1º reaquecimento (não manda 2º), execuções repetidas do agendador (sem duplicar), atendimento
assumido pelo vendedor (não envia). 5. Em horário comercial, validar 1 envio real + registro.
