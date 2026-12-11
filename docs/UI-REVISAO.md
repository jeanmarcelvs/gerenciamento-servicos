# Revisão de interface — Gestão de Obras & Instalações

**Data:** 08/12/2026  
**Escopo:** apresentação (HTML/CSS/JS de visão). Nenhuma alteração em `src/` (Worker), `js/modelo/`, `migrations/` ou no módulo `public/estoque/` além do reaproveitamento do iframe existente.

---

## 1. O que mudou, por tela

### 1.1 Cartão do Kanban (face enxuta + menu “…”)

Antes, cada cartão mostrava 6 datas, chips de tipo, contadores de tarefas, lista de tarefas filhas e 4–5 botões. Agora a face tem apenas:

- código + nome (até 2 linhas);
- local em 1 linha truncada;
- **um** chip de estado, na prioridade `atrasada > agendada > sem data` (ou “Concluída”);
- barra fina de progresso com `3/8` em texto mínimo (progresso da instalação);
- selo pequeno de urgência (“Urgente” / “Era urgente”).

Tudo o que saiu da face continua no menu **“…”** do cartão (dropdown fixo, alvos ≥ 44 px):

| Ação | Onde está agora |
|---|---|
| Abrir/editar registro | menu “…” ou clique no cartão |
| Observação da etapa (com contador) | menu “…” |
| Alterar datas (retroativo, com senha) | menu “…” |
| Movimentar estoque (com contador) | menu “…” |
| Nova tarefa neste cadastro | menu “…” (e botão “+ Tarefa” no cabeçalho do grupo) |
| Mover etapa (mobile) | menu “…” → seletor de etapa existente |
| Avançar para a próxima coluna | menu “…” (item destacado) |
| Concluir instalação (divergência tarefa × instalação) | menu “…” do cartão de tarefa, com alerta em ponto vermelho no gatilho |
| Subir/descer prioridade | menu “…” de cartões urgentes |
| Reabrir instalação | menu “…” do cartão-resumo concluído |
| Tarefas filhas, contadores, datas e tipo | tela de detalhe e menu (o tipo permanece visível/editável no detalhe; no cartão virou metadado do menu) |

O **arrastar-e-soltar** das tarefas foi preservado. O cartão-resumo de cadastro sem tarefas também usa a mesma face e o mesmo menu.

O cabeçalho do grupo (instalação) perdeu a pilha de chips: mostra código, nome, status derivado e uma linha `3 abertas · 1 atrasada`, com alertas de divergência como ícones com `title` (o texto completo continua no menu/detalhe).

### 1.2 Tela de detalhe / cadastro (accordion)

- Cabeçalho fixo e enxuto: voltar, título, código/local, selo de status e ações principais (Urgência e Salvar).
- Conteúdo em seções recolhíveis (`<details>`):
  1. **Resumo** — aberto: nome, classificação, urgência, status operacional e datas-chave (cadastro, agendado, prazo, início, conclusão).
  2. **Contato e endereço** — recolhido: CPF, telefone, e-mail, endereço, local/edifício, CEP, referência.
  3. **Tarefas** — aberto: checklist completo, datas por etapa, tipo, nota, estoque por tarefa, histórico da tarefa, excluir tarefa.
  4. **Materiais e estoque** — recolhido.
  5. **Observações e histórico** — recolhido: observações editáveis + auditoria do cadastro.
  6. **Zona de exclusão** — recolhida.
- Barra “Salvar alterações” fixa no rodapé no celular; no desktop fica no fim do conteúdo (o botão Salvar do cabeçalho permanece sempre visível).
- No mobile a chrome global (cabeçalho/abas) é ocultada para dar foco ao registro; o botão Voltar retorna à aba anterior.

### 1.3 Chrome global

**Mobile (≤ 768 px):**

- Cabeçalho mínimo: menu hambúrguer, marca e selo de sincronização como ponto (contador de pendências continua no menu).
- A gaveta de menu existente concentra Faturamento, Pendências, Relatório, Backup/Importar e sincronização — mesmos handlers.
- Botão **“Novo” (FAB)** para `abrirModalAdicionarCliente()`.
- Barra inferior fixa com **Quadro, Lista, Gantt, Agenda, Estoque**. “Movimentos” fica dentro de Estoque (o botão “Ver relatório de movimentações” já existente), e a aba superior de movimentos é ocultada no celular.
- Navegação superior antiga oculta no mobile (a barra inferior assume e sincroniza o estado ativo).

**Desktop:** navegação no topo mantida e mais discreta; selos e ações do cabeçalho inalterados.

### 1.4 Aba Lista

- Busca sempre visível no topo.
- Filtros (tipo de tarefa, apenas pendentes e chips de status) agrupados atrás de **“Filtros”** com contador de filtros ativos no mobile; no desktop continuam visíveis.
- Chips de status em uma única linha rolável no celular.
- No mobile a tabela já virava cartões empilhados; a regra foi mantida e refinada (sem rolagem horizontal). No desktop a tabela ganhou mais respiro vertical.

### 1.5 KPIs e Distribuição Operacional

- 6 KPIs compactos: 3 por linha no celular, 1 linha no desktop, tipografia menor.
- “Distribuição Operacional” virou um `<details>` **fechado por padrão**, com resumo textual no cabeçalho. As barras e valores originais continuam dentro, com os mesmos IDs.

### 1.6 Sistema visual

- Menos caixas/bordas aninhadas; divisórias sutis e espaçamento no lugar de molduras.
- Escala tipográfica consistente (12 px mínimo no mobile), menos rótulos em CAIXA ALTA.
- Cor reservada a estado/urgência; marca (laranja) apenas em foco/ativo.
- Alvos de toque ≥ 44 px nas ações de celular; foco visível em botões, campos e menu.
- Variáveis de `:root` reaproveitadas; a nova camada vive em `public/css/ui-limpa.css`, carregada após `estilos.css`.

