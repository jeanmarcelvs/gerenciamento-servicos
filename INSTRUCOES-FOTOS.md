# Fotos de Serviços — Cloudflare R2 + D1

Este guia explica como ativar o armazenamento de fotos de serviços (vinculadas ao
**cliente** e, opcionalmente, à **tarefa**) usando o **Cloudflare R2** e o **D1**.
As imagens ficam no bucket R2 `gerenciamento-servicos-fotos` (binding `FOTOS`);
o D1 guarda apenas os metadados na tabela `fotos` (`migrations/0005_fotos.sql`).

> As fotos **não** são gravadas no `localStorage` nem no JSON de clientes. Elas
> vivem no servidor e são carregadas sob demanda pelo modal de fotos.

---

## 1. Pré-requisitos

- Conta Cloudflare (plano Free serve).
- Node.js 18+ e `npm install` feito na pasta do projeto.
- **Meio de pagamento cadastrado na conta Cloudflare** (cartão). O R2 exige um
  método de pagamento ativo para habilitar o serviço, mesmo dentro da franquia
  gratuita — dentro dos limites abaixo **não há cobrança**.

### Franquia gratuita do R2

| Recurso | Limite gratuito mensal |
|---|---|
| Armazenamento | 10 GB |
| Escritas (uploads/gravações) | 1 milhão / mês |
| Leituras (downloads/visualizações) | 10 milhões / mês |
| Egress (saída de dados) | **Grátis / sem custo** |

Acima da franquia, a cobrança segue a tabela vigente da Cloudflare. Para um uso
normal de fotos de serviços (alguns GB e milhares de acessos/mês), fica dentro do
grátis. Acompanhe em **Cloudflare Dashboard → R2 → Metrics**.

> **Importante:** o bucket precisa existir **antes** do `wrangler deploy`, porque o
> `wrangler.jsonc` declara o binding `FOTOS` apontando para ele. Sem o bucket, o
> deploy falha; e sem o binding, a API responde
> `503 R2 não configurado: crie o bucket ... e rode wrangler deploy`.

---

## 2. Comandos no terminal (VS Code — PowerShell ou bash)

Abra o terminal integrado do VS Code (**Terminal → Novo Terminal**) e entre na
pasta do projeto (onde está o `package.json`):

```bash
cd caminho\para\gerenciamento-servicos
```

### 2.1 Instalar dependências e fazer login

```bash
npm install
npx wrangler login
```

O login abre o navegador para autorizar a conta Cloudflare. Se preferir token/CI,
defina `CLOUDFLARE_API_TOKEN` com um token que tenha permissão de editar Workers,
D1 e R2.

### 2.2 Criar o bucket R2 (uma única vez)

```bash
npx wrangler r2 bucket create gerenciamento-servicos-fotos
```

(equivale a `npm run fotos:bucket`)

Se o bucket já existir, o comando apenas informa que ele existe — não apaga nada.
Para conferir os buckets da conta: `npx wrangler r2 bucket list`.

> **Erro `R2 bucket 'gerenciamento-servicos-fotos' not found ... [code: 10085]` no
> `wrangler deploy`:** significa que o bucket ainda não foi criado. Rode o comando
> acima (depois de habilitar o R2 no painel da Cloudflare, que pede meio de pagamento
> cadastrado) e faça o deploy novamente. O deploy não cria o bucket sozinho.

### 2.3 Aplicar a migração do D1 (cria a tabela `fotos`)

Produção (banco remoto):

```bash
npx wrangler d1 migrations apply gerenciamento-servicos --remote
```

(equivale a `npm run fotos:migrate:remote` — aplica apenas as migrações novas,
incluindo `0005_fotos.sql`).

### 2.4 Publicar o Worker

```bash
npx wrangler deploy
```

(equivale a `npm run deploy`)

A saída mostra a URL pública (`https://gerenciamento-servicos.SEU-SUBDOMINIO.workers.dev`).

### 2.5 Testar localmente (opcional)

```bash
npx wrangler d1 migrations apply gerenciamento-servicos --local
npm run dev
```

(equivale a `npm run fotos:migrate:local` e depois `npm run dev`).

Abra `http://localhost:8787`. O R2 local do Wrangler (`wrangler dev`) simula o
bucket automaticamente — não é preciso criar o bucket real para testar localmente.
Se quiser testar sem R2 local, a API devolve a mensagem 503 clara de R2 ausente.

> Se você já tinha o banco local criado, rode apenas o `--local` de novo para
> aplicar a `0005_fotos.sql`.

---

## 3. Scripts adicionados ao `package.json`

| Script | Comando |
|---|---|
| `npm run fotos:bucket` | `wrangler r2 bucket create gerenciamento-servicos-fotos` |
| `npm run fotos:migrate:remote` | `wrangler d1 migrations apply gerenciamento-servicos --remote` |
| `npm run fotos:migrate:local` | `wrangler d1 migrations apply gerenciamento-servicos --local` |

---

## 4. Configuração

### `wrangler.jsonc`

