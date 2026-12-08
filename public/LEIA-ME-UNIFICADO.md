# Quadro de Controle de Obras & Serviços + Estoque — versão unificada 3.12.2

Este pacote reúne as **duas aplicações** em uma só, mantendo cada uma isolada e
funcionando exatamente como antes:

- **Quadro de Controle de Obras & Serviços** (Kanban, Gantt, lista, cronograma,
  relatórios e gerenciamento de registros) — é o shell da aplicação.
- **Sistema Modular de Gestão de Estoque** (estoque, cadastro, reposição,
  cotação, histórico e backups) — roda dentro da aba **Estoque & Materiais**,
  em um `iframe` isolado. O CSS e o JavaScript de um não interferem no outro.

Além de conviverem, as duas agora se integram em dois pontos:

1. **Movimentar estoque a partir do cartão** de uma atividade ou de uma
   instalação no Kanban.
2. **Relatório de Movimentações de Estoque** completo, com filtros por período,
   tipo, serviço interno/externo, categoria, material e busca textual.

---

## 1. Como abrir

O pacote foi preparado para funcionar **por servidor local** e também com
`file://` (o módulo de estoque passou a usar templates embutidos em vez de
`fetch`).

Recomendado (a partir da pasta que contém este `index.html`):

```bash
python3 -m http.server 8080
# abra http://localhost:8080
```

Também é possível dar duplo clique no `index.html`; nesse caso o navegador pode
bloquear alguns recursos de CDN (Tailwind/Font Awesome), mas os dados e as telas
continuam funcionando.

---

## 2. Estrutura

```
index.html                     shell do Quadro de Obras (+ abas de Estoque)
css/estilos.css                CSS global do Quadro (não toca no CSS do estoque)
js/
├── modelo/
│   ├── comum.js               constantes, Estado, Util
│   ├── dados.js               regras do Quadro, normalização, histórico
│   ├── persistencia.js        localStorage do Quadro
│   └── estoque.js             ponte com o módulo de Estoque  ← NOVO
├── visao/
│   ├── componentes.js         cartões (agora com botão de estoque)
│   ├── painel.js / gantt.js / telas.js / gerenciamento.js / dialogos.js
│   └── estoque.js             modal, histórico da atividade e relatório ← NOVO
└── controlador/
    ├── quadro.js / acoes.js / aplicacao.js
    └── estoque.js             ações de movimentação/relatório ← NOVO

estoque/                       aplicação de estoque original, preservada
├── index.html                 aceita ?embed=1 para o modo embutido
├── css/ / modules/ / js/
└── data/estoque_inicial.js    base inicial embutida (funciona em file://)
```

O Quadro carrega `estoque/data/estoque_inicial.js` e `estoque/js/db.js` apenas
para a ponte de dados. O estoque continua usando **a mesma chave de localStorage**
(`estoque_materiais_wallbox_db`) e o mesmo esquema `1.6.0`.

---

## 3. Movimentar estoque pelo cartão

Todo cartão de **atividade** e de **instalação** no Kanban ganhou um botão com o
ícone de caixas. O número ao lado indica quantos lançamentos já existem naquele
contexto.

Fluxo:

1. Clique no ícone de caixas do cartão (ou em **Estoque** dentro da atividade, na
   tela de gerenciamento).
2. Escolha a operação: **Saída**, **Entrada** ou **Ajuste**.
3. Busque o material, informe a quantidade e clique em **Adicionar**.
   - Repita para vários materiais; o total é calculado em tempo real.
4. Informe uma observação (opcional) e confirme.

O que é gravado:

- O saldo do material é atualizado no módulo de Estoque.
- É criado um lançamento no histórico do estoque com:
  - **origem** (`atividade` ou `instalacao`);
  - **natureza** (`interno` ou `obra`/externo);
  - cliente, código do cliente, atividade, código da atividade;
  - preço unitário no momento do lançamento;
  - grupo do lançamento (quando vários itens são confirmados juntos).
- O histórico daquela atividade/instalação fica visível no próprio modal e na
  tela de gerenciamento do registro.

A tela de gerenciamento mostra o consolidado do **registro + todas as
atividades**: lançamentos, itens distintos, quantidade, valor, saídas internas e
saídas externas.

### 3.1 Registro sem atividades no Kanban

Um registro recém-cadastrado que ainda não possui nenhuma atividade **não
desaparece mais** do Kanban por Tarefa. Ele aparece como **cartão do próprio
registro**, na coluna correspondente ao status da instalação, com a etiqueta
“Registro sem atividades”. Esse cartão também pode ser arrastado para mudar o
status da instalação. Ao abrir o registro e adicionar atividades, o cartão passa
a ser representado pelas tarefas.

### 3.2 Cadastro de instalação com dados padrão

O modal **Novo Registro** e a tela de gerenciamento passaram a ter os campos:

- Nome / Título;
- CPF;
- Telefone;
- E-mail;
- Endereço;
- Local / Edifício / Clínica;
- CEP;
- Ponto de referência;
- Classificação, agendamento, urgência e observação.

