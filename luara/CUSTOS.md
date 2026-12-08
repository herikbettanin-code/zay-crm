# Luara SaaS — Modelo de custos operacionais por empresa (tenant)

_Estimativa para precificar e definir limites. **Confirmar os preços atuais das APIs** antes de usar
em projeção fechada; os valores por token/minuto mudam. Medir o consumo real por tenant no painel._

## Componentes de custo
| Componente | O que gera custo | Observação |
|---|---|---|
| **IA (texto)** | tokens de entrada/saída por mensagem (resposta + extração) | principal custo variável |
| **IA (áudio/STT)** | transcrição de áudios recebidos (ElevenLabs) | só quando o cliente manda áudio |
| **Documentos** | leitura de PDF/planilha/catálogo no onboarding | pontual (uma vez por empresa) |
| **Memória** | recuperação seletiva (poucos itens por interação) | pequeno, se bem feito |
| **WhatsApp** | oficial cobra por mensagem; **serviço grátis até 1.000/mês/número** | ver AVALIACAO-PAGAMENTOS-WHATSAPP |
| **Infra** | app + Postgres no VPS atual (com limites) | sem custo novo no piloto |

## Estimativa de IA por atendimento (texto)
Premissas (comunicação CURTA já reduz muito a saída):
- Um atendimento ~ 6–10 trocas. Por troca: resposta + extração ≈ 2 chamadas de IA.
- Entrada por chamada ≈ 1.000–1.600 tokens (persona + histórico resumido + mensagem); saída ≈ 40–120.
- Total por atendimento ≈ **20–35 mil tokens de entrada** + ~1–2 mil de saída.

Custo aproximado (modelo econômico tipo Haiku) ≈ **R$ 0,10 a R$ 0,30 por atendimento** de texto.
→ **1.000 atendimentos/mês ≈ R$ 100 a R$ 300/mês** de IA de texto por empresa.
(Recuperação seletiva de memória e respostas curtas mantêm isso baixo. **Confirmar preço da API.**)

## Áudio (STT)
Só quando há áudio. Custo por minuto transcrito (centavos). Estimar por % de atendimentos com áudio.

## WhatsApp (oficial)
- **Serviço/atendimento**: grátis até **1.000 mensagens/mês por número** (depois ~US$ 0,0068/msg).
- **Marketing** (templates ativos): ~R$ 0,32/msg — só se a empresa usar disparos.
- A maior parte do atendimento receptivo cai em "serviço" (dentro da janela de 24h) → **baixo/zero**.

## Infra (piloto)
VPS atual: 2 vCPU, 7,8 GB RAM (≈4,1 livres), 95,8 GB disco (≈66 livres). `luara-web` + Postgres
**com limites** (ex.: 0,5 vCPU e 512–768 MB cada) cabem sem impacto. **Custo novo: zero.**

## Limites e indicadores por tenant (a construir no painel)
- **Indicadores**: nº de atendimentos, tokens, áudios, mensagens WhatsApp, custo estimado/mês.
- **Limites**: teto de consumo por plano (alerta + corte suave quando estourar), para proteger a margem.

## Como fica a margem
Preço ao cliente (em estudo) − (IA + áudio + WhatsApp + fração de infra). Com atendimento curto e
recuperação seletiva, o custo variável por empresa fica **na casa de dezenas a poucas centenas de
reais/mês** em volumes típicos — base para definir planos com margem saudável.
