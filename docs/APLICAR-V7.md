# Aplicar a v7 no D1 — guia passo a passo

> Para o engenheiro responsável. Não é necessário saber programar: siga na ordem, copie os comandos e confira o que cada passo mostra. Tempo estimado: 15 a 25 minutos.
>
> O que esta versão acrescenta no banco:
> - tabela `estoque_camadas_custo` (custo médio por camadas);
> - colunas de ciclo de custo em `estoque_materiais`;
> - colunas de auditoria de reclassificação em `estoque_movimentacoes`;
> - coluna `quantidade` em `estoque_precos_fornecedor`.
>
> Nada disso altera quantidade, saldo ou valor de movimentações existentes.

---

## Antes de começar

1. Abra o terminal **na pasta do projeto** (onde está o `wrangler.jsonc`).
2. Confirme que está autenticado na conta certa:

```bash
npx wrangler whoami
```

Deve aparecer o e-mail da conta Cloudflare que possui o banco `gerenciamento-servicos`. Se aparecer “not authenticated”, rode `npx wrangler login` e conclua no navegador.

3. Tenha em mãos o nome do banco: **`gerenciamento-servicos`** (já está no `wrangler.jsonc`).
4. Feche a aba do sistema no navegador durante a aplicação, para ninguém lançar estoque no meio do processo.

---

## Passo 1 — Backup do D1 (não pule)

```bash
npx wrangler d1 export gerenciamento-servicos --remote --output backup-$(date +%F).sql
```

O que deve acontecer: o Wrangler baixa um arquivo `backup-AAAA-MM-DD.sql` na pasta atual, com todo o banco.

Confira:

```bash
ls -lh backup-*.sql
```

O arquivo deve ter alguns megabytes e a data de hoje. **Guarde-o em dois lugares** (por exemplo, uma pasta de backup no computador e o Google Drive/OneDrive da empresa). Esse arquivo é o seu ponto de restauração.

> Se o comando reclamar de `--output`, atualize o Wrangler com `npm i -D wrangler@latest` e repita.

---

## Passo 2 — Conferir o que está pendente

```bash
npx wrangler d1 migrations list gerenciamento-servicos --remote
```

O que deve aparecer: uma lista com `0001_init.sql` e `0002_seed_estoque.sql` como **applied** e **`0003_camadas_custo_reclassificacao.sql` como pending**.

Se a 0003 já aparecer como applied, não é erro: significa que a migration já foi aplicada antes. Vá para o passo 4 e use o passo 3 apenas para conferir.

---

## Passo 3 — Dry-run do script (não escreve nada)

```bash
node scripts/migrar-v7.mjs --remote --dry-run
```

O que deve aparecer, para cada item:

```
= já existe: estoque_materiais.ciclo_custo
· aplicaria: estoque_movimentacoes.tipo_original
...
Dry-run concluído. Nenhuma alteração foi feita.
```

Leia a lista. `= já existe` significa que aquele ponto já está no banco. `· aplicaria` significa que será criado no passo 4. **Nada é gravado neste passo.**

> Se o script falhar com “not authenticated”, volte ao “Antes de começar”. Se falhar com “couldn't find a d1 database”, confira o nome `gerenciamento-servicos` no `wrangler.jsonc`.

---

## Passo 4 — Aplicar as migrations

```bash
npx wrangler d1 migrations apply gerenciamento-servicos --remote
```

Quando perguntar se deseja aplicar, confirme com `y`. O que deve aparecer: cada migration com `✅` e a mensagem de que a 0003 foi aplicada.

Confirme que a tabela e as colunas existem:

```bash
npx wrangler d1 execute gerenciamento-servicos --remote --command "SELECT name FROM sqlite_master WHERE type='table' AND name='estoque_camadas_custo';"
npx wrangler d1 execute gerenciamento-servicos --remote --command "PRAGMA table_info(estoque_movimentacoes);"
npx wrangler d1 execute gerenciamento-servicos --remote --command "PRAGMA table_info(estoque_materiais);"
```

O que deve aparecer:
- a tabela `estoque_camadas_custo` listada;
- em `estoque_movimentacoes`: `tipo_original`, `reclassificado_em`, `reclassificado_motivo`;
- em `estoque_materiais`: `ciclo_custo`, `ciclo_fechado_em`, `preco_anterior`, `custo_medio_em`.