---

## 1.7 Ajustes pós-revisão (v2 — 08/12/2026)

### a) Filtros da Lista recolhidos por padrão no celular

- `#filtros-painel` inicia sem a classe `.aberto`; no mobile (`≤ 768 px`) o CSS o mantém `display:none` até o toque em **Filtros**.
- O estado aberto/fechado passou a viver em `Estado.filtrosPainelAberto` e é reaplicado por `sincronizarPainelFiltros()` em todo `renderizarTudo()`. Assim, re-renderizações e trocas de aba **não reabrem** nem fecham o painel sozinhos.
- Selecionar um status não fecha mais o painel: quem fecha é o botão **Ver resultados** (ou o próprio botão Filtros). O contador `#filtros-ativos-badge` continua refletindo status + pendentes + tipo + busca.
- No desktop nada mudou: o painel permanece inline e visível.

### b) Fim das faixas horizontais de filtro no mobile

- **Lista:** os seis chips de status continuam no DOM (ids `btn-filter-*` e handler `definirFiltroStatus` preservados), mas no mobile a linha é ocultada e dá lugar ao seletor único `#filter-status-mobile` (Todas, A Agendar, Agendadas, Em Andamento, Concluídas, Canceladas). `marcarChipDeStatus()` sincroniza chips e seletor, mantendo o estado ativo visível nos dois controles.
- **Kanban:** a faixa `#kanban-filters` deixou de rolar na horizontal. No mobile ela vira uma grade 2×2 compacta:
  - seletor único de tipo de registro (`#kanban-registro-mobile`, handler `definirTipoKanban`);
  - seletor de tipo de tarefa (`#kanban-type-filter`, handler `definirTipoTarefaKanban`);
  - botões **Só atrasadas** e **Mostrar concluídas** (handlers originais).
  Os três chips de tipo continuam existindo no desktop (`.kb-filter-chip-desktop`).
- Nenhum filtro, id ou handler foi removido; o estado ativo continua destacado (`kb-filter-on`, `kb-filter-danger`, valor do `<select>`).

### c) Nova validação Playwright (390×844 e 1440×900)

Resultados:

- painel recolhido no carregamento mobile: `display:none`, `aria-expanded="false"`;
- painel abre (`display:flex`), aplica status, contador = 1 e **permanece aberto após `renderizarTudo()`**;
- seletor de status visível e chips ocultos no mobile; chips visíveis e seletor oculto no desktop;
- `#kanban-filters` sem rolagem horizontal (`scrollWidth === clientWidth`) e tipo aplicado pelo seletor;
- página sem overflow horizontal (`scrollWidth === innerWidth`) nas duas larguras;
- **0 erros de console/página**.

Capturas novas: `lista-mobile-recolhida.png`, `filtros-mobile-aberto.png`, `kanban-mobile.png`, `lista-desktop.png`.

---

## 1.8 Modal “Movimentar estoque” — padrão de app de estoque (v3)

### Antes → depois

| Antes | Depois |
|---|---|
| `<select>` de Operação | Segmented control de 1 toque: **Saída / Entrada / Ajuste**, com ícone e cor; o `input hidden #stock-move-type` continua com `SAIDA/ENTRADA/AJUSTE` para o controlador |
| `<select>` com todo o catálogo | Combobox `#stock-move-search` com busca em tempo real, resultados com código, categoria, unidade, saldo e preço; primeiro resultado destacado; navegação ↑/↓/Enter/Esc |
| Ordem alfabética fixa | Materiais já usados **neste contexto/atividade** primeiro, depois os mais usados no histórico e, por fim, o catálogo filtrado; selos “Usado aqui”/“Frequente” e saldo zero em vermelho |
| Quantidade digitada + botão Adicionar | Campo grande com steppers −/+, chips 1/5/10/Saldo total, Enter para adicionar e prévia “Saldo após / Subtotal” em tempo real |
| Sem aviso de saldo | Aviso inline de saldo insuficiente; a inclusão e a confirmação são bloqueadas quando a saída excede o saldo |
| `<table>` de itens | Cards/linhas compactas com quantidade editável por stepper ou campo, subtotal e remover; total e contagem no rodapé |
| Observação sempre aberta no meio | `<details>` recolhido “Observação (opcional)” com chips NF, Devolução, Perda e Consumo da atividade |
| Histórico em tabela no formulário | Accordion fechado “Histórico deste contexto (n)” com lista simples (data, material, tipo, qtd, valor), últimos 12 |
| Rodapé rolava junto | Rodapé fixo com total e **Confirmar movimentação** sempre visível |
| Diálogo central também no celular | Desktop central `max-w-2xl`; mobile **bottom sheet** com alça visual, cantos superiores arredondados, 92dvh, corpo rolável e respiro para teclado |
| Sem atalhos | `/` busca, Enter adiciona, Ctrl/Cmd+Enter confirma, Esc fecha (com confirmação se houver itens), Tab preso no modal |

### Atalhos e acessibilidade

- `/` foca o combobox de material (fora de campos de texto).
- `↑` / `↓` navegam nos resultados; `Enter` escolhe e leva o foco à quantidade.
- `Enter` na quantidade adiciona à lista; `Shift` + stepper soma/subtrai 10.
- `Ctrl+Enter` / `Cmd+Enter` confirma a movimentação.
- `Esc` fecha os resultados abertos; de novo, pede confirmação se houver itens.
- `aria-live` no total, na prévia de saldo e nos avisos; labels associados; alvos ≥ 44 px; foco preso no modal.

### Paridade preservada

