/* =====================================================================
 * js/visao/componentes.js
 * Visão — componentes
 * ---------------------------------------------------------------------
 * Peças de interface reutilizadas: aviso (toast), cartões de registro e de
 * tarefa, chips de data/prazo, selo de urgência e botões do cartão.
 * ===================================================================== */
const Visao = (() => {
  'use strict';
  const { COLUNAS_DE_REGISTROS, COLUNAS_DE_TAREFAS } = Constantes;
  const {
    escaparAtributo, formatarDataInteligente, formatarParaDDMMAAAA, obterClassesCorData,
    obterDataHojeISO
  } = Util;
  const {
    obterListaPrioridade, obterListaPrioridadeNaColuna, obterPosicaoPrioridade,
    obterPosicaoPrioridadeNaColuna, obterTipoTarefa, registroEstaAtrasado, tarefaEstaAtrasada
  } = Modelo;

/* Rótulos curtos do status da INSTALAÇÃO usados nos avisos de divergência. */
const ROTULOS_STATUS_INSTALACAO = {
  ociosa: 'a agendar',
  agendada: 'agendada',
  andamento: 'em andamento',
  concluida: 'concluída',
  cancelada: 'cancelada'
};

/* Selo visual do TIPO da tarefa (fonte única: Constantes.TIPOS_DE_TAREFA). */
function htmlBadgeTipoTarefa(tarefa) {
  const tipo = obterTipoTarefa(tarefa && tarefa.type);
  return `<span class="kb-chip kb-type-chip ${tipo.chip}" title="Tipo da tarefa: ${escaparAtributo(tipo.label)}"><i class="fa-solid ${tipo.icon}"></i> ${escaparAtributo(tipo.label)}</span>`;
}

function exibirAviso(mensagem, acaoDesfazer = null) {
  const toast = document.getElementById('toast');
  if (!toast) return;

  if (acaoDesfazer) {
    toast.innerHTML = `
      <div class="flex items-center gap-3">
        <span>${mensagem}</span>
        <button id="toast-undo-btn" class="bg-white/10 hover:bg-white/20 text-zinc-200 text-xs px-2.5 py-1 rounded-full font-bold uppercase tracking-wider transition-all">Desfazer</button>
      </div>
    `;
    const btnUndo = document.getElementById('toast-undo-btn');
    if (btnUndo) {
      btnUndo.onclick = () => {
        acaoDesfazer();
        toast.classList.add('opacity-0', 'translate-y-10');
      };
    }
  } else {
    toast.textContent = mensagem;
  }

  toast.classList.remove('opacity-0', 'translate-y-10');
  setTimeout(() => toast.classList.add('opacity-0', 'translate-y-10'), 5000);
}

function htmlDatasDoCartao(entidade, tipo) {
  const hoje = obterDataHojeISO();
  const linha = (rotulo, titulo, data, hora, classe) =>
    data
      ? `<div class="kb-date-line ${classe}" title="${titulo}"><span class="kb-date-lbl">${rotulo}</span><span>${formatarParaDDMMAAAA(
          data
        )}${hora ? ' ' + hora : ''}</span></div>`
      : '';
  const concluido = tipo === 'tarefa' ? entidade.kanbanStatus === 'concluida' : entidade.installationStatus === 'concluida';
  const agendadoAtrasado = !concluido && entidade.scheduledDate && entidade.scheduledDate < hoje && !entidade.deadlineDate;
  const prazoAtrasado = !concluido && entidade.deadlineDate && entidade.deadlineDate < hoje;
  const inicioData = tipo === 'tarefa' ? entidade.inProgressDate || entidade.startDate : entidade.startDate;
  const inicioHora = tipo === 'tarefa' ? entidade.inProgressTime || entidade.startTime : entidade.startTime;
  return (
    linha('Cad.', 'Data de cadastro', entidade.registrationDate, entidade.registrationTime, 'kb-date-reg') +
    linha('Agendado', 'Data para a qual o serviço foi agendado', entidade.scheduledDate, entidade.scheduledTime, agendadoAtrasado ? 'kb-date-late' : 'kb-date-sched') +
    linha('Prazo', 'Prazo de conclusão', entidade.deadlineDate, entidade.deadlineTime, prazoAtrasado ? 'kb-date-late' : 'kb-date-prazo') +
    linha('Início', 'Entrou em andamento', inicioData, inicioHora, 'kb-date-prog') +
    linha('Concl.', 'Data de conclusão', entidade.completionDate, entidade.completionTime, 'kb-date-done') +
    linha('Cancel.', 'Data de cancelamento', entidade.cancellationDate, entidade.cancellationTime, 'kb-date-late')
  );
}

/* ---------------------------------------------------------------------
 * FACE ENXUTA DO CARTÃO (2026)
 * ---------------------------------------------------------------------
 * O cartão mostra só o essencial: código + nome, local, UM estado,
 * progresso e urgência. Toda ação vive no menu "…" (alvos >= 44 px),
 * que reutiliza exatamente os mesmos handlers de antes.
 * ------------------------------------------------------------------- */

function progressoDoRegistro(cliente) {
  const tarefas = (cliente.tasks || []).filter(tarefa => tarefa && String(tarefa.text || '').trim());
  if (!tarefas.length) return null;
  const concluidas = tarefas.filter(tarefa => tarefa.status === 'completed').length;
  return { concluidas, total: tarefas.length, percentual: Math.round((concluidas / tarefas.length) * 100) };
}

function htmlProgressoFace(cliente) {
  const progresso = progressoDoRegistro(cliente);
  if (!progresso) return '';
  return `<div class="kb-progress" title="${progresso.concluidas} de ${progresso.total} tarefa(s) concluída(s)">
    <span class="kb-progress-track"><span class="kb-progress-fill ${
      progresso.percentual === 100 ? 'kb-progress-full' : ''
    }" style="width:${progresso.percentual}%"></span></span>
    <span class="kb-progress-num">${progresso.concluidas}/${progresso.total}</span>
  </div>`;
}

/* Um único chip de estado na face: atrasado > agendado > sem data. */
function htmlChipEstadoFace(entidade, chaveColuna, tipo) {
  const concluida =
    tipo === 'tarefa'
      ? chaveColuna === 'concluida' || entidade.kanbanStatus === 'concluida'
      : chaveColuna === 'concluida' || entidade.installationStatus === 'concluida';
  if (concluida) {
    return '<span class="kb-chip kb-chip-face kb-chip-concluida"><i class="fa-solid fa-check"></i> Concluída</span>';
  }
  const atrasado = tipo === 'tarefa' ? tarefaEstaAtrasada(entidade) : registroEstaAtrasado(entidade);
  if (atrasado) {
    return '<span class="kb-chip kb-chip-face kb-chip-late"><i class="fa-solid fa-triangle-exclamation"></i> Atrasada</span>';
  }
  if (entidade.scheduledDate) {
    return `<span class="kb-chip kb-chip-face kb-chip-sched"><i class="fa-regular fa-calendar"></i> ${formatarDataInteligente(
      entidade.scheduledDate,
      entidade.scheduledTime
    )}</span>`;
  }
  return '<span class="kb-chip kb-chip-face kb-chip-nodate"><i class="fa-regular fa-calendar"></i> Sem data</span>';
}

function htmlSeloUrgenciaFace() {
  return '<span class="kb-seal-urgent" title="Marcado como urgente"><i class="fa-solid fa-bolt"></i> Urgente</span>';
}

/* Gatilho do menu do cartão. O dropdown é único e vive no body (index.html),
   então nunca é cortado pelo scroll da coluna. */
function htmlGatilhoMenu(tipo, clienteId, tarefaId, temAlerta) {
  return `<button type="button" class="kb-menu-trigger" aria-haspopup="menu" aria-label="Mais ações deste cartão"
    onclick="event.stopPropagation();abrirMenuCartao(event,'${tipo}','${clienteId}','${tarefaId || ''}')">
    <i class="fa-solid fa-ellipsis"></i>${temAlerta ? '<span class="kb-alert-dot" aria-hidden="true"></span>' : ''}
  </button>`;
}

function fecharMenuCartao() {
  const menu = document.getElementById('kb-menu-pop');
  if (!menu) return;
  menu.classList.remove('aberto');
  menu.setAttribute('aria-hidden', 'true');
  menu.innerHTML = '';
}

/* Monta o menu "…" com TODAS as ações que antes ficavam na face do cartão. */
function abrirMenuCartao(evento, tipo, clienteId, tarefaId) {
  if (evento && evento.stopPropagation) evento.stopPropagation();
  const cliente = Estado.dadosClientes.find(item => item.id === clienteId);
  const menu = document.getElementById('kb-menu-pop');
  if (!cliente || !menu) return;

  const tarefa = tipo === 'tarefa' ? (cliente.tasks || []).find(item => item.id === tarefaId) : null;
  if (tipo === 'tarefa' && !tarefa) return;
  const statusAtual = tipo === 'tarefa' ? tarefa.kanbanStatus || 'ociosa' : cliente.installationStatus || 'ociosa';
  const colunas = tipo === 'tarefa' ? COLUNAS_DE_TAREFAS : COLUNAS_DE_REGISTROS;
  const indice = colunas.findIndex(item => item.key === statusAtual);
  const proxima = indice >= 0 ? colunas[indice + 1] : null;
  const tipoRegistro = cliente.recordType === 'interno' ? 'interno' : 'obra';
  const rotuloProxima = proxima ? (typeof proxima.label === 'string' ? proxima.label : proxima.label[tipoRegistro]) : '';

  let totalNotas = 0;
  const notas = Array.isArray(tarefa ? tarefa.phaseNotes : cliente.phaseNotes) ? (tarefa ? tarefa.phaseNotes : cliente.phaseNotes) : [];
  totalNotas = notas.filter(nota => nota.status === statusAtual).length;
  let totalEstoque = 0;
  try { totalEstoque = EstoqueIntegracao.contarMovimentosDoContexto(clienteId, tipo === 'tarefa' ? tarefaId : ''); } catch (_) { totalEstoque = 0; }

  const acoes = [];
  let totalItensMenu = 0;
  const secao = (titulo) => {
    acoes.push(`<div class="kb-menu-secao" role="presentation">${titulo}</div>`);
  };
  const acao = (icone, rotulo, chamada, extra, descricao, badge) => {
    totalItensMenu += 1;
    const badgeHtml = badge === undefined || badge === null
      ? ''
      : `<span class="kb-menu-item-badge ${Number(badge) === 0 ? 'kb-badge-zero' : ''}">${escaparAtributo(String(badge))}</span>`;
    acoes.push(`<button type="button" role="menuitem" class="kb-menu-item ${extra || ''}" onclick="${chamada}">
      <i class="fa-solid ${icone}"></i>
      <span class="kb-menu-item-txt"><span>${rotulo}</span>${descricao ? `<small>${descricao}</small>` : ''}</span>
      ${badgeHtml}</button>`);
  };

  /* --- Acesso rápido --- */
  if (tipo === 'tarefa') {
    acao('fa-pen-to-square', 'Abrir detalhe da atividade', `fecharMenuCartao();abrirTelaGerenciamento('${clienteId}','${tarefaId}')`, 'kb-menu-item-primary', 'Ver e editar tudo desta atividade');
  } else {
    acao('fa-pen-to-square', 'Abrir detalhe do registro', `fecharMenuCartao();abrirTelaGerenciamento('${clienteId}')`, 'kb-menu-item-primary', 'Ver e editar tudo deste registro');
  }

  /* --- Estoque --- */
  secao('Estoque');
  const rotuloEstoque = tipo === 'tarefa' ? 'Estoque desta atividade' : 'Estoque desta instalação';
  acao('fa-boxes-stacked', rotuloEstoque,
    `fecharMenuCartao();abrirModalMovimentacaoEstoque('${clienteId}','${tarefaId || ''}')`,
    '', totalEstoque ? `${totalEstoque} lançamento(s) registrado(s)` : 'Sem lançamentos — saldo zerado',
    totalEstoque);

  /* --- Registro --- */
  secao('Registro');
  acao('fa-note-sticky', 'Observações da etapa',
    `fecharMenuCartao();abrirModalNotasFase('${clienteId}','${tarefaId || ''}')`,
    '', totalNotas ? `${totalNotas} observação(ões) nesta etapa` : 'Nenhuma observação nesta etapa',
    totalNotas);
  acao('fa-calendar-days', 'Alterar datas', `fecharMenuCartao();abrirModalEditarDatas('${clienteId}','${tarefaId || ''}')`, '', 'Agendamento, prazo e conclusão');
  if (tipo === 'tarefa') {
    const statusInstalacao = cliente.installationStatus || 'ociosa';
    if (tarefa.kanbanStatus === 'concluida' && statusInstalacao !== 'concluida' && statusInstalacao !== 'cancelada') {
      acao('fa-house-circle-check', 'Concluir instalação', `fecharMenuCartao();moverClienteParaStatus('${clienteId}','concluida')`, 'kb-menu-item-alert', 'Encerrar também a obra/serviço');
    }
  } else if (cliente.installationStatus === 'concluida') {
    acao('fa-rotate-left', 'Reabrir instalação', `fecharMenuCartao();moverClienteParaStatus('${clienteId}','andamento')`, '', 'Voltar para Em andamento');
  }

  /* --- Etapas e atividades --- */
  secao('Etapas e atividades');
  acao('fa-arrow-right-arrow-left', 'Mover etapa', `fecharMenuCartao();abrirModalMoverMobile('${tipo}','${clienteId}','${tarefaId || ''}')`, '', 'Escolher qualquer coluna do Kanban');
  if (proxima) {
    const chamada = tipo === 'tarefa'
      ? `fecharMenuCartao();avancarStatusTarefa('${clienteId}','${tarefaId}')`
      : `fecharMenuCartao();avancarStatusCliente('${clienteId}')`;
    acao('fa-arrow-right', `Avançar para ${escaparAtributo(rotuloProxima)}`, chamada, 'kb-menu-item-primary', 'Próxima etapa do fluxo');
  }
  if (cliente.installationStatus !== 'cancelada') {
    const statusNovaTarefa = ['ociosa', 'agendada', 'andamento'].includes(cliente.installationStatus)
      ? cliente.installationStatus
      : 'ociosa';
    acao('fa-plus', 'Nova tarefa neste cadastro',
      `fecharMenuCartao();abrirModalTarefaRapida('${tipoRegistro}','${clienteId}','${statusNovaTarefa}')`,
      '', 'Adicionar uma atividade a este registro');
  }

  /* --- Organização --- */
  if (tipo === 'tarefa' && (tarefa.isUrgent || cliente.isUrgent)) {
    secao('Organização');
    acao('fa-chevron-up', 'Subir prioridade', `fecharMenuCartao();moverPrioridade('tarefa','${clienteId}','${tarefaId}',-1)`, '', 'Destacar antes na coluna');
    acao('fa-chevron-down', 'Descer prioridade', `fecharMenuCartao();moverPrioridade('tarefa','${clienteId}','${tarefaId}',1)`, '', 'Deixar depois na coluna');
  }

  const tituloMenu = `${escaparAtributo(cliente.code || '')} · ${escaparAtributo(cliente.name || '')}${tipo === 'tarefa' && tarefa.text ? ' — ' + escaparAtributo(tarefa.text) : ''}`;
  const subtituloMenu = tipo === 'tarefa' ? 'Atividade' : 'Registro';
  menu.innerHTML = `<div class="kb-menu-title"><strong>${subtituloMenu}</strong><br>${tituloMenu}</div>${acoes.join('')}`;

  menu.classList.add('aberto');
  menu.setAttribute('aria-hidden', 'false');

  /* Posiciona junto ao gatilho, mantendo o menu dentro da viewport. */
  const gatilho = evento && evento.currentTarget ? evento.currentTarget : null;
  if (gatilho && gatilho.getBoundingClientRect) {
    const rect = gatilho.getBoundingClientRect();
    const largura = 250;
    const altura = Math.min(520, 64 + totalItensMenu * 54 + 40);
    const esquerda = Math.max(8, Math.min(rect.right - largura, window.innerWidth - largura - 8));
    const topo = rect.bottom + 6 + altura > window.innerHeight ? Math.max(8, rect.top - altura - 6) : rect.bottom + 6;
    menu.style.left = esquerda + 'px';
    menu.style.top = topo + 'px';
  }
}

if (!window.__kbMenuFora) {
  window.__kbMenuFora = true;
  document.addEventListener('click', fecharMenuCartao);
  document.addEventListener('keydown', evento => { if (evento.key === 'Escape') fecharMenuCartao(); });
  window.addEventListener('resize', fecharMenuCartao);
  window.addEventListener('scroll', fecharMenuCartao, true);
}

function htmlContadoresTarefas(cliente, tarefas) {
  const abertas = tarefas.filter(tarefa => tarefa.kanbanStatus !== 'concluida' && tarefa.kanbanStatus !== 'cancelada');
  const atrasadas = abertas.filter(tarefaEstaAtrasada).length;
  const urgentes = abertas.filter(tarefa => tarefa.isUrgent || cliente.isUrgent).length;
  const contador = (texto, classe, icone) =>
    `<span class="kb-chip ${classe}"><i class="fa-solid ${icone}"></i> ${texto}</span>`;
  return `
    <div class="kb-task-counters">
      ${contador(`${abertas.length} aberta(s)`, 'bg-zinc-50 text-zinc-700 border-zinc-300', 'fa-list-check')}
      ${atrasadas ? contador(`${atrasadas} atrasada(s)`, 'bg-rose-100 text-rose-800 border-rose-300', 'fa-triangle-exclamation') : ''}
      ${urgentes ? contador(`${urgentes} urgente(s)`, 'bg-rose-600 text-white border-rose-700', 'fa-bolt') : ''}
    </div>`;
}

/* Lista expansível das tarefas filhas: o cartão de instalação continua compacto,
   mas permite auditar rapidamente o que está aberto e em que etapa. */
function htmlTarefasFilhas(cliente, tarefas) {
  if (!tarefas.length) return '';
  const rotuloEtapa = tarefa => {
    const coluna = COLUNAS_DE_TAREFAS.find(item => item.key === (tarefa.kanbanStatus || 'ociosa'));
    return coluna ? coluna.label : tarefa.kanbanStatus || 'ociosa';
  };
  const linhas = [...tarefas]
    .sort((a, b) => {
      const ordemA = a.kanbanStatus === 'concluida' ? 9 : 1;
      const ordemB = b.kanbanStatus === 'concluida' ? 9 : 1;
      return ordemA - ordemB;
    })
    .slice(0, 8)
    .map(tarefa => {
      const concluida = tarefa.kanbanStatus === 'concluida';
      return `<li class="kb-subtask ${concluida ? 'kb-subtask-done' : ''}">
        <span class="font-mono text-[9px] bg-white border border-zinc-200 px-1 rounded text-zinc-500 shrink-0">${escaparAtributo(tarefa.code || '')}</span>
        <span class="truncate">${escaparAtributo(tarefa.text || '')}</span>
        <span class="kb-subtask-stage">${rotuloEtapa(tarefa)}</span>
      </li>`;
    })
    .join('');
  const resto = tarefas.length > 8 ? `<li class="text-[11px] text-zinc-400 pl-4">+${tarefas.length - 8} tarefa(s)</li>` : '';
  return `<details class="kb-subtasks" onclick="event.stopPropagation()">
    <summary><i class="fa-solid fa-diagram-project mr-1"></i> Ver tarefas filhas (${tarefas.length})</summary>
    <ul>${linhas}${resto}</ul>
  </details>`;
}

function construirCartaoKanban(cliente, chaveColuna, semAtividades = false) {
  const tipo = cliente.recordType === 'interno' ? 'interno' : 'obra';
  const atrasado = registroEstaAtrasado(cliente);
  const tarefas = cliente.tasks || [];
  const concluidas = tarefas.filter(tarefa => tarefa.status === 'completed').length;
  const pendentes = tarefas.filter(tarefa => tarefa.status !== 'completed' && tarefa.text);
  const percentual = tarefas.length ? Math.round((concluidas / tarefas.length) * 100) : 0;
  // A urgência do cartão pode vir do registro ou de uma tarefa aberta dele.
  // É a mesma regra usada na ordenação das colunas (js/data/priority.js).
  const urgentePorTarefa = tarefas.some(
    tarefa => tarefa.isUrgent && tarefa.kanbanStatus !== 'concluida' && tarefa.kanbanStatus !== 'cancelada'
  );
  // Concluído: urgência encerrada não pinta mais o cartão de vermelho.
  const concluido = chaveColuna === 'concluida' || cliente.installationStatus === 'concluida';
  const urgente = !concluido && (!!cliente.isUrgent || urgentePorTarefa);
  const jaFoiUrgente = concluido && (!!cliente.isUrgent || tarefas.some(tarefa => tarefa.isUrgent));
  const bordaLateral = urgente
    ? 'border-l-rose-600 bg-rose-50/30 kb-card-urgent'
    : atrasado
      ? 'border-l-rose-500'
      : tipo === 'interno'
        ? 'border-l-zinc-300'
        : 'border-l-zinc-300';

  let chipData = '';
  if (chaveColuna === 'concluida' && cliente.completionDate) {
    chipData = `<span class="kb-chip bg-emerald-50 text-emerald-800 border-emerald-200"><i class="fa-solid fa-check"></i> ${formatarDataInteligente(
      cliente.completionDate,
      cliente.completionTime
    )}</span>`;
  } else if (cliente.scheduledDate) {
    const metaCor = obterClassesCorData(cliente.scheduledDate);
    chipData = `<span class="kb-chip ${metaCor.bg} ${metaCor.text} ${metaCor.border}">${metaCor.icon} ${formatarDataInteligente(
      cliente.scheduledDate,
      cliente.scheduledTime
    )}</span>`;
  } else if (chaveColuna === 'ociosa') {
    chipData = `<span class="kb-chip bg-amber-50 text-amber-800 border-amber-200"><i class="fa-regular fa-calendar"></i> Sem data</span>`;
  }

  const badgeUrgente = concluido && jaFoiUrgente
    ? htmlSeloUrgenciaEncerrada()
    : cliente.isUrgent
      ? htmlSeloPrioridade(cliente, 'cliente', cliente.id, '', false, semAtividades)
      : urgentePorTarefa
        ? htmlSeloPrioridade(cliente, 'cliente', cliente.id, '', true)
        : '';

  const hojeISO = obterDataHojeISO();
  const htmlPendentes = pendentes
    .slice(0, 3)
    .map(tarefa => {
      const atrasada = tarefa.scheduledDate && tarefa.scheduledDate < hojeISO;
      return `<li class="flex items-start gap-1.5 ${atrasada ? 'text-rose-700 font-semibold' : 'text-zinc-600'}">
      <span class="font-mono text-[9px] bg-zinc-100 border border-zinc-200 px-1 rounded text-zinc-500 shrink-0">${tarefa.code || ''}</span>
      <span class="truncate">${escaparAtributo(tarefa.text)}</span>
      ${
        tarefa.scheduledDate
          ? `<span class="ml-auto shrink-0 font-mono text-[10px]">${formatarParaDDMMAAAA(tarefa.scheduledDate).slice(0, 5)}</span>`
          : ''
      }
    </li>`;
    })
    .join('');
  const maisPendentes =
    pendentes.length > 3 ? `<li class="text-[11px] text-zinc-400 pl-4">+${pendentes.length - 3} pendente(s)</li>` : '';

  const botaoNota = htmlBotaoDeNota(cliente, chaveColuna, cliente.id, '');
  const botaoDatas = htmlBotaoDeDatas(cliente.id, '');
  const botaoEstoque = htmlBotaoDeEstoque(cliente.id, '');
  const statusNovaTarefa = ['ociosa', 'agendada', 'andamento'].includes(cliente.installationStatus)
    ? cliente.installationStatus
    : 'ociosa';
  const botaoNovaTarefa = cliente.installationStatus === 'cancelada'
    ? ''
    : `<button type="button" onclick="event.stopPropagation();abrirModalTarefaRapida('${tipo}','${cliente.id}','${statusNovaTarefa}')" class="kb-col-add kb-col-add-primary" title="Criar tarefa vinculada a esta instalação"><i class="fa-solid fa-plus"></i> Tarefa</button>`;
  const ordem = COLUNAS_DE_REGISTROS.map(item => item.key);
  const proximaColuna = COLUNAS_DE_REGISTROS[ordem.indexOf(chaveColuna) + 1];
  const botaoAvancar = proximaColuna
    ? `<button onclick="event.stopPropagation();avancarStatusCliente('${cliente.id}')" class="kb-btn-adv" title="Mover para ${proximaColuna.label[tipo]}">
        ${proximaColuna.label[tipo]} <i class="fa-solid fa-arrow-right"></i></button>`
    : '';

  return `
  <div id="kb-card-c-${cliente.id}" class="kb-card kb-card-registro kb-card-limpo border-l-4 ${bordaLateral}"
       onclick="abrirTelaGerenciamento('${cliente.id}')">
    <div class="kb-card-top">
      <div class="kb-card-idline">
        <span class="kb-code">${escaparAtributo(cliente.code || '')}</span>
        <h4 class="kb-card-title">${escaparAtributo(cliente.name)}</h4>
      </div>
      ${htmlGatilhoMenu('registro', cliente.id, '', false)}
    </div>
    <p class="kb-card-local"><i class="fa-solid fa-location-dot"></i>${escaparAtributo(
      cliente.building || cliente.address || 'Local não informado'
    )}</p>
    <div class="kb-card-statusline">
      ${htmlChipEstadoFace(cliente, chaveColuna, 'registro')}
      ${urgente ? htmlSeloUrgenciaFace() : ''}
      ${semAtividades ? '<span class="kb-mini-note">sem atividades</span>' : ''}
    </div>
    ${htmlProgressoFace(cliente)}
  </div>`;
}

function construirCartaoTarefa(cliente, tarefa, chaveColuna) {
  const tipo = cliente.recordType === 'interno' ? 'interno' : 'obra';
  const classeConcluida = chaveColuna === 'concluida' ? ' kb-card-concluida' : '';
  const atrasada = tarefaEstaAtrasada(tarefa);
  // Concluída: a etiqueta sai do vermelho e vira cinza ("era urgente").
  const concluida = chaveColuna === 'concluida' || tarefa.kanbanStatus === 'concluida';
  const urgenteProprio = !!tarefa.isUrgent && !concluida;
  const urgenteHerdada = !urgenteProprio && !!cliente.isUrgent && !concluida;
  const jaFoiUrgente = concluida && (!!tarefa.isUrgent || !!cliente.isUrgent);
  const bordaLateral = urgenteProprio || urgenteHerdada
    ? 'border-l-rose-600 bg-rose-50/30 kb-card-urgent'
    : atrasada
      ? 'border-l-rose-500'
      : tipo === 'interno'
        ? 'border-l-zinc-300'
        : 'border-l-zinc-300';

  const dataAndamento = tarefa.inProgressDate || tarefa.startDate || '';
  const horaAndamento = tarefa.inProgressTime || tarefa.startTime || '';

  /* Divergência central deste quadro: a coluna Concluída é da TAREFA, mas o
     faturamento olha a INSTALAÇÃO. Sinaliza os dois sentidos para o cartão não
     induzir a erro. Só `type='instalacao'` concluída conclui a instalação. */
  const statusInstalacao = cliente.installationStatus || 'ociosa';
  const tarefaConcluidaSemInstalacao =
    concluida && statusInstalacao !== 'concluida' && statusInstalacao !== 'cancelada';
  const instalacaoConcluidaComTarefaAberta =
    statusInstalacao === 'concluida' && tarefa.kanbanStatus !== 'concluida' && tarefa.kanbanStatus !== 'cancelada';
  const rotuloStatusInstalacao = ROTULOS_STATUS_INSTALACAO[statusInstalacao] || statusInstalacao;
  const badgeDivergencia = tarefaConcluidaSemInstalacao
    ? `<span class="kb-chip kb-chip-alerta" title="Esta tarefa está concluída, mas a instalação do cadastro não está. Ela NÃO entra no faturamento até a instalação ser concluída."><i class="fa-solid fa-triangle-exclamation"></i> tarefa concluída · instalação ${escaparAtributo(
        rotuloStatusInstalacao
      )}</span>`
    : instalacaoConcluidaComTarefaAberta
      ? `<span class="kb-chip kb-chip-info" title="A instalação do cadastro está concluída, mas esta tarefa ainda não."><i class="fa-solid fa-circle-info"></i> instalação concluída · tarefa em aberto</span>`
      : '';

  let chipData = '';
  if (chaveColuna === 'concluida' && tarefa.completionDate) {
    chipData = `<span class="kb-chip bg-emerald-50 text-emerald-800 border-emerald-200"><i class="fa-solid fa-check"></i> Concluída: ${formatarDataInteligente(
      tarefa.completionDate,
      tarefa.completionTime
    )}</span>`;
  } else if (chaveColuna === 'andamento' && dataAndamento) {
    chipData = `<span class="kb-chip bg-blue-50 text-blue-800 border-blue-200"><i class="fa-solid fa-bolt"></i> Iniciada em: ${formatarDataInteligente(
      dataAndamento,
      horaAndamento
    )}</span>`;
  } else if (tarefa.scheduledDate) {
    const metaCor = obterClassesCorData(tarefa.scheduledDate);
    chipData = `<span class="kb-chip ${metaCor.bg} ${metaCor.text} ${metaCor.border}">${metaCor.icon} Agendado: ${formatarDataInteligente(
      tarefa.scheduledDate,
      tarefa.scheduledTime
    )}</span>`;
  } else if (chaveColuna !== 'concluida') {
    chipData = `<span class="kb-chip bg-zinc-50 text-zinc-500 border-zinc-200"><i class="fa-regular fa-calendar"></i> Sem data limite</span>`;
  }

  let badgePai = '';
  if (tipo === 'obra') {
    const statusObra = cliente.installationStatus || 'ociosa';
    const rotulos = {
      ociosa: 'Obra a agendar',
      agendada: 'Obra agendada',
      andamento: 'Obra em andamento',
      concluida: 'Instalação concluída'
    };
    const classes =
      statusObra === 'concluida'
        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
        : 'bg-zinc-50 text-zinc-600 border-zinc-200';
    badgePai = `<span class="kb-chip ${classes}"><i class="fa-solid fa-building"></i> ${rotulos[statusObra] || statusObra}</span>`;
  }

  const badgeUrgente = urgenteProprio
    ? htmlSeloPrioridade(tarefa, 'tarefa', cliente.id, tarefa.id, false)
    : urgenteHerdada
      ? htmlSeloPrioridade(cliente, 'cliente', cliente.id, '', true)
      : jaFoiUrgente
        ? htmlSeloUrgenciaEncerrada()
        : '';

  const botaoNota = htmlBotaoDeNota(tarefa, chaveColuna, cliente.id, tarefa.id);
  const botaoDatas = htmlBotaoDeDatas(cliente.id, tarefa.id);
  const botaoEstoque = htmlBotaoDeEstoque(cliente.id, tarefa.id);
  const indiceColuna = COLUNAS_DE_TAREFAS.findIndex(item => item.key === chaveColuna);
  const proximaColuna = COLUNAS_DE_TAREFAS[indiceColuna + 1];
  const botaoAvancar = proximaColuna
    ? `<button onclick="event.stopPropagation();avancarStatusTarefa('${cliente.id}','${tarefa.id}')" class="kb-btn-adv" title="Mover para ${proximaColuna.label}">${proximaColuna.label} <i class="fa-solid fa-arrow-right"></i></button>`
    : '';
  /* Ação de correção: concluir a INSTALAÇÃO (passa pela confirmação/datas já
     existente). Sem isso, concluir uma tarefa fictícia deixa o cadastro fora
     do faturamento. */
  const botaoConcluirInstalacao = tarefaConcluidaSemInstalacao
    ? `<button type="button" onclick="event.stopPropagation();moverClienteParaStatus('${cliente.id}','concluida')" class="kb-btn-adv kb-btn-concluir-inst" title="Concluir a instalação deste cadastro (a tarefa concluída não conclui sozinha)"><i class="fa-solid fa-house-circle-check"></i> Concluir instalação</button>`
    : '';

  const temAlerta = !!(badgeDivergencia || tarefaConcluidaSemInstalacao);
  return `
  <div id="kb-card-t-${tarefa.id}" class="kb-card kb-card-tarefa kb-card-limpo${classeConcluida} border-l-4 ${bordaLateral}" draggable="true"
       ondragstart="iniciarArrasteTarefa(event,'${cliente.id}','${tarefa.id}')" ondragend="finalizarArrasteTarefa(event)"
       onclick="abrirTelaGerenciamento('${cliente.id}', '${tarefa.id}')">
    <div class="kb-card-top">
      <div class="kb-card-idline">
        <span class="kb-code">${escaparAtributo(tarefa.code || '')}</span>
        <h4 class="kb-card-title ${chaveColuna === 'concluida' ? 'kb-card-title-done' : ''}">${escaparAtributo(tarefa.text)}</h4>
      </div>
      ${htmlGatilhoMenu('tarefa', cliente.id, tarefa.id, temAlerta)}
    </div>
    <p class="kb-card-local"><i class="fa-solid fa-location-dot"></i>${escaparAtributo(
      cliente.building || cliente.address || 'Local não informado'
    )}</p>
    <div class="kb-card-statusline">
      ${htmlChipEstadoFace(tarefa, chaveColuna, 'tarefa')}
      ${urgenteProprio || urgenteHerdada ? htmlSeloUrgenciaFace() : jaFoiUrgente ? '<span class="kb-seal-urgent kb-seal-done"><i class="fa-solid fa-check"></i> Era urgente</span>' : ''}
    </div>
    ${htmlProgressoFace(cliente)}
  </div>`;
}

/* Cartão-resumo de INSTALAÇÃO para cadastros sem nenhuma tarefa visível no
   quadro. Garante que todo cadastro tenha representação no Kanban, sem
   duplicar os cadastros que já aparecem por meio de suas tarefas. */
function construirCartaoResumoInstalacao(cliente, chaveColuna) {
  const tipo = cliente.recordType === 'interno' ? 'interno' : 'obra';
  const status = cliente.installationStatus || 'ociosa';
  const coluna = COLUNAS_DE_REGISTROS.find(item => item.key === status);
  const rotuloStatus = coluna ? coluna.label[tipo] : status;
  const tarefas = (cliente.tasks || []).filter(tarefa => tarefa && String(tarefa.text || '').trim());
  const semTarefas = tarefas.length === 0;
  const concluida = chaveColuna === 'concluida' || status === 'concluida';

  let chipData = '';
  if (concluida && cliente.completionDate) {
    chipData = `<span class="kb-chip bg-zinc-100 text-zinc-600 border-zinc-300"><i class="fa-solid fa-check"></i> ${formatarDataInteligente(
      cliente.completionDate,
      cliente.completionTime
    )}</span>`;
  } else if (cliente.scheduledDate) {
    const metaCor = obterClassesCorData(cliente.scheduledDate);
    chipData = `<span class="kb-chip ${metaCor.bg} ${metaCor.text} ${metaCor.border}">${metaCor.icon} ${formatarDataInteligente(
      cliente.scheduledDate,
      cliente.scheduledTime
    )}</span>`;
  } else {
    chipData = `<span class="kb-chip bg-amber-50 text-amber-800 border-amber-200"><i class="fa-regular fa-calendar"></i> Sem data</span>`;
  }

  const botaoNovaTarefa = status === 'cancelada'
    ? ''
    : `<button type="button" class="kb-col-add kb-col-add-primary" title="Criar a primeira tarefa deste cadastro"
         onclick="event.stopPropagation();abrirModalTarefaRapida('${tipo}','${cliente.id}','${
           ['ociosa', 'agendada', 'andamento'].includes(status) ? status : 'ociosa'
         }')"><i class="fa-solid fa-plus"></i> Nova tarefa</button>`;
  const botaoGerenciar = `<button type="button" class="kb-note-btn" title="Abrir o gerenciamento do cadastro"
       onclick="event.stopPropagation();abrirTelaGerenciamento('${cliente.id}')"><i class="fa-solid fa-arrow-up-right-from-square"></i> Gerenciar</button>`;
  const botaoReabrir = concluida
    ? `<button type="button" class="kb-btn-adv" title="Reabrir a instalação (volta para Em Andamento)"
         onclick="event.stopPropagation();moverClienteParaStatus('${cliente.id}','andamento')"><i class="fa-solid fa-rotate-left"></i> Reabrir</button>`
    : '';

  return `
  <div id="kb-card-c-${cliente.id}" class="kb-card kb-card-registro kb-card-resumo kb-card-limpo${concluida ? ' kb-card-concluida' : ''} border-l-4 border-l-zinc-300"
       onclick="abrirTelaGerenciamento('${cliente.id}')">
    <div class="kb-card-top">
      <div class="kb-card-idline">
        <span class="kb-code">${escaparAtributo(cliente.code || '')}</span>
        <h4 class="kb-card-title">${escaparAtributo(cliente.name || 'Cadastro')}</h4>
      </div>
      ${htmlGatilhoMenu('registro', cliente.id, '', false)}
    </div>
    <p class="kb-card-local"><i class="fa-solid fa-location-dot"></i>${escaparAtributo(
      cliente.building || cliente.address || 'Local não informado'
    )}</p>
    <div class="kb-card-statusline">
      ${htmlChipEstadoFace(cliente, chaveColuna, 'registro')}
      <span class="kb-mini-note">${semTarefas ? 'sem tarefas' : 'tarefas ocultas pelo filtro'}</span>
    </div>
    ${htmlProgressoFace(cliente)}
  </div>`;
}

/* Urgência encerrada: o item foi concluído, então a etiqueta deixa de ser
   vermelha (prioridade não se aplica mais) e passa a cinza, preservando o
   histórico visual de que aquele item era urgente. */
function htmlSeloUrgenciaEncerrada() {
  return `<span class="kb-chip bg-zinc-100 text-zinc-500 border-zinc-300 font-bold" title="Urgência encerrada: item concluído"><i class="fa-solid fa-check"></i> Era urgente</span>`;
}

function htmlSeloPrioridade(entidade, tipo, clienteId, tarefaId, herdada, semPosicao = false) {
  if (herdada) {
    return `<span class="kb-chip bg-rose-600 text-white border-rose-700 font-extrabold" title="Registro marcado como urgente"><i class="fa-solid fa-triangle-exclamation"></i> URGENTE</span>`;
  }
  const cliente = Estado.dadosClientes.find(item => item.id === clienteId);
  const tarefa = cliente && tarefaId ? (cliente.tasks || []).find(item => item.id === tarefaId) : null;
  const status = tipo === 'tarefa'
    ? (tarefa ? tarefa.kanbanStatus || 'ociosa' : 'ociosa')
    : (cliente ? cliente.installationStatus || 'ociosa' : 'ociosa');
  const posicao = cliente
    ? obterPosicaoPrioridadeNaColuna(entidade, tipo, status, cliente)
    : obterPosicaoPrioridade(entidade, tipo);
  const total = cliente
    ? obterListaPrioridadeNaColuna(tipo, cliente, status).length
    : obterListaPrioridade(tipo).length;
  const rotulo = posicao && !semPosicao ? `URGENTE #${posicao}` : 'URGENTE';
  const setas =
    !semPosicao && total > 1 && posicao
      ? `<span class="kb-prio-arrows">
          <button type="button" ${posicao === 1 ? 'disabled' : ''} onclick="event.stopPropagation();moverPrioridade('${tipo}','${clienteId}','${tarefaId || ''}',-1)" title="Subir prioridade nesta coluna"><i class="fa-solid fa-chevron-up"></i></button>
          <button type="button" ${posicao === total ? 'disabled' : ''} onclick="event.stopPropagation();moverPrioridade('${tipo}','${clienteId}','${tarefaId || ''}',1)" title="Descer prioridade nesta coluna"><i class="fa-solid fa-chevron-down"></i></button>
        </span>`
      : '';
  return `<span class="kb-prio"><span class="kb-chip bg-rose-600 text-white border-rose-700 font-extrabold ${
    posicao === 1 ? 'animate-pulse' : ''
  }" title="Prioridade dentro desta coluna"><i class="fa-solid fa-triangle-exclamation"></i> ${rotulo}</span>${setas}</span>`;
}

function htmlBotaoDeNota(entidade, chaveColuna, clienteId, tarefaId) {
  const notas = Array.isArray(entidade.phaseNotes) ? entidade.phaseNotes : [];
  const daEtapa = notas.filter(nota => nota.status === chaveColuna);
  const total = daEtapa.length;
  const dica = total
    ? `Observações desta etapa (${total}) — última: ${daEtapa[0].text}`
    : 'Adicionar observação a esta etapa';
  return `<button type="button" onclick="event.stopPropagation();abrirModalNotasFase('${clienteId}','${tarefaId || ''}')" class="kb-note-btn ${
    total ? 'kb-note-btn-on' : ''
  }" title="${escaparAtributo(dica)}"><i class="fa-regular fa-note-sticky"></i>${total ? `<span>${total}</span>` : ''}</button>`;
}

/* Ações exclusivas do celular: o arrastar-e-soltar não funciona bem ao toque,
   então cada cartão ganha um botão "Mover" (seletor de etapa) e um atalho para
   abrir/editar o registro — sem alterar as regras de conclusão/reabertura. */
function htmlAcoesMoveis(tipo, clienteId, tarefaId) {
  return `<div class="kb-mobile-actions">
    <button type="button" class="kb-mobile-btn kb-mobile-btn-primary"
            onclick="event.stopPropagation();abrirModalMoverMobile('${tipo}','${clienteId}','${tarefaId || ''}')"
            aria-label="Mover para outra etapa">
      <i class="fa-solid fa-arrow-right-arrow-left"></i> Mover
    </button>
    <button type="button" class="kb-mobile-btn"
            onclick="event.stopPropagation();abrirTelaGerenciamento('${clienteId}','${tarefaId || ''}')"
            aria-label="Abrir e editar este cartão">
      <i class="fa-solid fa-pen-to-square"></i> Abrir
    </button>
  </div>`;
}

function htmlBotaoDeDatas(clienteId, tarefaId) {
  return `<button type="button" onclick="event.stopPropagation();abrirModalEditarDatas('${clienteId}','${tarefaId || ''}')" class="kb-note-btn" title="Alterar datas (retroativo — requer senha)"><i class="fa-regular fa-calendar-days"></i></button>`;
}

/* Botão de estoque do cartão: mostra quantos lançamentos já existem no contexto. */
function htmlBotaoDeEstoque(clienteId, tarefaId) {
  let total = 0;
  try {
    total = EstoqueIntegracao.contarMovimentosDoContexto(clienteId, tarefaId || '');
  } catch (erro) {
    total = 0;
  }
  const dica = total
    ? `Movimentar estoque desta ${tarefaId ? 'atividade' : 'instalação'} (${total} lançamento(s))`
    : `Movimentar estoque desta ${tarefaId ? 'atividade' : 'instalação'}`;
  return `<button type="button" onclick="event.stopPropagation();abrirModalMovimentacaoEstoque('${clienteId}','${tarefaId || ''}')" class="kb-note-btn ${total ? 'kb-stock-btn-on' : ''}" title="${escaparAtributo(dica)}"><i class="fa-solid fa-boxes-stacked"></i>${total ? `<span>${total}</span>` : ''}</button>`;
}

  return {
    templates: [], // markup dos modais e da tela de gerenciamento
    construirCartaoKanban,
    construirCartaoResumoInstalacao,
    construirCartaoTarefa,
    exibirAviso,
    htmlBotaoDeDatas,
    htmlBotaoDeEstoque,
    htmlBadgeTipoTarefa,
    htmlAcoesMoveis,
    htmlBotaoDeNota,
    htmlContadoresTarefas,
    abrirMenuCartao,
    fecharMenuCartao,
    htmlDatasDoCartao,
    htmlSeloPrioridade,
    htmlTarefasFilhas,
  };
})();