Se algum nome não aparecer, **pare** e use a tabela de erros no fim deste guia. Não continue com o app publicado.

> Alternativa idempotente, se você preferir que o script confira coluna por coluna:
> `node scripts/migrar-v7.mjs --remote` (sem `--dry-run`).

---

## Passo 5 — Publicar o app

```bash
npx wrangler deploy
```

O que deve aparecer: a URL do Worker (`https://gerenciamento-servicos.<sua-conta>.workers.dev`) e a lista de assets enviados.

Confira os assets novos:

```bash
curl -s https://gerenciamento-servicos.<sua-conta>.workers.dev/js/modelo/custo-medio.js | head -5
curl -s https://gerenciamento-servicos.<sua-conta>.workers.dev/estoque/js/db.js | grep CURRENT_SCHEMA_VERSION
```

O primeiro comando deve devolver o comentário do módulo de custo médio. O segundo deve mostrar `1.7.0`.

No navegador, abra o sistema com **Ctrl+F5** (recarregar sem cache). No console (F12) deve aparecer a versão da build. O selo do módulo de estoque deve mostrar **v1.7.0**.

---

## Passo 6 — Ligar a conversão no servidor e converter as 22 contagens

A conversão pela tela é **local por padrão** (funciona offline). Para que ela também seja gravada no D1, ligue a chave uma vez no console do navegador:

```js
window.V7_APLICAR_D1 = true
```

> Enquanto essa chave não existir, a tela continua convertendo apenas no navegador. O D1 permanece intacto — é seguro testar.

Depois:

1. Abra a aba **Movimentos**.
2. No topo, clique em **“Contagens para reclassificar”** (bloco com o selo `22 candidatas · R$ 9.718,16`).
3. Leia a prévia: Entradas **R$ 22.925,36 → R$ 13.207,20**; valor total **R$ 26.280,98 → R$ 16.562,82**; quantidade **5.637 → 5.637**.
4. Mantenha o motivo (ou escreva outro com pelo menos 5 caracteres).
5. Clique em **“Converter 22 em AJUSTE”** e confirme.

O que deve mudar na tela:
- o bloco encolhe para **“Nenhuma pendente”**;
- o card de Entradas passa a mostrar **R$ 13.207,20** (sem o “hoje”);
- o Total Unificado passa a **R$ 16.562,82**;
- o bloco **Ajustes** passa a ter **35 lançamentos** e continua valendo **R$ 990,06** (as 22 contagens entram valendo R$ 0,00);
- o bloco **Entradas sem vínculo / contagens** fica **R$ 0,00**;
- **nenhum saldo de material muda**.

Se a gravação no D1 falhar, a tela avisa e mantém a conversão local. Nesse caso, confira o passo 4 e tente novamente; nada é perdido.

---

## Passo 7 — Validação pós-aplicação

1. Na aba **Movimentos**, confira os quatro níveis:
   - Total Unificado = Serviços Internos + Obras/Externos + Sem Destino;
   - Sem Destino = Compras por nota + Ajustes + Exclusões + Contagens + Saídas avulsas.
2. Abra **Conferência de estoque** (botão no topo do relatório) e rode a comparação local × D1. O esperado é **0 divergências** de quantidade. Se houver divergência, **não converta novamente**: exporte o resultado e restaure o backup se necessário.
3. Abra o cadastro de um material que teve entrada por nota e confira o painel **Custo médio por camadas** (fornecedores, quantidade restante, ciclo).
4. Faça uma entrada de teste por NF em um material e confira a prévia **“Custo médio: R$ X → R$ Y”** antes de confirmar.
5. Recarregue com Ctrl+F5 e repita a conferência. O resultado deve ser o mesmo.

---

## Passo 8 — Rollback

### 8.1 Desfazer somente a conversão (mais comum)

Na aba **Movimentos**, no bloco de reclassificação, clique em **“Desfazer”** (ou no rodapé do painel, “Desfazer conversão”). Isso devolve as 22 para ENTRADA e restaura 22.925,36 / 26.280,98. É seguro e não mexe em saldos.

Se a conversão foi gravada no D1, o desfazer também precisa alcançar o servidor. A rota existe:

```bash
curl -X POST "https://gerenciamento-servicos.<sua-conta>.workers.dev/api/estoque/movimentacoes/5/reclassificar/desfazer" \
  -H "Content-Type: application/json" \
  -d '{"motivo":"Revisão da classificação"}'
```

Repita para cada id convertido (os ids estão na planilha `reclassificacao-contagens.xlsx`). Em caso de dúvida, use a própria tela com `window.V7_APLICAR_D1 = true`.

### 8.2 Restaurar o banco inteiro (último recurso)

```bash
npx wrangler d1 execute gerenciamento-servicos --remote --file=backup-2026-12-11.sql
```

> A restauração reescreve os dados do banco. Tudo o que foi lançado **depois** do backup será perdido. Use apenas se a validação do passo 7 falhar de forma irreversível e você tiver certeza de que o backup é o ponto correto.

### 8.3 O que NÃO é reversível

- **Publicar o app (`wrangler deploy`)**: pode ser refeito com a versão anterior do código, mas o ZIP antigo precisa estar guardado.
- **Exclusões de material** feitas depois do backup: não voltam com o desfazer da conversão.
- **Movimentações novas** lançadas após o backup: não voltam na restauração.
- **A migration em si** não é desfeita por comando. As colunas são aditivas e ficam no banco; voltar o código antigo continua funcionando porque ele as ignora.

---

## Se der erro X, faça Y

| Erro / sintoma | Causa provável | O que fazer | É seguro repetir? |
|---|---|---|---|
| `not authenticated` / `Authentication error` | Sessão do Wrangler expirada | `npx wrangler login` e confirmar no navegador; depois repetir o passo | Sim, nada foi alterado |
| `migration ... already applied` / 0003 aparece como applied | A migration já foi aplicada antes | Não reaplique. Rode os `PRAGMA table_info` do passo 4 para confirmar as colunas e siga para o passo 5 | Sim, apenas consulta |
| `no such column: tipo_original` / `no such table: estoque_camadas_custo` ao abrir o app | O app foi publicado antes da migration, ou a migration falhou no meio | Rode `node scripts/migrar-v7.mjs --remote --dry-run`, depois `--remote`. Confirme com `PRAGMA table_info`. Se persistir, restaure o backup e reaplique na ordem 1→4 | Sim, o script só cria o que falta |
| Conversão aplicada em duplicidade / contagens somem duas vezes | A conversão foi feita local e novamente no D1, ou o desfazer não alcançou o servidor | Confira na tela: cada lançamento deve ter `tipoOriginal = ENTRADA` uma única vez. Use “Desfazer” na tela e, se necessário, a rota `/reclassificar/desfazer` para cada id. Restaure o backup se houver dúvida | O desfazer é seguro e repetível; a conversão **não** deve ser repetida sobre lançamentos já convertidos |

### O que é seguro repetir

- `wrangler d1 migrations list` e todos os `PRAGMA table_info` / `SELECT`.
- `node scripts/migrar-v7.mjs --remote --dry-run`.
- `node scripts/migrar-v7.mjs --remote` (só aplica o que falta).
- A **Conferência de estoque** e a leitura do relatório.
- O **Desfazer** da conversão (é idempotente: se não há nada convertido, não faz nada).

### O que NUNCA repetir

- `wrangler d1 migrations apply` em um banco onde a 0003 já está applied — o Wrangler recusa, mas não force.
- Converter as contagens duas vezes: a segunda tentativa não encontra candidatas (elas já são AJUSTE), então não há duplicação; ainda assim, confira o bloco “Ajustes” antes.
- Restaurar o backup por cima de um banco em uso sem avisar a equipe.

---

## Checklist final

- [ ] Backup `.sql` baixado e guardado em dois lugares.
- [ ] `migrations list` mostra 0003 aplicada.
- [ ] `PRAGMA table_info` mostra as 7 colunas novas.
- [ ] `wrangler deploy` publicado e assets novos acessíveis.
- [ ] Selo do estoque em **v1.7.0**.
- [ ] 22 contagens convertidas: Entradas **13.207,20**, Total **16.562,82**, saldos iguais.
- [ ] Conferência de estoque com 0 divergências.
- [ ] Relatório com os quatro níveis fechando a soma.
