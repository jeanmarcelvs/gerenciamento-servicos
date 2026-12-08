# Deploy no Cloudflare — Gestão de Obras & Instalações + Estoque

Este repositório publica o app **exatamente como ele é hoje** (HTML/CSS/JS puro, sem build)
no Cloudflare Workers com **Static Assets**, e já deixa pronta a **API + banco D1** para
substituir o `localStorage` quando você quiser.

> **Importante:** nada muda no comportamento atual. O app sobe usando `localStorage`
> por padrão. A API e o banco ficam disponíveis, mas só passam a ser usados depois que
> você trocar a flag em `public/js/modelo/config.js` (seção 9).

---

## 1. O que você vai precisar

| Item | Como obter |
|---|---|
| Conta Cloudflare (plano Free serve) | https://dash.cloudflare.com/sign-up |
| Node.js 18 ou superior | https://nodejs.org (versão LTS) |
| VS Code | https://code.visualstudio.com |
| Terminal integrado do VS Code | Menu **Terminal → Novo Terminal** (`Ctrl + '`) |

Confira no terminal:

```bash
node --version     # precisa ser v18 ou maior
npm --version
```

---

## 2. Estrutura do repositório

```
package.json                     scripts de dev/deploy/migração
wrangler.jsonc                   configuração do Worker (assets + D1)
.gitignore
.dev.vars.example                exemplo de variáveis locais (copie para .dev.vars)
README-DEPLOY.md                 este guia
migrations/
  0001_init.sql                  esquema do banco (clientes, tarefas, estoque)
  0002_seed_estoque.sql          catálogo inicial de estoque (opcional, idempotente)
src/
  worker.js                      roteador: /api/* → API, resto → assets
  lib/http.js                    respostas JSON, validação e erros
  lib/db.js                      helpers do D1 (queries, upsert, lotes)
  api/clientes.js                CRUD de cadastros + tarefas
  api/tarefas.js                 rotas planas de tarefas
  api/estoque.js                 CRUD de estoque
  api/importar.js                importação do backup do navegador
public/                          CÓPIA FIEL do app atual (não altere a lógica)
  index.html, css/, js/, estoque/, legado/
  js/modelo/config.js            flag de backend (padrão: localStorage)
  js/modelo/api.js               cliente REST do D1 (pronto, desligado)
scripts/
  exportar_localstorage.js       snippet para o console do navegador
  importar_para_d1.mjs           envia o backup para /api/importar
```

`public/` é cópia byte a byte do app original; os únicos arquivos novos são
`public/js/modelo/config.js` e `public/js/modelo/api.js`, que **não são carregados**
pelo `index.html` atual.

---

## 3. Instalar as dependências

No terminal do VS Code, dentro da pasta do projeto:

```bash
npm install
```

Isso instala o `wrangler` (CLI da Cloudflare) listado em `devDependencies`.

---

## 4. Login na Cloudflare

```bash
npx wrangler login
```

Abre o navegador pedindo autorização. Aceite e volte ao terminal.

> Alternativa sem navegador (CI): crie um API Token no painel da Cloudflare com a permissão
> **Edit Cloudflare Workers** e exporte `CLOUDFLARE_API_TOKEN` antes dos comandos.

---

## 5. Criar o banco D1 e colar o `database_id`

```bash
npm run db:create
```

A saída é parecida com:

```
✅ Successfully created DB 'gerenciamento-servicos' in region ENAM
database_id = "12345678-abcd-4321-9876-abcdef123456"
```

1. Abra `wrangler.jsonc`.
2. Substitua **`SUBSTITUIR_PELO_ID_DO_D1`** pelo valor de `database_id` (mantenha as aspas).
3. Salve o arquivo.

Sem esse passo o `wrangler deploy` falha com erro de banco não encontrado.

---

## 6. Criar as tabelas e (opcional) o catálogo inicial

### 6.1 Banco local (para testar no seu computador)

```bash
npm run db:migrate:local
```

### 6.2 Banco de produção (Cloudflare)

```bash
npm run db:migrate:remote
```

O comando aplica `migrations/0001_init.sql` e, na sequência, `migrations/0002_seed_estoque.sql`.