Os campos novos são migrados automaticamente para registros antigos (ficam
vazios) e aparecem na busca da Lista Geral/Kanban, no cartão, na lista, no
gerenciamento e no relatório em PDF.

### 3.3 Interface: cabeçalho, menu compacto e busca

- O cabeçalho ganhou uma faixa escura de destaque com botões e ícones adaptados,
  separando visualmente o topo do corpo da aplicação.
- O menu horizontal usa **rótulos curtos** (Quadro, Lista, Gantt, Agenda,
  Estoque, Movimentos). Em telas menores, os rótulos são ocultados e restam os
  ícones com tooltip, mantendo todos os módulos acessíveis sem rolagem longa.
- A busca do Kanban deixou de ser um `<input>` nativo: agora é um campo
  editável (`contenteditable`), que não recebe histórico, autofill ou sugestões
  de e-mails do navegador. Tem placeholder, botão de limpar e mantém a digitação
  real do usuário.

### 3.4 Prioridades dentro da coluna do Kanban

As setas de prioridade de um cartão agora atuam **na coluna em que ele está**:

- subir/descer troca posição com o cartão urgente imediatamente anterior ou
  posterior **da mesma coluna e da mesma raia** (obra/interno);
- cartões urgentes continuam aparecendo antes dos não urgentes;
- cada coluna tem sua própria sequência `URGENTE #1`, `#2`, ... — não há
  numeração repetida dentro da mesma coluna;
- a faixa **“Fila global de prioridades”** continua mostrando a ordem geral entre
  todas as colunas, mas não interfere na posição local do cartão.

Cartões urgentes herdados de um registro urgente mostram apenas `URGENTE`, sem
número, para não duplicar a sequência de prioridade explícita.

### 3.5 Datas: agendado, prazo de conclusão e execução

A confusão entre "data agendada" e "prazo" foi eliminada:

- **Agendado para** — data marcada para o serviço (`scheduledDate`);
- **Prazo de conclusão** — campo novo e **opcional** (`deadlineDate`), que antes
  não existia e era confundido com a data agendada;
- **Registrado em** — quando o agendamento foi lançado no sistema;
- **Início** e **Conclusão** — fatos reais.

Regras:

- a validação de coerência usa apenas **Início ≤ Conclusão**, sem datas futuras;
- agendamento, prazo e cadastro **não** limitam o início (permite antecipar,
  remarcar ou lançar depois);
- o alerta de **atraso** usa o prazo de conclusão; se não houver prazo, usa a
  data agendada;
- os cartões mostram "Agendado" e "Prazo" como linhas separadas, e a tela de
  gerenciamento tem os dois campos independentes.

### 3.6 Datas retroativas e cadastro posterior

O cadastro representa **o momento em que o registro foi digitado**, não a data
real do serviço. Por isso, com a senha de autorização, é permitido lançar:

- agendamento anterior ao cadastro;
- início anterior ao cadastro;
- conclusão anterior ao cadastro.

A validação operacional permanece: **agendamento ≤ início ≤ conclusão**, sem datas
futuras. O modal de datas explica que o cadastro é apenas a data de registro no
sistema e pode ser posterior ao evento real.

---


### 3.7 Relatório de faturamento

O card **Faturamento** (cabeçalho) ganhou o ícone de fatura ao lado do total
previsto. Ele abre um modal de configuração e gera um relatório A4 para
impressão/PDF, com exportação CSV do mesmo conjunto.

Filtros disponíveis:

- período: ciclo atual, ciclo anterior, ciclo específico (06 → 05) ou intervalo livre;
- data-base do período: conclusão (padrão), agendamento, início ou cadastro;
- escopo (todos / obras / serviços internos), status, cliente, local/edifício/CEP,
  classificação, somente urgentes e com/sem observações;
- conteúdo: tarefas, observações, contato/endereço, agrupamento por cliente/local
  e ordenação por data, nome ou local.

O relatório impresso é voltado ao setor que confere a nota fiscal de
terceirizado. Ele traz apenas o período apurado, a data/hora de emissão e a
contagem de registros no cabeçalho; um único card **TOTAL A RECEBER**, sem abrir
a composição; o bloco **INSTALAÇÕES POR LOCAL** (Local/Edifício, Cliente,
Endereço e Conclusão — uma linha por instalação, ordenada por data de conclusão);
o detalhamento dos registros; as assinaturas e um texto neutro de conferência.

Os filtros do modal continuam disponíveis e funcionando, mas **não são
impressos**; o relatório também não expõe a regra de remuneração (valores fixo e
variável, resumos por status/classificação, totais por mês e composição do
variável deixaram de ser impressos). A exportação CSV mantém as colunas atuais.

A regra de apuração é única e compartilhada com o card: o card e o relatório não
divergem. Instalações concluídas **sem data de conclusão** continuam contando no
ciclo corrente (regra legada), mas não inflam ciclos passados ou intervalos
arbitrários.

### 3.8 Relatório geral de instalações e tarefas

O relatório do modal de configuração (aba **Relatórios**) foi redesenhado como
peça gerencial A4 de acompanhamento do realizado e do que ainda está por fazer,
com os mesmos filtros, escopos, ciclos/período e checkboxes de conteúdo:

