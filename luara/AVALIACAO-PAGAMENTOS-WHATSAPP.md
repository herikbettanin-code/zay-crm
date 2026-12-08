# Avaliação — Gateways de pagamento e WhatsApp oficial

_Pesquisado em 07/12/2026. **Nada contratado.** Valores de terceiros/blogs e páginas públicas —
**confirmar na tabela oficial** antes de fechar. Fontes no fim._

---

## A. Gateways de pagamento (recorrência + Pix + integração)

Critérios: custo (Pix, cartão, mensalidade), **recorrência** (assinatura), **Pix** (inclusive Pix
Automático), **facilidade de integração** (API/checkout).

### Asaas
- **Mensalidade**: nenhuma. Paga só quando recebe.
- **Pix**: R$ 1,59 por transação (R$ 0,79 nos 3 primeiros meses, novos clientes).
- **Boleto**: R$ 1,59 (R$ 0,79 promo).
- **Cartão de crédito à vista**: 2,99% + R$ 0,49 (1,99% + R$ 0,49 promo); parcelado sobe por faixa.
- **Recorrência**: assinaturas nativas (cartão e boleto) + **Pix Automático** para cobrança
  recorrente. NF-e R$ 0,49.
- **Integração**: API focada no mercado BR, cobranças/assinaturas/split; simples.
- **Leitura**: **melhor encaixe** para SaaS BR começando — Pix barato e fixo, sem mensalidade,
  recorrência nativa, Pix Automático.

### Mercado Pago
- **Pix**: baixo (tipicamente ~0,99%) e cartão com taxa variável conforme **prazo de recebimento**
  (quanto antes recebe, maior a taxa). **Não consegui extrair a tabela online atualizada** —
  confirmar na página oficial.
- **Recorrência**: "Assinaturas" (preapproval) em cartão; Pix recorrente via Pix Automático.
- **Integração**: ampla, muito usada, boa documentação; Checkout Pro/Transparente.
- **Leitura**: forte alcance e Pix barato; estrutura de taxas de cartão por prazo é menos direta.

### Pagar.me
- **Taxas sob consulta** (negociadas por volume) — não há tabela pública fixa. Isso **atrasa** o
  começo (precisa de proposta comercial).
- **Integração**: robusta (Stone), split, recorrência.
- **Leitura**: bom para volume maior/negociado; menos ágil para começar pequeno.

### Stripe
- **Cartão (Brasil)**: ~3,99% + R$ 0,50 por transação; sem mensalidade/setup/estorno.
- **Pix**: suportado; **% a confirmar** na página oficial BR.
- **Billing (assinaturas)**: recorrência de primeira linha (dunning, retries, faturas) — costuma
  ter **custo adicional** sobre o faturamento recorrente (confirmar).
- **Integração**: a melhor API/documentação do mercado; internacional.
- **Leitura**: imbatível em billing/robustez e se formos cobrar fora do BR; cartão mais caro que
  Asaas e Pix historicamente chegou depois.

### Recomendação (para decidir — não contratar)
- **Começar com Asaas**: menor atrito para SaaS BR (sem mensalidade, Pix fixo barato, assinatura +
  Pix Automático nativos, API BR). 
- **Stripe como alternativa/mais tarde** se quisermos billing avançado ou cobrança internacional.
- Mercado Pago é plano B (alcance/Pix); Pagar.me só quando o volume justificar negociação.
- **Confirmar todas as taxas oficiais** antes de contratar.

---

## B. WhatsApp oficial (prioridade para clientes externos)

### Modelo de cobrança (Cloud API / WhatsApp Business Platform, vigente desde 01/07/2025: **por
mensagem entregue**, não mais por conversa)
- **Marketing**: ~**R$ 0,3217** por mensagem entregue (preço fixo).
- **Utilidade (utility)**: ~**R$ 0,035** por mensagem entregue (com desconto por volume).
- **Autenticação**: ~**R$ 0,035** por mensagem.
- **Serviço/atendimento (service)**: **grátis até 1.000 mensagens/mês por número**; depois ~R$ 0,035.
- Conversas iniciadas por anúncio **Click-to-WhatsApp** têm período sem cobrança.
- **Valores de blog** — confirmar na tabela oficial da Meta antes de orçar.

### Requisitos
- **Meta Business Manager** + **verificação do negócio** (documentos da empresa).
- Número de telefone **não ativo** no app comum do WhatsApp (ou migrar o número para a API).
- **Nome de exibição** aprovado pela Meta.
- **Templates** (modelos) aprovados para marketing/utility (serviço dentro da janela de 24h é texto livre).
- Acesso via **Cloud API** (hospedada pela Meta) direto **ou** via **BSP** (parceiro) — BSP cobra
  mensalidade/markup, mas facilita.

### Dificuldades de implantação
- Burocracia de **verificação** e **aprovação de templates** (latência de dias).
- **Janela de 24h**: fora dela, só template pago — muda como a Luara reaquece/contata.
- **Tiers de qualidade**: limite de mensagens cresce por reputação (começa limitado).
- Integração técnica: webhooks, templates, gestão de número/WABA por tenant.

### Número comercial existente (Truckfort) — pode usar?
- **Tecnicamente sim**, migrando o número para a API oficial — **porém** o número **sai do app comum
  do WhatsApp e do Evolution** (um número não fica nos dois ao mesmo tempo). Ou seja, migrar o
  número da Truckfort para o oficial **tiraria** ele do Evolution atual.
- **Recomendação**: manter a Truckfort (laboratório) no Evolution por ora; para o **produto**, cada
  cliente externo registra/traz **o próprio número** na API oficial. Se um dia quisermos a Truckfort
  no oficial, planejamos a migração à parte (com downtime controlado).

### Caminho sugerido
- **Piloto (5 primeiros, implantação assistida)**: pode começar no **Evolution** por agilidade, já
  deixando a arquitetura pronta para o **oficial**.
- **Produto pago/escala**: **oficial** (Cloud API direta ou BSP), com custo repassado no plano.
- **Avaliar custo real** por cliente (volume de marketing × utility × serviço) antes de precificar.

---

## Fontes (confirmar valores oficiais antes de contratar)
- WhatsApp preços 2026 (BR): [SocialHub](https://www.socialhub.pro/blog/preco-whatsapp-api-2026-brasil/), [Umbler](https://blog.umbler.com/br/quanto-custa-api-oficial-do-whatsapp/)
- Asaas: [preços e taxas](https://www.asaas.com/precos-e-taxas)
- Mercado Pago: [taxas de serviço (dev)](https://www.mercadopago.com.br/developers/pt/support/taxas-de-servico-para-transacoes_37740)
- Pagar.me: [taxas sob consulta (nfe.io)](https://nfe.io/blog/pagamentos/pagar-me-taxas)
- Stripe: [pagamentos](https://stripe.com/br), [Billing/assinaturas](https://stripe.com/br/billing/subscriptions), [taxa 3,99%+R$0,50 (Remessa Online)](https://www.remessaonline.com.br/blog/stripe/)