> **Sobre o seed (0002):** ele insere as 8 categorias, 6 unidades e os 35 materiais do
> `estoque_inicial.json` usando `INSERT OR IGNORE` — ou seja, é **idempotente** e nunca
> sobrescreve dados existentes. Se você **não** quiser o catálogo inicial, apague (ou renomeie)
> `migrations/0002_seed_estoque.sql` **antes** do primeiro `migrate`.
>
> Para reaplicar o seed manualmente depois:
> ```bash
> npm run db:seed:local
> npm run db:seed:remote
> ```

Conferir as tabelas criadas:

```bash
npm run db:console          # local
npm run db:console:remote   # produção
```

---

## 7. Rodar localmente

```bash
npm run dev
```

Abra o endereço mostrado (normalmente `http://localhost:8787`).

Teste a API:

```bash
curl http://localhost:8787/api/health
# {"ok":true,"d1":"ok","app":"gerenciamento-servicos",...}
```

O app em `http://localhost:8787/` e o estoque em `http://localhost:8787/estoque/`
continuam funcionando com `localStorage`.

---

## 8. Publicar

```bash
npm run deploy
```

A saída mostra a URL pública, algo como:

```
https://gerenciamento-servicos.SEU-SUBDOMINIO.workers.dev
```

Pronto: o app está no ar. O `estoque/` fica em `.../estoque/`.

### Validar antes de publicar (opcional)

```bash
npx wrangler deploy --dry-run --outdir=/tmp/wrangler-out
```

Esse comando monta o bundle sem enviar nada para a Cloudflare.

---

## 9. Migrar os dados do navegador para o D1

### Passo 1 — exportar do navegador

1. Abra o app **no mesmo navegador/perfil** onde os dados estão salvos.
2. `F12` → aba **Console**.
3. Abra `scripts/exportar_localstorage.js`, copie **todo** o conteúdo e cole no console.
4. Pressione Enter. O arquivo `backup_d1.json` será baixado.

O console mostra quantos cadastros/tarefas/materiais foram exportados. Nada é apagado
do navegador.

### Passo 2 — enviar para a API

Com o Worker local rodando (`npm run dev`):

```bash
node scripts/importar_para_d1.mjs backup_d1.json
```

Contra produção:

```bash
node scripts/importar_para_d1.mjs backup_d1.json https://gerenciamento-servicos.SEU-SUBDOMINIO.workers.dev
```

Saída esperada:

```
Arquivo: backup_d1.json
Destino: https://.../api/importar
Conteúdo: 12 cadastro(s), 34 tarefa(s), 35 material(is).
Enviando...
Concluído em 850 ms.
Registros gravados:
  • clientes: 12
  • tarefas: 34
  ...
  • materiais: 35
```

Pode rodar quantas vezes quiser: a importação é **idempotente** (UPSERT por id).

### Passo 3 — conferir

```bash
curl https://SEU-WORKER.workers.dev/api/bootstrap
```

---

## 10. Ligar o app ao D1 (quando decidir)

Hoje `persistencia.js` lê e grava apenas no `localStorage`, de forma **síncrona**.
A API é assíncrona, então a troca exige três ajustes pequenos e explícitos:

1. Em `public/js/modelo/config.js`, mude `backend: 'localstorage'` para `backend: 'd1'`.
2. No `public/index.html`, depois de `js/modelo/persistencia.js`, acrescente:
   ```html
   <script src="js/modelo/config.js"></script>
   <script src="js/modelo/api.js"></script>
   ```
3. No bootstrap do app (função que chama `Armazenamento.carregarDadosArmazenados()` na
   inicialização, em `js/controlador/aplicacao.js`), carregue os dados antes de renderizar:
   ```js
   async function iniciarAplicacao() {
     if (window.APP_CONFIG && window.APP_CONFIG.backend === 'd1') {
       Estado.dadosClientes = await ApiD1.carregar();
     } else {
       const { lista } = Armazenamento.carregarDadosArmazenados();
       Estado.dadosClientes = lista;
     }
     // ...restante da inicialização atual (normalização, renderização)...
   }
   ```
   E, no ponto onde hoje se chama `Armazenamento.salvarEstado()`, use:
   ```js
   function persistir() {
     if (window.APP_CONFIG && window.APP_CONFIG.backend === 'd1') {
       ApiD1.salvar(Estado.dadosClientes); // assíncrono; erros ficam em .erros
       return true;
     }
     return Armazenamento.salvarEstado();
   }
   ```

