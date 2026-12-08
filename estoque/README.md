# Sistema de Estoque — v1.8.0 (pacote 3.14.0)

## Novidades desta versão (v1.8.0)

**Conciliação de itens da Nota de Entrada reforçada.** O motor de busca e
comparação deixou de sugerir itens de famílias diferentes (ex.: parafuso 1/2
para uma linha de 3/4). Mudanças:

- **Atributos numéricos estruturados:** medidas são extraídas com unidade
  (`mm`, `cm`, `m`, `m²`, `m³`, `L`, `mL`, `kg`, `g`, `W`, `V`, `A`, polegada e
  `"`), frações (`3/4` = 0,75 pol) são convertidas e comparadas com tolerância.
- **Veto de especificação:** atributos do mesmo tipo com valores divergentes
  (3/4 × 1/2, 100mm × 50mm, 15L × 18L) limitam o score a **35%** e o motivo
  aparece como “especificação divergente”.
- **Veto de unidade:** famílias diferentes (UN × KG, CX × UN) limitam o score a
  **40%** — a unidade deixa de valer apenas 4% da nota.
- **Contenção da nota** só eleva a confiança com **3+ tokens reais** (stopwords
  fora) e sem nenhum veto; descrição genérica de um token (“PARAFUSO”) fica
  limitada a 55%.
- **Sinônimos/abreviações** de construção (`PARAF`→PARAFUSO, `SEXT`→SEXTAVADO,
  `PÇ`→PEÇA, `CX`→CAIXA, plural/singular) e normalização de `mm²`≡`mm`.
- **Preço** caiu para 5% do score e razão < 30% penaliza; nunca compensa
descrição fraca.
- **Limiares:** vínculo automático só com score ≥ 0,90 **e** margem ≥ 0,06
  sobre o 2º, sem veto (código do fornecedor e descrição idêntica continuam
  evidência forte, mas também respeitam os vetos); sugestão a partir de 0,60
  com margem ≥ 0,03.
- **Busca manual:** ao abrir sem texto a lista vem ordenada por aderência à
  linha da nota (não mais alfabética); com texto, código/#id exato e prefixo
  primeiro e depois similaridade. Cada opção mostra um selo com o percentual e,
  em vermelho, o motivo do bloqueio — nenhum item é escondido.
- **Diagnóstico “Por que este item?”:** na linha da nota, um `<details>` lista
  os 5 candidatos com score e motivos.

Os pesos da comparação vivem em `NF_PESOS_COMPARACAO` (comentados no código) e
o comportamento é coberto por `work/teste_conciliacao.js`.

## Versão anterior (v1.7.0)

- **Unidade da nota editável por linha:** na coluna “Qtd. / UN” o usuário agora
  pode corrigir a unidade lida do documento. O campo sugere as unidades de
  `db.unidades` (datalist) e aceita sigla livre, normalizada para maiúsculas.
  Ao trocar a unidade, a linha é recalculada na hora: mesma família do cadastro
  volta o fator para 1; família diferente limpa o fator antigo (o aprendizado é
  tentado por `nfConversaoDaLinha`) e, se necessário, abre o campo de fator.
- **Previsão de saldo:** cada linha vinculada mostra “saldo atual → saldo após a
  entrada” na unidade do cadastro. O diálogo de confirmação lista a previsão por
  item e o bloco “Entrada confirmada” traz uma tabela com quantidade lançada,
  saldo anterior e saldo após a entrada.

> A previsão é informativa. Os saldos do resultado vêm dos próprios `movimentos`
> retornados por `EstoqueDB.importarNotaFiscal` (que já expõe `saldoAnterior` e
> `saldoNovo`); nenhuma assinatura pública foi alterada.

---

Esta versão consolida a **descrição de nota de entrada** (histórico único,
deduplicado, com código do fornecedor e remoção manual), mantém a conversão de
unidade apenas como aprendizado da conciliação e reduz o ruído dos motivos exibidos
na conferência da nota.

## Como atualizar

1. Faça backup da pasta atual do sistema (ou baixe um backup JSON pela aba **Dashboard & Backups**).
2. Copie/substitua os arquivos deste pacote mantendo a estrutura:

```
index.html
css/styles.css
css/modules.css
js/app.js
js/db.js
js/pdf.js          <- NOVO (gerador de PDF, sem bibliotecas externas)
modules/estoque.html
modules/estoque.js
modules/cadastro.html
modules/cadastro.js
modules/dashboard.html
modules/dashboard.js
modules/historico.html
modules/historico.js
modules/reposicao.html
modules/reposicao.js
modules/cotacao.html   <- NOVO
modules/cotacao.js     <- NOVO
```

3. Mantenha a pasta `data/` (com `estoque_inicial.json`) e seus dados salvos no navegador.
   O sistema migra automaticamente bases antigas (`1.2.0`/`1.3.0`/`1.4.0`/`1.5.0`) para `1.6.0` na primeira abertura.
4. Abra o sistema por um servidor local (ex.: `python -m http.server`) ou pela extensão
   Live Server — o roteador carrega os módulos via `fetch`, então abrir o `index.html`
   direto pelo arquivo (`file://`) não funciona.

> O arquivo `js/pdf.js` deve ser carregado antes de `js/app.js`; isso já está no `index.html` deste pacote.

## Como usar

1. Abra a aba **Cotação** no menu superior.
2. Na tabela à esquerda, marque os materiais necessários. A quantidade é preenchida
   automaticamente com a sugestão de reposição (repor até 2× o estoque mínimo) e pode
   ser alterada tanto na tabela quanto no painel da direita.
3. Opcionalmente:
   - **+ Itens em falta**: adiciona todos os materiais abaixo do mínimo com a quantidade sugerida.
   - **+ Item avulso**: inclui um item que não está cadastrado no estoque.
   - Preencha **Fornecedor**, **Contato**, **Necessário até** e **Observações**.
4. Clique em **Gerar PDF (sem preços)**. O arquivo `cotacao_COT-AAAA-NNN_AAAA-MM-DD.pdf`
   é baixado com os itens **ordenados alfabeticamente pela descrição** e contém:
   - cabeçalho com o título, seus dados profissionais (Eng. Eletricista / CREA), fornecedor,
     contato, número sequencial e data de necessidade;
   - tabela com código, descrição, categoria, unidade e quantidade;
   - linhas de assinatura (responsável pela solicitação e fornecedor);
   - rodapé com numeração de páginas e quebra automática em várias páginas.
5. O botão **Baixar CSV** exporta a mesma lista (também sem preços).

Atalhos:
- Na aba **Estoque**, cada linha tem o botão **Cotar** para enviar o material à lista.
- Na aba **Reposição**, use **Cotar** em uma linha ou **Enviar lista para cotação** para
  enviar todos os itens críticos com as quantidades sugeridas.
- O menu **Cotação** mostra um contador com a quantidade de itens na lista.

## O que muda nos dados

A base local (`localStorage`) passa a ter o campo `cotacao`:

```json
{
  "numero": "COT-2026-001",
  "fornecedor": "",
  "contato": "",
  "necessidade": "",
  "obs": "",
  "itens": [
    { "chave": "m12", "materialId": 12, "desc": "...", "categoria": "...", "un": "UN", "qtd": 10 }
  ],
  "contador": 1
}
```

- A lista fica salva como rascunho: ao recarregar o navegador, tudo continua lá.
- Backups JSON exportados pela aba **Dashboard & Backups** já incluem a lista de cotação.
- Materiais excluídos do estoque permanecem na lista com a descrição capturada no momento
  da seleção (útil para não perder a solicitação em andamento).

## Detalhes técnicos

- `js/pdf.js` gera PDF A4 nativo no navegador (Helvetica, acentuação WinAnsi, múltiplas
  páginas, quebra de linha), sem CDN nem bibliotecas — funciona offline.
- Não há coluna, cálculo ou menção de preço no PDF nem no CSV da cotação.
- Compatível com os módulos atuais e com o gerador de backup/restauração existente.

## Verificações realizadas

- Migração de bases 1.2.0/1.3.0/1.4.0/1.5.0 → 1.6.0 preservando materiais, categorias, unidades, histórico e campos extras.
- Seleção, alteração de quantidades, item avulso, itens em falta e persistência.
- Geração de PDF com 1 e 2 páginas, cabeçalho repetido, rodapé numerado, ausência de preços
  e ordenação alfabética dos itens.