- Mesmos ids de contrato: `stock-move-type`, `stock-move-search`, `stock-move-material` (agora oculto, mantido para o controlador), `stock-move-qty`, `stock-move-obs`, `stock-move-lines`, `stock-move-total`, `stock-move-history`.
- Mesmos handlers/controlador para adicionar, remover, confirmar, filtrar e abrir o modal pelo cartão/detalhe.
- `confirmarMovimentacaoEstoque` continua lendo o tipo de `#stock-move-type` e usando `movimentarParaContexto` — nenhuma mudança em `src/`, `js/modelo/` ou `migrations/`.
- Vínculo cliente/atividade, múltiplos itens, observação, saldo, histórico e atualização do módulo de estoque preservados.
- O fechamento pelo X/Cancelar agora passa por `solicitarFechamentoMovimentacaoEstoque()`, que confirma quando há itens e chama o antigo `fecharModalMovimentacaoEstoque()`.

### Validação Playwright (390×844 e 1440×900)

- Bottom sheet com 776 px de altura em viewport de 844 px, rodapé sempre dentro da tela.
- Busca “caixa” retorna 2 resultados, lista aberta e primeiro destacado.
- 2 itens adicionados via teclado; total R$ 13,47; quantidade editada de 1 → 2.
- Prévia “Saldo após: 2 UN · Subtotal: R$ 4,97” e aviso de saldo insuficiente ao exceder 3 UN.
- `Ctrl+Enter` confirmou; contexto passou de 0 → 2 lançamentos e o accordion de histórico abriu com “(2)”.
- `/` focou `#stock-move-search`; sem overflow horizontal; 0 erros de console.
- Capturas: `estoque-mobile-sheet.png`, `estoque-mobile-itens.png`, `estoque-desktop.png`.

---

## 1.9 Conferência de estoque local × D1 (v4)

### Por que o backup diverge do D1 — causa confirmada

1. **O D1 trata movimentações como histórico imutável.** Em `src/api/estoque.js`, `TIPOS_MOVIMENTACAO` inclui `EXCLUSAO`/`CADASTRO`, mas a rota de item de movimentação sempre devolve `405`:
   ```js
   // src/api/estoque.js (linhas 468–475)
   export function movimentacaoImutavel(request) {
     return json({ erro: 'Movimentações de estoque são histórico e não podem ser alteradas nem excluídas pela API. Registre um novo ajuste.' }, 405, ...);
   }
   ```
2. **Excluir no navegador só altera o cache local.** Em `public/estoque/js/db.js` (`excluirMovimentacao` / `limparHistorico`), o lançamento é removido de `db.movimentacoes` e uma cópia vai para `db.exclusoes`; nada é enviado ao D1.
3. **A sincronização só envia movimentações novas.** Em `public/js/modelo/sincronizacao.js`, a coleção é declarada como `somenteNovos: true`:
   ```js
   { chave: 'movimentacoes', rotulo: 'Movimentações', tipoChave: 'id', somenteNovos: true }
   ```
   No diff, `if (meta.somenteNovos) { if (efetiva[chave] === undefined) alterados.push(item); }` — itens apagados localmente nunca geram operação de delete. Logo, o D1 mantém entradas/saídas/ajustes que o backup não mostra.
4. **Saldo “solto”.** Remover um movimento do histórico local não recalcula a cadeia `saldoAnterior/saldoNovo` dos movimentos seguintes. Por isso o `qtdEstoque` local pode não corresponder à soma assinada visível (27 materiais no backup).

**Consequência:** o D1 soma lançamentos já apagados no navegador. A solução correta não é apagar no D1 (a API não permite), e sim **criar um estorno** — um novo lançamento inverso, auditável.

### Nova tela “Conferência de estoque”

Acesso pela aba **Movimentos → Conferência de estoque** e também pelo modal do selo de sincronização D1. A tela:

- carrega `GET /api/estoque/materiais` e `GET /api/estoque/movimentacoes?limite=5000` (rotas existentes, sem mudança no Worker);
- compara por material: **saldo local, saldo D1, diferença, entradas/saídas/ajustes de cada lado** e contagem de movimentos;
- sinaliza **cadeia quebrada** (soma ENTRADA − SAIDA + AJUSTE ≠ saldo) e **duplicata** (mesmo material + tipo + qtd + grupo + minuto);
- lista movimentos **só no D1** (apagados localmente) e **só no local** (pendentes de envio), com data, tipo, quantidade, descrição e grupo;
- oferece **“Criar estorno”** para um movimento que só existe no D1: lança o inverso via `EstoqueDB.movimentarVarios`, sem apagar o original; para AJUSTE/CADASTRO calcula o delta e registra um novo AJUSTE; para EXCLUSAO registra ENTRADA;
- filtro **Só divergentes**, busca por material/código/categoria, seis contadores no topo, explicação em linguagem de usuário e **exportação CSV**;
- funciona offline: se o D1 falhar, mostra o lado local, saldo D1 como “—”, banner de erro e botão Atualizar;
- não altera a semântica de exclusão do módulo de estoque, nem o modal de movimentação v3, o iframe ou a impressão.

### Diagnóstico do backup (08/12/2026)

| Indicador | Valor |
|---|---|
| Materiais | 94 |
| Movimentações | 128 (78 ENTRADA, 27 SAIDA, 13 AJUSTE, 10 EXCLUSAO) |
| Registros em `exclusoes` no localStorage | 125 |
| Materiais com soma assinada ≠ saldo | **27** |
| EXCLUSAO com baixa real (qtd > 0) | 4 (3, 6, 10 e 30 un) |
| Grupos de duplicatas | 2 (Cabo Azul e Vermelho, 100 un cada, grupo `nf_mxcds92d_bskr`) |

Exemplos: Abraçadeira de Nylon Preta 2,5x200mm (saldo 280 × soma 200,5), Abraçadeira PVC Tipo D 1" (139 × 90), Prensa-Cabo 3/4" (13 × −2), Arruela M (40 × 0).

Planilha entregue: **`divergencias-estoque-backup.xlsx`** com as abas **Materiais divergentes**, **Duplicatas**, **Movimentos EXCLUSAO** e **Resumo**.

