# Recarga Pix da Meta — procedimento (fluxo essencial)

Capacidade administrativa da ZAY: **preparar** uma recarga Pix na Meta e **entregar o código oficial** para o Herik pagar. A ZAY **não paga, não acessa banco, não altera campanha e não contorna verificação de segurança**. Padrão aprendido do projeto público "Sócio" (navegador isolado opera o faturamento; API oficial preservada) — arquitetura, não cópia de código.

## Por que não é pela API
A Marketing/Graph API da Meta só **lê** saldo/funding; **não cria** recarga nem gera Pix. Recarga é fluxo de billing, só na interface do Gerenciador. Então o único caminho é **automação de navegador logado na conta Meta do Herik** (na máquina dele, com ele presente para 2FA/checkpoint).

## Contas Truckfort (Business `441857743486948`)
Confirmar **sempre** antes de uma recarga real:
- `act_518027682806958` — **TRUCKFORT-Principal**
- `act_1780112222735203` — **Truckfort 02**

(A conta que o painel já usa fica em `META_AD_ACCOUNT`. O seletor `lib/recarga/conta.ts` desempata por ela.)

## Passo a passo (operador: ZAY via navegador; Herik presente)
1. **Identificar a conta.** `resolverConta()` escolhe pela dica do comando ("truckfort/principal/02"). Se ambígua → **perguntar ao Herik**, não adivinhar.
2. **Confirmar valor + conta com o Herik** (obrigatório antes de qualquer recarga real).
3. **Abrir o faturamento oficial** no Gerenciador de Anúncios da conta escolhida: Configurações de pagamento → Saldo disponível → **Adicionar fundos**. (Só a página oficial da Meta.)
4. **Solicitar a recarga Pix** no valor confirmado: escolher **Pix** e informar o valor. **Parar na tela onde a Meta exibe o código.** **Não** clicar em Avançar/Pagar/Confirmar pagamento.
5. **Extrair o código** Pix Copia e Cola. A Meta **não** mostra o texto na tela (só o QR) e o código **não está no DOM**: capturar instalando um gancho em `navigator.clipboard.writeText` **antes** de clicar em "Copiar código" e lendo a variável — nunca `clipboard.readText()` (pede permissão e **trava** a aba). Ler também a **validade** e o **valor** mostrados na tela.
6. **Validar** com `validarPix(codigo, valorPedido)`:
   - CRC16 confere (código íntegro, não cortado),
   - moeda BRL (986),
   - valor bate com o pedido,
   - beneficiário exposto para conferência (deve ser a Meta).
   Se `valido=false` → **não entregar**; relatar o problema e reabrir a tela.
7. **Entregar** ao Herik: o código, o valor, o beneficiário e a validade (quando houver). **Ele paga pelo banco.** A ZAY não confirma pagamento nem acompanha débito.

## Travas (nunca caem)
- Não pagar, não transferir, não salvar cartão/credencial, não tocar em campanha/orçamento.
- Não contornar CAPTCHA/2FA/checkpoint — quem conclui é o Herik.
- Não "consertar" código inválido nem inventar valor/beneficiário.
- Não copiar código sem EMV/CRC verificável (o QR oficial continua na tela da Meta).
- Layout da Meta pode mudar → se a tela divergir, parar e pedir interação do Herik.

## Futuro (depois de comprovado)
Disponibilizar pelo WhatsApp usando a estrutura de comandos administrativos da ZAY (gatilho "Gere um Pix de R$ X para a Truckfort"), no padrão do conector local (navegador roda no PC do dono; senha/cookies não vão ao servidor). Não incluído neste fluxo essencial.

## Validação dos módulos (feita, local)
`lib/recarga/pix-emv.ts` coberto por vetores: CCITT-FALSE `"123456789"→0x29B1`; exemplo oficial BCB (CRC `1D3D`); payload R$300 estático (válido, valor confere); código **real da Meta** (dinâmico, válido); adulteração (CRC quebra); valor divergente (rejeita). 10/10 OK, typecheck strict 0 erros.

## Comprovado no teste ao vivo (02/12/2026 — conta TRUCKFORT-Principal)
O fluxo roda ponta a ponta pelo Chrome logado do Herik. Descobertas que o código precisa respeitar:
- O Pix da Meta é **dinâmico** (`01=12`): **não traz o valor embutido** (tag 54 ausente). O valor é resolvido na URL do processador e mostrado na tela. → o validador trata como válido e exige conferência do valor na tela (não falha por falta de 54).
- **Beneficiário** vem como **"Facebook Servicos Online"**, via **EBANX** (`pix.ebanx.com/qr/v2/...`) — é a Meta. A conferência de beneficiário deve aceitar Facebook/Meta/EBANX.
- **Validade** generosa (ex.: ~5 dias), mostrada só na tela — não vem no código.
- Pagamento com **cartão selecionado por padrão** no diálogo: **sempre** trocar para PIX antes de qualquer "Avançar", senão cobra o cartão.
- "Avançar" com PIX **gera o código** (não cobra); o débito só ocorre quando o Herik paga o Pix no banco.
