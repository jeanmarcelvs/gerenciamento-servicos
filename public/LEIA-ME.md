# Quadro de Controle de Obras & Serviços — arquitetura MVC

> **Versão unificada 3.9.0:** este pacote agora também contém o módulo de Estoque
> (`estoque/`), a movimentação de estoque a partir dos cartões e o relatório de
> movimentações. Consulte `LEIA-ME-UNIFICADO.md` para a visão geral da integração.

Aplicação estática (HTML + CSS + JS puro, **sem build**) reorganizada em **MVC**
com nomes em português. Eram 86 arquivos; agora são **12 arquivos de aplicação**
(1 HTML, 1 CSS, 10 JS), sem perder nenhuma funcionalidade.

O `localStorage` **não mudou**: mesmas chaves, mesmo esquema (versão 4), mesmos
nomes de campo. Os dados que já estão no navegador continuam válidos — basta
abrir o `index.html` novo.

---

## 1. Como executar

```bash
# duplo clique no index.html  ou  um servidor estático:
npx serve .          # ou: python3 -m http.server 8080
```

Os scripts são carregados na ordem das camadas (sem `defer`/`async`) — a ordem
está comentada no próprio `index.html`.

---

## 2. Arquivos

```
index.html                      estrutura da tela (cabeçalho, abas, contêineres)
css/estilos.css                 CSS global único (135 regras, na ordem de cascata)
js/
├── modelo/
│   ├── comum.js                Constantes + Estado + Util  (base de todos)
│   ├── dados.js                Modelo: esquema, normalização, prioridades, histórico, datas
│   └── persistencia.js         Armazenamento: CRUD no localStorage + cópias de segurança
├── visao/
│   ├── componentes.js          cartões, chips, botões, aviso (toast)
│   ├── painel.js               quadro Kanban
│   ├── gantt.js                gráfico de Gantt
│   ├── telas.js                lista geral, cronograma, KPIs, financeiro, pendências
│   ├── gerenciamento.js        tela de gerenciamento do registro
│   └── dialogos.js             modais (cadastro, tarefa, relatório, notas, movimentação, datas)
└── controlador/
    ├── quadro.js               ações do quadro: arrastar/soltar, mover etapa, prioridades
    ├── acoes.js                demais ações: cadastrar, salvar, filtros, notas, relatório
    └── aplicacao.js            inicialização + ponte dos handlers + templates
legado/                         versão anterior (rollback e testes) — NÃO é carregada
testes/                         3 verificações automáticas
```

### Layout (convenções)

- A barra da Lista Geral usa `.barra-filtros` (busca + tipo de tarefa + botão
  “Apenas pendentes”), com **altura única de 38px** e quebra em linhas no mobile.
  Os estados são classes (`.ativo`), não listas de utilitários reescritas no JS.
- Chips de status usam `.chip-status` + `.ativo` (um único ativo).
- No Gantt, a coluna da esquerda tem **360px** — valor sincronizado entre
  `Constantes.LARGURA_DA_COLUNA_ESQUERDA` e `css/estilos.css` (o teste de
  interface falha se saírem de sincronia). A descrição da tarefa ocupa até
  **2 linhas** (`.g-task-texto`) e o texto completo aparece no tooltip (`title`);
  clicar na linha abre o registro.

### Urgência x conclusão

Enquanto o item está **aberto**, a urgência é vermelha (borda, selo “URGENTE #n”
e setas de ordenação). Ao entrar em **Concluídas**, o vermelho sai e o selo vira
cinza **“Era urgente”** — a prioridade não se aplica mais e o cartão deixa de
poluir a leitura do quadro; se o item voltar de etapa, o vermelho retorna.

### Prioridade por coluna

As setas de prioridade agem dentro da coluna do cartão: sobem/descem em relação
aos outros urgentes da mesma coluna e raia. A numeração `URGENTE #n` é única
naquela coluna; a faixa superior mostra a fila global apenas como referência.
Urgência herdada de um registro urgente aparece sem número, para não duplicar a
sequência explícita.

