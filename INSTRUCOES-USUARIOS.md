# Usuários, Login e Operação do Eletricista

Este guia cobre a autenticação por usuário (perfis **gerente** e **eletricista**),
o módulo de operação do eletricista (início de tarefa com registro automático de
data/hora, expediente e aprovações) e o fluxo de exclusão de fotos.

---

## 1. Credenciais do gerente padrão

| Campo | Valor |
|---|---|
| Login | `jeanmarcelvs` |
| Senha | `18192320` |
| Perfil | `gerente` |

> **Recomendação:** após o primeiro login, abra **Usuários → Editar** e troque a
> senha do gerente. A senha é gravada com PBKDF2-SHA256 (100.000 iterações, salt
> aleatório de 16 bytes); nunca em texto puro.

O usuário padrão é inserido pela migração `migrations/0006_usuarios.sql` com hash
pré-calculado compatível com a verificação WebCrypto do Worker.

---

## 2. Comandos Wrangler

No terminal integrado do VS Code, dentro da pasta do projeto:

```bash
npm install
npx wrangler login
npx wrangler r2 bucket create gerenciamento-servicos-fotos
npx wrangler d1 migrations apply gerenciamento-servicos --remote
npx wrangler deploy
```

> O bucket R2 só precisa ser criado uma vez; se já existir, pule o `r2 bucket create`.
> Sem o bucket, o deploy falha com o código `10085`.

Para testar localmente:

```bash
npx wrangler d1 migrations apply gerenciamento-servicos --local
npm run dev
```

Scripts prontos no `package.json`:
`npm run usuarios:migrate:remote` e `npm run usuarios:migrate:local` (equivalentes
ao `migrations apply` acima).

> As migrações `0005_fotos.sql` (R2) e `0006_usuarios.sql` (usuários/operação) são
> aplicadas pelo mesmo comando. O bucket R2 `gerenciamento-servicos-fotos` precisa
> existir antes do deploy (ver `INSTRUCOES-FOTOS.md`).

---

## 3. Tabelas e regras

### `usuarios`
`id`, `login` (UNIQUE), `nome`, `senha_hash`, `senha_salt`, `perfil`
(`gerente` | `eletricista`), `ativo`, `criado_em`, `atualizado_em`.

### `sessoes`
`token` (PRIMARY KEY), `usuario_id`, `criado_em`, `expira_em` (7 dias).
O token é aleatório (UUID + 16 bytes) e trafega em `Authorization: Bearer <token>`;
o frontend guarda em `localStorage` (`auth_token_v1`).

### `cliente_tarefas` (novas colunas)
- `inicio_operacao_em` — ISO 8601 UTC, gravado **somente pelo servidor**.
- `inicio_operacao_por` — id do usuário que iniciou.

### `fotos` (nova coluna)
- `usuario_id` — autor do upload.

### `solicitacoes_inicio`
`id`, `tarefa_id`, `cliente_id`, `usuario_id`, `solicitado_em`, `status`
(`pendente` | `aprovada` | `recusada`), `decidido_por`, `decidido_em`,
`motivo`, `observacao`.

### `solicitacoes_exclusao_foto`
`id`, `foto_id`, `usuario_id`, `solicitado_em`, `status`
(`pendente` | `aprovada` | `recusada`), `decidido_por`, `decidido_em`, `motivo`.

---

## 4. Endpoints

### Autenticação
| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/auth/login` | `{ login, senha }` → `{ token, expiraEm, usuario }` (público) |
| POST | `/api/auth/logout` | Encerra a sessão atual |
| GET | `/api/auth/me` | Usuário logado |

### Usuários (somente gerente)
| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/usuarios` | Lista usuários (sem hash/salt) |
| POST | `/api/usuarios` | Cria `{ login, nome, senha, perfil, ativo }` |
| PUT | `/api/usuarios/:id` | Atualiza `{ nome, perfil, ativo, senha? }` |
| DELETE | `/api/usuarios/:id` | Exclui (não permite a si mesmo nem o último gerente ativo) |

### Operação do eletricista
| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/operacao/tarefas` | Tarefas abertas com cliente, local, código, descrição, início e solicitação |
| POST | `/api/operacao/tarefas/:id/iniciar` | Inicia a tarefa (data/hora do servidor) ou cria solicitação fora do expediente |
| GET | `/api/operacao/solicitacoes` | Solicitações do próprio eletricista |
| GET | `/api/operacao/expediente` | Expediente vigente e se está dentro do horário |

### Aprovações e expediente (somente gerente)
| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/aprovacoes` | Solicitações de início e de exclusão de fotos + contadores |
| POST | `/api/aprovacoes/inicio/:id/aprovar` | Aprova início |
| POST | `/api/aprovacoes/inicio/:id/recusar` | Recusa início (`{ motivo }`) |
| POST | `/api/aprovacoes/foto/:id/aprovar` | Aprova exclusão (remove do R2 e do D1) |
| POST | `/api/aprovacoes/foto/:id/recusar` | Recusa exclusão (`{ motivo }`) |
| GET/PUT | `/api/expediente` | Lê/atualiza horário de expediente |