### Validação Playwright (1440×900 e 390×844)

Fixture de D1: 94 materiais, 2 movimentos extras exclusivos do D1 e 1 saldo alterado em +20.

- contadores: 94 materiais, 29 divergentes, 2 só no D1, 0 só no local, 27 cadeias quebradas, 2 grupos de duplicatas;
- “Só divergentes” reduz 94 → 29 linhas; busca “cabo” retorna 9;
- CSV baixa com 95 linhas e cabeçalho completo;
- estorno criado no teste: 128 → 129 movimentos locais, com toast e sem apagar o D1;
- offline: banner, status “D1 indisponível”, 94 materiais locais;
- sem overflow horizontal; 0 erros de console no fluxo normal (o teste offline gera apenas os 503 simulados da fixture).
- Capturas: `conferencia-estoque-desktop.png`, `conferencia-estoque-mobile.png`.

---

## 1.10 Relatório de movimentações — contagens sem vínculo (v5)

### Regra central (modelo)

`ENTRADA` **sem vínculo** passou a ser classificada como **contagem**, não como entrada operacional. A regra é central em `public/js/modelo/estoque.js` (`ehEntradaSemVinculo`) e aplicada em `filtrarMovimentos`, com os parâmetros explícitos:

- `incluirContagens: false` (padrão) — remove as contagens de `lista`, `resumo`, `porAtividade` e `porMaterial`;
- `incluirContagens: true` — comportamento antigo, inclui tudo;
- `apenasContagens: true` — usado pelo link “Ver quais” para filtrar somente o detalhamento.

O que **continua igual**: saídas, ajustes, exclusões, entradas com nota/instalação/atividade e todos os filtros (período, tipo, origem, material, busca). O `resumirMovimentos` existente foi mantido; não há lógica duplicada.

Definição aplicada: `tipo === 'ENTRADA'` e origem nula, vazia ou sem `clienteId`/`tarefaId` e que não seja nota fiscal.

### Números exatos (backup de 08/12/2026)

| Indicador | Toggle OFF (padrão) | Toggle ON (antigo) |
|---|---:|---:|
| Lançamentos | **106** | **128** |
| Itens distintos | 80 | 84 |
| Quantidade movimentada | 4.339 un. | 5.637 un. |
| Valor total movimentado | **R$ 16.562,82** | **R$ 26.280,98** |
| Entradas (valor / un.) | **R$ 13.207,20** / 3.913 un. | R$ 22.925,36 / 5.211 un. |
| Saídas | R$ 2.365,56 / 297 un. | R$ 2.365,56 / 297 un. |
| Contagens sem vínculo | 22 lanç. · 1.298 un. · **R$ 9.718,16** | as mesmas 22, agora incluídas |
| Estoque atual (qtd × preço) | **R$ 22.423,23** · 5.456 un. · 94 materiais | igual |

> O valor das contagens (R$ 9.718,16) segue a regra já existente `valorDoMovimento` = |saldoNovo − saldoAnterior| × valor unitário (ou preço atual do material). O brief citou R$ 6.457,85 / R$ 23.020,67; esses números não fecham com a soma do arquivo. O total ON R$ 26.280,98 e o OFF R$ 16.562,82 batem com o relatório e com o card citado pelo usuário.

### O que mudou na tela

- **Toggle** “Incluir entradas sem vínculo (contagens)”, desligado por padrão; estado em `estado.estoqueFiltrosRelatorio.incluirContagens`, preservado entre re-renderizações e filtros.
- **Card discreto “Contagens sem vínculo”** com nº de lançamentos, quantidade e valor; o link **“Ver quais”** troca o detalhamento para as 22 entradas, marcadas com o chip **“Contagem (sem vínculo)”**, e vira **“Voltar ao relatório”**.
- **Card “Valor total movimentado”** com segunda linha explícita **“Em estoque: R$ 22.423,23 · 5.456 un.”**, calculada por `qtdEstoque × precoUnitario` dos 94 materiais. Fica clara a diferença entre **movimentado** e **em estoque**.
- Cards reorganizados em 4 colunas no desktop e 2 no celular para não espremer valores.
- **CSV** passa a usar o detalhamento filtrado, traz a primeira linha com o estado do toggle e a coluna `Contagem sem vínculo`.
- **Impressão** usa o mesmo critério, imprime o estado das contagens e a linha de estoque atual.
- Nada foi apagado do histórico; a regra é apenas de apresentação/cálculo.

### Validação Playwright (1440×900 e 390×844)

- OFF: 106 lançamentos, R$ 13.207,20 de entradas, R$ 16.562,82 de total; 22/1.298/R$ 9.718,16 na nota de contagens; referência de estoque R$ 22.423,23 · 5.456 un.
- “Ver quais”: 22 linhas e 22 chips “Contagem (sem vínculo)”.
- ON: 128 lançamentos e R$ 26.280,98; entradas R$ 22.925,36.
- CSV com estado e coluna próprios; impressão com “Em estoque” e estado do toggle.
- Sem overflow horizontal; 0 erros de console.
- Capturas: `relatorio-mov-contagens-off.png`, `relatorio-mov-contagens-on.png`, `relatorio-mov-mobile.png`.

---

## 2. Mapa de paridade funcional

> Regra aplicada: nenhum `id`, `onclick` ou handler foi removido. O markup mudou de lugar, mas os contratos com o JS foram preservados.

