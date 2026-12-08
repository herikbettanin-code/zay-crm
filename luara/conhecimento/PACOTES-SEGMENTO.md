# Pacotes de conhecimento por segmento

_Como a Luara "sabe o jeito de vender" de cada mercado. No onboarding, o segmento escolhido
**semeia** a configuração e o conhecimento do tenant — por isso a Luara nasce pronta, e não vazia._

## O que é um pacote
Um pacote de segmento descreve, para um mercado, o que a Luara precisa saber para atender e
qualificar bem. É **conteúdo** (conhecimento), separado da lógica (skills) e dos dados do cliente.

## Estrutura de um pacote (template)
```
segmento: <nome do mercado>
descricao: <o que o negócio vende/faz, em 1-2 linhas>
campos_essenciais:        # o que qualificar antes do handoff (ordem de prioridade)
  - <campo>: <por que importa / como perguntar natural>
perguntas_chave:          # exemplos de perguntas naturais, uma por vez
  - "<pergunta>"
gatilhos_handoff:         # quando chamar o vendedor
  - "<condição>"
pedidos_especiais:        # ex.: pedir fotos, medidas, documento
  - "<quando e como>"
termos_do_ramo:           # vocabulário que a Luara deve reconhecer e usar
  - <termo>: <significado>
nunca:                    # além das regras gerais, o que não fazer neste ramo
  - "<regra>"
exemplos_conversa:        # 1-2 diálogos curtos modelo
  - cliente: "<...>"
    luara: "<...>"
```

## Como o pacote entra no produto
- No **onboarding**, o dono escolhe o segmento → o pacote semeia: persona afinada, campos
  essenciais, gatilhos de handoff e vocabulário.
- O dono **ajusta** o que for específico da empresa (produtos, tom, horário).
- A **memória** do tenant guarda o que é da empresa; o pacote é conhecimento de mercado
  (compartilhado e versionado nesta biblioteca).

## Pacotes previstos (começar pelos segmentos dos primeiros clientes)
- Implementos rodoviários (exemplo pronto: `segmentos/implementos-rodoviarios.md`)
- Autopeças · Imóveis · Serviços/estética · Infoprodutos · (outros conforme os clientes)

## Regra de qualidade
Cada pacote é **parametrizável** (nada chumbado), **versionado** aqui, e validado com pelo menos
um atendimento real antes de virar padrão para novos clientes daquele segmento.
