# Diretriz permanente — desenvolvimento da Luara

_Estabelecida por Herik em 07/12/2026. Vale para todo o desenvolvimento do produto comercial Luara._

## Princípio
Estamos construindo uma **biblioteca de inteligência comercial proprietária** que fará parte do
futuro produto **Luara**. O conhecimento **não pode depender exclusivamente** de conversas ou de
skills internas do Claude.

## Prioridade de lançamento (07/12/2026) — LUARA primeiro
A **Luara é a prioridade absoluta** de desenvolvimento, validação, divulgação e comercialização.
**Fred** (gestor comercial e CRM), **Vini** (marketing/tráfego) e **Ingrid** (financeiro) são
**próximos lançamentos**: podem ter estrutura, identidade e planejamento preparados e aparecer no
site institucional como "em breve" (inclusive captando interessados pra medir demanda), **sem
desviar recursos da Luara nem atrasá-la**. Campanhas iniciais são **só da Luara**; jornada comercial
**simples**; **não** apresentar funcionalidade planejada como disponível nem cobrar pelo que ainda
não entregamos; **preço em estudo**. Lançar **um produto de cada vez**.

## Regra
Toda **nova funcionalidade comercial relevante** deverá ser:
1. **Documentada** nesta biblioteca (`luara/`), em português, de forma objetiva.
2. **Transformada em skill proprietária** quando aplicável — **reutilizável** e **parametrizável**
   (parâmetros por empresa), em `luara/skills/<nome>/SKILL.md`.
3. **Versionada no GitHub privado** (repositório `zay-crm`). O repositório é a fonte da verdade.
4. Com seus **indicadores** definidos em [`INDICADORES.md`](./INDICADORES.md).

## Padrões de uma skill proprietária
- **Parametrizável por empresa**: nada "chumbado"; intervalo, horário, fuso, limites e tom saem de
  configuração (hoje variáveis de ambiente; no multi-empresa, uma config por empresa).
- **Reutilizável**: descreve comportamento, dados, endpoints e garantias — não depende de uma
  conversa específica.
- **Segura por padrão**: respeita permissões, horário comercial, regras do WhatsApp, e nunca
  interfere em atendimento humano.
- **Auditável**: registra o que faz (ações/indicadores).

## Gates obrigatórios ANTES de ativar clientes externos
Nenhuma empresa externa é ativada sem:
1. **Proteção dos segredos durante o build** — os segredos de runtime **não** podem ficar embutidos
   na imagem do build. Hoje o EasyPanel injeta todas as variáveis como ENV no build (aviso
   `SecretsUsedInArgOrEnv`); antes de clientes externos, migrar para build que receba só
   `NEXT_PUBLIC_*` como argumento e injete o resto **apenas em runtime**, e proteger
   registry/backup da imagem. **Requisito obrigatório.**
2. Rotação de segredos e revisão de permissões (ver janela de segurança do projeto).
3. Skill da funcionalidade documentada, parametrizável e testada (teste controlado + 1 validação real).
4. Indicadores da funcionalidade medindo corretamente.

## Funcionalidades já na biblioteca
- [Reaquecimento](./skills/reaquecimento/SKILL.md) — follow-up de conversas paradas.
- [Qualificação comercial](./skills/qualificacao-comercial/SKILL.md) — atendimento e coleta.
- [Avanço do funil](./skills/avanco-funil/SKILL.md) — progressão automática por evidência.

## Melhorias planejadas (não implementadas)
- **Reaquecimento — recheck pré-envio**: além do recálculo a cada rodada, reconferir, no instante
  anterior ao envio, se a última interação ainda é da IA e se o atendimento não foi assumido —
  fecha a janela de poucos segundos dentro de uma rodada. Implementar numa próxima janela de deploy.
- **Log append-only de reaquecimentos** para indicadores cumulativos precisos (ver `INDICADORES.md`).
- **Config por empresa** (multi-tenant) substituindo as variáveis de ambiente globais.