- cabeçalho limpo com título, escopo, período e data de emissão;
- faixa de indicadores (KPIs): total de registros, concluídas, em andamento,
  agendadas/ociosas e registros com pendências;
- tabela-resumo tipo pivô **Local/Edifício × status**, com linha de total, e
  totais por classificação;
- detalhamento agrupado por local, com cabeçalho de grupo e colunas Código,
  Cliente/contato, Local e endereço, Classificação, Status, Agendado, Prazo,
  Início, Conclusão, Atividades (checklist compacto) e Observações;
- bordas finas, zebra discreta, leitura em preto e branco, cabeçalho de tabela
  repetido em cada página, linhas sem quebra e paginação.

A impressão continua usando `#print-executive-content` e `window.print()`.

## 4. Relatório de Movimentações de Estoque

Aba **Movimentações de Estoque** no menu superior.

Filtros disponíveis:

- período (**De** / **Até**);
- tipo (Entrada, Saída, Ajuste, Cadastro, Exclusão);
- origem (Serviço interno, Obra externa, Sem vínculo);
- categoria;
- material específico;
- busca livre (material, observação, cliente, código ou atividade).

O relatório apresenta:

- **Resumo**: lançamentos, itens distintos, quantidade, valor total, entradas,
  saídas, **saídas internas** e **saídas externas** (quantidade e valor);
- **Totais por atividade/instalação**;
- **Totais por material**;
- **Tabela detalhada** com data, material, origem/serviço, tipo, quantidade,
  valor, saldo antes/depois e observação;
- **Ações por lançamento**: excluir AJUSTE/CADASTRO do histórico com senha;
- **“Limpar ajustes filtrados”**: cria um marco inicial removendo em lote os
  ajustes/cadastros do período e filtros atuais, sem alterar o saldo;
- exportação **CSV** do filtro atual;
- **Impressão / PDF** em layout de relatório.

O valor de cada movimentação usa o preço unitário gravado no lançamento; para
lançamentos antigos sem esse campo, usa o preço atual do material.

> Movimentações feitas diretamente no módulo de Estoque (sem passar por uma
> atividade) aparecem como **Sem vínculo** e não entram nos totais de serviços
> internos/externos.

---

## 4.1 Exclusão auditada de lançamentos de teste

Na aba **Histórico** do módulo de Estoque e também no relatório **Movimentações
de Estoque**, lançamentos de **AJUSTE** e **CADASTRO** podem ser excluídos
individualmente com:

- justificativa obrigatória (mínimo de 5 caracteres);
- senha de autorização `18192320`.

A exclusão remove apenas o lançamento do histórico visível e registra a
justificativa em uma auditoria interna; **não altera o saldo atual** do material.
Entradas e saídas reais permanecem no histórico e não podem ser excluídas.

Para criar um **marco inicial do controle** após uma contagem, use o botão
**“Limpar ajustes filtrados”** no relatório (ou **“Limpar ajustes (senha)”** no
Histórico). Ele remove em lote somente AJUSTE/CADASTRO do período/filtro atual,
pede senha e justificativa e **mantém o saldo atual**. Assim, os totais de
entradas, saídas internas/externas e movimentações passam a refletir apenas o
que se deseja controlar a partir dali. A limpeza total do histórico também exige
senha e justificativa.

O cadastro de material agora é **somente cadastro**: não movimenta saldo e não
gera lançamento. O saldo é alterado exclusivamente em **Movimentar** (entrada,
saída ou ajuste). O **estoque mínimo** continua editável no cadastro.

---

## 4.2 Entrada por Nota Fiscal

O módulo de Estoque ganhou a aba **Entrada NF**:

- aceita **XML da NF-e**, **DANFE/orçamento em PDF**, **foto/scan** (JPG/PNG), CSV ou TXT;
- permite selecionar **vários arquivos** na mesma importação, somando os itens e os totais;
- cada linha guarda o fornecedor/nota de origem, permitindo arquivos de fornecedores diferentes;
- extrai fornecedor, número, chave, emissão, itens, quantidades, unidades e valores;
- para PDF/imagem, usa extração de texto do PDF e OCR (Tesseract.js) quando necessário;
- compara cada item da nota com o estoque usando várias métricas em redundância:
  descrição exata, similaridade de caracteres, Jaro-Winkler, tokens, trigramas,
  contenção de descrição, medidas/especificações, unidade e preço;
- classifica cada linha como **automática**, **sugestão**, **manual** ou **não encontrada**;
- quantidades são reconhecidas tanto antes quanto depois da unidade (ex.:
  `100 MT 1,80 180,00`) e também em linhas de orçamento **sem unidade**
  (`item código descrição qtd CFOP CST desconto total`), com validação de
  `quantidade × valor unitário = total`;
- quantidade e **valor unitário são editáveis** na conferência; a soma dos itens é
  comparada ao total do documento e gera aviso quando divergir;
- linhas não encontradas podem ser vinculadas manualmente ou cadastradas como material
  novo (saldo zero) direto da nota;
