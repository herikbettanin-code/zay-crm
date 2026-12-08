# Luara SaaS — Arquitetura técnica e plano (produto independente)

_Planejamento estratégico iniciado por Herik em 07/12/2026. Produto: **Luara** como SaaS
multiempresa de inteligência comercial no WhatsApp. Esta noite = planejamento/documentação;
sem alterar a produção da Truckfort e sem contratar serviços._

> Princípio-guia: a Luara **nasce inteligente** — já vem com metodologia comercial, skills e
> iniciativa (não é uma IA vazia que depende de prompts do cliente). Reaproveita a tecnologia já
> provada na Truckfort, mas roda **isolada**, sem comprometer a operação atual.

---

## 1. Estratégia de repositório e código
- **Novo repositório privado próprio**: `luara-saas` (nome a confirmar com a marca). A Truckfort
  (`zay-crm`) **continua intacta** rodando como está.
- **Reaproveitamento**: copiar os módulos provados do `zay-crm` para o novo repo e **refatorar
  para multiempresa** (tenant). Nada de apontar os dois para o mesmo banco/instância.
- **Truckfort depois**: pode virar o "tenant zero" (uso interno, dogfooding) quando o SaaS
  estiver estável — decisão futura, não agora.
- Base técnica mantida: Next.js (App Router) + PostgreSQL + Evolution (WhatsApp) + MinIO (mídia)
  + VPS/EasyPanel. Deploy por git push + implantar.

## 2. Multiempresa e isolamento de dados (núcleo do SaaS)
- **Modelo recomendado (até ~dezenas de clientes)**: banco único com **`tenant_id`
  (empresa_id) em todas as tabelas** + escopo obrigatório na camada de dados (e, idealmente,
  **RLS do Postgres** como segunda trava). Barato e simples pra começar.
- Alternativas (futuro, se exigir isolamento mais forte): schema-por-tenant; banco-por-tenant
  (mais caro/pesado — só se um cliente grande exigir).
- **Resolução do tenant**: pela sessão do usuário autenticado (cada usuário pertence a uma
  empresa). Subdomínio (`empresa.luara.app`) opcional mais tarde.
- **Regra de ouro**: nenhuma query sem filtro de tenant. Camada de acesso centralizada que já
  recebe o `tenant_id` do contexto — nunca confiar no front.

## 3. Identidade, cadastro, login
- Reaproveitar o sistema de **usuários individuais + permissões** do `zay-crm` (scrypt + cookie
  HMAC + áreas) e adicionar a **camada de tenant**: cadastro da empresa cria tenant + usuário
  admin.
- Fluxos: cadastro de empresa, verificação de e-mail, redefinição de senha (precisa de
  **provedor de e-mail transacional** — custo/autorização).
- Papéis por tenant: dono/admin, vendedor, etc. (reaproveita o conceito de áreas).

## 4. Plataforma com identidade própria + PWA
- **Marca própria da Luara** (nome, logo, paleta — distinta do bordô da Truckfort).
- **PWA instalável** reaproveitando manifest/service worker/ícones/push do `zay-crm`,
  re-skinável (identidade por tenant opcional no futuro).
- Site/landing de marketing + app.

## 5. Biblioteca proprietária (skills, diretrizes, conhecimento)
- A pasta `luara/` (esta biblioteca) é o **núcleo de conhecimento do produto**: diretriz,
  skills parametrizáveis e indicadores. Evolui conforme a [DIRETRIZ](./DIRETRIZ.md).
- Skills já existentes: [reaquecimento](./skills/reaquecimento/SKILL.md),
  [qualificação](./skills/qualificacao-comercial/SKILL.md),
  [avanço do funil](./skills/avanco-funil/SKILL.md).
- No SaaS, cada skill é **parametrizável por empresa** e por **segmento**.

## 6. Memória individual + conhecimento por segmento
- **Memória por tenant**, isolada (cada empresa tem a sua; nunca vaza entre empresas).
- **Pacotes de conhecimento por segmento** (ex.: implementos rodoviários, autopeças, serviços,
  infoprodutos…): modelos que **semeiam** uma empresa nova com metodologia e playbooks do seu
  ramo — é o que faz a Luara "nascer inteligente".