### Navegação a partir dos cartões

Todo cartão de todo módulo abre a tela de gerenciamento **no item relacionado**:
cartão de tarefa (Kanban, Cronograma, barra/linha do Gantt, atividade do sino)
abre o registro com a **tarefa destacada** e rolada para o centro; cartão de
registro (Kanban por instalação, linha da Lista Geral, barra do registro no
Gantt) abre com o **bloco de informações principais** em destaque.

Atenção ao criar alias entre arquivos de visão: `const { x } = Visao` captura o
valor no carregamento — se `x` estiver em um arquivo posterior, use o wrapper
`const x = (...a) => Visao.x(...a)`. O `contrato_handlers.mjs` reprova esse caso.

### Datas: agendado x prazo de conclusão (importante)

Existem três conceitos distintos:

| Campo | O que é | Pode estar no futuro? |
| --- | --- | --- |
| **Cadastro** | data em que o registro foi digitado | não |
| **Agendado para** (`scheduledDate`) | data marcada para executar o serviço | sim |
| **Prazo de conclusão** (`deadlineDate`, opcional) | alvo de conclusão; **não** é a data agendada | sim |
| **Início / Conclusão** | fatos reais da execução | não |

A coerência valida apenas fatos reais: **Início ≤ Conclusão**, sem datas futuras.
Agendamento, prazo e cadastro **não** limitam a data de início, porque uma
atividade pode ser antecipada, remarcada ou lançada depois. O alerta de atraso
usa o **prazo de conclusão** quando informado; sem prazo, usa a data agendada.

### Regra de data (importante)

O agendamento tem **dois** campos: `scheduledDate/Hora` (prazo — para quando foi
agendado) e `scheduledAtDate/Hora` (instante em que o agendamento foi registrado).
Quando o agendamento é informado **retroativamente**, o instante registrado passa a
ser a data informada (e não o momento da digitação). Para dados antigos gravados com
o instante de digitação, a coerência usa o **mais antigo** entre prazo e instante —
assim “início” pode ser anterior ao dia em que o dado foi digitado, como na vida real.
O **cadastro é a data de digitação no sistema**, não a data real do evento. Por
isso, com autorização por senha, o **agendamento, o início e a conclusão podem ser
anteriores ao cadastro** — exatamente o caso de quem só conseguiu lançar o serviço
dias depois. A ordem operacional continua sendo validada
(**agendamento ≤ início ≤ conclusão**), datas futuras continuam bloqueadas e todo
registro retroativo exige a senha de autorização.

### Quem chama quem

```
Modelo  ←  Visão  ←  Controlador
```

- **Modelo** (`comum`, `dados`, `persistencia`): dados e regras. Não conhece o DOM.
- **Visão** (`componentes`, `painel`, `gantt`, `telas`, `gerenciamento`, `dialogos`):
  lê o estado e desenha a tela. Não grava dados.
- **Controlador** (`quadro`, `acoes`, `aplicacao`): recebe a ação, altera o estado,
  manda o Modelo gravar e pede à Visão para redesenhar.

As dependências são declaradas em uma linha no topo de cada arquivo:

```js
const { ordenarFila } = Modelo;
const { formatarParaDDMMAAAA, escaparAtributo } = Util;
const estado = Estado;
```

Assim você vê, de relance, do que aquele arquivo depende — e os nomes usados no
corpo do código continuam curtos.

### Nomes

- Arquivos, funções e variáveis em português: `registrarEventoHistorico`,
  `calcularLimitesCoerencia`, `renderizarQuadroKanban`, `estado.filtroStatusAtual`.
- Os **nomes de campo gravados no `localStorage`** permanecem em inglês
  (`installationStatus`, `registrationDate`, `kanbanStatus`…) de propósito:
  mudá-los quebraria os dados já salvos.
- Os `id` do HTML também não mudaram (são o contrato com o JavaScript).

---

## 3. CRUD no localStorage (o que não pode quebrar)