```jsonc
"r2_buckets": [
  {
    "binding": "FOTOS",
    "bucket_name": "gerenciamento-servicos-fotos"
  }
]
```

### Tabela `fotos` (`migrations/0005_fotos.sql`)

| Coluna | Tipo | Descrição |
|---|---|---|
| `id` | TEXT PRIMARY KEY | Id único (`f_...`) |
| `cliente_id` | TEXT NOT NULL | FK → `clientes.id` (obrigatório) |
| `tarefa_id` | TEXT NULL | FK → `cliente_tarefas.id` (NULL = foto geral do cliente) |
| `chave` | TEXT NOT NULL UNIQUE | Caminho do objeto no R2 |
| `nome_arquivo` | TEXT | Nome original do arquivo |
| `content_type` | TEXT | MIME type (`image/jpeg`, `image/png`, ...) |
| `tamanho` | INTEGER | Tamanho em bytes |
| `descricao` | TEXT | Descrição opcional |
| `criado_em` | TEXT | Data/hora ISO 8601 (UTC) |

Índices: `idx_fotos_cliente (cliente_id)` e `idx_fotos_tarefa (tarefa_id)`.

Chave no R2: `${clienteId}/${tarefaId || 'cliente'}/${id}.${ext}`.

---

## 5. API

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/fotos` | Envia foto (`multipart/form-data`: `arquivo` obrigatório, `clienteId` obrigatório, `tarefaId` opcional, `descricao` opcional) |
| GET | `/api/fotos?clienteId=...&tarefaId=...` | Lista metadados; `tarefaId=null` ou vazio lista fotos gerais do cliente |
| GET | `/api/fotos/:id/arquivo` | Devolve os bytes da imagem (Content-Type correto, `Cache-Control` longo) |
| DELETE | `/api/fotos/:id` | Remove do R2 e do D1 (somente gerente) |
| POST | `/api/fotos/:id/solicitar-exclusao` | Eletricista solicita ao gerente a exclusão de foto própria |

Validações do upload:
- somente imagens `image/jpeg`, `image/png`, `image/webp`, `image/gif`,
  `image/heic`/`image/heif`;
- limite de **10 MB** por arquivo;
- o cliente precisa existir; quando `tarefaId` é informado, a tarefa precisa
  existir e pertencer ao cliente.

Se o token opcional `API_TOKEN` estiver configurado no Worker, as rotas seguem a
mesma regra das demais (`Authorization: Bearer <token>`). No front, o token pode
ser definido em `public/js/modelo/config.js` como `apiToken` (opcional).

Erros de R2 ausente retornam `503` com a mensagem:
`R2 não configurado: crie o bucket "gerenciamento-servicos-fotos" (...) e rode npx wrangler deploy.`

Exemplo com `curl`:

```bash
curl -X POST http://localhost:8787/api/fotos \
  -F "arquivo=@foto.jpg" \
  -F "clienteId=c_123" \
  -F "tarefaId=t_456" \
  -F "descricao=Antes do serviço"

curl "http://localhost:8787/api/fotos?clienteId=c_123&tarefaId=t_456"
curl "http://localhost:8787/api/fotos?clienteId=c_123&tarefaId=null"
```

---

## 6. Uso na interface

- Na tela **Gerenciamento do registro**, cada tarefa tem um botão **Fotos**
  (ícone de câmera) que abre o modal vinculado ao cliente e à tarefa.
- No cabeçalho do registro há o botão **Fotos**, para as fotos gerais do
  serviço/cliente (`tarefaId` nulo).
- No modal: upload múltiplo (`accept="image/*"` e `capture="environment"` para
  celular), descrição opcional, miniaturas, visualização ampliada ao clicar e
  botão de excluir.
- Offline/falha de API: o modal mostra uma mensagem amigável e o restante do app
  continua funcionando com o cache local.

---

## 7. Limitações e observações

- **Exclusão em cascata:** ao excluir um cliente ou uma tarefa por outras rotas
  (`DELETE /api/clientes/:id`, substituição de tarefas no `PUT`), os metadados
  das fotos são removidos pelo `ON DELETE CASCADE`, mas os objetos no R2 podem
  ficar órfãos. Para liberar espaço, remova-os pelo painel Cloudflare (R2 →
  bucket) ou exclua antes as fotos pelo botão de excluir do modal. A rota
  `DELETE /api/fotos/:id` remove dos dois lugares.
- **Cache longo:** o arquivo é servido com `Cache-Control: public, max-age=31536000,
  immutable`; cada foto tem URL única por id, então isso é seguro.
- **HEIC:** aceito no upload; a exibição depende do suporte do navegador
  (Safari/iOS exibe; alguns navegadores desktop não).
- **Vídeo/PDF** não são aceitos nesta versão (somente imagens).
- O modal de fotos depende da API; com `backend: 'localstorage'` ou offline o
  restante do app funciona normalmente, mas as fotos não são exibidas.
- O R2 exige meio de pagamento cadastrado na conta Cloudflare para ativar o
  serviço, mesmo sem cobrança dentro da franquia gratuita.