| Ação / campo antigo | Novo lugar |
|---|---|
| Clique no cartão abre detalhe | Igual (cartão inteiro) |
| Botão Nota (observação por etapa) | Menu “…” do cartão |
| Botão Datas (edição retroativa) | Menu “…” do cartão |
| Botão Estoque | Menu “…” do cartão |
| Botão “+ Tarefa” / “Nova tarefa” | Menu “…” e cabeçalho do grupo |
| Botão Avançar status | Menu “…” |
| Botão Concluir instalação | Menu “…” do cartão de tarefa (quando há divergência) |
| Botão Mover (mobile) | Menu “…” → mesmo modal `abrirModalMoverMobile` |
| Arrastar tarefa entre colunas | Inalterado (`draggable`, `ondragstart`, `ondrop`) |
| Recolher/expandir raias | Inalterado |
| Mostrar/ocultar coluna Concluídas | Inalterado |
| Fila global de prioridades | Inalterada (acima do quadro) |
| Subir/descer prioridade | Menu “…” de itens urgentes |
| Busca do Kanban | Inalterada |
| Filtros do Kanban (tipo, atrasadas, concluídas) | Inalterados |
| Nome, tipo, CPF, telefone, e-mail, endereço, local, CEP, referência | Seção “Resumo” + “Contato e endereço” |
| Urgência global | Checkbox no Resumo + botão no cabeçalho |
| Status operacional (5 botões) | Seção “Resumo” |
| Datas de cadastro/agendado/prazo/início/conclusão | Seção “Resumo” (mesmos IDs) |
| Atividades: texto, nota, tipo, agendamento, hora, fase, datas por etapa, urgência, estoque, histórico, excluir | Seção “Tarefas” (mesmos campos/IDs) |
| Adicionar atividade | Seção “Tarefas” |
| Observações gerais / adicionar | Seção “Observações e histórico” |
| Histórico de auditoria do cadastro | Seção “Observações e histórico” |
| Estoque da instalação/tarefas | Seção “Materiais e estoque” |
| Excluir registro | Seção “Zona de exclusão” |
| Salvar e fechar | Cabeçalho, barra de rodapé e botão original |
| Voltar à lista | Cabeçalho |
| Faturamento privado | Gaveta mobile / cabeçalho desktop |
| Pendências (sino + contador) | Gaveta mobile / cabeçalho desktop (contador preservado) |
| Relatório, Backup, Importar | Gaveta mobile / cabeçalho desktop |
| Sincronização D1 | Cabeçalho (ponto no mobile; selo completo no desktop) |
| Novo Registro | FAB no mobile / botão no cabeçalho desktop |
| Abas Quadro/Lista/Gantt/Agenda/Estoque | Barra inferior no mobile / topo no desktop |
| Movimentações de estoque | Aba Estoque → “Ver relatório de movimentações” no mobile; aba de topo no desktop |
| Impressão (`print-only`, `no-print`) | Inalterada; nova chrome é `no-print` e oculta em `@media print` |
| Iframe do estoque (`#stock-frame`) | Inalterado |

### Verificações automáticas de paridade

- Diff de handlers inline entre `HEAD` e a versão atual: **0 removidos**.
- IDs duplicados no DOM em execução: **0**.
- Handlers novos: `abrirMenuCartao`, `fecharMenuCartao`, `alternarPainelFiltros`, `atualizarContadorFiltros` (aditivos).
- Cada ação antiga continua chamando a mesma função de controlador (`abrirModalNotasFase`, `abrirModalEditarDatas`, `abrirModalMovimentacaoEstoque`, `abrirModalTarefaRapida`, `avancarStatusTarefa`, `moverClienteParaStatus`, `moverPrioridade`, `salvarEFecharTelaGerenciamento`, etc.).

---

## 3. Como testar

### 3.1 Servir estático

```bash
cd public
python3 -m http.server 8123
# abra http://127.0.0.1:8123/index.html
```

Sem Worker/D1, o app usa a cópia local (ou o aviso de D1 offline). Para dados de teste, injete `simple_electric_tasks_v3` no `localStorage` ou use “Importar” com um backup JSON.

### 3.2 Roteiro manual rápido

1. **Quadro (390 px):** cabeçalho mínimo, barra inferior com 5 itens, FAB “Novo”; cartões com código, nome, local, 1 chip, progresso e “…”.
2. Toque em “…” → confira Observação, Datas, Estoque, Nova tarefa, Mover, Avançar e (quando aplicável) Concluir instalação.
3. Abra um cartão → confira cabeçalho fixo, Resumo e Tarefas abertos, demais seções recolhidas; adicione tarefa/observação e salve.
4. **Lista:** abra “Filtros”, aplique status e veja o contador; busque por cliente/local; confirme cartões empilhados no mobile.
5. **Agenda/Gantt/Estoque:** confirme renderização, rolagem horizontal do Gantt e iframe do estoque.
6. **Desktop (1440 px):** navegação no topo, 6 KPIs em linha, tabela respirável, distribuição recolhida.
7. **Impressão:** abra o relatório de faturamento e confirme que a nova chrome não aparece.

### 3.3 Teste headless executado

Com Playwright (instalado fora do workspace, em `/home/user`), viewports 390×844 e 1440×900, D1 simulado por intercepção de `/api/bootstrap`:

- 0 erros de console / página;
- 0 overflow horizontal (`scrollWidth === innerWidth`);
- todas as abas renderizam (Quadro, Lista, Gantt, Agenda, Estoque, Movimentos);
- detalhe abre, adiciona tarefa/observação, salva e persiste o nome;
- menu “…” abre com 7–9 ações conforme o cartão;
- filtros abrem, contador marca 1 e a lista filtra;
- iframe de estoque carrega.

Capturas em `files/`: `quadro-mobile.png`, `quadro-desktop.png`, `lista-mobile.png`, `lista-desktop.png`, `detalhe-mobile.png`, `detalhe-desktop.png`, `agenda-mobile.png`, `agenda-desktop.png`, `filtros-mobile.png`, `filtros-desktop.png`.

---

## 4. Arquivos alterados