### Fotos (regras por perfil)
- `POST /api/fotos` — gerente: qualquer cliente/tarefa; eletricista: somente tarefa
  aberta (não concluída/cancelada e não iniciada por outro), grava `usuario_id`.
- `GET /api/fotos?clienteId=&tarefaId=` — eletricista vê fotos de tarefas abertas
  e as próprias.
- `GET /api/fotos/:id/arquivo` — mesmo controle; aceita `?access_token=` para
  carregar em `<img>`.
- `DELETE /api/fotos/:id` — **somente gerente** (eletricista recebe 403).
- `POST /api/fotos/:id/solicitar-exclusao` — eletricista solicita exclusão de
  foto própria; gerente aprova/recusa.

### Acesso
Todas as rotas `/api/*` exigem sessão válida, exceto `/api/health` e
`/api/auth/login`. O `API_TOKEN` opcional continua aceito como acesso total de
compatibilidade (Bearer). O perfil **eletricista** só acessa `/api/auth/*`,
`/api/operacao/*` e `/api/fotos` (com as restrições acima); qualquer outra rota
retorna `403`. `/api/bootstrap` retorna `403` para eletricista.

---

## 5. Regras de expediente

- Configuração padrão: **segunda a sexta, 08:00–18:00**, sábado/domingo sem
  expediente, fuso **America/Fortaleza (UTC-03:00)**.
- Configurável pelo gerente na tela **Expediente** (botão no cabeçalho ou dentro
  de Aprovações) ou via `PUT /api/expediente`:
  `{ inicio, fim, diasSemana: {"0":bool.."6":bool}, timezone, validadeAprovacaoMinutos }`.
- **Dentro do expediente:** o servidor registra `inicio_operacao_em` (agora UTC) e
  `inicio_operacao_por` (usuário), muda o Kanban da tarefa para `andamento` e
  registra evento no histórico. Qualquer data enviada pelo cliente é ignorada.
- **Fora do expediente:** o servidor **não inicia**. Cria/reaproveita uma
  solicitação `pendente` em `solicitacoes_inicio` e responde
  `202 { foraDoExpediente: true, mensagem: "Fora do expediente: solicitação enviada ao gerente." }`.
- **Aprovação:** vale para aquela solicitação/tarefa, por **120 minutos**
  (configurável, 5–1440) e somente no **mesmo dia local** da decisão. Após
  aprovada, o eletricista confirma o início e o servidor grava o horário real da
  confirmação. Se recusada, o motivo aparece para o eletricista e o início é
  bloqueado (nova tentativa gera nova solicitação).
- **Conflito:** se outro eletricista já iniciou a tarefa, a resposta é `409`.
  O próprio eletricista pode repetir a chamada (idempotente).

---

## 6. Fluxo de fotos

1. Eletricista envia fotos na tarefa (upload múltiplo, câmera no celular).
2. Exclusão direta é bloqueada; ele pode apenas **Solicitar exclusão** de fotos
   enviadas por ele mesmo.
3. Gerente vê a solicitação em **Aprovações → Exclusão de fotos**. Ao aprovar, o
   servidor remove o objeto do R2 e o registro do D1. Ao recusar, informa motivo.

---

## 7. Interface

- **Login** bloqueia o app até autenticar. Botão **Sair** no cabeçalho (gerente)
  ou no topo do módulo (eletricista).
- **Gerente:** app atual (Kanban, **Clientes**, Gantt, Cronograma, Estoque,
  relatórios, faturamento, fotos) + botões **Usuários**, **Aprovações** (com
  contador de pendências) e **Expediente**. Datas retroativas continuam
  permitidas e, para o gerente logado, **não exigem senha**.
- **Eletricista:** vê somente a tela **Operação de Campo** — tarefas disponíveis,
  em execução por ele (com “Iniciada em DD/MM/AAAA HH:MM” somente leitura),
  fotos e suas solicitações. Nenhum menu ou dado de outros módulos é exibido ou
  enviado pelo `/api/bootstrap`.

---

## 8. Limitações e observações

- A API usa sessões de 7 dias; ao expirar, o login é solicitado novamente.
- `?access_token=` em `/api/fotos/:id/arquivo` é necessário porque `<img>` não
  envia cabeçalhos; use HTTPS e evite compartilhar URLs de imagem.
- A exclusão em cascata de cliente/tarefa remove metadados no D1, mas pode deixar
  objetos órfãos no R2 (ver `INSTRUCOES-FOTOS.md`).
- Não há atribuição prévia de tarefas a eletricistas: todos veem as tarefas
  abertas; a primeira pessoa que inicia “reserva” a tarefa (conflito 409 para os
  demais).
- Offline/localStorage continua funcionando para o gerente; o login e as ações
  de operação exigem conexão com a API.
- Não foi feito deploy real nem criados recursos na Cloudflare neste pacote.