O `ApiD1` já entrega pronto: `carregar()`, `salvar(clientes)`, `remover(id)`,
`estoque.carregar()`, `estoque.salvar(estoque)`, `importar(dados)`, `health()`, além de
métodos por recurso do estoque. Todos com timeout e mensagens de erro em português.

Enquanto os passos 1–3 não forem feitos, `config.js` e `api.js` ficam inertes.

---

## 11. API disponível

Base: `/api`. Todas as respostas são JSON; erros vêm como `{ "erro": "mensagem" }`.

| Método | Rota | O que faz |
|---|---|---|
| GET | `/api/health` | Testa o Worker e o D1 (`SELECT 1`) |
| GET | `/api/bootstrap` | `{clientes, estoque, meta}` no formato do localStorage |
| GET | `/api/clientes` | Lista cadastros completos (com tarefas/histórico/observações) |
| POST | `/api/clientes` | Cria cadastro (201) |
| GET | `/api/clientes/:id` | Um cadastro completo |
| PUT | `/api/clientes/:id` | Atualiza (cria se não existir: 200/201) |
| DELETE | `/api/clientes/:id` | Remove cadastro + filhos (204) |
| GET | `/api/clientes/:id/tarefas` | Tarefas do cadastro |
| POST | `/api/clientes/:id/tarefas` | Cria tarefa (201) |
| GET | `/api/tarefas?clienteId=&status=` | Lista plana de tarefas |
| GET | `/api/tarefas/:id` | Uma tarefa (com histórico e notas) |
| PUT | `/api/tarefas/:id` | Atualiza tarefa |
| DELETE | `/api/tarefas/:id` | Remove tarefa (204) |
| GET | `/api/estoque/materiais` | Lista materiais |
| POST | `/api/estoque/materiais` | Cria material (201; registra CADASTRO se qtd > 0) |
| GET/PUT/DELETE | `/api/estoque/materiais/:id` | Material por id (PUT registra AJUSTE se o saldo mudar) |
| GET | `/api/estoque/movimentacoes?materialId=&tipo=&limite=` | Histórico |
| POST | `/api/estoque/movimentacoes` | Registra movimentação e atualiza o saldo |
| PUT/DELETE | `/api/estoque/movimentacoes/:id` | **405** — histórico é imutável |
| GET/POST | `/api/estoque/fornecedores` | Lista/cria fornecedores |
| GET/PUT/DELETE | `/api/estoque/fornecedores/:id` | Fornecedor por id |
| GET/POST | `/api/estoque/unidades` | Lista/cria unidades |
| GET/PUT/DELETE | `/api/estoque/unidades/:sigla` | Unidade por sigla |
| GET/POST | `/api/estoque/categorias` | Lista/cria categorias |
| GET/PUT/DELETE | `/api/estoque/categorias/:nome` | Categoria por nome |
| POST | `/api/importar` | Importa `{clientes, estoque}` exportado do navegador |

Códigos de status usados: `200`, `201`, `204`, `400`, `401` (se token ativado),
`404`, `405`, `409`, `413`, `500`.

Exemplos:

```bash
curl http://localhost:8787/api/bootstrap
curl -X POST http://localhost:8787/api/clientes \
  -H "Content-Type: application/json" \
  -d '{"name":"Obra Teste","recordType":"obra","installationStatus":"ociosa"}'
curl -X POST http://localhost:8787/api/estoque/movimentacoes \
  -H "Content-Type: application/json" \
  -d '{"materialId":1,"tipo":"ENTRADA","qtd":5,"obs":"Compra"}'
```

---

## 12. Como as migrações funcionam

- `migrations/0001_init.sql` cria todas as tabelas e índices.
- `migrations/0002_seed_estoque.sql` insere o catálogo inicial (opcional/idempotente).
- O wrangler registra o que já foi aplicado na tabela interna `d1_migrations`.
  Rodar `npm run db:migrate:remote` de novo só aplica arquivos novos.
- Para criar uma alteração futura, adicione `migrations/0003_...sql` e rode o mesmo comando.
- `database_id` **não** é inventado: vem de `wrangler d1 create` (seção 5). É específico
  da sua conta; se trocar de conta, crie outro banco.

### Decisões de esquema (resumo)

- **`clientes`** guarda todos os campos de data separados (`registration_date`/`_time`,
  `scheduled_*`, `scheduled_at_*`, `deadline_*`, `start_*`, `completion_*`,
  `completion_*_original`, `cancellation_*`), `record_type`, `installation_status`,
  urgência/posição e `visited_statuses_json`.