- **nada é movimentado até a confirmação final**. A entrada é gravada em uma única
  transação, com origem `nota` (número, fornecedor, chave e arquivo) no histórico;
- o botão de confirmação fica bloqueado enquanto houver item pendente de revisão.

> OCR/PDF.js são carregados de CDN quando necessários. XML e PDF com texto têm
> leitura local mais precisa. Em fotos, a qualidade da imagem influencia o OCR;
> a conferência humana continua obrigatória antes da entrada.

### 4.2.1 Fornecedores e códigos por fornecedor

Cada entrada por nota fiscal registra automaticamente:

- o **fornecedor** (nome, CNPJ/CPF, cidade/UF quando disponíveis);
- o **código do produto usado por aquele fornecedor** para cada material vinculado;
- a descrição que o fornecedor usou na nota;
- o último preço e a data de atualização.

O mesmo material pode ter **códigos diferentes em fornecedores diferentes** — por
exemplo, `A-001` no Fornecedor A e `B-999` no Fornecedor B. Na próxima nota, o
código do fornecedor é a primeira comparação do motor de vínculo, antes da
descrição. O sistema também aprende com a descrição anterior daquele fornecedor.

A aba **Fornecedores** do módulo de Estoque permite:

- buscar por fornecedor, documento, código, descrição ou material;
- ver todos os códigos de um fornecedor e o material correspondente;
- abrir o material no cadastro;
- exportar a relação em CSV.

Na **Cotação**, os códigos de fornecedor aparecem abaixo da descrição do material
e a busca do catálogo também encontra por código ou nome do fornecedor.


### 4.2.2 Descrição de nota de entrada editável e comparativo de preços

**Descrição de nota de entrada editável.** Na conferência da Entrada NF, cada
linha tem a ação **Editar descrição**. O texto reconhecido do documento pode ser
corrigido (sujeira de OCR, cabeçalho, numeração) antes da gravação, com botão
para restaurar o texto originalmente reconhecido. A descrição técnica do
catálogo **não** é alterada; a revisão fica registrada com o texto reconhecido,
o texto final, a data e a marcação `revisado`.

**Histórico por fornecedor.** Cada material guarda `descricoesOriginais[]` com o
fornecedor (id e nome), **código do item no fornecedor**, documento, data e
origem. O cadastro do material mostra esse histórico agrupado por fornecedor,
incluindo as revisões, e permite **Remover** uma descrição repetida ou errada
(com confirmação; não altera saldo nem movimentações). O motor de vínculo usa
código + fornecedor como evidência mais forte e continua aprendendo com a
descrição usada por cada fornecedor.

**Comparação de preços e listas por fornecedor.** A Cotação ganhou a ação
**Comparar preços / listas por fornecedor**:

- mostra, por item, o último preço de cada fornecedor, data, código, unidade e
  total estimado, destacando o menor preço;
- permite ajustar a alocação item → fornecedor;
- gera uma **lista de cotação por fornecedor sem preços**, com a descrição
  de nota de entrada daquele fornecedor (quando existir), em PDF/impressão e CSV.

O histórico de preços fica em `precosFornecedor[]` (schema 1.4.0), alimentado
pela entrada por nota e pelo cadastro de código de fornecedor. É aditivo e não
altera o preço do catálogo.

### 4.2.3 Edição dos dados do documento

Quando a leitura do PDF/imagem reconhece os itens mas não o cabeçalho (caso
comum em orçamentos), a conferência agora permite **corrigir os dados do
documento antes da entrada**:

- o bloco de resumo ganhou o botão **Editar dados do documento**;
- quando falta fornecedor, número, emissão ou total, aparece o aviso âmbar
  **“Dados do documento incompletos — confira ou edite”** com os campos faltantes;
- o modal edita **Fornecedor (nome)**, **CNPJ/CPF**, **Nº do documento**,
  **Data de emissão** e **Total do documento**;
- com vários arquivos, há **um bloco por documento** (identificado pelo nome do
  arquivo) e o botão **Aplicar fornecedor a todos**;
- **Sugestões automáticas** ao abrir o modal: se houver CNPJ/CPF, o nome e o
  documento vêm do **cadastro de fornecedores**; se não, o nome provável é
  derivado do **nome do arquivo** (descarta data, “Orçamento”, “Pedido”, “NF”,
  “DANFE”, “Proposta” e números, preservando o restante — por exemplo,
  `26-11-2026-Orçamento 6010012649 - CYCOSA MOTORS LTDA.pdf` sugere
  `CYCOSA MOTORS LTDA`). Campo sugerido fica destacado em âmbar e só é gravado
  quando o usuário clica em **Salvar dados do documento**;
- as mesmas sugestões são aplicadas na extração inicial, sem esconder o valor
  reconhecido;
- ao salvar, os valores são normalizados (nome até 120 caracteres, documento
  somente dígitos com 11 ou 14 posições e exibição formatada, número até 40,
  data ISO válida ou vazia, total ≥ 0 ou vazio), o objeto `meta` de cada arquivo
  é atualizado, o meta consolidado é reconstruído e as linhas continuam
  apontando para os objetos atualizados;
