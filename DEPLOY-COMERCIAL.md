# Deploy da Inteligência Comercial — procedimento de segurança

Migração **100% aditiva**: só cria tabelas/views novas (`IF NOT EXISTS`).
Não altera nem apaga nada do CRM atual. Risco de regressão: baixíssimo.

## 1. Backup do banco de produção (ANTES de tudo)
No EasyPanel → serviço do **Postgres do CRM** → aba **Backups** → **Create backup**
(ou, no console do serviço):

```
pg_dump "$DATABASE_URL" > /backup/crm_antes_comercial_$(date +%F).sql
```

Guarde o arquivo. Sem backup confirmado, não siga.

## 2. O que será aplicado
- `schema-comercial.sql` — tabelas: `equip_itens`, `equip_precos_ref`,
  `equip_criterios`, `am_resultados`, `equip_operacoes`; views de match,
  margem, demanda e marketing.
- A aplicação é **automática**: o `lib/db.ts` roda `schema.sql` +
  `schema-comercial.sql` na primeira consulta após o deploy (idempotente).
- **Nenhum dado fictício vai para produção.** Os dados de teste ficam só em
  `teste_comercial_v2.sql`, que **não** é importado pelo app nem pelo Docker.
  A única carga do schema são os *critérios* dos baús (configuração, não teste).

## 3. Deploy
1. `git push` do branch `feat/comercial` (ou merge na main).
2. EasyPanel → serviço **crm-web** → **Deploy** (rebuild do Docker, que roda `npm run build`).
3. Abrir `/comercial` → tela de login → digitar a senha (`AUTONOMIA_SECRET`). A senha vai por POST, **nunca na URL**; um cookie httpOnly mantém a sessão por 8h.

## 4. Teste de regressão (rápido, em produção, só leitura)
- Abrir `/` (funil) — deve continuar igual.
- Abrir `/comercial` → login → painel carrega (listas vazias no começo, normal).
- Nenhuma tabela antiga foi alterada (confira no Postgres se quiser:
  `\d empresas`, `\d negocios` seguem iguais).

## 5. Rollback (se precisar reverter)
```
psql "$DATABASE_URL" -f rollback-comercial.sql
```
Remove só os objetos novos; o CRM volta exatamente ao estado anterior.
Depois, reverter o código: `git revert` do merge ou deploy do commit anterior.

## 6. Custos reais desta camada
- **IA / tokens:** R$ 0 no match e nas recomendações — tudo é SQL no banco.
  Tokens só se você pedir para a ZAY redigir um texto a partir de uma oportunidade.
- **Banco:** tabelas pequenas + índices; carga desprezível no Postgres atual.
- **Servidor:** nenhum serviço novo; roda no mesmo container do CRM.
- **Serviços pagos novos:** nenhum.