| Arquivo | Mudança |
|---|---|
| `public/index.html` | chrome mobile (barra inferior, FAB), KPIs compactos, Distribuição recolhível, botão/contador de filtros, menu “…” global, link do novo CSS |
| `public/css/ui-limpa.css` | **novo** — camada visual de simplificação progressiva |
| `public/js/visao/componentes.js` | face enxuta dos cartões + menu “…” e helpers |
| `public/js/visao/painel.js` | cabeçalho de grupo condensado; filtros do Kanban com seletor de tipo no mobile |
| `public/js/visao/estoque.js` | modal de movimentação redesenhado (combobox, steppers, lista editável, histórico em accordion, atalhos) |
| `public/js/controlador/estoque.js` | validação de saldo, edição de quantidade na lista e novas ações do modal (sem alterar o backend) |
| `public/js/controlador/conferencia-estoque.js` | **novo** — conferência local × D1, CSV e estorno auditável |
| `public/js/modelo/estoque.js` | regra `ehEntradaSemVinculo`, filtro `incluirContagens`/`apenasContagens` e valor do estoque atual |
| `public/js/visao/estoque.js` | toggle, card de contagens, card de valor movimentado × estoque e chip de contagem |
| `public/js/controlador/estoque.js` | CSV e impressão com o critério de contagens e estado do toggle |
| `public/js/visao/sincronizacao.js` | atalho “Conferência de estoque por material” no modal do selo D1 |
| `public/index.html` | aba `conferencia` e script do novo controlador |
| `public/js/visao/telas.js` | sincronização da barra inferior, painel de filtros/contador com estado de sessão, seletor de status mobile, resumo da distribuição |
| `public/js/visao/gerenciamento.js` | template do detalhe em accordion, título/selo no cabeçalho, estado visual dos botões de status |

**Não alterados na v5:** `src/`, `public/js/modelo/`, `migrations/`, `public/estoque/`, `public/js/visao/gantt.js`, `faturamento.js`, `dialogos.js`, `sincronizacao.js`. **A v7 altera esses pontos de propósito — ver a seção “Revisão v7” abaixo.**

---

## 5. Limitações / avisos

- Os testes headless usaram **D1 simulado** (intercepção de `/api/bootstrap`); não houve deploy nem escrita no Worker real.
- As capturas usam dados de exemplo injetados; o app real mantém os dados do usuário.
- A coluna “Concluídas” continua compacta e expansível, como antes.
- O Gantt continua rolando horizontalmente por natureza; apenas a moldura/legenda existente foi preservada.
- Datas de cancelamento não ganharam campo editável porque o fluxo de salvamento original não as lia; o comportamento permanece o mesmo.

---

# Revisão v7 — custo por camadas, reclassificação, modal PDV e relatório unificado

> Esta seção substitui as observações de escopo das versões anteriores. A base v1–v5 foi preservada; a v7 acrescenta as quatro frentes abaixo.

## 1. Custo médio por camadas

**Regra única, implementada em `public/js/modelo/custo-medio.js` e usada pelo módulo de estoque (`public/estoque/js/db.js`), pela visão e pelo controlador.**

1. Cada **ENTRADA por nota fiscal** cria uma **camada** (`estoque_camadas_custo` / `db.camadasCusto`) com:
   `materialId`, `ciclo`, `fornecedorId`, `fornecedorNome`, `quantidade`, `quantidadeRestante`, `precoUnitario`, `data`, `documento` (NF), `descricaoOriginal` e `criadoEm`.
2. **Custo médio** = `Σ(preço × quantidadeRestante) / Σ(quantidadeRestante)` apenas das camadas **válidas do ciclo atual**. Camada consumida tem `quantidadeRestante = 0` e peso zero automaticamente — nunca é média simples de todo o histórico.
3. **Ciclo**: quando o saldo do material chega a zero, todas as camadas do ciclo são zeradas e o ciclo é marcado como fechado (`material.cicloFechadoEm`). A próxima entrada incrementa `material.cicloCusto` e as camadas antigas deixam de pesar.
4. **Validade**: camada com mais de `Constantes.CUSTO_MEDIO_VALIDADE_DIAS` (padrão **180**) dias tem peso zero, mas continua no histórico. Se todas as camadas do ciclo vencerem, o preço exibido é o da mais recente (referência), sem média.
5. **Consumo FIFO**: saídas consomem a camada mais antiga primeiro, reduzindo `quantidadeRestante`. `AJUSTE`/`EXCLUSAO` que zeram o saldo fecham o ciclo. `AJUSTE` que aumenta saldo sem nota cria camada **sem fornecedor** ao preço de referência (custo médio atual).
6. **`precoUnitario` do material = custo médio das camadas.** Após cada entrada/saída o preço é recalculado (`precoAnterior` e `custoMedioEm` guardam a auditoria). **Nenhum `valorUnitario` de movimentação passada é recalculado.**
7. Bases antigas (sem `camadasCusto`) são reconstruídas **uma vez** a partir das movimentações, sem alterar saldos nem valores históricos.
8. **Cadastro do item** (aba Material): painel “Custo médio por camadas” com custo médio, último custo, custo de reposição, ciclo atual, quantidade do ciclo, camadas vencidas e lista expansível por fornecedor (último preço, preço médio do fornecedor, comprado, restante, última data/NF e descrições originais).
9. **Entrada por NF**: cada linha mostra `Custo médio: R$ X → R$ Y` antes de confirmar; a gravação cria a camada por item. O histórico aditivo `precosFornecedor` recebe `quantidade` e passa a usar o preço por unidade de estoque.
10. **Persistência**: tabela D1 `estoque_camadas_custo` + colunas de ciclo no material; espelho em `localStorage` (`camadasCusto`) para operação offline e sincronização pela coleção `camadasCusto` (`/api/importar`).

### Exemplo verificado (Playwright)

Material de teste com camadas:

| Camada | Fornecedor | Qtd | Restante | Preço | Idade |
|---|---|---:|---:|---:|---:|
| A | Alfa | 10 | 10 | 20,00 | 10 d |
| B | Beta | 10 | 0 | 30,00 | 20 d |
| C | Alfa | 12 | 12 | 40,00 | 100 d |
| D | Beta | 5 | 5 | 100,00 | **200 d** |

- Custo médio = `(20×10 + 40×12) / 22 = 30,9091` — a camada de 200 dias tem **peso zero**.
- Saída de 17 un (FIFO: 5 da camada vencida + 12 da camada C) → resta 10 un a 20,00 → **custo 20,00**.
- Saída de 5 → saldo zero, **ciclo fechado**.
- Entrada por NF de 10 un a 60,00 → **ciclo 2**, custo **60,00** e `precoUnitario = 60,00`; camadas antigas não influenciam.

## 2. Reclassificação de contagens (ENTRADA sem vínculo → AJUSTE)

- Colunas de auditoria em `estoque_movimentacoes`: `tipo_original`, `reclassificado_em`, `reclassificado_motivo`. `tipo` é o tipo efetivo.
- Rotas:
  - `GET /api/estoque/movimentacoes?reclassificar=contagens` (prévia, somente leitura)
  - `POST /api/estoque/movimentacoes/:id/reclassificar` `{ "motivo": "..." }`
  - `POST /api/estoque/movimentacoes/:id/reclassificar/desfazer` `{ "motivo": "..." }`
  - `PUT`/`DELETE` em movimentação continuam **405** (histórico imutável).
- A conversão **preserva `qtd`, `saldoAnterior` e `saldoNovo`**. Nunca aplica em silêncio: a UI mostra a lista de candidatas, o motivo e a prévia dos cards; exige confirmação; oferece **Desfazer**.
- Funciona **offline** no `localStorage` (métodos `contagensReclassificaveis`, `reclassificarContagem`, `desfazerReclassificacao`).
- **Regra de valor**: a contagem convertida em AJUSTE contribui **R$ 0,00** em Entradas e no valor total movimentado, mas conta em lançamentos, itens e quantidade. Ajustes manuais de referência (0 → N) mantêm o valor histórico para não perder a base de comparação; o card “Ajustes” mostra essa distinção.

### Números verificados (backup 2026-12-08, 94 materiais / 128 movimentos)

| Indicador | Antes (contagens incluídas) | Depois da conversão (22) |
|---|---:|---:|
| Entradas | R$ 22.925,36 | **R$ 13.207,20** |
| Valor total movimentado | R$ 26.280,98 | **R$ 16.562,82** |
| Lançamentos | 128 | 128 |
| Itens | 94 | 94 |
| Quantidade | 5.637 | **5.637 (idêntica)** |
| Saldos por material | — | **idênticos, um a um** |

Desfazer volta a 22 candidatas e restaura exatamente 13.207,20 / 16.562,82.

## 3. Modal de movimentar estoque (padrão PDV/ERP)

- **Desktop**: uma única linha `material (combobox com busca) | quantidade com steppers | custo unitário (somente leitura) | Adicionar`.
- **Celular**: a mesma linha empilhada em 3 toques, campos com `inputmode="decimal"` e alvos ≥ 44 px.
- Adicionar o mesmo material duas vezes **soma na linha existente** (3 + 2 = 5), sem duplicar.
- Lista de itens com edição inline, remoção em 1 toque e navegação por `Tab` / `Enter` / `↑` / `↓`.
- Rodapé fixo com subtotal, número de itens e Confirmar; cabeçalho fixo; uma área rolável; sem card dentro de card.
- Segmented control compacto de Saída/Entrada/Ajuste. Trocar de operação **não perde itens**: avisa e pede confirmação quando a semântica da quantidade muda (AJUSTE = saldo final).
- Atalhos: `/` busca, `Enter` adiciona, `Ctrl+Enter` confirma, `Esc` fecha com confirmação, `Backspace` com lista vazia fecha.
- Chips de observação só aparecem ao abrir “Observação”.
- Todos os ids/handlers usados pelo controlador foram preservados.

## 4. Relatório interno × externo + filtros

- **Quatro níveis de total**, cada um com lançamentos, itens, quantidade e valor:
  - **TOTAL UNIFICADO**
  - **SERVIÇOS INTERNOS** (`origem.registroTipo === 'interno'`)
  - **OBRAS / SERVIÇOS EXTERNOS** (`origem.registroTipo === 'obra'`)
  - **SEM VÍNCULO / AVULSO** (compras por nota, sem obra/atividade)
- KPIs de Entradas, Saídas, Ajustes e valor em estoque.
- **Filtros combináveis** com contador de ativos e “Limpar”: período (de/até + 7/30/90 dias + mês atual), tipo, destino, cliente/instalação, atividade, fornecedor, material, categoria e busca livre.
- **Agrupamento alternável** por cliente, atividade, fornecedor, material e categoria, com subtotal e % do total.
- Tabela detalhada com origem/destino legíveis (cliente + atividade + tipo de registro) e auditoria da reclassificação.
- CSV e impressão refletem filtros, totais de quatro níveis e a distinção de AJUSTE.
- **Mobile**: filtros dentro do botão “Filtros” com contador; totais em 2 colunas; tabela vira lista de cartões, sem rolagem horizontal.

## 5. Migration pendente (D1) e aprovação

A migration **não foi aplicada no D1 remoto** (sem credencial nesta execução). Ela é aditiva e não altera quantidades, saldos ou valores:

```bash
# 1) Revisar o SQL
cat migrations/0003_camadas_custo_reclassificacao.sql

# 2) Conferir o ambiente e o banco vinculado
npx wrangler d1 list
npx wrangler d1 info gerenciamento-servicos

# 3) Dry-run / plano (sem escrever): listar as migrations e o que será aplicado
npx wrangler d1 migrations list gerenciamento-servicos --remote

# 4) Aplicar (idempotente pelo ledger do Wrangler; os ALTER TABLE rodam uma vez)
npx wrangler d1 migrations apply gerenciamento-servicos --remote
```