- o commit usa `linha.notaMeta`, portanto grava exatamente o fornecedor,
  documento, número, emissão e total editados; fornecedor vazio apenas gera
  aviso, sem bloquear o fluxo.


### 4.2.4 Cálculo da quantidade de entrada (unidade da nota × unidade do cadastro)

Quando a unidade do documento difere da unidade do material cadastrado, a
**unidade do cadastro prevalece**. A conversão é definida **na própria
conciliação**, linha a linha — não existe mais configuração no cadastro do
material.

- a coluna **Qtd. de entrada** mostra a conta completa, por exemplo
  `1 CX × 100 = 100 UN`, além da quantidade, do preço e do total originais do
  documento (`1 CX · R$ 250,00/CX · Total R$ 250,00`) e do custo por unidade de
  estoque (`R$ 2,50/UN`);
- quando já existe fator aprendido para aquele material + unidade do documento,
  ele é preenchido automaticamente com o selo **fator aprendido da última
  entrada**; o campo continua editável para ajuste pontual;
- sem fator conhecido, aparece o campo inline **Fator (1 CX = ? UN)** em cada
  linha divergente, com validação de valor maior que zero; o valor fica em
  `linha.fatorConversao` e persiste no re-render;
- unidades da mesma família/alias (`M`/`MT`/`METRO`, `UN`/`UND`/`UNIDADE`)
  continuam passando com fator 1;
- a confirmação só é bloqueada quando a unidade difere **e** não há fator
  válido, com mensagem indicando a linha e as unidades.

Regras de cálculo gravadas na movimentação:

- `qtd = qtdDocumento × fatorConversao`;
- `un = material.un` (unidade do cadastro);
- `valorUnitario = precoDocumento ÷ fatorConversao` (custo por unidade de
  estoque);
- o total do documento (`qtdDocumento × precoDocumento`) permanece igual ao
  total da movimentação (`qtd × valorUnitario`), com tolerância apenas de
  arredondamento;
- os valores originais ficam auditados em `origem.qtdDocumento`,
  `origem.unDocumento`, `origem.precoDocumento` e `origem.fatorConversao`, e a
  observação do lançamento mostra a conta da conversão.

O campo `conversoes` do material permanece apenas como **memória/aprendizado**:
ao confirmar uma nota com fator informado, o fator é gravado/atualizado
silenciosamente (`salvarConversaoMaterial`) e reutilizado nas próximas notas
como “fator aprendido da última entrada”. Não há tela de configuração de
conversões no cadastro, e a lista de materiais não exibe conversões.

O schema passa de `1.4.0` para `1.5.0` de forma **aditiva e idempotente**:
materiais sem `conversoes` ficam com `[]`, campos desconhecidos são preservados
e bases `1.2.0`/`1.3.0`/`1.4.0` migram na primeira abertura.

### 4.2.5 Unidade de movimentação explícita e correção inline (3.12.2)

A unidade de movimentação do estoque é **sempre** `material.un`, a unidade
**do cadastro**. A unidade da nota/documento é apenas referência para calcular
a quantidade de entrada na coluna **Qtd. de entrada**; ela nunca substitui a
unidade gravada no material.

Na conciliação da Entrada NF, o bloco **Item atual** agora mostra de forma
explícita:

- **Unidade do cadastro (movimentação): X** — a unidade que será usada no
  saldo e nas movimentações;
- **Unidade da nota: Y** — exibida apenas quando difere da unidade do cadastro,
  com a indicação de que serve somente para o cálculo da quantidade de entrada;
- aviso âmbar **“Unidade X não está cadastrada em Unidades de medida”** quando a
  sigla gravada no material não existe mais no cadastro de unidades.

A ação **Corrigir unidade do cadastro** fica no próprio bloco **Item atual** e
abre um modal com as unidades cadastradas (`db.unidades`), já pré-selecionando
a unidade atual do material. Ao salvar:

- apenas o campo `un` do material é alterado, por
  `EstoqueDB.alterarUnidadeMaterial(materialId, un)`, que valida a existência da
  unidade no cadastro;
- **saldo, preço e movimentações não são alterados**;
- `linha.fatorConversao` e `linha.fatorOrigem` são zerados para que o fator de
  conversão seja reavaliado com a nova unidade e a tabela é re-renderizada;
- fica um histórico aditivo no próprio material, `ajustesUnidade`
  (`[{ de, para, em }]`, limitado a 20 entradas), sem alterar a versão do schema.

No **Cadastro**, a unidade nunca é mascarada: se a sigla gravada não existir em
`db.unidades`, o select recebe uma opção temporária **“X (não cadastrada)”**, já
selecionada, e um aviso visível no formulário. A seleção atual também é
preservada ao repopular os selects. Ao salvar um material com unidade não
cadastrada, o sistema pede confirmação e oferece cadastrá-la na hora; sem
confirmação, o salvamento é bloqueado.

Exemplo coberto por teste: material com `un = 'UN'` e linha da nota com
`un = 'MT'` e quantidade 2 → o bloco mostra **UN**, a coluna **Qtd. de entrada**
exige o fator e **não** exibe “2 MT” como quantidade de entrada.