| Chave | Conteúdo |
| --- | --- |
| `simple_electric_tasks_v3` | lista de registros (array JSON) |
| `simple_electric_tasks_schema` | versão do esquema (`"4"`) |
| `simple_electric_tasks_v3_safety` | cópia antes de migrar/importar |
| `simple_electric_tasks_v3_corrupt` | cópia de dado ilegível |
| `simple_electric_tasks_v2`, `simple_electric_tasks` | legado (somente leitura) |

Regras mantidas:

- **Toda gravação passa por `salvarEstado()`** (`js/modelo/persistencia.js`), que
  recalcula códigos, reordena prioridades e trata falha de quota.
- Leitura tolerante: JSON inválido é copiado para `_corrupt`, tenta-se a cópia de
  segurança e as chaves antigas; nada é apagado silenciosamente.
- Importação de backup valida e sanea IDs duplicados antes de substituir.
- Duas abas abertas: a que recebe o evento `storage` recarrega e re-renderiza.
- Nenhuma chave, campo ou versão de esquema foi alterado nesta reorganização.

---

## 4. Verificações (rodam contra esta versão)

```bash
npm install jsdom        # única dependência, só para os testes

node testes/equivalencia.mjs       # 40 cenários: DOM e localStorage iguais à versão anterior
node testes/integridade.mjs        # 30 asserções de CRUD: gravar, recarregar, migrar, corromper, quota
node testes/contrato_handlers.mjs  # handlers, resíduos de código e constantes não declaradas
node testes/coerencia_datas.mjs    # regras de data: agendamento retroativo, início, senha
node testes/interface.mjs          # barra de filtros da lista e legibilidade do Gantt
node testes/navegacao_cards.mjs    # todo cartão abre no item relacionado (tarefa/registro)
node testes/urgencia_concluida.mjs # urgência: vermelho em aberto, cinza ao concluir
```

Resultado atual:

- **41 cenários + 1 checagem estrutural**, todos OK — a checagem estrutural
  garante que o quadro desenha cartões e o Gantt desenha barras/marcos, mesmo
  que tudo "pareça igual" (foi ela que expôs um cartão a menos por coluna);
- os **41 cenários** seguem idênticos à versão anterior (comparação de DOM e de
  `localStorage`, normalizando apenas IDs gerados e comentários). A base de teste
  tem **vários cartões por coluna** — urgente com `priorityRank` alto, atrasado e
  comum, **inclusive sem data** — porque com um único cartão o `sort` não chama o
  comparador e um erro de ordenação (ou de chave "sem prazo") passaria despercebido;
- **todas** as asserções de integridade passando;
- **10 tipos** de handler inline auditados (inclusive o markup gerado pelo JS),
  nenhuma função faltando, nenhum resíduo do encanamento antigo (`App.*`, proxy
  `dep`) e **nenhuma constante usada sem declaração** (foi assim que o
  `DATA_VAZIA` foi localizado);
- CSS com as mesmas **135 regras** do original, na mesma ordem.

O `testes/equivalencia.mjs` carrega a versão anterior de `legado/` e a nova, executa
a mesma ação nas duas e compara o resultado — é a garantia de que a reorganização
não mudou comportamento.

---

## 5. Como saber se a build carregada é esta

Ao abrir o console (F12), a aplicação registra:

```
[Quadro de Obras] versão 2.6.0 — MVC (… funções de modelo, … de visão, … ações)
```

Se essa linha não aparecer, o navegador está com os arquivos antigos em cache:
recarregue com **Ctrl+Shift+R** (ou Ctrl+F5). Também dá para conferir no console:
`Constantes.VERSAO_DA_APP` e `typeof descreverOrdemKanban` (deve ser `"function"`).

A renderização de cada área é isolada: se um painel falhar, os outros continuam
aparecendo e o console mostra `[render] falha ao renderizar "<área>"` com a causa.

## 6. Manutenção