- Arquitetura: conhecimento de segmento (compartilhado, versionado na biblioteca) → semeia a
  config/skills do tenant no onboarding; memória operacional fica por tenant.

## 7. Onboarding inteligente
- Setup guiado: perfil da empresa, produtos/serviços, tom de voz, horário comercial, **segmento**
  → carrega o pacote de conhecimento do segmento + configura a Luara.
- "Nasce inteligente": já entra com metodologia e playbooks padrão do segmento; o onboarding
  **afina**, não começa do zero.

## 8. WhatsApp — atendimento comercial + comandos administrativos (inclusive áudio)
- Reaproveitar: fluxo Evolution + canal administrativo (roteamento por remetente) + **transcrição
  de áudio** (ElevenLabs). **Instância/número de WhatsApp por tenant**.
- Admin por WhatsApp (dono comanda por texto/áudio) replicando o modelo da ZAY, por tenant e com
  aprovação para ações críticas.

## 9. Integração oficial com WhatsApp + avaliação de custos
- **Opções**:
  - **WhatsApp Cloud API (oficial, Meta)** — confiável e em conformidade; **cobra por
    conversa**, exige verificação do negócio na Meta e **templates aprovados** + regra da janela
    de 24h.
  - **Evolution (não oficial, self-host)** — sem custo por mensagem, porém **risco de bloqueio**
    (viola os termos do WhatsApp) — aceitável pra piloto, arriscado pra produto pago.
- **Recomendação**: piloto dos primeiros clientes pode começar no Evolution, mas o produto pago
  deve caminhar pro **oficial** (Cloud API ou um BSP) por confiabilidade/compliance.
- **Custo**: modelar custo por conversa (tiers da Meta) e repassar no preço do plano. **Requer
  avaliação detalhada + autorização** antes de contratar.

## 10. Painel administrativo (nível plataforma — para nós)
- Gerenciar assinantes, **consumo** (tokens de IA, conversas WhatsApp, armazenamento), **custos**
  e **rentabilidade por tenant**. Métricas e alertas de margem (conecta com a [[Ingrid]]).

## 11. Planos, assinaturas e cobrança recorrente
- **Gateway de pagamento** com assinatura recorrente — opções BR: **Asaas, Pagar.me, Mercado
  Pago** (PIX + cartão), ou **Stripe** (internacional). **Custo/autorização** antes de contratar.
- Planos por faixa (ex.: nº de conversas/assentos/recursos). Cobrança recorrente + controle de
  inadimplência + suspensão automática.

## 12. Integração modular futura (Vini, Ingrid, ZAY CRM)
- Arquitetura **modular**: núcleo Luara + módulos opcionais plugáveis por tenant:
  - **Ingrid** (financeiro/diretoria) — rentabilidade, custos, metas.
  - **ZAY CRM** — funil/CRM comercial.
  - **Vini** — _a definir_ (me explica o que é o Vini pra eu encaixar o módulo).
- Interfaces de módulo bem definidas (contratos), ativáveis por plano.

## 13. Segurança, LGPD e propriedade intelectual
- **Segurança**: isolamento por tenant, **proteção de segredos no build** (gate obrigatório —
  ver DIRETRIZ), logs de auditoria, criptografia, permissões mínimas.
- **LGPD**: consentimento, registro de tratamento, isolamento, direito à exclusão/portabilidade,
  contrato de tratamento de dados (DPA) com os clientes, residência dos dados.
- **PI**: biblioteca proprietária, repositórios privados, termos de licença/uso para os clientes
  (o cliente usa a Luara; a metodologia/skills são nossas).

---

## Inventário de reaproveitamento (do `zay-crm`)
**Reaproveitável com refator para tenant:**
- Atendimento (Chat: rolagem/mídia/não lidas), agente comercial (webhook, cérebro, extração,
  origem, persona), **reaquecimento / avanço de funil / qualificação** (skills da biblioteca),
  auth/usuários/permissões, middleware, PWA (manifest/SW/push VAPID), funil Kanban,
  clientes/leads + ficha, Evolution, MinIO, STT, padrão de agendador (autonomia/ciclo),
  camada de banco (ensureSchema) — **precisa de `tenant_id`**.