### 4.2.6 Histórico de descrições de nota de entrada (3.12.0)

- A interface abandonou o termo “descrição de nota de entrada” e passou a usar **descrição
  de nota de entrada**; os nomes dos campos no banco (`descricoesOriginais`,
  `descricaoOriginal`) foram mantidos por compatibilidade.
- A descrição é mantida **apenas em memória** na linha da conciliação
  (`descricaoParaHistorico`, com código, fornecedor, origem, documento e data).
  Selecionar item, confirmar sugestão, ignorar ou revisar **não grava** no
  `localStorage`; somente o commit (`importarNotaFiscal`) grava.
- O histórico é deduplicado por **material + fornecedor (id ou nome normalizado)
  + texto normalizado** (sem acento, espaços colapsados, maiúsculas). O registro
  mais recente prevalece e recebe os metadados dos anteriores. A migração
  `1.5.0 → 1.6.0` limpa duplicatas existentes.
- Cada registro ganhou `codigo` e um `id` estável (`do_...`).
  `EstoqueDB.removerDescricaoOriginal(materialId, idOuChave)` remove com
  segurança (nunca por posição) e o cadastro oferece **Remover** com
  confirmação, sem tocar em saldo ou movimentações.
- O motor pontua primeiro **código + fornecedor**, depois a descrição do mesmo
  fornecedor e, por último, descrições de outros fornecedores com similaridade
  menor e teto abaixo do vínculo automático.
- A conciliação mostra um resumo curto por linha e mantém os motivos técnicos
  completos em **Detalhes da leitura**.

---

## 5. Compatibilidade e dados

Nada do que já existia foi renomeado ou migrado de forma destrutiva.

| Aplicação | Chave no localStorage | Esquema |
| --- | --- | --- |
| Quadro de Obras | `simple_electric_tasks_v3` | 5 |
| Estoque | `estoque_materiais_wallbox_db` | 1.6.0 |

- Backups JSON do Quadro continuam no formato antigo.
- Backups do Estoque continuam funcionando; os campos novos (`origem`,
  `valorUnitario`, `grupoId`) são opcionais e preservados na importação.
- Movimentações antigas sem origem continuam válidas e aparecem como
  “Sem vínculo”.
- A aba Estoque é a aplicação original: cadastro de materiais/categorias/
  unidades, reposição, cotação, histórico, importação/exportação e backup.

---

## 6. Verificações executadas
Verificações da versão 3.12.0 (descrição de nota de entrada):

- `node --check` em `db.js`, `entrada_nf.js`, `cadastro.js`, `estoque.js`,
  `cotacao.js`, `modulos-html.js` e `comum.js`; 8/8 templates sincronizados;
- migração `1.5.0 → 1.6.0` com histórico duplicado (Manual + Orçamento) resulta
  em um único registro, preservando código, documento e data mais recentes;
- `registrarDescricoesOriginais` deduplica texto com acento/caixa/espaços
  diferentes e persiste a atualização de metadados;
- selecionar/confirmar sugestão antes do commit não altera a string do
  `localStorage`; a descrição fica em `linha.descricaoParaHistorico`;
- o commit grava **uma** descrição com `codigo` e `fornecedor`, mantém o saldo
  correto e aprende o fator de quantidade;
- `removerDescricaoOriginal` funciona pelo id estável, persiste e não altera o
  saldo; remover de novo retorna `ok: false`;
- motor: código + fornecedor pontua ≥ 0,95 e vira automático; descrição de outro
  fornecedor fica com teto 0,84 e não auto-confirma;
- `normalizar(normalizar(base))` idempotente e `Util.esc` aplicado a descrições,
  códigos e fornecedores.

Verificações da versão 3.11.0 (cálculo da quantidade de entrada):

- migração `1.2.0`, `1.3.0` e `1.4.0` → `1.5.0` preservando materiais,
  movimentações, fornecedores, códigos, preços, cotação e campos extras;
- material sem `conversoes` carrega com array vazio e continua válido;
- normalização de conversões: unidade em maiúsculas até 6 caracteres, fator
  finito > 0 arredondado a 6 casas, sem duplicar unidade e limite de 20;
- `obterConversaoMaterial` retorna 1 para `M`/`MT`/`METRO` e `UN`/`UND`/`UNIDADE`,
  o fator cadastrado para a unidade do documento e `null` quando desconhecido;
- `1 CX` a `R$ 250,00` com fator `100` grava `100 UN` a `R$ 2,50`, total
  `R$ 250,00`, com os valores originais em `origem.*`;
- fator ausente bloqueia a importação sem alterar saldo; fator do cadastro é
  reaproveitado na nota seguinte; conversão informada é aprendida;
- total do documento igual ao total da movimentação também com fator
  fracionário; `normalizar(normalizar(base))` idempotente;
- `node --check` em `db.js`, `entrada_nf.js`, `cadastro.js`, `estoque.js`,
  `modulos-html.js` e `comum.js`; 8/8 templates de módulo sincronizados;