| Quero… | Onde mexer |
| --- | --- |
| mudar um texto/estilo de cartão | `js/visao/componentes.js` |
| mudar regra de prazo/urgência/ordem | `js/modelo/dados.js` |
| mudar como os dados são gravados/lidos | `js/modelo/persistencia.js` |
| mudar a tela do Kanban | `js/visao/painel.js` (+ `js/controlador/quadro.js` para ações) |
| mudar um modal | `js/visao/dialogos.js` |
| adicionar uma ação nova | `js/controlador/acoes.js` |
| mudar constantes (status, colunas, limites) | `js/modelo/comum.js` |

Checklist antes de publicar:

1. `node --check` em todos os `.js`.
2. Rodar os três testes acima.
3. Se mudou estrutura de dados: incrementar `VERSAO_DOS_DADOS` em
   `js/modelo/comum.js` e tratar a migração em `js/modelo/dados.js`.

## 7. Rollback

`legado/` guarda a versão anterior completa (`index.html`, `app.js`, `style.css`).
Como o `localStorage` é o mesmo, dá para alternar entre as duas versões sem migrar
nada. `legado/relatorio-nao-utilizado.js` é um arquivo antigo que nunca foi
carregado pela aplicação (mantido apenas como referência).


---

## 8. Atualização 3.12.3 — instalações sempre visíveis e coluna Concluídas discreta

Correção do quadro (Kanban) e do Gantt para que **nenhum cadastro desapareça**:

- **Kanban — cartão-resumo de instalação:** todo cadastro sem tarefas (ou cujas
  tarefas estejam todas fora do filtro ativo) aparece na coluna do
  `installationStatus` (`ociosa` → A Agendar, `agendada` → Agendada, `andamento`
  → Em Andamento, `concluida` → Concluída) como cartão marcado
  “cadastro sem tarefas”, com **Nova tarefa**, **Gerenciar** e, se concluído,
  **Reabrir**. Cadastros que já aparecem por tarefa **não** são duplicados.
- **Coluna Concluídas:** deixou de cortar em silêncio as mais antigas. O limite
  inicial (8) virou recolhimento explícito com o botão **“Ver todas as N
  concluídas”** / **“Recolher”**; o contador mostra sempre o total real.
- **Visual discreto:** a coluna ficou mais estreita (196–212px), com fundo,
  cabeçalho e cartões suavizados; o cartão concluído é compacto (título riscado,
  data de conclusão e cadastro), sem detalhes secundários, mas **continua
  arrastável** — soltar em Concluídas conclui e arrastar para fora reabre a
  tarefa/instalação (regra existente em `js/modelo/dados.js` + `quadro.js`).
- **Controle “Mostrar concluídas (N)”** no painel e no cabeçalho da coluna,
  guardado em `Estado.mostrarConcluidasKanban` e
  `Estado.concluidasKanbanExpandidas` (sem tocar no esquema do `localStorage`).
- **Filtros transparentes:** o contador da coluna reflete o total real e a
  coluna informa “N tarefa(s) oculta(s) pelo filtro”; cadastros com tarefas
  filtradas continuam representados pelo cartão-resumo.
- **Navegação:** `focarInstalacaoNoKanban` / `irParaCartaoPrioridade` expandem
  automaticamente as concluídas recolhidas e rolam até o cartão; se ainda assim
  ele não existir, abrem o cadastro — nunca apenas avisam que “não está visível”.
- **Gantt:** cadastros sem tarefas (ou com todas as tarefas sem data) ganham uma
  **barra de instalação** (`g-inst-bar`) com o rótulo do cadastro; sem data
  nenhuma, aparece na primeira coluna do período como “Instalação · sem data”.
  Barras concluídas ficam cinza/tracejadas e o toggle de concluídas vale também
  para essas instalações, com contador e legenda no filtro.