- O `wrangler.jsonc` deve manter o binding `DB` (ou `gerenciamento_servicos`) e o `database_name` usados hoje.
- Para reaplicar manualmente em um banco que já tem parte das colunas, use `scripts/migrar-v7.mjs` (verifica `PRAGMA table_info` antes de cada `ALTER`).
- **Aprovação necessária**: aplicar a migration em produção e então ligar o espelho D1 da reclassificação (`window.V7_APLICAR_D1 = true`) se quiser que a conversão também seja gravada no servidor. Sem isso, a conversão é local e reversível.

## 6. Validação executada

- Playwright (Chromium headless) em **1440×900** e **390×844**, `/api/bootstrap` interceptado com o backup real.
- **46 verificações**, 0 falhas: custo médio (2 fornecedores, FIFO, validade 180 d, reset), conversão dry-run + aplicação + desfazer, saldos/quantidades idênticos, modal nas duas larguras, alvos ≥ 44 px, relatório interno/externo, filtros combinados, agrupamento com % e ausência de overflow.
- **0 erros de console** em todas as execuções.
- Capturas: `files/v7-modal-desktop.png`, `v7-modal-mobile.png`, `v7-relatorio-interno-externo.png`, `v7-custo-medio-item.png`, `v7-reclassificar.png`.

---

# Revisão v7.1 — níveis separados, painel recolhido e guia de aplicação

## 1. "Sem destino" separado por natureza

O relatório passou a tratar o antigo “Sem vínculo/avulso” como um nível **Sem destino**, aberto em sub-blocos independentes:

| Bloco | O que é | Backup 2026-12-08 |
|---|---|---:|
| **Entradas por nota (compras)** | Compra com nota/fornecedor, ainda sem obra/atividade | 56 lanç. · R$ 13.207,20 |
| **Ajustes** | Correções de saldo; contagens convertidas entram aqui valendo R$ 0,00 | 13 lanç. · R$ 990,06 |
| **Exclusões** | Material excluído do cadastro; ciclo de custo fechado | 10 lanç. · R$ 0,00 |
| **Entradas sem vínculo / contagens** | ENTRADA antiga ainda **não convertida** | 22 lanç. · R$ 9.718,16 |
| **Saídas avulsas** | Consumo sem cliente/atividade (só aparece se existir) | 0 lanç. · R$ 0,00 |

### Prova de soma (tolerância R$ 0,01)

```
Total unificado  R$ 26.280,98
  = Internos          R$      0,00
  + Externos          R$  2.365,56
  + Sem destino       R$ 23.915,42
                      --------------
                      R$ 26.280,98  ✓

Sem destino      R$ 23.915,42
  = Compras          R$ 13.207,20
  + Ajustes          R$    990,06
  + Exclusões        R$      0,00
  + Contagens        R$  9.718,16
  + Saídas avulsas   R$      0,00
                      --------------
                      R$ 23.915,42  ✓
```

Depois de converter as 22: contagens = R$ 0,00, ajustes = R$ 990,06 (35 lançamentos), sem destino = R$ 14.197,26, total = **R$ 16.562,82** e entradas = **R$ 13.207,20**.

### Agrupamentos

Por **cliente** e por **atividade**, os lançamentos sem vínculo deixaram de cair em um único “Sem cliente / avulso” e passaram a ter rótulos próprios: `Compras por nota`, `Ajustes de saldo`, `Exclusões`, `Contagens sem vínculo`, `Saídas avulsas`. Por **fornecedor**, ajustes/exclusões/contagens também não se misturam com o consumo. Material e categoria continuam agrupando pelo item, como antes.

### Rótulos hoje × após conversão

Enquanto houver candidatas, os cards mostram:

- Total Unificado: **R$ 26.280,98 HOJE** → **R$ 16.562,82 após converter 22**
- Entradas: **R$ 22.925,36 HOJE** → **R$ 13.207,20 após converter 22**

Com filtros ativos, os rótulos comparativos são omitidos para não comparar universos diferentes. Depois da conversão, o “HOJE” desaparece e o card mostra apenas o valor efetivo.

## 2. Painel de reclassificação recolhido

- Fica no **topo da aba Movimentos**, recolhido por padrão, com o selo **“22 candidatas · R$ 9.718,16”** e seta.
- O estado (aberto/recolhido) é preservado **na sessão** (`sessionStorage`), inclusive após filtros/re-render.
- Expandido no desktop: lista com **altura máxima de 210 px e scroll interno**; o botão “Converter 22 em AJUSTE” fica no rodapé do painel.
- Depois de converter: o bloco encolhe para **“Nenhuma pendente”** com botão **Desfazer**, sem quebrar o layout.
- No celular, a expansão abre como **bottom sheet** fixo (84 dvh), com fundo escurecido, botão X e sem empurrar o relatório.
- A conversão continua local por padrão. Para espelhar no D1 depois da migration, use `window.V7_APLICAR_D1 = true`; falhas no servidor são avisadas e não desfazem a conversão local.

## 3. Guia de aplicação

O passo a passo completo, em linguagem de usuário, está em **`docs/APLICAR-V7.md`**: backup, migrations, dry-run, deploy, conversão pela tela, validação e rollback, com tabela de erros prováveis e o que é seguro repetir.

## 4. Validação v7.1

Playwright em 1440×900 e 390×844 com o backup real: **33 verificações, 0 falhas, 0 erros de console**. Inclui soma dos níveis, soma dos sub-blocos, selo exato, expandir/recolher preservando estado, conversão atualizando rótulos/blocos, saldos e quantidade idênticos, desfazer e bottom sheet no celular. Capturas: `v71-relatorio-niveis.png`, `v71-reclassificar-recolhido.png`, `v71-reclassificar-aberto.png`.
