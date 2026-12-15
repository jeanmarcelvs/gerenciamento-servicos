# Reset seguro das movimentações de estoque

Zera o estoque **sem perder cadastros**: apaga o histórico de movimentações, as camadas
de custo e coloca o saldo de todos os materiais em zero — no D1 e no navegador.

## O que é apagado

- `estoque_movimentacoes`: ENTRADA, SAIDA, AJUSTE, CADASTRO e EXCLUSAO, inclusive as
  movimentações com origem em cliente/atividade (`origem.clienteId` / `origem.tarefaId`);
- `estoque_camadas_custo` (custo médio por camadas);
- saldo (`qtd_estoque`) de todos os materiais → 0; ciclo de custo reiniciado;
- o contador de lançamentos exibido no cartão do Kanban ("Movimentar estoque (N)") e no menu de ações do card, que é derivado das movimentações, volta a zero.

## O que é preservado

- clientes, tarefas, históricos, observações, status, datas e **posições no Kanban**,
  Gantt e listas;
- cadastro de todos os produtos/materiais (descrição, preço unitário, estoque mínimo,
  categoria, unidade, conversões), fornecedores, preços de fornecedor, códigos de
  fornecedor, categorias, unidades e rascunho de cotação;
- toda a auditoria do próprio reset (`estoque_reset_auditoria`).

## Como usar na tela

1. Abra **Estoque → Relatório de movimentações**.
2. Clique em **Zerar movimentações**.
3. Preencha, nesta ordem:
   - frase de confirmação: `ZERAR ESTOQUE`;
   - justificativa (mínimo 10 caracteres);
   - senha de autorização.
4. Confirme o aviso final. O D1 é limpo primeiro; se o servidor recusar (senha errada,
   bloqueio, offline), **nada** é alterado no navegador.

## Segurança

- A senha é conferida **no servidor**, não no navegador.
- A senha precisa ser **exatamente `18192320`** — sem espaços antes ou depois. Nada é gravado no banco.
- Para trocar, edite a constante `SENHA_RESET` em `src/api/reset-estoque.js` e
  rode `npm run deploy`.

## Instalação

```bash
# 1. aplicar a migration (cria auditoria e a credencial)
npm run db:migrate:remote

# 2. publicar o Worker com a nova rota
npm run deploy
```

## API

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/estoque/reset-movimentacoes` | Prévia: quantos registros seriam apagados (somente leitura) |
| POST | `/api/estoque/reset-movimentacoes` | Executa o reset |

```bash
curl -X POST https://SEU-WORKER/api/estoque/reset-movimentacoes \
  -H "Content-Type: application/json" \
  -d '{
    "senha": "SUA_SENHA",
    "confirmacao": "ZERAR ESTOQUE",
    "justificativa": "Reinício do controle após inventário geral"
  }'
```

Resposta:

```json
{
  "ok": true,
  "em": "2026-12-15T11:53:04.539Z",
  "movimentacoesRemovidas": 128,
  "camadasRemovidas": 14,
  "materiaisZerados": 37,
  "materiaisPreservados": 152,
  "justificativa": "Reinício do controle após inventário geral"
}
```

Erros: `400` (frase ou justificativa) e `403` (senha diferente de `18192320`).

## Observações

- O histórico de preços de fornecedor (`estoque_precos_fornecedor`) e os documentos de
  entrada de NF (`importacoesNF`, no navegador) **não** são apagados: são cadastro e
  rastreio documental, não saldo.
- Se houver operações de estoque ainda na fila de sincronização, o reset descarta as que
  carregam movimentações ou saldo antigo, para que nada “volte” para o D1.
- O reset não pode ser desfeito. Faça um backup antes, se necessário:
  `GET /api/bootstrap` ou o botão de exportação do app.