Classes novas: `.kb-col-concluida`, `.kb-card-concluida`, `.kb-concluidas-toggle`,
`.kb-concluidas-ocultas`, `.kb-hidden-note`, `.kb-card-resumo`, `.g-inst-bar`
(e variantes). Constantes/funções novas: `Estado.mostrarConcluidasKanban`,
`Estado.concluidasKanbanExpandidas`, `construirCartaoResumoInstalacao`,
`alternarConcluidasKanban`, `alternarConcluidasColunaKanban`,
`chaveColunaDoRegistro`, `contarConcluidasGlobais`.

Teste de regressão: `work/teste_kanban_gantt.js` (35 verificações: resumo sem
tarefas, 12 concluídas com “ver todas”, expansão/reabertura, Gantt com instalação
sem tarefas, contadores x cartões e filtros).

---

## 9. Atualização 3.13.0 — data de conclusão da INSTALAÇÃO (faturamento)

Correção do faturamento que deixava de considerar uma instalação reconcluída
com **data retroativa** depois de o cadastro ser reaberto, receber uma tarefa
fictícia (só para movimentar estoque) e ser concluído de novo.

**Causa raiz confirmada no código:** o faturamento lia `cliente.completionDate`
cru, mas a data era copiada da tarefa de instalação **apenas quando o campo do
cadastro estava vazio**. Ao reabrir, o campo era limpo; ao reconcluir pela
tarefa, a data do dia era gravada; e uma data retroativa editada **depois** não
era propagada. Além disso, concluir uma tarefa de outro tipo (`geral`, a
“fictícia”) coloca o cartão na coluna Concluída do Kanban — que é por tarefa —
mas **não** conclui a instalação, que segue fora do total.

### Fonte única da data de conclusão

- `Modelo.obterDataConclusaoInstalacao(cliente)` (e `obterHoraConclusaoInstalacao`)
  devolvem a data da tarefa `type='instalacao'` concluída; se não houver, a data
  do cadastro; se não houver, vazio.
- `derivarStatusDoRegistro` agora **sincroniza sempre** `completionDate` e
  `completionTime` do cadastro com a tarefa de instalação concluída (inclusive
  data retroativa editada depois). Na primeira conclusão grava
  `completionDateOriginal` / `completionTimeOriginal`; ao reabrir limpa a data
  vigente e **preserva o original** (campos opcionais, sem migração de esquema).
- Editar a data de uma tarefa de instalação já concluída (modal de datas ou
  Gerenciamento) propaga na hora para o cadastro.
- `Modelo.reconciliarConclusaoInstalacao(cliente)` roda na normalização/carga:
  deriva o status quando a tarefa de instalação está concluída, preenche a data
  vazia e alinha data divergente — idempotente e sem apagar histórico.

### Faturamento e transparência

- `js/visao/faturamento.js` usa essa fonte única no filtro, no total
  (`registrosQueContam`), no `porMes`, na ordenação, no relatório, no CSV, no
  resumo por local e no modal. A regra do ciclo **06 → 05 não mudou**.
- Nova seção **Conferência do faturamento** no relatório, com contagem e lista
  de: concluídas no período; concluídas sem data (contabilizadas no ciclo
  corrente pela regra de legado); **tarefas concluídas cuja instalação não está
  concluída**; e instalações concluídas fora do período. Cada item tem o botão
  “Abrir cadastro”. A prévia do modal também avisa quando há tarefa concluída
  sem instalação concluída.

### Kanban

- Cartão de tarefa concluída com instalação **não** concluída recebe o selo
  “tarefa concluída · instalação <status>” e o botão **Concluir instalação**
  (abre a confirmação de datas já existente).
- O caso inverso (instalação concluída e tarefa em aberto) recebe o selo
  “instalação concluída · tarefa em aberto”. O cabeçalho do grupo também mostra
  as duas divergências. A regra de que só `type='instalacao'` conclui a
  instalação permanece.

### Estoque

Criar/concluir a tarefa fictícia não altera `installationStatus` nem
`completionDate` (verificado no teste): a movimentação de estoque é independente
da conclusão. `estoque/modules/entrada_nf.js` e as correções anteriores de
estoque/conciliação/Kanban/Gantt **não foram revertidas**.