- Integração com Estoque (botão Cotar) e Reposição (envio em lote).

## Entrada por Nota Fiscal (novo módulo)

A aba **Entrada NF** importa XML da NF-e, DANFE em PDF, foto/scan, CSV ou TXT.
O sistema extrai os itens, compara com o estoque por múltiplas métricas
(descrição, tokens, trigramas, caracteres, medidas, unidade e preço) e sugere o
material correspondente.

- **Automático**: alta confiança; ainda aparece na conferência.
- **Sugestão**: precisa ser confirmada pelo usuário.
- **Não encontrado**: pode ser vinculado a um item existente ou cadastrado como
  novo material (saldo zero) na hora.
- A entrada no estoque só acontece ao clicar em **Confirmar entrada no estoque**,
  depois que todos os itens estiverem resolvidos. A gravação é atômica e registra
  a origem da nota fiscal no histórico.
- PDF/imagem podem usar OCR (Tesseract.js via CDN); a qualidade da foto afeta a
  leitura. XML é a fonte mais precisa.
- É possível selecionar **vários PDFs/XMLs** na mesma importação. Cada linha mantém
  o fornecedor/nota de origem; os totais dos documentos são somados para conferência.
- Orçamentos sem coluna de unidade também são interpretados (item/código/descrição/
  quantidade/códigos fiscais/desconto/total).

## Fornecedores e códigos de produto

Toda entrada por nota fiscal registra o fornecedor e os códigos de produto que
ele usa. O mesmo material pode ter códigos diferentes em fornecedores diferentes.
O motor de vínculo consulta primeiro o código do fornecedor e depois compara as
descrições (inclusive a descrição que aquele fornecedor usou antes).

A aba **Fornecedores** mostra a lista de fornecedores, seus documentos e todos os
códigos por material, com último preço e data. Na **Cotação**, os códigos aparecem
no catálogo e a busca aceita código ou nome do fornecedor.

## Cadastro x movimentação (regra atual)

- O **cadastro de material** grava somente os dados cadastrais (descrição, categoria,
  unidade, preço e **estoque mínimo**). Ele **não altera o saldo** e não gera
  lançamento de entrada/cadastro no histórico.
- O saldo é alterado **exclusivamente** pelos botões/ações de **Movimentar**
  (entrada, saída ou ajuste). Ao editar um material, o campo de saldo é apenas
  leitura e há um atalho para o modal de movimentação.
- Materiais novos começam com saldo zero; a entrada real é feita em
  **Consulta de Estoque → Movimentar → Entrada**.

## Exclusão auditada de lançamentos de teste

Na aba **Histórico** e no relatório do Quadro de Obras, lançamentos dos tipos
**AJUSTE** e **CADASTRO** podem ser excluídos individualmente com:

1. justificativa obrigatória (mínimo de 5 caracteres);
2. senha de autorização `18192320`.

A exclusão **não altera o saldo atual** do material; remove apenas o lançamento
do histórico visível e grava a justificativa em uma auditoria interna
(`exclusoes`). **Entradas e saídas reais não podem ser excluídas** — permanecem
no histórico.

Para começar um novo marco de controle após uma contagem, use **“Limpar ajustes
(senha)”** no Histórico ou **“Limpar ajustes filtrados”** no relatório. A ação
remove em lote somente AJUSTE/CADASTRO do filtro atual, exige justificativa e
senha e mantém o saldo atual. A limpeza total do histórico também exige senha e
justificativa.

## Descrições originais de documentos (rastreabilidade)

Cada material pode guardar, além da **descrição do catálogo**, o texto exato que veio
da nota fiscal, do orçamento/proposta ou do pedido de compra. O recurso é **aditivo**:
continua no schema `1.4.0`, na mesma chave `estoque_materiais_wallbox_db`, e bases antigas
carregam normalmente (os campos novos são opcionais).

Campos por material:

```json
{
  "descricaoOriginal": "CABO FLEXIVEL 2,5MM AZUL 750V - ROLO 100M",
  "descricoesOriginais": [
    {
      "texto": "CABO FLEXIVEL 2,5MM AZUL 750V - ROLO 100M",
      "origem": "nota_fiscal",
      "documentoId": "352612...",
      "documentoNumero": "12345",
      "data": "2026-12-01",
      "fornecedor": "Fornecedor Alfa",
      "criadoEm": "2026-12-05T12:00:00.000Z"
    }
  ]
}
```