**A construir novo:**
- Modelo de tenant + isolamento + resolução de tenant; cadastro/onboarding de empresa;
  billing/assinaturas + gateway; painel admin multi-tenant (consumo/custos/rentabilidade);
  pacotes de conhecimento por segmento; integração oficial do WhatsApp; multimarca;
  ferramentas de LGPD (consentimento, exportação, exclusão).

---

## Etapas até os 5 primeiros clientes
- **Fase 0 (hoje)**: planejamento + documentação (este doc). ✅
- **Fase 1 — Fundação multiempresa**: novo repo privado; modelo de tenant + isolamento (tenant_id
  + escopo/RLS); auth com tenant; cadastro de empresa.
- **Fase 2 — Núcleo portado (multi-tenant)**: atendimento, agente, funil, reaquecimento,
  qualificação, PWA; WhatsApp por tenant (Evolution no piloto).
- **Fase 3 — Luara nasce inteligente**: onboarding + pacotes de conhecimento por segmento.
- **Fase 4 — Painel admin**: assinantes, consumo, custos, rentabilidade.
- **Fase 5 — Monetização**: planos + gateway + cobrança recorrente.
- **Fase 6 — Oficial + conformidade**: WhatsApp oficial + modelo de custo; LGPD/PI + gate de
  segredos no build.
- **Fase 7 — Piloto**: onboard dos 5 primeiros clientes, validação e ajuste.

---

## Custos e autorizações (sinalizar — NÃO contratar sem o Herik)
- Capacidade de infra/VPS para multiempresa (ou reaproveitar a atual — avaliar).
- **Gateway de pagamento** (taxas).
- **WhatsApp oficial** (custo por conversa + verificação Meta).
- **E-mail transacional** (cadastro/redefinição de senha).
- Possível aumento de tokens de IA (mais tenants).

## Decisões definidas (07/12/2026)
1. **Nome**: **Luara**, parte do **ecossistema ZAY**. Domínio e identidade visual depois.
2. **Vini**: produto **independente de marketing e tráfego pago** (cria campanhas, criativos,
   publica mediante aprovação, analisa e otimiza). Poderá integrar-se à Luara e ao ZAY CRM.
3. **Truckfort fica separada** — é o nosso **laboratório** de desenvolvimento e validação.
4. **Multi-segmento**: a Luara **não** se limita a implementos rodoviários; atende vários
   segmentos via **pacotes de conhecimento e configurações por mercado**.
5. **Gateway**: avaliar **Asaas, Mercado Pago, Pagar.me, Stripe** (custos, recorrência, Pix,
   integração) — ver [`AVALIACAO-PAGAMENTOS-WHATSAPP.md`](./AVALIACAO-PAGAMENTOS-WHATSAPP.md).
   **Não contratar ainda.**
6. **WhatsApp oficial é prioridade** para clientes externos — custos/requisitos/dificuldades e a
   questão do número existente em [`AVALIACAO-PAGAMENTOS-WHATSAPP.md`](./AVALIACAO-PAGAMENTOS-WHATSAPP.md).
7. **Implantação assistida** nos 5 primeiros clientes — não automatizar tudo antes de vender.
8. **Repositório**: `luara-saas` (independente do domínio definitivo).
9. **Demonstração comercial** com **dados fictícios claramente identificados**, isolada da
   Truckfort (potenciais clientes conhecem a plataforma sem ver dados reais).
10. A Luara **nasce com biblioteca robusta** de inteligência comercial, memória, skills,
    conhecimento de mercado e **iniciativa** — principal diferencial.

Isolamento (recomendado): banco único + `tenant_id` + escopo/RLS no início.

Sequência de execução: [`SEQUENCIA-EXECUCAO.md`](./SEQUENCIA-EXECUCAO.md).

Relacionado: [[diretriz-mestre-zay]], [[zay]], [[ingrid]], [[truckfort]], `luara/DIRETRIZ.md`.