Teste: `work/teste_faturamento.js` (26 verificações: reconclusão retroativa,
edição posterior, ciclos 06/11–05/12 × 06/12–05/01, tarefa fictícia, data só na
tarefa, reconciliação idempotente e preservação de `completionDateOriginal`).

## 9. Correção de estouros de conteúdo no Kanban (colunas estreitas)

Depois da redução da coluna **Concluída** para 196–212 px, chips com data ou
descrição longa (que usavam `white-space: nowrap`), parágrafos com `truncate`
e cabeçalhos de grupo ultrapassavam a borda do cartão/coluna. A correção é
somente de apresentação (`css/estilos.css`), sem tocar em conclusão/reabertura,
contadores ou no módulo `estoque/`:

- **Chips** (`.kb-chip`): `white-space: normal`, `overflow-wrap: anywhere`,
  `max-width: 100%`, ícone alinhado à primeira linha. Chips curtos continuam
  em uma linha quando cabem; quando não cabem, quebram dentro da pílula.
- **Contêineres** (`.kb-card`, `.kb-card > *`, `.kb-col`, `.kb-drop`,
  `.kb-inst-group`, `.kb-group-head`, `.kb-group-id`, `.kb-group-meta`,
  `.kb-group-cards`, `.kb-dates`): `box-sizing: border-box`, `min-width: 0` e
  `max-width: 100%`.
- **Textos** (`.kb-card p`, `.kb-card-note`, `.kb-group-name`, `.kb-date-line`,
  `.kb-subtask .truncate`): quebram por palavra/caractere; as utilitárias
  `truncate` e `line-clamp-2` foram neutralizadas dentro do cartão. Nenhuma
  informação é escondida com ellipsis.
- **Cabeçalhos** (`.kb-col-head`, `.kb-group-head`): `flex-wrap`, rótulo com
  `min-width: 0`; botão e contador permanecem inteiros.
- **Rodapé de ações** (`.kb-card .justify-between`): quebra em linhas quando
  não cabe, em vez de espremer o botão.
- **Grade** (`.kb-cols`): `repeat(3, minmax(0, 1fr)) minmax(204px, 212px)`.
  As três colunas cedem espaço sem criar rolagem horizontal no corpo; em telas
  ≤ 900 px a Concluída ocupa a largura toda.
- **Coluna Concluída**: padding horizontal de 5–6 px para ganhar largura útil,
  mantendo a leitura.

Validação visual: `work/harness_kanban.html` (cartões de amostra com os textos
longos do chamado) medido em Chromium via `work/medir_overflow.js` nas
larguras 1024, 1280 e 1440 px — **zero** elementos com
`scrollWidth > clientWidth` e **zero** filhos fora da borda do pai. Lógica
preservada: `work/teste_kanban_gantt.js` (35 verificações) continua passando.

---

## 10. Relatório de faturamento — somente por cadastro

- Removida a seção **“Instalações por local”** do relatório: ela repetia dados que
  já estão no cadastro e não somava ao total.
- A opção de agrupamento passou de “Agrupar por cliente / local” para **“Agrupar
  por cadastro”**, sem duplicar o mesmo cliente quando há mais de um endereço.
- O detalhamento continua exibindo local/endereço dentro de cada cadastro, e o
  filtro “Local / edifício / bairro / CEP” segue disponível.

---

## 11. Backup completo (obras + estoque)

- O botão de backup do cabeçalho agora gera **`backup_completo_AAAA-MM-DD.json`**
  com os cadastros/tarefas **e** o banco do estoque (materiais, movimentações,
  fornecedores, preços, códigos e cotação).
- O formato antigo (só cadastros) continua aceito na importação.
- Ao importar um backup completo, o app pergunta se o estoque também deve ser
  restaurado; antes de substituir, guarda uma cópia em
  `estoque_materiais_wallbox_db_seguranca`.
- O resumo no arquivo (`resumo`) informa cadastros, tarefas, materiais e
  movimentações exportados.