- `descricaoOriginal` é o atalho para a última descrição registrada.
- `origem` aceita `nota_fiscal`, `orcamento`, `pedido` ou `manual`.
- Importar o mesmo documento novamente **não duplica** a mesma descrição; a chave de
  idempotência combina origem + documento + número + texto normalizado.
- Na **Entrada NF**, a conferência mostra a descrição de nota de entrada ao lado do item
  do catálogo e o histórico expansível. A descrição só vai para o histórico no commit
  da entrada; escolher/confirmar sugestão/ignorar/revisar não grava nada.
- No **Cadastro**, o campo “Descrição de nota de entrada” é opcional; editar a
  descrição do catálogo não apaga o histórico.
- Busca no **Estoque** e na **Cotação** também encontra pelo texto da nota.
- Backups JSON, restauração e exportações preservam os campos novos; o PDF da cotação
  continua usando a descrição do catálogo.

## Reconhecimento de itens em pedidos/orçamentos/DANFE

O leitor de documentos ganhou uma camada de extração própria (`NFExtra` em
`modules/entrada_nf.js`) para layouts não padronizados:

- detecta o tipo do documento (`nota_fiscal`, `pedido`, `orcamento` ou `documento`);
- localiza o cabeçalho de colunas e isola a região de itens, descartando cabeçalho,
  CNPJ/CPF/CEP/telefone/e-mail, endereço, datas, totais, observações, transporte e assinatura;
- reconhece colunas separadas por tabs, pipe, ponto-e-vírgula ou espaços alinhados;
- junta descrições quebradas em 2+ linhas e aceita item sem preço (quantidade apenas);
- devolve `descricaoDocumento` limpa, `quantidade`, `unidade`, `valorUnitario`,
  `valorTotal`, `linhaBruta`, `confianca` e `motivos`.

Antes de gravar `descricaoOriginal`, o texto passa por `avaliarDescricaoOriginal`
(em `js/db.js`). Se contiver rótulos de coluna/cabeçalho, CNPJ/CPF/CEP/telefone/e-mail,
data, valor monetário isolado, maioria numérica ou texto longo suspeito, a gravação
é **bloqueada**; apenas a `linhaBruta` fica no rascunho da importação. A conciliação
mostra “Revisar descrição”, não pré-seleciona produto e exige edição antes de confirmar.
Ao revisar, o texto editado é gravado com origem `manual_revisado`, preservando a linha
bruta original. Reimportar o mesmo documento continua sem duplicar a descrição.

## Integração com o Quadro de Obras (pacote unificado)
Quando esta pasta está dentro do pacote unificado, o Quadro de Obras carrega a
aba **Estoque & Materiais** em um `iframe` e grava movimentações vinculadas a
atividades/instalações. Para isso:

- cada movimentação pode ter os campos opcionais `origem`, `valorUnitario` e
  `grupoId`; bases antigas continuam válidas e a migração preserva esses campos;
- `index.html` aceita `?embed=1`, que oculta a marca e o rodapé para o modo
  embutido;
- `data/estoque_inicial.js` embute a base inicial, permitindo abrir por `file://`;
- `js/modulos-html.js` embute os templates dos módulos, eliminando a dependência
  de `fetch` para navegar entre telas;
- o histórico mostra a coluna **Origem / Atividade** e o valor movimentado.

O relatório completo com filtros por período e por serviço interno/externo fica
na aba **Movimentações de Estoque** do Quadro de Obras. O módulo de estoque
continua funcionando sozinho, sem depender do Quadro.


## v1.4.0 — Comparação de preços e listas por fornecedor

O schema local passa de `1.3.0` para `1.4.0`, de forma **aditiva e idempotente**:
bases antigas são migradas na primeira abertura, campos desconhecidos são preservados
e nenhum array existente é descartado.

### Descrição de nota de entrada com trilha de auditoria

- Na **Entrada NF**, o botão **Editar descrição** abre um modal com o texto reconhecido
  no documento. O campo é limitado a 160 caracteres e normaliza espaços.
- **Restaurar texto reconhecido** devolve o texto original ao campo; **Salvar revisão**
  grava o texto final revisado.