- **`cliente_tarefas`** é a tabela que o Kanban/Gantt movimenta: `kanban_status`,
  `type`, `status` derivado (`completed`/`pending`), todas as datas e `code`.
- **`tarefa_historico`** e **`cliente_historico`** guardam os eventos de auditoria
  (from/to, tipo, motivo, nota, data/hora, marcações de correção). As colunas extras que
  o app grava (`origem`, `tarefaId`, `sincronizacaoAutomatica`, etc.) ficam em `extra_json`.
- **`tarefa_fases_notas`** e **`cliente_observacoes`** são as listas de anotações.
- **`estoque_materiais`** usa `id INTEGER PRIMARY KEY` (o app já numera assim);
  `categoria` e `un` são FKs para os catálogos, com `ON UPDATE CASCADE` (renomear categoria
  não quebra o material) e `ON DELETE RESTRICT` (não deixa apagar catálogo em uso — a API
  devolve 409).
- **`estoque_movimentacoes`** é histórico: `material_id` usa `ON DELETE SET NULL` para
  preservar a auditoria mesmo se o material for excluído, e `desc` guarda o nome do
  momento do lançamento.
- **`estoque_precos_fornecedor`**, **`estoque_codigos_fornecedor`** e as tabelas de
  cotação reproduzem os vínculos fornecedor ↔ material; `ON DELETE CASCADE` é usado
  quando o registro filho só existe por causa do pai.
- **`meta`** guarda versões e o cabeçalho do rascunho de cotação (`cotacao.numero`,
  `cotacao.fornecedor`, ...), pois é um registro único e não uma lista.
- **Sem `CHECK` de enum** de propósito: dados legados podem ter valores fora da lista
  (o próprio app normaliza ao carregar), então a validação acontece na aplicação —
  a API responde 400 para valores inválidos em criação/edição.
- **Campos não consultados** (listas abertas, estruturas variáveis) vão para `extra_json`,
  nunca campos essenciais. `created_at`/`updated_at` são TEXT em ISO 8601.
- `PRAGMA foreign_keys = ON` não é enviado no SQL: o D1 já aplica chaves estrangeiras
  por conexão por padrão.

> **Limitação conhecida:** as listas `exclusoes` e `importacoesNF` do estoque não têm
> tabela nesta primeira versão (não fazem parte do escopo). Se você usa esses recursos,
> eles continuam apenas no `localStorage` até uma migração futura.

---

## 13. Segurança

**A API é pública nesta etapa.** Qualquer pessoa com a URL pode ler e gravar dados.
Antes de usar em produção com dados reais, escolha uma das opções:

1. **Cloudflare Access** (recomendado): painel Cloudflare → **Zero Trust → Access →
   Applications** → crie uma aplicação para o domínio do Worker, com política de e-mail
   (ex.: somente o seu). O login passa a ser exigido para tudo, inclusive `/api/*`.
2. **Token simples**: já implementado no Worker. Defina o segredo e envie o cabeçalho:
   ```bash
   npx wrangler secret put API_TOKEN
   # depois, em cada chamada:
   # Authorization: Bearer <token>
   ```
   Para desenvolvimento local, copie `.dev.vars.example` para `.dev.vars` e preencha
   `API_TOKEN`. O arquivo `.dev.vars` está no `.gitignore`.
3. **Cloudflare Tunnel / domínio privado** se o app for só para uso interno.

Não suba `.dev.vars`, tokens ou `backup_d1.json` para o Git — já estão no `.gitignore`.

---

## 14. Validações feitas neste pacote

- `node --check` em **todos** os `.js`/`.mjs` do repositório (42 arquivos, incluindo
  `public/`) — sintaxe OK.
- `migrations/0001_init.sql` + `0002_seed_estoque.sql` aplicados em SQLite 3.40 com
  `PRAGMA foreign_keys = ON`; resultado: 35 materiais, 8 categorias, 6 unidades,
  `PRAGMA integrity_check` = `ok`, `PRAGMA foreign_key_check` sem linhas. Reaplicar o
  seed mantém 35 materiais (idempotência comprovada).
- `public/` comparado com o app original via `diff -r`: **nenhum arquivo alterado**.
  A única diferença são os dois arquivos exigidos, `js/modelo/config.js` e
  `js/modelo/api.js` (novos, não referenciados pelo HTML atual).
