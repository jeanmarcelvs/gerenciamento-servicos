# Atualização v3.21.0 — Fotos no R2, usuários/perfis e operação do eletricista

## O que entrou nesta versão

- **Fotos de serviços no Cloudflare R2 + D1**: upload múltiplo por cliente e por
  tarefa (`/api/fotos`), miniaturas e visualização ampliada no gerenciamento e no
  módulo do eletricista. Metadados em `fotos` (migração `0005_fotos.sql`), arquivos
  no bucket `gerenciamento-servicos-fotos` (binding `FOTOS`).
- **Usuários e login**: tabelas `usuarios` e `sessoes` (migração `0006_usuarios.sql`),
  senha em PBKDF2-SHA256, perfis `gerente` e `eletricista`, CRUD de usuários na
  interface do gerente. Gerente padrão: `jeanmarcelvs` / `18192320`.
- **Módulo do eletricista**: interface isolada e responsiva (PC e celular), lista
  de tarefas abertas, botão “Pegar para fazer / Iniciar” com confirmação e registro
  automático de data/hora pelo servidor (somente leitura).
- **Expediente e aprovações**: início fora do expediente gera solicitação ao
  gerente; aprovação válida por 120 min no mesmo dia local (configurável). Exclusão
  de foto pelo eletricista só por solicitação aprovada pelo gerente.
- **Isolamento visual**: enquanto não autentica, a interface não aparece; o
  eletricista vê apenas o módulo de operação e recebe 403 nos demais endpoints.
- **Datas retroativas**: gerente logado não precisa mais informar senha.
- **Título “Clientes”** na navegação (no lugar de “Lista”).
- **Deploy**: `wrangler.jsonc` com binding R2; scripts e documentação atualizados
  para criar o bucket antes do deploy (corrige o erro `10085`).

## Comandos Wrangler (ordem correta)

No terminal do VS Code, na pasta do projeto:

```bash
npm install
npx wrangler login
npx wrangler r2 bucket create gerenciamento-servicos-fotos
npx wrangler d1 migrations apply gerenciamento-servicos --remote
npx wrangler deploy
```

- O `r2 bucket create` só é necessário uma vez; se o bucket já existir, pule.
- O R2 exige meio de pagamento cadastrado na conta Cloudflare, mesmo dentro da
  franquia gratuita (10 GB de armazenamento, 1 milhão de escritas/mês,
  10 milhões de leituras/mês e egress grátis).
- Para testar localmente: `npx wrangler d1 migrations apply gerenciamento-servicos --local`
  e depois `npx wrangler dev`.