- O catálogo **não** é alterado: a revisão vale só para a descrição do documento.
- Cada registro em `descricoesOriginais[]` guarda `texto` (final revisado),
  `textoReconhecido` (texto lido no documento), `origem`, `documentoId`,
  `documentoNumero`, `data`, `fornecedorId`, `fornecedor`, `linhaBruta`,
  `confiavel`, `criadoEm` e, quando revisado, `revisado: true` / `revisadoEm`.
- No **Cadastro**, o histórico aparece agrupado por fornecedor, com documento, data,
  origem e selo **revisada**.
- Aprendizado do vínculo: o código do fornecedor passa a guardar também a descrição
  revisada (`codigosFornecedor[].descricaoFornecedor`), usada nas próximas notas.

### Comparação de preços

Novo array no banco:

```json
"precosFornecedor": [
  {
    "id": "pr_...",
    "fornecedorId": "f_...",
    "fornecedor": "Fornecedor Alfa",
    "materialId": 12,
    "codigo": "A-001",
    "descricaoFornecedor": "CABO FLEX 2,5 AZUL",
    "unFornecedor": "MT",
    "preco": 2.5,
    "data": "2026-12-01",
    "documentoId": "3526...",
    "documentoNumero": "12345",
    "origem": "nota_fiscal",
    "criadoEm": "2026-12-06T12:00:00.000Z"
  }
]
```

- Alimentado automaticamente no commit da entrada por nota (preço unitário revisado)
  e ao salvar um código de fornecedor com `ultimoPreco`.
- Preços inválidos (não finitos ou negativos) são descartados; o histórico é limitado
  a 10.000 registros, mantendo os mais recentes. Reimportar o mesmo documento não
  duplica o preço.
- Na **Cotação**, o botão **Comparar preços / listas por fornecedor** abre um painel
  com todos os fornecedores conhecidos por item, último preço, data, código e unidade,
  além do selo **menor preço** e do total estimado por fornecedor.

### Listas de cotação por fornecedor (sem preços)

- O painel permite ajustar a alocação item → fornecedor em um `select`; a sugestão
  inicial é o menor preço. A alocação fica salva em `cotacao.alocacoes`:

```json
"alocacoes": [{ "materialId": 12, "fornecedorId": "f_..." }]
```

- **Gerar PDFs por fornecedor** cria um PDF por fornecedor, com cabeçalho
  (fornecedor, documento/contato, nº da solicitação, necessário até, observações)
  e itens com código do fornecedor, descrição de nota de entrada daquele fornecedor (ou a
  técnica, quando não houver), quantidade e unidade — **sem valores**.
- **Baixar CSV por fornecedor** exporta as mesmas listas em CSV.
- O fluxo anterior de PDF/CSV da lista única continua funcionando.


## v1.5.0 — Cálculo da quantidade de entrada (pacote 3.11.0)

O schema local passa de `1.4.0` para `1.5.0`, de forma **aditiva e idempotente**.
Bases antigas migram na primeira abertura e materiais sem conversões continuam
válidos (ficam com `conversoes: []`).

### Cadastro do material

Na versão 3.11.0 o formulário de material tinha a seção opcional **Conversões de
unidade**. A partir da 3.12.0 essa configuração foi removida do cadastro: o fator é
informado na própria linha da conciliação e o `conversoes` do material passa a ser
apenas a memória do fator aprendido. O formato permanece **1 unidade do documento =
fator × unidade do cadastro**:

```json
"conversoes": [
  { "un": "CX", "fator": 100 },
  { "un": "PCT", "fator": 10 }
]
```

- a unidade precisa existir em `db.unidades` e o fator deve ser maior que zero;
- a mesma unidade não é duplicada (a última definição prevalece);
- limite de 20 conversões por material, unidade em maiúsculas (até 6 caracteres)
  e fator arredondado a 6 casas;
- a lista do estoque não exibe mais conversões; o aprendizado é usado apenas na Entrada NF.

### Entrada NF

A unidade do material cadastrado prevalece. A nova coluna **Qtd. de entrada**
mostra a conta convertida e mantém os valores do documento como referência:

```text
1 CX × 100 = 100 UN
Documento: 1 CX · R$ 250,00/CX · Total R$ 250,00 · Custo R$ 2,50/UN
```

