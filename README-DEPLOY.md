# Deploy no Cloudflare — Gestão de Obras & Instalações + Estoque

Este repositório publica o app **exatamente como ele é hoje** (HTML/CSS/JS puro, sem build)
no Cloudflare Workers com **Static Assets**, e já deixa pronta a **API + banco D1**.

> **Importante:** a persistência já foi virada para o **D1**. O `localStorage`
> continua sendo a store síncrona da UI e a cópia de emergência, enquanto a API é a
> fonte da verdade (bootstrap na abertura + gravação por diff com fila durável).
> Para voltar ao comportamento antigo, basta trocar a flag em
> `public/js/modelo/config.js` (seção 10.5). Detalhes na seção 10.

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
  js/modelo/config.js            flag de backend (padrão: d1)
  js/modelo/api.js               cliente REST do D1
  js/modelo/sincronizacao.js     fila durável, diff, bootstrap e conferência
  js/visao/sincronizacao.js      selo do cabeçalho + modal de conferência
scripts/
  exportar_localstorage.js       snippet para o console do navegador
  importar_para_d1.mjs           envia o backup para /api/importar
```

`public/` é a cópia canônica do app; `work/app/APP` (quando presente no pacote de
trabalho) recebe os mesmos arquivos. Os arquivos de sincronização são carregados
pelo `index.html` e pelo `estoque/index.html`.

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

## 5. Banco D1 já configurado

O `wrangler.jsonc` já aponta para o banco D1 existente da conta
(`database_name: gerenciamento-servicos`, `database_id` preenchido). Não é
preciso rodar `wrangler d1 create` de novo. Só faça isso se for recriar o banco
em outra conta e então atualize o `database_id` no `wrangler.jsonc`.

### 5.1 Bucket R2 das fotos (obrigatório antes do deploy)

O binding `FOTOS` do `wrangler.jsonc` exige que o bucket exista **antes** do
`wrangler deploy`. Se ele não existir, o deploy falha com:

```
R2 bucket 'gerenciamento-servicos-fotos' not found ... [code: 10085]
```

Crie uma única vez (a conta precisa ter o R2 habilitado; a Cloudflare pede um
meio de pagamento cadastrado mesmo dentro da franquia gratuita):

```bash
npx wrangler r2 bucket create gerenciamento-servicos-fotos
```

Se o bucket já existir, pule este comando. Para conferir:

```bash
npx wrangler r2 bucket list
```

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

## 10. Virada para o D1 (já implementada)

O app está com `backend: 'd1'` em `public/js/modelo/config.js`. A arquitetura é
**cache local síncrono + API assíncrona**:

| Camada | Papel |
|---|---|
| `localStorage` | Continua sendo a store síncrona que a UI lê/grava. É também a cópia de emergência. |
| `GET /api/bootstrap` | Na abertura, popula o cache (timeout curto de 8 s). |
| `js/modelo/sincronizacao.js` | Fila durável, diff por entidade, retry, bootstrap, status e conferência. |
| `js/visao/sincronizacao.js` | Selo no cabeçalho + tela de conferência de divergências. |

### 10.1 Como funciona a abertura

1. Se houver fila pendente em `sync_d1_pendente_v1`, ela é **enviada primeiro**.
   Se o envio falhar, o app **não** recarrega o D1 (não sobrescreve alteração local).
2. `GET /api/bootstrap` (timeout curto). Sucesso → grava cadastros e estoque no
   cache, atualiza `d1_ultimo_sync` e renderiza a partir do D1.
3. Falha/offline → renderiza o cache e o selo mostra “Offline — usando cópia local”.
   Se não houver cache nem D1, mantém o fluxo antigo (`estoque_inicial` etc.).
4. Nada disso dispara nova sincronização: o bootstrap roda com a flag de suspensão
   (`Sincronizacao.iniciarSessao()/finalizarSessao()`), que também evita loop quando
   o cache é reescrito na normalização inicial.

### 10.2 Como funciona a gravação (diff)

`Armazenamento.salvarEstado()` e `EstoqueDB.salvar()` continuam **síncronos**: gravam
no cache e apenas agendam a sincronização (debounce de 2 s). Depois disso:

- **Cadastros**: compara o hash de cada cliente com o snapshot do último envio.
  Novos/alterados → `PUT /api/clientes/:id`; removidos → `DELETE /api/clientes/:id`.
  O PUT envia o cadastro completo (tarefas, histórico, observações), como a API espera.
- **Estoque**: envia por `POST /api/importar` somente as coleções alteradas
  (`materiais`, `movimentacoes` — só as novas, `fornecedores`, `precosFornecedor`,
  `codigosFornecedor`, `categorias`, `unidades`, `cotacao`). Materiais/fornecedores
  removidos → `DELETE` nos endpoints correspondentes. Movimentações nunca são apagadas.
- Duas gravações seguidas do mesmo registro antes do envio viram **uma** operação
  (coalescência por `tipo:id` e mescla das listas de estoque).

A fila fica em `sync_d1_pendente_v1` como `[{tipo, entidade, id, colecao, payload,
chave, tentativas}]` e sobrevive a recarregar a página. Ela é processada em série,
com retry exponencial (4 tentativas por abertura; a operação nunca é descartada).

### 10.3 Conflito e offline

- **Conflito**: o D1 vence na abertura, mas **só depois** que a fila pendente esvazia.
  Se a fila não puder ser enviada, o app continua no cache.
- **Offline**: o app funciona 100% no cache, a fila cresce e o selo fica “Offline — N
  pendente(s)”. O evento `online` e um vigia de 30 s retomam o envio automaticamente.
- **401** (se `API_TOKEN` for ativado no Worker): o selo mostra “D1 — não autorizado”,
  a fila é preservada e nenhum dado local é apagado. O front não guarda token.

### 10.4 Selo e tela de conferência

O botão no cabeçalho (ao lado de “Faturamento”) mostra o estado:
“D1 sincronizado”, “Sincronizando…”, “D1 — N pendente(s)”, “Offline — …” ou
“D1 — não autorizado”. O tooltip traz a última sincronização. **Clicar abre a
conferência.**

A tela compara o cache com um `GET /api/bootstrap` fresco e lista, por coleção
(cadastros, tarefas, materiais, movimentações, fornecedores, preços, códigos,
categorias, unidades e cotação): contagem local/D1, ids só no local, ids só no D1
e ids com conteúdo diferente (hash). Ações:

| Ação | Efeito |
|---|---|
| **Enviar diferenças locais para o D1** | Envia só os registros que existem/estão diferentes no cache. **Não apaga** nada no D1. Pede confirmação. |
| **Baixar D1 para o cache** | Substitui o cache pelo D1. Antes, guarda `simple_electric_tasks_v3_safety`, `estoque_materiais_wallbox_db_seguranca` e `sync_d1_pendente_v1_seguranca`; a fila pendente é cancelada. Pede confirmação e recarrega a página. |
| **Recarregar conferência** | Faz nova leitura do D1 sem alterar nada. |

Nenhuma ação apaga dados sem confirmação. Falha de rede aparece como aviso na tela,
nunca como `alert`.

### 10.5 Como reverter para localStorage

Em `public/js/modelo/config.js`, troque:

```js
backend: 'd1'
```

por:

```js
backend: 'localstorage'
```

Recarregue com `Ctrl + Shift + R`. Com a flag em `localstorage`, `sincronizacao.js`,
`api.js` e a tela de conferência ficam inertes; o comportamento volta a ser
exatamente o anterior (o selo aparece como “Local (sem D1)”). Não é preciso remover
scripts nem limpar chaves. Se quiser descartar a fila antiga antes de voltar, abra a
conferência e use “Baixar D1 para o cache”.

### 10.6 Limitações conhecidas desta etapa

- `estoque.exclusoes` e `estoque.importacoesNF` continuam **apenas no cache** (não têm
  tabela no D1 nesta versão, como já registrado na seção 12).
- A conferência compara conteúdo por hash; ela não faz merge campo a campo.
- Os dois contextos (Quadro e iframe do Estoque) compartilham a mesma fila no
  `localStorage`. As operações são idempotentes (PUT/upsert e DELETE), então uma
  retomada duplicada não corrompe dados.
- A API exige login por usuário; gerente tem acesso total e eletricista só acessa o módulo de operação (seção 13).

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
| GET | `/api/estoque/reset-movimentacoes` | Prévia do reset (quantos registros serão apagados) |
| POST | `/api/estoque/reset-movimentacoes` | **Reset seguro**: apaga movimentações/camadas e zera saldos (senha + frase + justificativa) |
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

### 11.1 Reset de movimentações de estoque

A rota `POST /api/estoque/reset-movimentacoes` zera **somente** o estoque: apaga
`estoque_movimentacoes` (entradas, saídas, ajustes, acertos e as movimentações vinculadas
a clientes/atividades), apaga `estoque_camadas_custo` e coloca `qtd_estoque = 0` em todos
os materiais. Cadastros, clientes, tarefas, status, observações, Kanban/Gantt e posições
não são tocados.

Exige três confirmações: frase `ZERAR ESTOQUE`, justificativa com 10+ caracteres e a senha
`18192320`, conferida no servidor. Cada execução fica em `estoque_reset_auditoria`.

Na tela: **Estoque → Relatório de movimentações → Zerar movimentações**.

Detalhes e comandos: [`docs/RESET-ESTOQUE.md`](docs/RESET-ESTOQUE.md).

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

## 13. Segurança e perfis

A aplicação agora exige **login por usuário** (sessões Bearer de 7 dias, senha em
PBKDF2-SHA256). Perfis:

- **gerente**: acesso total (app completo, usuários, aprovações, expediente, fotos,
  datas retroativas sem senha).
- **eletricista**: acessa somente o módulo de operação (`/api/operacao/*` e fotos
  conforme as regras); qualquer outra rota retorna 403 e a interface não exibe os
  demais módulos.

O usuário gerente padrão é criado pela migração `0006_usuarios.sql`:
login `jeanmarcelvs`, senha `18192320`. Troque a senha após o primeiro acesso em
**Usuários → Editar**. O `API_TOKEN` opcional continua aceito como compatibilidade
(Bearer) para scripts, mas não é necessário para o app.

**Reset de estoque**: a rota exige frase de confirmação, justificativa e a senha
`18192320` (conferida no Worker). Para trocar, edite `SENHA_RESET` em
`src/api/reset-estoque.js` e rode `npm run deploy`.

Não suba `.dev.vars`, tokens ou `backup_d1.json` para o Git — já estão no `.gitignore`.

---


## 13-A. Experiência mobile (celular) — implementação e evidências

Objetivo: permitir **ver e operar** todo o sistema (obras + estoque) em telas de
smartphone, sem alterar o desktop, a lógica de negócio, o `localStorage`, a API/D1
nem a impressão/PDF. Toda a camada mobile está em `@media screen`; o bloco
`@media print` do faturamento e a geração de PDF não foram tocados.

### Estratégia por tela

| Área | Estratégia mobile |
| --- | --- |
| Cabeçalho | Botão hambúrguer (44×44) abre uma **gaveta** com todas as ações: D1/sync, Faturamento, Pendências, Novo Registro, Relatório, Backup e Importar. Marca compacta; `env(safe-area-inset-*)` no topo. |
| Abas | Barra rolável horizontal com rótulos visíveis e alvo ≥ 44 px; todas as abas continuam acessíveis. |
| Kanban | **Uma coluna por vez** com seletor de etapa e contador (Ociosas/Agendadas/Em Andamento/Concluídas). Cada cartão recebe **Mover** (seletor das 4 etapas) e **Abrir**, usando as mesmas funções do desktop (`moverTarefaParaStatus` / `moverClienteParaStatus`), com motivo, datas, senha e regras de conclusão preservados. Concluídas continua compacta e com “Ver todas”. |
| Gantt | Coluna de tarefas fixa e mais estreita (132 px) no celular; o gráfico rola **dentro** de `.gantt-wrap`, com dica “arraste para o lado”. Zoom/período e “Hoje” com alvos ≥ 44 px; barras/marcos com 44 px de altura e toque abre a tarefa. |
| Lista Geral | Tabela convertida em **cartões empilhados** com rótulos (`data-label`), botão Gerenciar em largura total. |
| Cronograma / KPIs / Financeiro | Grades passam a 1–2 colunas; valores e chips quebram linha, sem truncar. |
| Gerenciamento | Formulários em 1 coluna, rótulos acima, inputs de 16 px; barra “Salvar Alterações” permanece fixa no rodapé. |
| Modais (tarefa, cadastro, relatório, notas, datas, movimentação, faturamento, estoque) | Em ≤ 640 px ocupam a tela inteira (`100dvh`), corpo com scroll e cabeçalho/rodapé fixos; fechar sempre com alvo ≥ 44 px. |
| Faturamento | Prévia cabe na largura e quebra texto; impressão/PDF seguem usando a área `print-only` e o CSS `@media print` original. |
| Sync / backup | Conferência D1 em tela cheia com resumo em 1 coluna e tabela com rolagem interna; gaveta mantém backup/importação acessíveis. |
| Estoque `/estoque/` | Dashboard em 1 coluna; tabelas em cartões (`tabela-mobile-cards`); formulários em 1 coluna com 16 px; abas roláveis. |
| Nota de entrada | Tabela larga rola **dentro** de `.nf-table-scroll`, primeira coluna (`#`) fixa e dica de arraste; quantidade/unidade/preço/vínculo continuam editáveis; “Confirmar entrada” fica fixo e sempre alcançável. |
| Histórico / movimentações | Tabela larga com rolagem interna e primeira coluna (Data/Hora) fixa. |
| Reposição, fornecedores, cadastro, cotação | Tabelas em cartões; cotação empilha catálogo e painel da lista; rodapé do painel fica fixo. |
| Safe areas | `env(safe-area-inset-top/bottom)` no topo, gaveta, modais, rodapés e toasts. |

### Arquivos alterados

- `public/index.html` (gaveta, marca compacta, rótulos de backup/importar)
- `public/css/estilos.css` (camada mobile ≤ 768/≤ 640, sem tocar no desktop/print)
- `public/js/visao/telas.js` (abrir/fechar gaveta; `data-label` da Lista Geral)
- `public/js/visao/painel.js` (seletor de coluna mobile por raia)
- `public/js/visao/componentes.js` (ações **Mover** / **Abrir** nos cartões)
- `public/js/visao/dialogos.js` (modal seletor de etapa)
- `public/js/visao/gantt.js` (largura da coluna fixa no celular + redesenho ao girar)
- `public/js/controlador/quadro.js` (`abrirModalMoverMobile`, `executarMoverMobile`, `fecharModalMoverMobile`)
- `public/estoque/css/modules.css` (camada mobile do estoque, cartões, modais, NF)
- `public/estoque/modules/*.html` e `*.js` (classes de cartão, `data-label`, dicas de rolagem)
- `public/estoque/js/modulos-html.js` (templates embutidos regenerados a partir dos HTML)
- `README-DEPLOY.md` (esta seção)

### Medições reais (Playwright + Chromium, 08/12/2026)

Servidor local `python3 -m http.server` em `public/`, dados semeados a partir de
`backup_completo_2026-12-08_9794207b.json` (22 cadastros, 83 tarefas, 94 materiais,
128 movimentações). Para cada viewport mediu-se
`document.documentElement.scrollWidth - innerWidth`, todos os elementos interativos
visíveis (`button`, `a`, `input`, `select`, `textarea`, `[role=button]`, `summary`) e
textos com `overflow: hidden/clip` cujo `scrollWidth > clientWidth`.

| Viewport | Overflow de página | Alvos < 44 px | Textos essenciais cortados |
| --- | --- | --- | --- |
| 360×800 | 0 px em todas as 15 telas medidas | 0 | 0 |
| 390×844 | 0 px em todas as 15 telas medidas | 0 | 0 |
| 414×896 | 0 px em todas as 15 telas medidas | 0 | 0 |
| 768×1024 | 0 px em todas as 15 telas medidas | 4 (setas de prioridade 44×24 — ícones secundários, mínimo 24 px) | 0 |

Telas medidas: Quadro/Kanban, Lista Geral, Gantt, Cronograma, Estoque (aba),
Movimentações, modal de tarefa e, no módulo `/estoque/`: Consulta, Entrada NF,
Dashboard, Histórico, Reposição, Fornecedores, Cadastro e Cotação.

### Fluxos exercitados no navegador

- abrir a gaveta e percorrer todas as abas;
- mover uma tarefa pelo seletor mobile (Ociosas → Em Andamento) e confirmar o diálogo;
- alternar a coluna mobile para Concluídas;
- abrir o modal de tarefa, preencher e salvar (83 → 84 tarefas);
- abrir os modais de cadastro, relatório, pendências, notas, datas e movimentação —
  todos em tela cheia (390×844) com fechar ≥ 44 px;
- rolar o Gantt dentro do gráfico (368 px visíveis de 1308 px) e abrir tarefa pela barra;
- abrir a prévia de faturamento e a conferência D1 em tela cheia;
- importar um CSV na Nota de Entrada (2 itens), editar a quantidade na linha e conferir
  o botão “Confirmar entrada”;
- abrir o modal de movimentação do estoque em tela cheia.

### Validações de regressão

- `node --check` em todos os JS alterados.
- `node work/teste_kanban_gantt.js` (35/35), `node work/teste_sync.js` (106/106),
  `node work/teste_view.js` (ok) e `node work/teste_faturamento.js` (26/26).
- Emulação `@media print`: `.app-topbar` fica `display: none` e
  `#print-executive-content` fica `display: block` — comportamento original preservado.
- Desktop 1366×900: gaveta/hambúrguer e abas mobile ficam `display: none`; Kanban
  mantém as 4 colunas; Lista Geral continua `<table>`; Gantt mantém coluna de 360 px;
  overflow 0.

### Limitações

- As medições usam dados reais do backup, mas em Chromium headless; não substituem
  teste em aparelho físico (iOS/Android). O CSS usa `100dvh` e safe areas previstos
  para os navegadores atuais.
- 4 setas de prioridade em 768 px têm 44×24 px (ícone secundário, acima do mínimo
  de 24 px exigido); nos viewports ≤ 414 px todas as medições ficaram ≥ 44 px.
- A tabela da Nota de Entrada mantém rolagem horizontal interna por natureza
  (8 colunas com edição); a primeira coluna fica fixa e o botão de confirmação é
  fixo no rodapé.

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
- O `database_id` do `wrangler.jsonc` já é o banco D1 real da conta; o deploy real
  ainda exige `wrangler login` e o bucket R2 criado (seção 5).
- As listas `exclusoes` e `importacoesNF` do estoque não foram migradas (fora do escopo
  desta etapa) — continuam apenas no `localStorage`.
- A API usa autenticação por sessão (gerente/eletricista) desde a migração 0006 (seção 13).

---

## 14-A. Fotos de serviços (Cloudflare R2 + D1)

As fotos de serviços ficam no bucket R2 `gerenciamento-servicos-fotos` (binding
`FOTOS`) e os metadados na tabela `fotos` (`migrations/0005_fotos.sql`).
Passo a passo completo, franquia gratuita e comandos: [`INSTRUCOES-FOTOS.md`](INSTRUCOES-FOTOS.md).

Resumo dos comandos (o bucket precisa existir antes do deploy):

```bash
npm install
npx wrangler login
npx wrangler r2 bucket create gerenciamento-servicos-fotos
npx wrangler d1 migrations apply gerenciamento-servicos --remote
npx wrangler deploy
```

Testes locais: `npx wrangler d1 migrations apply gerenciamento-servicos --local`
e `npm run dev`. Scripts prontos: `npm run fotos:bucket`, `npm run fotos:migrate:remote`
e `npm run fotos:migrate:local`.

> O R2 exige meio de pagamento cadastrado na conta Cloudflare (sem cobrança dentro
da franquia gratuita: 10 GB, 1M escritas e 10M leituras/mês, egress grátis).

Rotas: `POST /api/fotos`, `GET /api/fotos?clienteId=&tarefaId=`,
`GET /api/fotos/:id/arquivo` e `DELETE /api/fotos/:id`.

---

## 14-B. Usuários, login e operação do eletricista

Login por usuário (perfis `gerente`/`eletricista`), módulo de operação do eletricista,
expediente, aprovações e CRUD de usuários. Passo a passo, endpoints e regras:
[`INSTRUCOES-USUARIOS.md`](INSTRUCOES-USUARIOS.md).

```bash
npm install
npx wrangler login
npx wrangler d1 migrations apply gerenciamento-servicos --remote
npx wrangler deploy
```

Gerente padrão: login `jeanmarcelvs`, senha `18192320` (troque após o primeiro acesso).
Testes locais: `npx wrangler d1 migrations apply gerenciamento-servicos --local` e `npm run dev`.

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

## 16. Comandos exatos (cola rápida — Cloudflare)

No terminal integrado do VS Code, dentro da pasta do projeto:

```bash
# 1. dependências e login na Cloudflare
npm install
npx wrangler login

# 2. criar o bucket R2 das fotos (uma única vez; pule se já existir)
npx wrangler r2 bucket create gerenciamento-servicos-fotos

# 3. aplicar as migrações no D1 remoto (0001..0006: estoque, fotos, usuários)
npx wrangler d1 migrations apply gerenciamento-servicos --remote

# 4. publicar o Worker
npx wrangler deploy
```

Atalhos: `npm run cloudflare:setup` (primeira vez, cria bucket + migra + deploy)
e `npm run deploy:remote` (migra + deploy quando o bucket já existe).

Teste local:

```bash
npx wrangler d1 migrations apply gerenciamento-servicos --local
npx wrangler dev
# abra http://localhost:8787 — login jeanmarcelvs / 18192320
```

Conferência rápida após o deploy:

```bash
curl https://SEU-WORKER.workers.dev/api/health
```

Se precisar migrar dados antigos do navegador: exporte pelo console
(`scripts/exportar_localstorage.js`) e rode
`node scripts/importar_para_d1.mjs backup_d1.json https://SEU-WORKER.workers.dev`
(agora exigindo login: use `API_TOKEN` ou faça a importação pela própria interface
autenticada quando aplicável).

---

## 17. Observação sobre a validação do `wrangler`

O `wrangler deploy --dry-run` depende de rede e de uma sessão válida. Se ele falhar em
ambiente sem internet ou sem login, o `wrangler.jsonc` ainda pode ser validado pelo
parse do JSONC (comentários são permitidos) e o Worker pelo `node --check`. Nesse caso,
rode o dry-run na sua máquina antes do primeiro deploy real.

---

## 18. Validação específica da virada para o D1

Executado neste pacote:

- `node --check` em todos os `.js` alterados (`config.js`, `api.js`, `sincronizacao.js`,
  `persistencia.js`, `aplicacao.js`, `visao/sincronizacao.js`, `estoque/js/db.js`) — OK.
- Teste automatizado em Node com `fetch` simulado (`work/teste_sync.js`), **106/106
  verificações**: bootstrap popula o cache; editar 1 cliente gera 1 PUT; excluir gera
  DELETE; falha de rede mantém fila e cache; retry drena a fila; duas edições seguidas
  geram 1 PUT; estoque envia só a movimentação nova e só o material alterado;
  conferência detecta só-local, só-D1 e hash diferente; 401 preserva a fila; abertura
  com fila pendente envia antes de recarregar o D1; “enviar diferenças” não apaga no D1;
  “baixar D1” substitui o cache, limpa a fila e guarda cópias de segurança.
- Smoke test da visão (`work/teste_view.js`, DOM mínimo): **9/9** — selo criado/atualizado,
  modal abre, tabela renderiza ids só-local/só-D1, aviso de pendência e fechamento.
- `diff -rq public work/app/APP` sem diferenças nos arquivos alterados (o pacote de
  trabalho mantém as duas cópias espelhadas).

**Não executado neste ambiente:** E2E com `wrangler dev` + Playwright/Chromium (não há
`wrangler`, Chromium nem Playwright instalados aqui) e deploy real (exige login da
conta). O teste de integração do Worker e do D1 remoto deve ser feito na máquina do
usuário com `npm run dev` e um teste manual: abrir o app, editar um cadastro, aguardar
o selo “D1 sincronizado”, recarregar e confirmar a persistência; abrir a conferência.

