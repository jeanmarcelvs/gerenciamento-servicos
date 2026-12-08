/* =====================================================================
 * js/visao/painel.js
 * Visão — painel Kanban
 * ---------------------------------------------------------------------
 * Quadro ÚNICO orientado a TAREFAS: o cadastro é apenas o agrupador, as
 * colunas são o kanbanStatus da tarefa e somente tarefas são arrastadas.
 * O status da instalação aparece como selo derivado no cabeçalho do grupo.
 * ===================================================================== */
Object.assign(Visao, (() => {
  'use strict';
  const {
    COLUNAS_DE_REGISTROS, COLUNAS_DE_TAREFAS, LIMITE_CONCLUIDAS_TAREFAS,
    RAIAS_DE_TAREFAS, TIPOS_DE_TAREFA
  } = Constantes;
  const { escaparAtributo } = Util;
  const {
    compararCartoesKanban, normalizarTipoTarefa, obterListaPrioridade,
    tarefaEstaAtrasada
  } = Modelo;
  const { construirCartaoTarefa, exibirAviso } = Visao;
  const estado = Estado;

function definirTipoKanban(tipo) {
  estado.filtroTipoKanban = tipo;
  renderizarQuadroKanban();
}

function definirTipoTarefaKanban(tipo) {
  estado.filtroTipoTarefaKanban = tipo || 'all';
  renderizarQuadroKanban();
}

function definirBuscaKanban(valor) {
  estado.buscaKanban = (valor || '').toLowerCase().trim();
  renderizarQuadroKanban();
}

/* Busca do Kanban em div editável: evita o histórico/autofill de e-mails que
   o navegador injetava no <input> anterior. */
function lidarBuscaKanbanEditavel(elemento) {
  let texto = (elemento.textContent || '').replace(/\s+/g, ' ');
  if (!texto.trim()) {
    elemento.innerHTML = '';
    texto = '';
  } else if (texto.length > 80) {
    texto = texto.slice(0, 80);
    elemento.textContent = texto;
  }
  estado.buscaKanban = texto.toLowerCase().trim();
  renderizarQuadroKanban();
}

function colarBuscaKanban(evento) {
  evento.preventDefault();
  const texto = ((evento.clipboardData || window.clipboardData).getData('text') || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const campo = evento.currentTarget;
  campo.textContent = texto;
  const range = document.createRange();
  range.selectNodeContents(campo);
  range.collapse(false);
  const selecao = window.getSelection();
  if (selecao) {
    selecao.removeAllRanges();
    selecao.addRange(range);
  }
  lidarBuscaKanbanEditavel(campo);
}

function limparBuscaKanban() {
  const campo = document.getElementById('kanban-search-input');
  if (campo) campo.innerHTML = '';
  estado.buscaKanban = '';
  renderizarQuadroKanban();
}

function alternarAtrasadasKanban() {
  estado.apenasAtrasadasKanban = !estado.apenasAtrasadasKanban;
  renderizarQuadroKanban();
}

function alternarRaiaKanban(tipo) {
  estado.raiasRecolhidasKanban[tipo] = !estado.raiasRecolhidasKanban[tipo];
  renderizarQuadroKanban();
}

/* Compatibilidade de API: o modo "Por Instalação" foi removido; o quadro é
   sempre orientado a tarefas. */
function definirVisualizacaoKanban() {
  estado.visualizacaoKanban = 'tarefas';
  renderizarQuadroKanban();
}

function chaveOrdenacaoKanban(cliente) {
  return cliente.scheduledDate ? cliente.scheduledDate + 'T' + (cliente.scheduledTime || '00:00') : '9999-12-31';
}

function rotuloStatusInstalacao(cliente) {
  const tipo = cliente.recordType === 'interno' ? 'interno' : 'obra';
  const coluna = COLUNAS_DE_REGISTROS.find(item => item.key === (cliente.installationStatus || 'ociosa'));
  return coluna ? coluna.label[tipo] : cliente.installationStatus || 'ociosa';
}

function resumoDeTarefasDoRegistro(cliente) {
  const tarefas = (cliente.tasks || []).filter(tarefa => tarefa && String(tarefa.text || '').trim());
  const abertas = tarefas.filter(tarefa => tarefa.kanbanStatus !== 'concluida' && tarefa.kanbanStatus !== 'cancelada');
  const statusInstalacao = cliente.installationStatus || 'ociosa';
  return {
    total: tarefas.length,
    abertas: abertas.length,
    concluidas: tarefas.length - abertas.length,
    atrasadas: abertas.filter(tarefaEstaAtrasada).length,
    urgentes: abertas.filter(tarefa => tarefa.isUrgent || cliente.isUrgent).length,
    /* Divergência tarefa × instalação (ver cartão de tarefa em componentes.js). */
    concluidasSemInstalacao:
      statusInstalacao === 'concluida' || statusInstalacao === 'cancelada'
        ? 0
        : tarefas.filter(tarefa => tarefa.kanbanStatus === 'concluida').length,
    instalacaoConcluidaComTarefaAberta:
      statusInstalacao === 'concluida'
        ? tarefas.filter(tarefa => tarefa.kanbanStatus !== 'concluida' && tarefa.kanbanStatus !== 'cancelada').length
        : 0
  };
}

function htmlSeloContagem(texto, classe, icone = '') {
  return `<span class="kb-chip ${classe}">${icone ? `<i class="fa-solid ${icone}"></i> ` : ''}${texto}</span>`;
}

/* Cabeçalho do grupo: o cadastro é apenas o agrupador. Mostra código/nome,
   o status da instalação DERIVADO das tarefas e os contadores do grupo. */
function htmlCabecalhoGrupoInstalacao(cliente, colunaKey, resumo) {
  const tipo = cliente.recordType === 'interno' ? 'interno' : 'obra';
  const status = cliente.installationStatus || 'ociosa';
  const classeStatus = status === 'concluida'
    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
    : status === 'andamento'
      ? 'bg-blue-50 text-blue-800 border-blue-200'
      : status === 'agendada'
        ? 'bg-slate-50 text-slate-800 border-slate-300'
        : 'bg-white text-zinc-700 border-zinc-300';
  return `
    <div class="kb-inst-group" data-instalacao="${cliente.id}">
      <div class="kb-group-head">
        <div class="kb-group-id" role="button" tabindex="0" onclick="abrirTelaGerenciamento('${cliente.id}')"
             onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();abrirTelaGerenciamento('${cliente.id}');}"
             title="Abrir cadastro ${escaparAtributo(cliente.code || '')}">
          <i class="fa-solid ${tipo === 'interno' ? 'fa-screwdriver-wrench' : 'fa-building'} text-zinc-400"></i>
          <span class="kb-code">${escaparAtributo(cliente.code || '')}</span>
          <strong class="kb-group-name">${escaparAtributo(cliente.name || 'Cadastro')}</strong>
          <span class="kb-chip ${classeStatus}" title="Status da instalação derivado das tarefas"><i class="fa-solid fa-house-chimney"></i> ${rotuloStatusInstalacao(cliente)}</span>
        </div>
        <div class="kb-group-meta">
          ${
            resumo.concluidasSemInstalacao
              ? `<span class="kb-alert-icon" title="${resumo.concluidasSemInstalacao} tarefa(s) concluída(s) sem instalação concluída — não entram no faturamento"><i class="fa-solid fa-triangle-exclamation"></i></span>`
              : ''
          }
          ${
            resumo.instalacaoConcluidaComTarefaAberta
              ? `<span class="kb-alert-icon kb-alert-info" title="Instalação concluída com ${resumo.instalacaoConcluidaComTarefaAberta} tarefa(s) em aberto"><i class="fa-solid fa-circle-info"></i></span>`
              : ''
          }
          <span class="kb-group-count">${resumo.abertas} aberta(s)${
            resumo.atrasadas ? ` · <b class="kb-count-late">${resumo.atrasadas} atrasada(s)</b>` : ''
          }${resumo.urgentes ? ` · <b class="kb-count-late">${resumo.urgentes} urgente(s)</b>` : ''}</span>
          <button type="button" class="kb-col-add" title="Criar tarefa vinculada a este cadastro"
                  onclick="event.stopPropagation();abrirModalTarefaRapida('${tipo}','${cliente.id}','${colunaKey}')">
            <i class="fa-solid fa-plus"></i> Tarefa
          </button>
        </div>
      </div>
      <div class="kb-group-cards">
`;
}

function renderizarFiltrosKanban() {
  const barra = document.getElementById('kanban-filters');
  if (!barra) return;
  const chip = (valor, rotulo, icone) =>
    `<button onclick="definirTipoKanban('${valor}')" class="kb-filter ${
      estado.filtroTipoKanban === valor ? 'kb-filter-on' : ''
    }"><i class="fa-solid ${icone} mr-1.5"></i>${rotulo}</button>`;
  const filtroTipoAtual = estado.filtroTipoTarefaKanban || 'all';
  const opcoesTipo = [
    '<option value="all">Todos os tipos</option>',
    ...TIPOS_DE_TAREFA.map(
      item =>
        `<option value="${item.key}" ${filtroTipoAtual === item.key ? 'selected' : ''}>${escaparAtributo(
          item.label
        )}</option>`
    )
  ].join('');
  const opcoesRegistro = [
    ['all', 'Tudo'],
    ['obra', 'Instalações externas'],
    ['interno', 'Cycosa Motors (interno)']
  ]
    .map(
      ([valor, rotulo]) =>
        `<option value="${valor}" ${estado.filtroTipoKanban === valor ? 'selected' : ''}>${rotulo}</option>`
    )
    .join('');
  barra.innerHTML = `
    <label class="kb-filter kb-filter-select kb-filter-registro-mobile" title="Filtrar pelo tipo de registro">
      <i class="fa-solid fa-layer-group mr-1.5"></i>
      <select id="kanban-registro-mobile" onchange="definirTipoKanban(this.value)" aria-label="Tipo de registro">${opcoesRegistro}</select>
    </label>
    <span class="kb-filter-chip-desktop">${chip('all', 'Tudo', 'fa-layer-group')}</span>
    <span class="kb-filter-chip-desktop">${chip('obra', 'Instalações Externas', 'fa-building')}</span>
    <span class="kb-filter-chip-desktop">${chip('interno', 'Cycosa Motors (Interno)', 'fa-screwdriver-wrench')}</span>
    <label class="kb-filter kb-type-filter" title="Filtrar as tarefas pelo tipo">
      <i class="fa-solid fa-tags mr-1.5"></i>
      <select id="kanban-type-filter" onchange="definirTipoTarefaKanban(this.value)">${opcoesTipo}</select>
    </label>
    <button onclick="alternarAtrasadasKanban()" class="kb-filter ${
      estado.apenasAtrasadasKanban ? 'kb-filter-danger' : ''
    }"><i class="fa-solid fa-triangle-exclamation mr-1.5"></i>Só atrasadas</button>
    <button onclick="alternarConcluidasKanban()" class="kb-filter ${
      estado.mostrarConcluidasKanban ? 'kb-filter-on' : ''
    }" title="Mostra/oculta a coluna Concluídas (por padrão ela aparece compacta)"><i class="fa-solid ${
      estado.mostrarConcluidasKanban ? 'fa-eye' : 'fa-eye-slash'
    } mr-1.5"></i>Mostrar concluídas (${contarConcluidasGlobais()})</button>
    <span class="kb-mode-hint">Quadro único orientado a TAREFAS: arraste a tarefa entre colunas (inclusive entre grupos). O status da instalação é derivado das tarefas.</span>`;
}

function renderizarQuadroKanban() {
  renderizarFiltrosKanban();
  renderizarFaixaPrioridades();
  renderizarKanbanTarefas();
}

/* Coluna do Kanban correspondente ao status da instalação. As chaves são as
   mesmas de COLUNAS_DE_TAREFAS (ociosa/agendada/andamento/concluida). */
function chaveColunaDoRegistro(cliente) {
  const status = (cliente && cliente.installationStatus) || 'ociosa';
  return COLUNAS_DE_TAREFAS.some(coluna => coluna.key === status) ? status : 'ociosa';
}

function temTarefasComTexto(cliente) {
  return (cliente.tasks || []).some(tarefa => tarefa && String(tarefa.text || '').trim());
}

/* Data usada para ordenar/datar um item da coluna (tarefa ou resumo). */
function dataDaEntradaKanban(entrada) {
  if (!entrada) return '';
  if (entrada.tipo === 'tarefa') {
    return entrada.tarefa.completionDate || entrada.cliente.completionDate || entrada.cliente.scheduledDate || '';
  }
  return entrada.cliente.completionDate || entrada.cliente.scheduledDate || '';
}

/* Total global de concluídas (tarefas + cadastros sem tarefas já concluídos):
   alimenta o contador do controle "Mostrar concluídas". */
function contarConcluidasGlobais() {
  let total = 0;
  (estado.dadosClientes || []).forEach(cliente => {
    if (cliente.installationStatus === 'cancelada') return;
    (cliente.tasks || []).forEach(tarefa => {
      if (tarefa && String(tarefa.text || '').trim() && tarefa.kanbanStatus === 'concluida') total += 1;
    });
    if (!temTarefasComTexto(cliente) && cliente.installationStatus === 'concluida') total += 1;
  });
  return total;
}

function alternarConcluidasKanban() {
  estado.mostrarConcluidasKanban = !estado.mostrarConcluidasKanban;
  renderizarQuadroKanban();
}

/* Expande/recolhe as concluídas de UMA raia. O recolhimento é sempre explícito
   e o botão informa o total — nenhum item é descartado em silêncio. */
function alternarConcluidasColunaKanban(raiaTipo) {
  estado.concluidasKanbanExpandidas[raiaTipo] = !estado.concluidasKanbanExpandidas[raiaTipo];
  renderizarQuadroKanban();
}

/* Uma coluna por vez no celular (preferencial ao scroll horizontal):
   seletor de etapa com contador por raia. Desktop continua com as 4 colunas. */
function colunaKanbanMobileAtual(raiaTipo) {
  const mapa = estado.colunaKanbanMobile || {};
  return mapa[raiaTipo] || 'ociosa';
}

function definirColunaKanbanMobile(raiaTipo, coluna) {
  estado.colunaKanbanMobile = Object.assign({}, estado.colunaKanbanMobile || {});
  estado.colunaKanbanMobile[raiaTipo] = coluna;
  renderizarQuadroKanban();
  const secao = document.querySelector(`.kb-lane[data-raia="${raiaTipo}"]`);
  if (secao) {
    const alvo = secao.querySelector('.kb-mobile-tabs');
    if (alvo) alvo.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function renderizarKanbanTarefas() {
  const quadro = document.getElementById('kanban-board');
  if (!quadro) return;

  const correspondeTipo = tarefa => {
    const filtro = estado.filtroTipoTarefaKanban || 'all';
    return filtro === 'all' || normalizarTipoTarefa(tarefa.type) === filtro;
  };

  const correspondeTarefa = (cliente, tarefa) => {
    if (cliente.installationStatus === 'cancelada') return false;
    if (!tarefa.text || !tarefa.text.trim()) return false;
    if (!correspondeTipo(tarefa)) return false;
    if (estado.apenasAtrasadasKanban && !tarefaEstaAtrasada(tarefa)) return false;
    if (!estado.buscaKanban) return true;
    return (
      tarefa.text.toLowerCase().includes(estado.buscaKanban) ||
      (tarefa.note || '').toLowerCase().includes(estado.buscaKanban) ||
      (cliente.name || '').toLowerCase().includes(estado.buscaKanban) ||
      (cliente.building || '').toLowerCase().includes(estado.buscaKanban) ||
      (cliente.address || '').toLowerCase().includes(estado.buscaKanban) ||
      (cliente.cpf || '').toLowerCase().includes(estado.buscaKanban) ||
      (cliente.phone || '').toLowerCase().includes(estado.buscaKanban) ||
      (cliente.email || '').toLowerCase().includes(estado.buscaKanban) ||
      (tarefa.code || '').toLowerCase().includes(estado.buscaKanban) ||
      (cliente.code || '').toLowerCase().includes(estado.buscaKanban)
    );
  };

  let html = '';
  RAIAS_DE_TAREFAS.forEach(raia => {
    if (estado.filtroTipoKanban !== 'all' && estado.filtroTipoKanban !== raia.type) return;
    const registros = estado.dadosClientes.filter(
      c => (c.recordType === 'interno' ? 'interno' : 'obra') === raia.type && c.installationStatus !== 'cancelada'
    );
    const itens = [];
    registros.forEach(cliente =>
      (cliente.tasks || []).forEach(tarefa => {
        if (correspondeTarefa(cliente, tarefa)) itens.push({ cliente, tarefa });
      })
    );
    const clientesComItens = new Set(itens.map(item => item.cliente.id));
    const tarefasAbertas = itens.filter(item => item.tarefa.kanbanStatus !== 'concluida').length;
    const atrasadas = itens.filter(item => tarefaEstaAtrasada(item.tarefa)).length;
    const urgentesRaia = itens.filter(
      item => (item.tarefa.isUrgent || item.cliente.isUrgent) && item.tarefa.kanbanStatus !== 'concluida'
    ).length;
    const recolhida = !!estado.raiasRecolhidasKanban[raia.type];

    /* Uma estrutura por coluna. `totalReal` conta TUDO que existe na coluna
       (sem filtros), `entradas` é o que será renderizado e `ocultas` mede
       somente tarefas escondidas pelos filtros ativos. */
    const porColuna = new Map();
    COLUNAS_DE_TAREFAS.forEach(coluna => {
      porColuna.set(coluna.key, {
        entradas: [],
        totalReal: 0,
        tarefasFiltradas: 0,
        resumosSemTarefas: 0,
        ocultas: 0
      });
    });

    registros.forEach(cliente => {
      (cliente.tasks || []).forEach(tarefa => {
        if (!tarefa || !String(tarefa.text || '').trim()) return;
        const dados = porColuna.get(tarefa.kanbanStatus);
        if (dados) dados.totalReal += 1;
      });
      if (!temTarefasComTexto(cliente)) {
        const dados = porColuna.get(chaveColunaDoRegistro(cliente));
        if (dados) dados.totalReal += 1;
      }
    });

    itens.forEach(item => {
      const dados = porColuna.get(item.tarefa.kanbanStatus);
      if (!dados) return;
      dados.entradas.push({ tipo: 'tarefa', cliente: item.cliente, tarefa: item.tarefa });
    });

    /* Cadastros que não têm NENHUMA tarefa visível (sem tarefas ou com todas
       as tarefas escondidas pelo filtro) ganham um cartão-resumo na coluna do
       status da instalação. Cadastros que já aparecem por tarefa não duplicam. */
    registros.forEach(cliente => {
      if (clientesComItens.has(cliente.id)) return;
      const dados = porColuna.get(chaveColunaDoRegistro(cliente));
      if (!dados) return;
      dados.entradas.push({ tipo: 'registro', cliente });
      if (!temTarefasComTexto(cliente)) dados.resumosSemTarefas += 1;
    });

    porColuna.forEach(dados => {
      dados.tarefasFiltradas = dados.entradas.filter(entrada => entrada.tipo === 'tarefa').length;
      dados.ocultas = Math.max(0, dados.totalReal - dados.tarefasFiltradas - dados.resumosSemTarefas);
    });

    html += `
    <section class="kb-lane" data-raia="${raia.type}">
      <div class="kb-lane-head" role="button" tabindex="0" onclick="alternarRaiaKanban('${raia.type}')">
        <span class="flex items-center gap-2 font-bold text-sm uppercase tracking-wide ${raia.accent}">
          <i class="fa-solid ${recolhida ? 'fa-chevron-right' : 'fa-chevron-down'} text-xs text-zinc-400 w-3"></i>
          <i class="fa-solid ${raia.icon}"></i>
          <span class="kb-lane-title-full">${raia.title}</span>
          <span class="kb-lane-title-short">${raia.title.split(' — ')[0]}</span>
        </span>
        <span class="flex items-center gap-2 text-xs flex-wrap">
          <span class="kb-chip bg-white text-zinc-700 border-zinc-300">${tarefasAbertas} abertas</span>
          <span class="kb-chip bg-white text-zinc-700 border-zinc-300 kb-hide-mobile">${clientesComItens.size} cadastros</span>
          ${urgentesRaia ? `<span class="kb-chip bg-rose-600 text-white border-rose-700 font-extrabold"><i class="fa-solid fa-triangle-exclamation"></i> ${urgentesRaia} urgentes</span>` : ''}
          ${
            atrasadas
              ? `<span class="kb-chip bg-rose-100 text-rose-800 border-rose-300">${atrasadas} atrasadas</span>`
              : ''
          }
          <button onclick="event.stopPropagation();abrirModalTarefaRapida('${
            raia.type
          }')" class="kb-btn-adv"><i class="fa-solid fa-plus mr-1"></i> Nova tarefa</button>
        </span>
      </div>`;

    if (!recolhida) {
      const colunaMovel = colunaKanbanMobileAtual(raia.type);
      html += `<div class="kb-mobile-tabs" role="tablist" aria-label="Etapas de ${raia.title}">`;
      COLUNAS_DE_TAREFAS.forEach(coluna => {
        const dados = porColuna.get(coluna.key);
        const ativa = coluna.key === colunaMovel;
        html += `<button type="button" role="tab" aria-selected="${ativa}" class="kb-mobile-tab ${ativa ? 'kb-mobile-tab-ativa' : ''}"
          onclick="definirColunaKanbanMobile('${raia.type}','${coluna.key}')">
          <i class="fa-solid ${coluna.icon}"></i><span>${coluna.label}</span><b>${dados.totalReal}</b>
        </button>`;
      });
      html += '</div>';
      html += '<div class="kb-cols">';
      COLUNAS_DE_TAREFAS.forEach(coluna => {
        const dados = porColuna.get(coluna.key);
        const ehConcluida = coluna.key === 'concluida';
        const expandida = !!estado.concluidasKanbanExpandidas[raia.type];
        const colunaVisivel = !ehConcluida || estado.mostrarConcluidasKanban !== false;
        let lista = dados.entradas.slice();

        if (ehConcluida) {
          lista.sort((a, b) => {
            const dataA = dataDaEntradaKanban(a);
            const dataB = dataDaEntradaKanban(b);
            if (dataA !== dataB) return dataB.localeCompare(dataA);
            return (b.cliente.code || '').localeCompare(a.cliente.code || '');
          });
        } else {
          lista.sort((a, b) => {
            if (a.tipo === 'tarefa' && b.tipo === 'tarefa') return compararCartoesKanban(a, b);
            if (a.tipo === 'registro' && b.tipo === 'registro') {
              return chaveOrdenacaoKanban(a.cliente).localeCompare(chaveOrdenacaoKanban(b.cliente));
            }
            return a.tipo === 'tarefa' ? -1 : 1;
          });
        }

        /* Recolhimento explícito: só corta a coluna Concluídas quando ela está
           visível e o usuário ainda não pediu "Ver todas". */
        const totalLista = lista.length;
        if (ehConcluida && !expandida) lista = lista.slice(0, LIMITE_CONCLUIDAS_TAREFAS);
        if (!colunaVisivel) lista = [];

        /* Agrupa os cartões de tarefa pelo cadastro de origem, preservando a
           ordem global; resumos de instalação entram como cartão próprio. */
        let cartoes = '';
        const gruposFeitos = new Set();
        lista.forEach(entrada => {
          if (entrada.tipo === 'registro') {
            cartoes += Visao.construirCartaoResumoInstalacao(entrada.cliente, coluna.key);
            return;
          }
          const idCliente = entrada.cliente.id;
          if (gruposFeitos.has(idCliente)) return;
          const itensDoGrupo = lista.filter(
            item => item.tipo === 'tarefa' && item.cliente.id === idCliente
          );
          if (!itensDoGrupo.length) return;
          gruposFeitos.add(idCliente);
          const resumo = resumoDeTarefasDoRegistro(entrada.cliente);
          cartoes += htmlCabecalhoGrupoInstalacao(entrada.cliente, coluna.key, resumo);
          cartoes += itensDoGrupo
            .map(item => construirCartaoTarefa(item.cliente, item.tarefa, coluna.key))
            .join('');
          cartoes += '</div></div>';
        });

        if (!cartoes && colunaVisivel) cartoes = '<div class="kb-empty">Arraste uma tarefa para cá</div>';

        let rodape = '';
        if (ehConcluida) {
          if (!colunaVisivel) {
            rodape = `<div class="kb-concluidas-ocultas">
              <i class="fa-solid fa-circle-check mr-1"></i>${dados.totalReal} concluída(s) oculta(s)
              <div class="pt-2"><button type="button" class="kb-concluidas-toggle" onclick="alternarConcluidasKanban()">Mostrar concluídas</button></div>
            </div>`;
          } else if (totalLista > LIMITE_CONCLUIDAS_TAREFAS && expandida) {
            rodape = `<button type="button" class="kb-concluidas-toggle" onclick="alternarConcluidasColunaKanban('${raia.type}')">
              <i class="fa-solid fa-chevron-up"></i> Recolher (mostrar ${LIMITE_CONCLUIDAS_TAREFAS})
            </button>`;
          } else if (totalLista > lista.length) {
            rodape = `<button type="button" class="kb-concluidas-toggle" onclick="alternarConcluidasColunaKanban('${raia.type}')">
              <i class="fa-solid fa-chevron-down"></i> Ver todas as ${totalLista} concluídas
            </button>`;
          }
        }
        if (dados.ocultas > 0) {
          rodape += `<div class="kb-hidden-note" title="Tarefas escondidas apenas pelo filtro ativo"><i class="fa-solid fa-filter"></i> ${dados.ocultas} tarefa(s) oculta(s) pelo filtro</div>`;
        }

        const rotuloColuna = coluna.label;
        const ativaMovel = coluna.key === colunaKanbanMobileAtual(raia.type);
        html += `
        <div class="kb-col kb-col-${coluna.color}${ehConcluida ? ' kb-col-concluida' : ''}${ativaMovel ? ' kb-col-mobile-ativa' : ''}" data-coluna="${coluna.key}" data-raia="${raia.type}">
          <div class="kb-col-head">
            <span class="flex items-center gap-1.5"><i class="fa-solid ${coluna.icon}"></i> ${rotuloColuna}</span>
            <span class="flex items-center gap-1.5">
              ${
                ehConcluida
                  ? `<button type="button" class="kb-col-add kb-col-toggle" title="${
                      estado.mostrarConcluidasKanban ? 'Ocultar concluídas' : 'Mostrar concluídas'
                    }" onclick="event.stopPropagation();alternarConcluidasKanban()"><i class="fa-solid ${
                      estado.mostrarConcluidasKanban ? 'fa-eye' : 'fa-eye-slash'
                    }"></i></button>`
                  : `<button type="button" class="kb-col-add" title="Nova tarefa nesta etapa" onclick="abrirModalTarefaRapida('${raia.type}','','${coluna.key}')"><i class="fa-solid fa-plus"></i></button>`
              }
              <span class="kb-count" title="Total real da coluna (inclui itens ocultos por filtro/recolhimento)">${dados.totalReal}</span>
            </span>
          </div>
          <div class="kb-drop" ondragover="arrastarSobreTarefa(event,'${raia.type}')" ondragleave="sairArrasteKanban(event)" ondrop="soltarTarefa(event,'${raia.type}','${coluna.key}')">
            ${cartoes}
            ${rodape}
          </div>
        </div>`;
      });
      html += '</div>';
    }
    html += '</section>';
  });

  quadro.innerHTML = html || '<div class="text-center py-10 text-zinc-400 text-sm italic">Nenhum filtro selecionado.</div>';
}

/* Compatibilidade: antes existia uma visão "Por Instalação". O quadro agora é
   único e orientado a tarefas; a função antiga delega para o mesmo render. */
function renderizarKanbanInstalacoes() {
  renderizarKanbanTarefas();
}

function focarInstalacaoNoKanban(clienteId) {
  const cliente = estado.dadosClientes.find(item => item.id === clienteId);
  if (!cliente) {
    exibirAviso('Cadastro não encontrado.');
    return;
  }
  const raia = cliente.recordType === 'interno' ? 'interno' : 'obra';
  estado.visualizacaoKanban = 'tarefas';
  estado.raiasRecolhidasKanban[raia] = false;
  estado.filtroTipoKanban = 'all';
  estado.filtroTipoTarefaKanban = 'all';
  estado.buscaKanban = '';
  estado.apenasAtrasadasKanban = false;
  /* Garante que a coluna Concluídas esteja visível e expandida: nada de
     "cartão escondido" quando o cadastro já foi concluído. */
  estado.mostrarConcluidasKanban = true;
  estado.concluidasKanbanExpandidas[raia] = true;
  const campoBusca = document.getElementById('kanban-search-input');
  if (campoBusca) campoBusca.innerHTML = '';
  const tarefa = (cliente.tasks || []).find(t => t && t.kanbanStatus !== 'concluida') || (cliente.tasks || [])[0];
  renderizarQuadroKanban();
  if (tarefa) {
    irParaCartaoPrioridade('tarefa', cliente.id, tarefa.id);
  } else {
    /* Cadastro sem tarefas: o cartão-resumo é o destino. */
    irParaCartaoPrioridade('registro', cliente.id, '');
  }
}

function irParaCartaoPrioridade(tipo, clienteId, tarefaId) {
  const idCartao = tipo === 'tarefa' ? 'kb-card-t-' + tarefaId : 'kb-card-c-' + clienteId;
  const cliente = estado.dadosClientes.find(c => c.id === clienteId);
  let cartao = document.getElementById(idCartao);

  if (!cartao && cliente) {
    // Raia recolhida, filtro ou concluídas recolhidas: reabre tudo o que oculta o cartão
    const raia = cliente.recordType === 'interno' ? 'interno' : 'obra';
    estado.raiasRecolhidasKanban[raia] = false;
    estado.mostrarConcluidasKanban = true;
    estado.concluidasKanbanExpandidas[raia] = true;
    if (estado.filtroTipoKanban !== 'all' && estado.filtroTipoKanban !== raia) estado.filtroTipoKanban = 'all';
    estado.filtroTipoTarefaKanban = 'all';
    estado.buscaKanban = '';
    estado.apenasAtrasadasKanban = false;
    const campoBusca = document.getElementById('kanban-search-input');
    if (campoBusca) campoBusca.innerHTML = '';
    renderizarQuadroKanban();
    cartao = document.getElementById(idCartao);
  }
  if (!cartao) {
    /* Último recurso: nunca deixar o usuário sem acesso — abre o cadastro. */
    Visao.abrirTelaGerenciamento(clienteId, tarefaId || '');
    exibirAviso('Cartão não encontrado no quadro; abrimos o cadastro para continuar.');
    return;
  }
  cartao.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
  cartao.classList.remove('kb-flash');
  void cartao.offsetWidth;
  cartao.classList.add('kb-flash');
  setTimeout(() => cartao.classList.remove('kb-flash'), 2600);
}

function renderizarFaixaPrioridades() {
  const faixa = document.getElementById('kanban-priority-strip');
  if (!faixa) return;
  const lista = obterListaPrioridade('tarefa').filter(item => {
    const t = item.cliente.recordType === 'interno' ? 'interno' : 'obra';
    if (estado.filtroTipoKanban !== 'all' && estado.filtroTipoKanban !== t) return false;
    const filtroTipo = estado.filtroTipoTarefaKanban || 'all';
    return filtroTipo === 'all' || normalizarTipoTarefa(item.entidade.type) === filtroTipo;
  });
  if (!lista.length) {
    faixa.innerHTML = '';
    faixa.classList.add('hidden');
    return;
  }
  const itens = lista
    .slice(0, 8)
    .map((item, indice) => {
      const nome = item.entidade.text;
      const contexto = ` <span class="opacity-70">· ${escaparAtributo(item.cliente.name)}</span>`;
      return `<button type="button" class="kb-prio-item kb-prio-link" onclick="irParaCartaoPrioridade('tarefa','${item.cliente.id}','${item.entidade.id}')" title="Ir até o cartão"><b>#${indice + 1}</b> ${escaparAtributo(nome || '—')}${contexto}</button>`;
    })
    .join('');
  const resto = lista.length > 8 ? `<span class="kb-prio-item opacity-70">+${lista.length - 8}</span>` : '';
  faixa.classList.remove('hidden');
  faixa.innerHTML = `<span class="kb-prio-title" title="Ordem global; cada coluna tem sua própria sequência"><i class="fa-solid fa-triangle-exclamation"></i> Fila global de prioridades</span>${itens}${resto}`;
}

  return {
    alternarAtrasadasKanban,
    alternarConcluidasColunaKanban,
    alternarConcluidasKanban,
    alternarRaiaKanban,
    colunaKanbanMobileAtual,
    definirColunaKanbanMobile,
    chaveColunaDoRegistro,
    contarConcluidasGlobais,
    dataDaEntradaKanban,
    temTarefasComTexto,
    chaveOrdenacaoKanban,
    definirBuscaKanban,
    definirTipoKanban,
    definirTipoTarefaKanban,
    definirVisualizacaoKanban,
    focarInstalacaoNoKanban,
    irParaCartaoPrioridade,
    limparBuscaKanban,
    lidarBuscaKanbanEditavel,
    colarBuscaKanban,
    renderizarFaixaPrioridades,
    renderizarFiltrosKanban,
    renderizarKanbanInstalacoes,
    renderizarKanbanTarefas,
    renderizarQuadroKanban,
  };
})());