- fator aprendido da última entrada é preenchido automaticamente (selo
  **fator aprendido da última entrada**) e pode ser ajustado na linha;
- sem fator cadastrado, aparece o campo inline **Fator (1 CX = ? UN)**;
- mesma família de unidade (`M`/`MT`/`METRO`, `UN`/`UND`/`UNIDADE`) usa fator 1;
- a confirmação é bloqueada apenas quando a unidade difere e o fator está
  ausente/inválido.

A movimentação é gravada com `qtd` convertida, `un` do cadastro e
`valorUnitario = precoDocumento ÷ fator`; os valores originais ficam em
`origem.qtdDocumento`, `origem.unDocumento`, `origem.precoDocumento` e
`origem.fatorConversao`. O total do documento permanece igual ao total da
movimentação (tolerância de arredondamento).

A conversão informada é aprendida ao confirmar (`salvarConversaoMaterial`) e
reutilizada nas próximas notas. Funções disponíveis em `js/db.js`:
`obterConversaoMaterial`, `salvarConversaoMaterial`, `calcularQuantidadeEstoque`
e `familiaUnidade`.


## v1.6.0 — Descrição de nota de entrada (pacote 3.12.0)

O schema local passa de `1.5.0` para `1.6.0`, de forma **aditiva e idempotente**.
Bases antigas migram na primeira abertura; materiais, movimentações, preços,
fornecedores, códigos, cotação e campos desconhecidos são preservados.

### Histórico único, gravado apenas no commit

- A interface passou a chamar o antigo “descrição original” de **descrição de nota
  de entrada**; os campos internos (`descricoesOriginais`, `descricaoOriginal`)
  continuam iguais por compatibilidade.
- Escolher um material, confirmar uma sugestão, ignorar a linha ou editar a
  descrição **não grava** no `localStorage`. A linha guarda apenas
  `descricaoParaHistorico` em memória (texto, texto reconhecido, código,
  fornecedor, origem, documento e data).
- Somente `EstoqueDB.importarNotaFiscal()` (commit da entrada) grava o histórico,
  uma única vez por material + fornecedor + texto.

### Deduplicação e remoção

- A chave de deduplicação é **material + fornecedor (id ou nome normalizado) +
  texto normalizado** (sem acento, espaços colapsados, maiúsculas), independente
  de origem/documento. O registro mais recente prevalece e recebe os metadados
  dos anteriores (documento, data, código, revisões).
- A normalização/migração já limpa duplicatas antigas e gera um `id` estável
  (`do_...`) por registro, usado na remoção.
- `EstoqueDB.removerDescricaoOriginal(materialId, idOuChave)` remove pelo id
  estável ou pela chave composta (nunca por posição), grava e retorna `ok`.
- No cadastro do material, cada item do histórico tem o botão **Remover** com
  confirmação explícita; a mensagem deixa claro que saldo e movimentações não
  são alterados.

### Código do fornecedor no histórico e no motor

- Cada registro guarda `codigo` (código do item no fornecedor), `fornecedorId`,
  `fornecedor`, `origem`, documento, data e revisões.
- O motor de vínculo considera, nesta ordem de força: código + fornecedor
  (score ~0,98), descrição registrada do mesmo fornecedor, e descrição de outro
  fornecedor com similaridade reduzida e teto de 0,84 — portanto nunca vira
  vínculo automático sozinha.

### Quantidade de entrada: fator só como aprendizado

- A seção **Conversões de unidade** foi removida do cadastro e a lista de
  materiais não exibe mais conversões.
- O campo `conversoes` permanece como memória automática: ao confirmar uma
  entrada com fator informado, o fator é gravado/atualizado silenciosamente e
  reutilizado como **fator aprendido da última entrada** na próxima nota.

### Conciliação com menos ruído

- Cada linha mostra um resumo curto: **Vínculo automático**, **Sugestão —
  confirmar**, **Código do fornecedor**, **Descrição semelhante**, **Vínculo
  manual**, **Descrição a revisar** ou **Sem correspondência**.
- Os motivos técnicos completos (tributos, alíquotas, tokens, preço etc.)
  continuam disponíveis no bloco **Detalhes da leitura** e em tooltips; nada foi
  descartado.
