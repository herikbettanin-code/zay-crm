# Luara SaaS — Diretrizes fundamentais do produto

_Estabelecidas por Herik em 08/12/2026. Valem para toda a arquitetura, a biblioteca de inteligência
e a memória do produto. Prioridade permanece: **a primeira venda da Luara** (sem virar barreira)._

## 1. Independência do cliente (IA nos bastidores)
- O cliente contrata **a Luara** e usa **nossa plataforma + o WhatsApp dele**. Nunca precisa
  contratar Claude, ChatGPT ou outra IA à parte.
- A IA roda nos bastidores por **API comercial autorizada**, com **custos gerenciados por nós**.
  Nada de sessão pessoal, assinatura individual ou conta compartilhada entre clientes.
  (No código: `lib/agente/claude.ts` usa UMA chave de plataforma no ambiente, não por cliente.)
- **Abstração de fornecedor de IA**: a camada de IA é isolada atrás de uma interface
  (`gerarResposta`, `extrair`), para **trocar ou combinar** fornecedores (qualidade × velocidade ×
  custo) sem mexer no resto. Modelo configurável por variável (`CLAUDE_MODEL_COMERCIAL`).

## 2. Inteligência proprietária (nasce cheia, não vazia)
A Luara já vem com: **personalidade comercial**, **metodologia de atendimento**, **skills de vendas
e qualificação**, **tratamento de objeções**, **reaquecimento**, **comunicação curta/natural/
assertiva**, **conhecimento comercial universal**, **pacotes por segmento**, **ferramentas/
integrações** e **diretrizes de segurança/comportamento**.
- As skills precisam estar **integradas ao agente** (executando), não só documentadas. Hoje já
  executam: persona (`prompt.ts`), qualificação/extração (`extrair.ts`), avanço de funil
  (`etapa.ts`), reaquecimento (`seguimento.ts`), mensagens completas (`cerebro.ts`). **A construir
  e integrar**: tratamento de objeções (skill dedicada) e conhecimento universal (ver memória).

## 3. Arquitetura de memória — 4 camadas
1. **Conhecimento comercial universal** — metodologia e skills (biblioteca `docs/`), igual pra todos.
2. **Conhecimento por segmento** — pacotes (`docs/conhecimento/segmentos/`), por mercado.
3. **Memória particular da empresa (tenant)** — produtos, preços, políticas, horários, regiões,
   FAQ, objeções, regras de negociação, limites de autonomia. **Tabela `tenant_conhecimento`**
   (persistente, editável, auditável, recuperável). **Jamais acessível por outra empresa.**
4. **Memória/histórico dos clientes atendidos** — `contatos`, `interacoes`, `equip_itens` (por tenant).
- **Recuperação seletiva**: não carregar TODA a memória em cada interação — buscar só o relevante
  (por categoria/assunto) para reduzir custo e melhorar precisão. (A construir: `recuperar(tenant,
  assunto)` que seleciona itens de `tenant_conhecimento` e do histórico.)

## 4. Onboarding inteligente e humanizado (estilo "entrevista")
- A **própria Luara conversa** com o empresário para conhecer o negócio e levantar: segmento/modelo,
  produtos/serviços, catálogos/preços, estoque, formas de pagamento, políticas de desconto,
  horários, regiões, perfil de cliente, diferenciais, processo de vendas, FAQ, objeções comuns,
  regras de negociação, **limites de autonomia** e **quando encaminhar a um vendedor humano**.
- Entrada por **texto, áudio, PDF, planilha, catálogo e site autorizado**.
- A Luara **organiza, aponta lacunas e apresenta um resumo para aprovação**. **Nunca inventa**
  preço, estoque ou condição não fornecida.

## 5. Atualização contínua do conhecimento
- O empresário **ensina e atualiza** a Luara pela plataforma e, no futuro, pelo **WhatsApp
  administrativo autorizado** (preços, produtos, horários, políticas, disponibilidade).
- Dados **persistentes, editáveis, auditáveis e recuperáveis** (`tenant_conhecimento` + log).
- **Separação rígida**: instrução administrativa autorizada (dono, canal/identidade verificada) ≠
  mensagem de cliente. **Um cliente externo NUNCA altera as regras comerciais da empresa.**

## 6. Validação antes de ativar
- Após o onboarding, a Luara roda **simulações de atendimento** e apresenta **lacunas, respostas
  incorretas e ajustes** para o empresário **antes de conectar o atendimento real**.

## 7. Custos operacionais
- **Custo estimado por empresa** por volume (tokens, memória, áudio, documentos, infra, WhatsApp
  oficial) — ver `CUSTOS.md`. **Limites de consumo e indicadores por tenant** (a construir no painel).
- **Não contratar serviços novos sem autorização.**

## 8. Prioridade de execução
- **Primeira venda da Luara** é a prioridade absoluta; este planejamento **não** pode virar barreira.
- Primeiros clientes: **onboarding assistido** (plataforma + nossa equipe organizam e validam o
  conhecimento). Automatizar progressivamente.
- **Fred, Vini e Ingrid** seguem como produtos futuros, **sem desviar recursos da Luara**.
