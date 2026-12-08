# Arquivos originais (não são carregados pela aplicação)

Esta pasta guarda a versão **anterior** da aplicação, antes da modularização.
Ela existe para duas finalidades:

1. **Rollback**: se algo precisar ser comparado ou revertido, estes são os
   arquivos originais, sem alteração.
2. **Verificação**: o teste de equivalência
   (`docs/ferramentas/test/harness.mjs`) carrega `legado/index.html` +
   `legado/app.js` e compara o resultado com a versão modular.

| Arquivo | Origem |
| --- | --- |
| `index.html` | `index_ebf5cf8d.html` |
| `app.js` | `app_a15bd969.js` (4.689 linhas, monolítico) |
| `style.css` | `style_edfc06b9.css` |
| `relatorio-nao-utilizado.js` | `relatorio_0d4c6a98.js` |

## Sobre `relatorio-nao-utilizado.js`

Esse arquivo **não era carregado** pelo `index.html` antigo (não havia
`<script src>` para ele), portanto nunca executou em produção. Ele:

- redeclara `normalizarTexto` (já existia no `app.js`) — carregá-lo causaria
  conflito de nome;
- usa outro modelo de dados (`obra.status`, `obra.cliente`, `obra.endereco`),
  incompatível com o esquema `installationStatus` / `name` / `building`;
- faz referência a elementos de tela que não existem (`container-tabela-obras`,
  `filtroStatus`, `kpi-total`…).

Por isso foi mantido aqui como referência, e **não** foi incluído em `js/`. O
relatório em uso continua sendo o de `js/features/report/report.js`.