- textos de unidade, quantidade, preço e descrições passam por `Util.esc`.

Verificações da versão 3.10.4 (combobox pesquisável da conciliação):

- filtro por “cabo flexivel” (sem acento) encontra a descrição correta;
- filtro por `#12`, pelo id numérico e pelo código de fornecedor `B-999`
  encontra o material correspondente;
- filtro por unidade, categoria e nome do fornecedor funciona;
- sem filtro, o item atual vem primeiro e marcado como selecionado, e o
  restante fica em ordem alfabética;
- selecionar chama `selecionarItemNotaFiscal`, grava o vínculo e re-renderiza;
  limpar vínculo volta a linha para `novo`;
- teclado: ArrowDown/ArrowUp movem o destaque, Enter seleciona o destacado,
  Escape e Tab fecham;
- descrição, #id, unidade, saldo, códigos e fornecedor são escapados com
  `Util.esc`; nenhum `<select>`/handler antigo permanece no markup.

Verificações da versão 3.10.3 (edição dos dados do documento):

- nome sugerido a partir de `26-11-2026-Orçamento 6010012649 - CYCOSA MOTORS LTDA.pdf`
  resulta em `CYCOSA MOTORS LTDA`;
- CNPJ já cadastrado preenche nome e vínculo do fornecedor;
- salvar edição atualiza o `meta` do arquivo, o meta consolidado e mantém
  `linha.notaMeta` apontando para o objeto atualizado;
- commit de 1 item grava fornecedor editado, número, documento e emissão;
- CNPJ/CPF com quantidade inválida de dígitos e data impossível são rejeitados
  com mensagem, sem alterar os dados.

Verificações adicionais da versão 3.10.2:

- migração `1.2.0` → `1.4.0` e `1.3.0` → `1.4.0` preservando materiais,
  movimentações, fornecedores, códigos, rascunho de cotação e campos extras;
- `normalizar(normalizar(base))` idempotente (sem duplicar descrições/preços);
- importação de backup legado em array puro;
- entrada por NF transacional: saldo, preço por fornecedor e descrição de nota de entrada;
- regra de faturamento 06 → 05 conferida em virada de mês e de ano;
- relatório de faturamento sem exposição da regra: sem “3.800”, “R$ 100”,
  “Filtros aplicados”, “RESUMO POR STATUS” e “Valor fixo”; contém “TOTAL A
  RECEBER” e “INSTALAÇÕES POR LOCAL”, com escape de HTML conferido;
- relatório geral: KPIs, pivô Local × status com total, totais por classificação
  e detalhamento agrupado renderizando com os filtros existentes.


```bash
node testes/integridade.mjs
node testes/coerencia_datas.mjs
node testes/contrato_handlers.mjs
node testes/interface.mjs
node testes/navegacao_cards.mjs
node testes/urgencia_concluida.mjs
```

Todos passam nesta versão. O `testes/equivalencia.mjs` depende da versão antiga
em `/tmp/appzip`, por isso não roda neste pacote.

Verificação específica da integração:

- base inicial carregada sem `fetch` (35 materiais);
- movimentação de saída a partir de uma atividade altera o saldo;
- lançamento grava origem completa (`clienteId`, `tarefaId`, códigos, natureza);
- histórico da atividade aparece na tela de gerenciamento;
- relatório renderiza resumo, totais e tabela após a movimentação.

---

## 7. Manutenção rápida

| Quero… | Onde mexer |
| --- | --- |
| mudar o modal de movimentação | `js/visao/estoque.js` |
| mudar regras da ponte com o estoque | `js/modelo/estoque.js` |
| mudar o relatório/filtros | `js/visao/estoque.js` + `js/controlador/estoque.js` |
| mudar uma regra do estoque original | `estoque/js/db.js` |
| mudar um módulo do estoque | `estoque/modules/*.js` e `*.html` |
| mudar o Kanban/Gantt/relatórios do Quadro | `js/visao/*` e `js/controlador/*` |

Ao alterar um arquivo HTML de módulo do estoque, regenere
`estoque/js/modulos-html.js` para que o modo embutido/`file://` reflita a mudança.
O script usado no empacotamento gera esse arquivo a partir de `estoque/modules/*.html`.

---

## 8. Guia visual 3.10.2 (paleta neutra)

A interface passou por uma revisão para ficar **neutra por padrão**, com cor
apenas onde orienta uma decisão. A estrutura (cabeçalho, navegação, abas,
botões, cards, tabelas, modais, formulários, toasts) usa **zinc/stone/slate**.

| Elemento | Regra |
| --- | --- |
| Ação primária | fundo **zinc-900** (quase preto), texto branco |
| Ação secundária | branco/zinc-100, borda zinc-300, texto zinc-700 |
| Ação terciária / ghost | transparente, texto zinc-600 |
| Hover | apenas um tom acima ou abaixo |
| Marca (laranja) | só em **foco de campo**, **item ativo do menu** e link de ênfase |
| Gradientes decorativos | removidos (cabeçalho em zinc-900 sólido) |

Cores semânticas continuam permitidas **somente para orientação real**:

| Cor | Significado |
| --- | --- |
| **Vermelho / rose** | urgência, atraso, erro, exclusão |
| **Âmbar** | pendência, vence hoje, revisar, sugestão a confirmar |
| **Azul** | em andamento |
| **Verde / esmeralda** | concluído / sucesso |
| **Slate** | agendado / planejado |

Badges e etiquetas são neutros por padrão; recebem cor apenas em estados
semânticos (urgente, atraso, concluído, pendência, sem estoque, revisada). No
módulo de Estoque, botões e abas são em grafite; verde/âmbar/vermelho ficam
restritos aos badges de situação, aos alertas de documento divergente, ao
“menor preço” e ao selo “revisada”. Os relatórios de faturamento e geral
permanecem em preto e cinza, e as regras de impressão não foram alteradas além
do ajuste de cores para a escala neutra.

### 8.1 Conciliação da Entrada NF (3.10.4)

A linha de conciliação da Entrada NF mostra, **na própria tabela e sem
truncamento**, o bloco **Item atual** com a descrição completa do material,
`#id`, unidade e saldo atual. Quando não há vínculo, aparece “Nenhum item
vinculado”; quando a aplicação apenas sugere, o bloco informa que o item ainda
não foi vinculado, o badge mostra **Sugestão — confirmar** e o botão
**Confirmar** assume a sugestão. Quando há vínculo, o bloco oferece
**limpar vínculo**.

O `<select>` nativo foi substituído por um **combobox pesquisável** próprio,
sem bibliotecas externas:

- campo com o placeholder “Buscar por descrição, código, #id ou fornecedor...”,
  botão de abrir/fechar a lista e contador “N de M itens”;
- filtro em tempo real por trecho da descrição sem acento e sem diferença de
  maiúsculas, `#id` ou id numérico, unidade, categoria, códigos de fornecedor
  (`codigosFornecedor`) e nome do fornecedor;
- ordenação por relevância: item atual primeiro, depois descrição que
  começa com o termo, depois contém, e alfabética;
- ao abrir, todos os materiais são listados com o atual em primeiro e
  destacado; a opção vinculada recebe borda escura e check, e a candidata de
  uma sugestão recebe destaque com a etiqueta **sugestão**, sem ser vinculada;
- painel com rolagem (até 280px), posicionado de forma absoluta/fixa calculada
  na abertura, com z-index alto — não é cortado pela célula nem pelo wrapper
  com rolagem da tabela;
- teclado: setas navegam, Enter seleciona, Escape e Tab fecham; clique fora
  fecha por um único listener global; ARIA `combobox`/`listbox`/`option`,
  `aria-expanded` e `aria-activedescendant`;
- a gravação continua exclusivamente em `selecionarItemNotaFiscal(indice,
  materialId)` e nada é movimentado antes da confirmação final.

Um badge indica a origem da escolha (**Automático**, **Sugestão —
confirmar**, **Manual** ou **Não encontrado**).

---

## 9. Guia de cores anterior (tema 3.1)

O tema segue uma regra simples: **a maior parte da interface é neutra**. Cor é
usada para informar, não para decorar. O que não exige ação do usuário fica em
cinza; o que exige atenção ganha uma cor semântica.

| Cor | Significado | Onde aparece |
| --- | --- | --- |
| **Cinza / zinc** | estrutura, dados normais, estados arquivados | cartões, tabelas, textos, fundos |
| **Vermelho / rose** | urgência, atraso, exclusão, erro, ação destrutiva | selo URGENTE, prazo vencido, zona de exclusão |
| **Âmbar** | pendência, “requer agendamento”, vence hoje | KPI de pendências, coluna Ociosas, alerta de hoje |
| **Azul** | em andamento / informação | coluna Em Andamento, barra do Gantt, badge de progresso |
| **Verde / esmeralda** | concluído / sucesso | coluna Concluídas, confirmações, badge de concluído |
| **Cinza-azulado / slate** | agendado / planejado | coluna Agendadas, datas de agendamento |
| **Laranja da marca** | foco de campo, item ativo do menu e link de ênfase (3.10.2) | borda de foco, aba ativa, links pontuais |

Princípios aplicados:

- **Roxo e índigo foram removidos** da interface: não tinham significado de
  domínio e competiam com as cores de status.
- **Fundo colorido é exceção**: cartões usam fundo branco e uma borda lateral
  discreta. Cor de fundo cheia fica para urgência real, zona de exclusão e
  alertas críticos.
- **Datas não são um arco-íris**: as linhas de data dos cartões são neutras;
  apenas prazo vencido (vermelho) e andamento (azul) recebem cor; “hoje” no
  Gantt passou a usar zinc-900, sem laranja decorativo.
- **Cancelado é neutro**, não vermelho: é um estado arquivado, não um alerta.
- **O módulo de Estoque** usa o mesmo princípio: ações em grafite, badges
  verde/âmbar/vermelho apenas para OK, repor e sem estoque.
- O relatório de movimentações usa cartões brancos com uma pequena borda
  semântica (entrada/saída/interno/externo), em vez de quatro fundos coloridos.

