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
| `public/js/visao/telas.js` | sincronização da barra inferior, painel de filtros/contador com estado de sessão, seletor de status mobile, resumo da distribuição |
| `public/js/visao/gerenciamento.js` | template do detalhe em accordion, título/selo no cabeçalho, estado visual dos botões de status |

**Não alterados:** `src/`, `public/js/modelo/`, `migrations/`, `public/estoque/`, `public/js/visao/gantt.js`, `faturamento.js`, `dialogos.js`, `sincronizacao.js`.

---

## 5. Limitações / avisos

- Os testes headless usaram **D1 simulado** (intercepção de `/api/bootstrap`); não houve deploy nem escrita no Worker real.
- As capturas usam dados de exemplo injetados; o app real mantém os dados do usuário.
- A coluna “Concluídas” continua compacta e expansível, como antes.
- O Gantt continua rolando horizontalmente por natureza; apenas a moldura/legenda existente foi preservada.
- Datas de cancelamento não ganharam campo editável porque o fluxo de salvamento original não as lia; o comportamento permanece o mesmo.
