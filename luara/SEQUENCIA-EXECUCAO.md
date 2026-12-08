# Luara SaaS — Sequência de execução (começar amanhã)

_Base: [ARQUITETURA-SAAS.md](./ARQUITETURA-SAAS.md) + decisões de 07/12/2026. Foco: chegar aos **5
primeiros clientes com implantação assistida** — **não** automatizar tudo antes de vender._

## Princípio de priorização
Primeiro o que **permite vender e implantar assistido**: uma **demo** convincente + capacidade de
**ligar um cliente** (tenant + atendimento + inteligência). Automação de self-service (cadastro
público, cobrança 100% automática) pode vir **depois** — nos 5 primeiros, cobrança e setup podem
ser **assistidos/manuais**.

## Etapas

### 1. Repositório + esqueleto (precisa do seu "pode criar")
- Criar repo privado **`luara-saas`** (GitHub). Copiar da Truckfort (`zay-crm`) os módulos
  reaproveitáveis e **refatorar para multiempresa**. Truckfort fica **intacta**.
- Trazer a biblioteca `luara/` (diretriz, skills, conhecimento) para o novo repo.

### 2. Fundação multiempresa (tenant)
- `tenant_id` em todas as tabelas + escopo obrigatório na camada de dados (+ RLS do Postgres).
- Resolução de tenant pela sessão; auth/usuários/permissões por empresa (reaproveita o atual).
- Cadastro de empresa (no piloto pode ser **criado por nós**, assistido).

### 3. Demo comercial (dados fictícios, claramente marcados)
- Ambiente/tenant de **demonstração isolado** (ex.: "Empresa Demonstração"), **sem nenhum dado da
  Truckfort**, com aviso visível "DADOS FICTÍCIOS / DEMONSTRAÇÃO".
- Mostra: atendimento da Luara, funil, reaquecimento, ficha, PWA — para o cliente **conhecer a
  plataforma** antes de contratar. Serve de roteiro de venda.

### 4. Núcleo portado (multi-tenant)
- Atendimento (Luara), agente comercial, funil Kanban, clientes/ficha, reaquecimento,
  qualificação, avanço de funil, PWA/push — todos escopados por tenant.
- WhatsApp por tenant: **Evolution no piloto** (ágil), arquitetura pronta para o **oficial**.

### 5. Luara nasce inteligente (diferencial)
- Biblioteca robusta embutida: skills + **metodologia comercial** + **iniciativa** (reaquecimento,
  avanço de funil, qualificação proativa) já ligados por padrão.
- **Pacotes de conhecimento por segmento** (começar por 1–2 segmentos dos primeiros clientes) que
  **semeiam** o tenant no onboarding. Memória individual por empresa.

### 6. Onboarding assistido
- Roteiro guiado (perfil, produtos/serviços, tom, horário, **segmento**) que ativa o pacote do
  segmento + configura a Luara. Nos 5 primeiros, **nós conduzimos** (assistido).

### 7. Painel administrativo (mínimo primeiro)
- Visão de assinantes + **consumo** (tokens IA, mensagens WhatsApp) + **custos** e **rentabilidade**
  por tenant. Começa simples (SQL/leitura), evolui depois. Liga com a [[Ingrid]].

### 8. Monetização (pode ser assistida no início)
- Avaliar **Asaas** (recomendado) para assinatura + Pix (ver AVALIACAO). Nos primeiros clientes,
  cobrança pode ser **manual/assistida** (link de cobrança) antes de automatizar tudo.

### 9. Oficial + conformidade (antes de escalar/clientes externos)
- Migrar/registrar WhatsApp **oficial** por cliente (custos/requisitos na AVALIACAO).
- **Gate obrigatório**: proteção de segredos no build + LGPD (consentimento/exclusão) + PI
  (licença de uso). Ver DIRETRIZ.

### 10. Piloto com 5 clientes
- Onboarding assistido, acompanhar indicadores (ver INDICADORES), ajustar, e só então padronizar/
  automatizar o que se repetir.

## O que dá pra adiar (não bloqueia a venda)
- Cadastro público self-service, cobrança 100% automática, multimarca por tenant, WhatsApp oficial
  para o piloto, painel admin completo. Tudo isso entra **depois** dos primeiros contratos.

## Primeira ação amanhã
Com o seu "pode criar o repo", começo pela **Etapa 1 + 2** (fundação) e, em paralelo, monto a
**demo (Etapa 3)** para você já ter o que mostrar. Antes, validamos os reaquecimentos reais da
Truckfort às 8h.