- Worker testado de verdade com `wrangler dev --local` + D1 local e `curl`:
  `GET /api/health` → `{"ok":true,"d1":"ok",...}`; `/` e `/estoque/` → 200 com os títulos
  corretos; `/js/...`, `/css/...`, `/js/modelo/config.js` e `/api.js` → 200;
  `/api/bootstrap` → 35 materiais, 8 categorias, 6 unidades.
- `npm run db:migrate:local` no D1 local do wrangler: 0001 e 0002 aplicados com sucesso.
- Script `scripts/importar_para_d1.mjs` executado contra o Worker local: importou
  1 cadastro, 1 tarefa, 2 eventos de histórico, 1 observação, 1 material, 1 movimentação,
  1 fornecedor, 1 preço, 1 código e 1 item de cotação; a segunda execução manteve as
  mesmas contagens (idempotente).
- Bateria de testes do roteador (44 verificações) cobrindo: health, bootstrap, assets,
  POST/GET/PUT/DELETE de cliente, POST/GET/PUT/DELETE de tarefa, validações 400, 404,
  405, material (criação, ajuste de saldo, categoria inválida), movimentações (entrada,
  bloqueio de PUT/DELETE), fornecedores, unidades e categorias com 409 por uso,
  importação idempotente, exclusão em cascata e integridade final — **todas passaram**.
- `npx wrangler deploy --dry-run --outdir=/tmp/wrangler-out` (wrangler 4.171.1):
  bundle gerado, 66 arquivos de assets lidos, 88,37 KiB (16,23 KiB gzip), bindings
  `DB`, `ASSETS` e `APP_ENV` reconhecidos — OK.

**Limitações explícitas:**

- O dry-run **não** publica nada e **não** valida credenciais da sua conta; ele apenas
  monta o bundle. O primeiro `npm run deploy` real precisa do seu login.
- O `database_id` do repositório é o marcador `SUBSTITUIR_PELO_ID_DO_D1`; o dry-run
  aceita esse valor, mas o deploy real exige o id verdadeiro (seção 5).
- As listas `exclusoes` e `importacoesNF` do estoque não foram migradas (fora do escopo
  desta etapa) — continuam apenas no `localStorage`.
- A API não tem autenticação nesta etapa (seção 13).

---

## 15. Problemas comuns

| Sintoma | Causa provável | Solução |
|---|---|---|
| `Couldn't find a D1 DB with the name or binding 'DB'` | `database_id` não preenchido | seção 5 |
| `no such table: clientes` | migração não aplicada no ambiente usado | `npm run db:migrate:local` ou `:remote` |
| `FOREIGN KEY constraint failed` ao criar material | categoria/unidade inexistente | cadastre a categoria/unidade ou use as do seed |
| App abre em branco em `file://` | o roteador usa `fetch('modules/...')` | sirva por HTTP (`npm run dev` ou deploy) |
| `/estoque/` sem estilo | cache do navegador | `Ctrl + Shift + R` |
| `fetch` da API retorna HTML | rota digitada errada | rotas começam com `/api/` |
| Erro de login no `wrangler` | sessão expirada | `npx wrangler logout` e `npx wrangler login` |
| Deploy antigo continua no ar | cache de borda | aguarde ~1 min ou use `?v=2` na URL |

---

## 16. Comandos exatos (cola rápida)

```bash
# 1. dependências e login
npm install
npx wrangler login

# 2. banco
npm run db:create
#    → copie o database_id para wrangler.jsonc

# 3. esquema + catálogo inicial
npm run db:migrate:local
npm run db:migrate:remote

# 4. teste local
npm run dev
curl http://localhost:8787/api/health

# 5. publicação
npm run deploy

# 6. migração dos dados do navegador
#    (console do navegador) cole scripts/exportar_localstorage.js
node scripts/importar_para_d1.mjs backup_d1.json https://SEU-WORKER.workers.dev

# 7. conferência
curl https://SEU-WORKER.workers.dev/api/bootstrap
```

---

## 17. Observação sobre a validação do `wrangler`

O `wrangler deploy --dry-run` depende de rede e de uma sessão válida. Se ele falhar em
ambiente sem internet ou sem login, o `wrangler.jsonc` ainda pode ser validado pelo
parse do JSONC (comentários são permitidos) e o Worker pelo `node --check`. Nesse caso,
rode o dry-run na sua máquina antes do primeiro deploy real.
