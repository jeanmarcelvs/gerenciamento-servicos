/* =====================================================================
 * js/visao/gerenciamento.js
 * Visão — tela de gerenciamento
 * ---------------------------------------------------------------------
 * Formulário do registro: dados, datas por etapa, status, atividades,
 * observações, histórico de auditoria e markup da tela.
 * ===================================================================== */
Object.assign(Visao, (() => {
  'use strict';
  const { TIPOS_DE_TAREFA } = Constantes;
  const { escaparAtributo, formatarParaDDMMAAAA, obterDataHojeISO, obterHoraAgoraHHMM } = Util;
  const { normalizarTipoTarefa } = Modelo;
  const { alternarAba } = Visao;
  /* `renderizarHistoricoEstoqueGerenciamento` vive em visao/estoque.js, carregado
     depois deste arquivo: o wrapper resolve no momento da chamada. */
  const renderizarHistoricoEstoqueGerenciamento = (...args) => Visao.renderizarHistoricoEstoqueGerenciamento(...args);
  const estado = Estado;

function renderizarHistoricoAuditoria(entidade, containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';

  const historico = Array.isArray(entidade.history) ? entidade.history : [];

  if (historico.length === 0) {
    container.innerHTML = '<div class="text-xs text-zinc-400 italic p-2">Nenhum evento registrado no histórico.</div>';
    return;
  }

  historico.forEach(evt => {
    let classeIcone = 'fa-arrow-right text-zinc-500 bg-zinc-100';
    let badgeTipo = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-zinc-100 text-zinc-700">TRANSIÇÃO</span>`;

    if (evt.type === 'creation') {
      classeIcone = 'fa-plus text-blue-600 bg-blue-50';
      badgeTipo = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">CRIADO</span>`;
    } else if (evt.type === 'regression' || evt.type === 'reschedule') {
      classeIcone = 'fa-rotate-left text-amber-600 bg-amber-50';
      badgeTipo = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900"><i class="fa-solid fa-clock-rotate-left mr-1"></i>REAGENDADO / RECUO</span>`;
    } else if (evt.type === 'datefix') {
      classeIcone = 'fa-calendar-days text-rose-600 bg-rose-50';
      badgeTipo = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800"><i class="fa-solid fa-lock mr-1"></i>AJUSTE RETROATIVO DE DATAS</span>`;
    } else if (evt.type === 'correction') {
      classeIcone = 'fa-wand-magic-sparkles text-slate-600 bg-slate-50';
      badgeTipo = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800"><i class="fa-solid fa-wrench mr-1"></i>CORREÇÃO DE ERRO</span>`;
    } else if (evt.type === 'sync') {
      classeIcone = 'fa-arrows-rotate text-sky-600 bg-sky-50';
      badgeTipo = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-100 text-sky-900"><i class="fa-solid fa-arrows-rotate mr-1"></i>INSTALAÇÃO SINCRONIZADA</span>`;
    }

    const item = document.createElement('div');
    item.className = `flex items-start gap-2.5 text-xs p-2.5 rounded-lg border border-zinc-200 bg-white shadow-2xs ${
      evt.supersededByCorrection ? 'opacity-60' : ''
    }`;

    const deStatus = evt.fromStatus ? evt.fromStatus.toUpperCase() : '—';
    const paraStatus = evt.toStatus ? evt.toStatus.toUpperCase() : '—';

    item.innerHTML = `
      <div class="w-6 h-6 rounded-full flex items-center justify-center text-xs shrink-0 ${classeIcone}">
        <i class="fa-solid ${classeIcone.split(' ')[0]}"></i>
      </div>
      <div class="flex-1 min-w-0 space-y-1">
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="flex items-center gap-1.5 flex-wrap">
            ${badgeTipo}
            <span class="font-bold text-zinc-800 font-mono ${
              evt.supersededByCorrection ? 'line-through text-zinc-400' : ''
            }">${deStatus} ➔ ${paraStatus}</span>
            ${
              evt.supersededByCorrection
                ? '<span class="text-[10px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 px-1.5 py-0.5 rounded">Anulado por correção</span>'
                : ''
            }
          </div>
          <span class="font-mono text-[10px] text-zinc-400 text-right">${formatarParaDDMMAAAA(evt.date)} às ${evt.time}${
            evt.retroactive
              ? `<br><span class="text-rose-600 font-bold">RETROATIVO · efetivo em ${formatarParaDDMMAAAA(evt.effectiveDate)}${
                  evt.effectiveTime ? ' às ' + evt.effectiveTime : ''
                }</span>`
              : ''
          }</span>
        </div>
        ${
          evt.reason
            ? `<p class="text-zinc-600 font-medium"><i class="fa-regular fa-comment-dots mr-1 text-zinc-400"></i>${escaparAtributo(
                evt.reason
              )}</p>`
            : ''
        }
        ${
          evt.userNote
            ? `<p class="text-zinc-500 italic bg-zinc-50 p-1.5 rounded border border-zinc-100">${escaparAtributo(
                evt.userNote
              )}</p>`
            : ''
        }
      </div>
    `;
    container.appendChild(item);
  });
}

function sincronizarDatasFaseNaLinha(linha) {
  if (!linha) return;
  const seletorFase = linha.querySelector('.task-kstatus-select');
  const caixaConclusao = linha.querySelector('.task-status-checkbox');
  const entradaDataPrazo = linha.querySelector('.task-date-input');

  const entradaDataCadastro = linha.querySelector('.task-reg-date-input');
  const entradaDataAgendadaFase = linha.querySelector('.task-sched-phase-date-input');
  const entradaHoraAgendadaFase = linha.querySelector('.task-sched-phase-time-input');
  const entradaDataAndamento = linha.querySelector('.task-progress-date-input');
  const entradaHoraAndamento = linha.querySelector('.task-progress-time-input');
  const entradaDataConclusao = linha.querySelector('.task-done-date-input');
  const entradaHoraConclusao = linha.querySelector('.task-done-time-input');

  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();
  let fase = seletorFase ? seletorFase.value : 'ociosa';

  if (caixaConclusao && caixaConclusao.checked) {
    fase = 'concluida';
    if (seletorFase) seletorFase.value = 'concluida';
  }

  if (entradaDataCadastro && !entradaDataCadastro.value) {
    entradaDataCadastro.value = hojeISO;
  }

  if ((fase === 'agendada' || (entradaDataPrazo && entradaDataPrazo.value)) && entradaDataAgendadaFase && !entradaDataAgendadaFase.value) {
    entradaDataAgendadaFase.value = hojeISO;
    if (entradaHoraAgendadaFase && !entradaHoraAgendadaFase.value) {
      entradaHoraAgendadaFase.value = agoraHHMM;
    }
  }

  if (fase === 'andamento') {
    if (entradaDataAndamento && !entradaDataAndamento.value) {
      entradaDataAndamento.value = hojeISO;
    }
    if (entradaHoraAndamento && !entradaHoraAndamento.value) {
      entradaHoraAndamento.value = agoraHHMM;
    }
  }

  if (fase === 'concluida') {
    if (caixaConclusao) caixaConclusao.checked = true;
    if (entradaDataConclusao && !entradaDataConclusao.value) {
      entradaDataConclusao.value = hojeISO;
    }
    if (entradaHoraConclusao && !entradaHoraConclusao.value) {
      entradaHoraConclusao.value = agoraHHMM;
    }
  } else if (caixaConclusao) {
    caixaConclusao.checked = false;
  }
}

function renderizarLinhaTarefaGerenciamento(tarefa = {}) {
  const linha = document.createElement('div');
  const urgente = !!tarefa.isUrgent;
  const hojeISO = obterDataHojeISO();

  const tipoTarefa = normalizarTipoTarefa(tarefa.type);
  const opcoesTipoTarefa = TIPOS_DE_TAREFA.map(
    item => `<option value="${item.key}" ${tipoTarefa === item.key ? 'selected' : ''}>${escaparAtributo(item.label)}</option>`
  ).join('');
  const dataCadastro = tarefa.registrationDate || hojeISO;
  const horaCadastro = tarefa.registrationTime || '';
  const dataAgendadaFase = tarefa.scheduledAtDate || (tarefa.scheduledDate ? dataCadastro : '');
  const horaAgendadaFase = tarefa.scheduledAtTime || '';
  const dataAndamento = tarefa.inProgressDate || tarefa.startDate || '';
  const horaAndamento = tarefa.inProgressTime || tarefa.startTime || '';
  const dataConclusao = tarefa.completionDate || '';
  const horaConclusao = tarefa.completionTime || '';

  linha.className = `task-mgmt-row p-3.5 rounded-lg border space-y-3 shadow-2xs transition-all ${
    urgente ? 'bg-rose-50/70 border-rose-400 ring-1 ring-rose-300' : 'bg-white border-zinc-200'
  }`;

  const idTarefa = tarefa.id || 't_' + Math.random().toString(36).slice(2, 8);
  linha.dataset.taskId = idTarefa;
  linha.dataset.type = tipoTarefa;
  linha.dataset.isUrgent = urgente ? 'true' : 'false';
  linha.dataset.priorityRank = String(tarefa.priorityRank || 0);
  linha.dataset.regDate = dataCadastro;
  linha.dataset.regTime = horaCadastro;
  linha.dataset.scheduledAtDate = dataAgendadaFase;
  linha.dataset.scheduledAtTime = horaAgendadaFase;
  linha.dataset.inProgressDate = dataAndamento;
  linha.dataset.inProgressTime = horaAndamento;
  linha.dataset.startDate = dataAndamento;
  linha.dataset.startTime = horaAndamento;
  linha.dataset.completionDate = dataConclusao;
  linha.dataset.completionTime = horaConclusao;

  const concluida = tarefa.status === 'completed';
  const fase = tarefa.kanbanStatus || (concluida ? 'concluida' : tarefa.scheduledDate ? 'agendada' : 'ociosa');

  linha.innerHTML = `
    <div class="flex items-start gap-3">
      <input type="checkbox" class="task-status-checkbox mt-1.5 w-4 h-4 text-zinc-900 rounded border-zinc-300 focus:ring-zinc-400/30" ${
        concluida ? 'checked' : ''
      }>
      <div class="flex-1 space-y-2.5">
        <div class="flex items-center gap-2">
          ${
            tarefa.code
              ? `<span class="font-mono text-xs bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700">${tarefa.code}</span>`
              : ''
          }
          <input type="text" class="task-text-input w-full font-bold text-zinc-800 text-sm border-0 border-b border-zinc-200 px-0 py-1 focus:ring-0 focus:border-brand bg-transparent" value="${escaparAtributo(
            tarefa.text || ''
          )}" placeholder="Descrição detalhada da atividade">

          <button type="button" onclick="alternarUrgenciaTarefa(this)" class="task-urgent-btn text-xs px-2 py-1 rounded font-bold transition-all shrink-0 flex items-center ${
            urgente
              ? 'bg-rose-600 text-white shadow-xs'
              : 'bg-zinc-100 text-zinc-500 hover:bg-rose-100 hover:text-rose-700'
          }" title="Alternar Caráter de Urgência">
            <i class="fa-solid fa-triangle-exclamation mr-1"></i> ${urgente ? 'URGENTE' : 'Prioridade'}
          </button>
          ${tarefa.id ? (() => {
            let total = 0;
            try { total = EstoqueIntegracao.contarMovimentosDoContexto(estado.idClienteAtivo, tarefa.id); } catch (_) { total = 0; }
            return `<button type="button" onclick="abrirModalMovimentacaoEstoque('${estado.idClienteAtivo || ''}','${tarefa.id}')" class="text-xs px-2 py-1 rounded font-bold transition-all shrink-0 flex items-center ${total ? 'bg-zinc-100 text-zinc-700 border border-zinc-300' : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-700'}" title="Movimentar estoque desta atividade (${total} lançamento(s))">
              <i class="fa-solid fa-boxes-stacked mr-1"></i> Estoque${total ? ' ' + total : ''}
            </button>`;
          })() : ''}
        </div>

        <input type="text" class="task-note-input w-full text-xs text-zinc-500 border-0 border-b border-zinc-100 px-0 py-1 focus:ring-0 focus:border-zinc-300 bg-transparent" value="${escaparAtributo(
          tarefa.note || ''
        )}" placeholder="Nota adicional de engenharia/serviço (opcional)">

        <div class="flex items-center gap-3 pt-1 flex-wrap">
          <div class="flex items-center gap-1.5 text-xs text-zinc-600">
            <span class="font-semibold text-zinc-500"><i class="fa-solid fa-tag mr-1 text-zinc-400"></i>Tipo:</span>
            <select class="task-type-select text-xs border border-zinc-300 rounded p-1.5 bg-zinc-50 font-bold">${opcoesTipoTarefa}</select>
          </div>
          <div class="flex items-center gap-1.5 text-xs text-zinc-600">
            <span class="font-semibold text-zinc-500">Agendado para:</span>
            <input type="date" class="task-date-input text-xs font-mono border border-zinc-200 rounded p-1 bg-zinc-50" value="${escaparAtributo(
              tarefa.scheduledDate || ''
            )}">
          </div>
          <div class="flex items-center gap-1.5 text-xs text-zinc-600">
            <i class="fa-regular fa-clock text-zinc-400"></i>
            <input type="time" class="task-time-input text-xs font-mono border border-zinc-200 rounded p-1 bg-zinc-50" value="${escaparAtributo(
              tarefa.scheduledTime || ''
            )}">
          </div>
          <select class="task-kstatus-select text-xs border border-zinc-300 rounded p-1.5 ml-auto font-bold bg-zinc-50">
            <option value="ociosa" ${fase === 'ociosa' ? 'selected' : ''}>A Fazer / Ociosa</option>
            <option value="agendada" ${fase === 'agendada' ? 'selected' : ''}>Agendada</option>
            <option value="andamento" ${fase === 'andamento' ? 'selected' : ''}>Em Execução (Andamento)</option>
            <option value="concluida" ${fase === 'concluida' ? 'selected' : ''}>Finalizada (Concluída)</option>
          </select>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-zinc-100 text-[11px]">
          <div class="p-2 rounded bg-zinc-50 border border-zinc-200 space-y-1">
            <span class="font-bold text-zinc-600 uppercase block">1. Cadastro (Ociosa)</span>
            <div class="flex items-center gap-1">
              <input type="date" class="task-reg-date-input font-mono text-[11px] border border-zinc-200 rounded px-1.5 py-0.5 bg-white w-full" value="${escaparAtributo(
                dataCadastro
              )}">
              <input type="time" class="task-reg-time-input font-mono text-[11px] border border-zinc-200 rounded px-1 py-0.5 bg-white" value="${escaparAtributo(
                horaCadastro
              )}">
            </div>
          </div>

          <div class="p-2 rounded bg-white border border-zinc-200 border-l-2 border-l-slate-400 space-y-1">
            <span class="font-bold text-slate-700 uppercase block">2. Entrou em Agendada</span>
            <div class="flex items-center gap-1">
              <input type="date" class="task-sched-phase-date-input font-mono text-[11px] border border-slate-200 rounded px-1.5 py-0.5 bg-white w-full" value="${escaparAtributo(
                dataAgendadaFase
              )}">
              <input type="time" class="task-sched-phase-time-input font-mono text-[11px] border border-slate-200 rounded px-1 py-0.5 bg-white" value="${escaparAtributo(
                horaAgendadaFase
              )}">
            </div>
          </div>

          <div class="p-2 rounded bg-white border border-zinc-200 border-l-2 border-l-blue-500 space-y-1">
            <span class="font-bold text-blue-700 uppercase block">3. Entrou em Andamento</span>
            <div class="flex items-center gap-1">
              <input type="date" class="task-progress-date-input font-mono text-[11px] border border-blue-200 rounded px-1.5 py-0.5 bg-white w-full" value="${escaparAtributo(
                dataAndamento
              )}">
              <input type="time" class="task-progress-time-input font-mono text-[11px] border border-blue-200 rounded px-1 py-0.5 bg-white" value="${escaparAtributo(
                horaAndamento
              )}">
            </div>
          </div>

          <div class="p-2 rounded bg-white border border-zinc-200 border-l-2 border-l-emerald-500 space-y-1">
            <span class="font-bold text-emerald-700 uppercase block">4. Concluída</span>
            <div class="flex items-center gap-1">
              <input type="date" class="task-done-date-input font-mono text-[11px] border border-emerald-200 rounded px-1.5 py-0.5 bg-white w-full" value="${escaparAtributo(
                dataConclusao
              )}">
              <input type="time" class="task-done-time-input font-mono text-[11px] border border-emerald-200 rounded px-1 py-0.5 bg-white" value="${escaparAtributo(
                horaConclusao
              )}">
            </div>
          </div>
        </div>

        <div class="pt-2">
          <details class="text-xs text-zinc-500">
            <summary class="cursor-pointer font-bold hover:text-zinc-800 select-none flex items-center gap-1">
              <i class="fa-solid fa-clock-rotate-left text-zinc-400"></i> Histórico de Movimentações da Tarefa (${
                (tarefa.history || []).length
              })
            </summary>
            <div class="mt-2 space-y-2 max-h-48 overflow-y-auto pr-1" id="task-history-${idTarefa}"></div>
          </details>
        </div>
      </div>
      <button onclick="this.closest('.task-mgmt-row').remove()" class="text-zinc-400 hover:text-rose-600 shrink-0 p-1 transition-colors" title="Excluir tarefa"><i class="fa-solid fa-trash-can"></i></button>
    </div>
  `;

  setTimeout(() => {
    renderizarHistoricoAuditoria(tarefa, `task-history-${idTarefa}`);
  }, 50);

  const seletorFase = linha.querySelector('.task-kstatus-select');
  const caixaConclusao = linha.querySelector('.task-status-checkbox');
  const entradaDataPrazo = linha.querySelector('.task-date-input');

  if (seletorFase) {
    seletorFase.addEventListener('change', () => sincronizarDatasFaseNaLinha(linha));
  }
  if (caixaConclusao) {
    caixaConclusao.addEventListener('change', () => {
      if (seletorFase) {
        if (caixaConclusao.checked) {
          seletorFase.value = 'concluida';
        } else if (seletorFase.value === 'concluida') {
          seletorFase.value = entradaDataPrazo && entradaDataPrazo.value ? 'agendada' : 'ociosa';
        }
      }
      sincronizarDatasFaseNaLinha(linha);
    });
  }
  if (entradaDataPrazo) {
    entradaDataPrazo.addEventListener('change', () => {
      if (entradaDataPrazo.value && seletorFase && seletorFase.value === 'ociosa') {
        seletorFase.value = 'agendada';
      }
      sincronizarDatasFaseNaLinha(linha);
    });
  }

  return linha;
}

function alternarUrgenciaTarefa(botao) {
  const linha = botao.closest('.task-mgmt-row');
  if (!linha) return;

  const urgenteAgora = linha.dataset.isUrgent === 'true';
  const novoEstadoUrgente = !urgenteAgora;

  linha.dataset.isUrgent = novoEstadoUrgente ? 'true' : 'false';
  if (!novoEstadoUrgente) linha.dataset.priorityRank = '0';

  if (novoEstadoUrgente) {
    linha.className =
      'task-mgmt-row p-3.5 rounded-lg border space-y-3 shadow-2xs transition-all bg-rose-50/70 border-rose-400 ring-1 ring-rose-300';
    botao.className =
      'task-urgent-btn text-xs px-2 py-1 rounded font-bold transition-all shrink-0 flex items-center bg-rose-600 text-white shadow-xs';
    botao.innerHTML = `<i class="fa-solid fa-triangle-exclamation mr-1"></i> URGENTE`;
  } else {
    linha.className = 'task-mgmt-row p-3.5 rounded-lg border space-y-3 shadow-2xs transition-all bg-white border-zinc-200';
    botao.className =
      'task-urgent-btn text-xs px-2 py-1 rounded font-bold transition-all shrink-0 flex items-center bg-zinc-100 text-zinc-500 hover:bg-rose-100 hover:text-rose-700';
    botao.innerHTML = `<i class="fa-solid fa-triangle-exclamation mr-1"></i> Prioridade`;
  }
}

function adicionarTarefaGerenciamento() {
  const container = document.getElementById('management-tasks-list');
  if (!container) return;
  const linha = renderizarLinhaTarefaGerenciamento({});
  // Nova atividade no topo da lista, para ficar visível sem precisar rolar até o final
  container.insertBefore(linha, container.firstChild);
  linha.classList.add('ring-2', 'ring-brand/40', 'rounded-lg');
  setTimeout(() => linha.classList.remove('ring-2', 'ring-brand/40'), 1800);
  if (typeof linha.scrollIntoView === 'function') linha.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const campoTexto = linha.querySelector('.task-text-input');
  if (campoTexto) campoTexto.focus({ preventScroll: true });
}

// Última linha de tarefa renderizada para receber o destaque do cartão clicado.
let linhaTarefaDestacada = null;

function abrirTelaGerenciamento(clienteId, idTarefaDestaque = null) {
  estado.idClienteAtivo = clienteId;
  const cliente = estado.dadosClientes.find(c => c.id === clienteId);
  if (!cliente) return;

  const subtitulo = document.getElementById('manage-client-subtitle');
  if (subtitulo) {
    const localResumo = [cliente.building, cliente.address, cliente.postalCode].filter(Boolean).join(' · ');
    subtitulo.textContent = `Código: [${cliente.code || 'N/A'}] | ${localResumo || 'Local não informado'}`;
  }

  const entradaNome = document.getElementById('edit-client-name');
  if (entradaNome) entradaNome.value = cliente.name || '';

  const entradaLocal = document.getElementById('edit-client-building');
  if (entradaLocal) entradaLocal.value = cliente.building || '';

  const definirValorContato = (id, valor) => {
    const elemento = document.getElementById(id);
    if (elemento) elemento.value = valor || '';
  };
  definirValorContato('edit-client-cpf', cliente.cpf);
  definirValorContato('edit-client-phone', cliente.phone);
  definirValorContato('edit-client-email', cliente.email);
  definirValorContato('edit-client-address', cliente.address);
  definirValorContato('edit-client-postal-code', cliente.postalCode);
  definirValorContato('edit-client-reference', cliente.reference);

  const seletorTipo = document.getElementById('edit-client-type');
  if (seletorTipo) seletorTipo.value = cliente.recordType || 'obra';

  const caixaUrgente = document.getElementById('edit-client-urgent');
  if (caixaUrgente) caixaUrgente.checked = !!cliente.isUrgent;

  const entradaDataCadastro = document.getElementById('edit-registration-date');
  const entradaHoraCadastro = document.getElementById('edit-registration-time');
  if (entradaDataCadastro) entradaDataCadastro.value = cliente.registrationDate || '';
  if (entradaHoraCadastro) entradaHoraCadastro.value = cliente.registrationTime || '';

  const definirValor = (id, valor) => {
    const elemento = document.getElementById(id);
    if (elemento) elemento.value = valor || '';
  };

  definirValor('edit-scheduled-date', cliente.scheduledDate);
  definirValor('edit-scheduled-time', cliente.scheduledTime);
  definirValor('edit-deadline-date', cliente.deadlineDate);
  definirValor('edit-deadline-time', cliente.deadlineTime);
  definirValor('edit-start-date', cliente.startDate);
  definirValor('edit-start-time', cliente.startTime);
  definirValor('edit-completion-date', cliente.completionDate);
  definirValor('edit-completion-time', cliente.completionTime);
  definirValor('edit-cancellation-date', cliente.cancellationDate);
  definirValor('edit-cancellation-time', cliente.cancellationTime);

  atualizarStatusNaTela(cliente);
  renderizarObservacoesGerenciamento(cliente);
  renderizarHistoricoAuditoria(cliente, 'management-client-history-list');
  renderizarHistoricoEstoqueGerenciamento(cliente);

  const containerTarefas = document.getElementById('management-tasks-list');
  if (containerTarefas) {
    containerTarefas.innerHTML = '';

    const tarefasOrdenadas = [...(cliente.tasks || [])].sort((a, b) => {
      if (idTarefaDestaque) {
        if (a.id === idTarefaDestaque) return -1;
        if (b.id === idTarefaDestaque) return 1;
      }
      const concluidaA = a.status === 'completed';
      const concluidaB = b.status === 'completed';
      if (concluidaA === concluidaB) return 0;
      return concluidaA ? 1 : -1;
    });

    let linhaDestaque = null;
    tarefasOrdenadas.forEach(tarefa => {
      const linha = renderizarLinhaTarefaGerenciamento(tarefa);
      if (tarefa.id === idTarefaDestaque) linhaDestaque = linha;
      containerTarefas.appendChild(linha);
    });
    linhaTarefaDestacada = linhaDestaque;
  }

  alternarAba('manage');
  destacarAlvoDoCartao(idTarefaDestaque);
}

/* Realce temporário do item que originou o clique: a tarefa exata (quando o
   cartão é de tarefa) ou o bloco de informações principais do registro. */
function limparDestaquesDoGerenciamento() {
  document.querySelectorAll('.linha-destacada').forEach(el => el.classList.remove('linha-destacada'));
  document.querySelectorAll('.campo-destacado').forEach(el => el.classList.remove('campo-destacado'));
}

function destacarAlvoDoCartao(idTarefaDestaque) {
  limparDestaquesDoGerenciamento();
  if (idTarefaDestaque && linhaTarefaDestacada) {
    const linha = linhaTarefaDestacada;
    linha.classList.add('linha-destacada');
    setTimeout(() => {
      linha.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return;
  }
  const campoNome = document.getElementById('edit-client-name');
  if (campoNome) {
    campoNome.classList.add('campo-destacado');
    setTimeout(() => {
      campoNome.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
  }
}

function atualizarCamposGerenciamentoCliente(cliente) {
  if (estado.idClienteAtivo !== cliente.id) return;
  const aba = document.getElementById('tab-content-manage');
  if (!aba || aba.classList.contains('hidden')) return;
  const definir = (id, valor) => {
    const elemento = document.getElementById(id);
    if (elemento) elemento.value = valor || '';
  };
  definir('edit-scheduled-date', cliente.scheduledDate);
  definir('edit-scheduled-time', cliente.scheduledTime);
  definir('edit-start-date', cliente.startDate);
  definir('edit-start-time', cliente.startTime);
  definir('edit-completion-date', cliente.completionDate);
  definir('edit-completion-time', cliente.completionTime);
  atualizarStatusNaTela(cliente);
  renderizarHistoricoAuditoria(cliente, 'management-client-history-list');
}

function atualizarStatusNaTela(cliente) {
  const status = cliente.installationStatus || 'ociosa';
  ['ociosa', 'agendada', 'andamento', 'concluida', 'cancelada'].forEach(chave => {
    const botao = document.getElementById('inst-status-' + chave);
    if (botao) {
      botao.className =
        chave === status
          ? 'p-3 text-xs font-bold rounded-lg border text-center transition-all shadow-sm ' +
            ({
              ociosa: 'bg-amber-50 text-amber-800 border-amber-400 ring-1 ring-amber-400',
              agendada: 'bg-slate-50 text-slate-800 border-slate-400 ring-1 ring-slate-400',
              andamento: 'bg-blue-50 text-blue-800 border-blue-400 ring-1 ring-blue-400',
              concluida: 'bg-emerald-50 text-emerald-800 border-emerald-400 ring-1 ring-emerald-400',
              cancelada: 'bg-zinc-100 text-zinc-600 border-zinc-400 ring-1 ring-zinc-300'
            }[chave] || 'bg-zinc-900 text-white')
          : 'p-3 text-xs font-bold rounded-lg border text-center transition-all bg-white text-zinc-700 hover:bg-zinc-50 shadow-2xs';
    }
  });
}

function renderizarObservacoesGerenciamento(cliente) {
  const container = document.getElementById('management-observations-list');
  if (!container) return;
  container.innerHTML = '';
  (cliente.observations || []).forEach(obs => {
    const linha = document.createElement('div');
    linha.className = 'flex items-center gap-3.5 p-3.5 bg-white rounded-lg border border-zinc-200 text-sm obs-mgmt-row shadow-2xs';
    linha.innerHTML = `
      <i class="fa-solid fa-comment-dots text-zinc-400 text-base"></i>
      <input type="text" class="obs-text w-full text-sm bg-transparent focus:outline-none" value="${escaparAtributo(
        obs.text
      )}">
      <button onclick="this.closest('.obs-mgmt-row').remove()" class="text-zinc-400 hover:text-rose-600 p-1.5"><i class="fa-solid fa-xmark text-lg"></i></button>
    `;
    container.appendChild(linha);
  });
}

function adicionarObservacaoGerenciamento() {
  const container = document.getElementById('management-observations-list');
  if (!container) return;

  const linha = document.createElement('div');
  linha.className = 'flex items-center gap-3.5 p-3.5 bg-white rounded-lg border border-zinc-200 text-sm obs-mgmt-row shadow-2xs';
  linha.innerHTML = `
    <i class="fa-solid fa-comment-dots text-zinc-400 text-base"></i>
    <input type="text" class="obs-text w-full text-sm bg-transparent focus:outline-none" placeholder="Nova observação...">
    <button onclick="this.closest('.obs-mgmt-row').remove()" class="text-zinc-400 hover:text-rose-600 p-1.5"><i class="fa-solid fa-xmark text-lg"></i></button>
  `;
  container.appendChild(linha);
}



/* =====================================================================
 * js/templates/tab-manage.js
 * Template — Tela de gerenciamento do registro
 * ---------------------------------------------------------------------
 * Formulário completo de edição (dados, datas, status, atividades, observações e exclusão).
 * Markup movido do index.html sem alteração: os IDs são contrato com
 * o JS (data-* são acrescentados, IDs nunca).
 * ===================================================================== */
Visao.templates.push({
  alvo: '#tab-content-manage',
  modo: 'innerHTML',
  id: 'tab-manage',
  html: `
      <div class="bg-white p-5 sm:p-6 rounded-xl border border-zinc-200 shadow-sm space-y-6">
        
        <!-- Cabeçalho de Gerenciamento -->
        <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-zinc-200 pb-4">
          <div>
            <h2 class="text-lg font-bold text-zinc-900 flex items-center">
              <i class="fa-solid fa-screwdriver-wrench text-zinc-400 mr-2"></i> Gerenciamento do Registro
            </h2>
            <p id="manage-client-subtitle" class="text-xs text-zinc-500 mt-0.5">Local / Edifício: —</p>
          </div>
          <!-- Botão de Voltar e Alternar Urgência Global -->
          <div class="flex items-center gap-2">
            <button type="button" onclick="const cb = document.getElementById('edit-client-urgent'); cb.checked = !cb.checked;" class="px-3 py-2 rounded-lg text-xs font-bold border border-rose-300 text-rose-700 bg-rose-50 hover:bg-rose-100 transition-all flex items-center shadow-2xs" title="Alternar Urgência Global do Registro">
              <i class="fa-solid fa-triangle-exclamation mr-1.5 text-rose-600"></i> Alternar Urgência Global
            </button>
            <button type="button" onclick="fecharTelaGerenciamento()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-xs font-semibold px-3.5 py-2 rounded-lg transition-all flex items-center">
              <i class="fa-solid fa-arrow-left mr-1.5"></i> Voltar à Lista
            </button>
          </div>
        </div>

        <!-- Seção 1: Dados Principais do Cadastro -->
        <div class="space-y-3">
          <h3 class="text-xs font-bold text-zinc-500 uppercase tracking-wider"><i class="fa-solid fa-id-card mr-1.5 text-zinc-400"></i> Informações Principais</h3>
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div class="md:col-span-2">
              <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Nome / Título *</label>
              <input type="text" id="edit-client-name" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
            </div>
            <div>
              <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Classificação do Registro</label>
              <select id="edit-client-type" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
                <option value="obra">Obra (Instalação de Cliente)</option>
                <option value="interno">Serviço Interno (Oficina/Manutenção)</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">CPF</label>
              <input type="text" id="edit-client-cpf" inputmode="numeric" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
            </div>
            <div>
              <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Telefone</label>
              <input type="tel" id="edit-client-phone" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
            </div>
            <div>
              <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">E-mail</label>
              <input type="email" id="edit-client-email" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
            </div>
            <div class="md:col-span-2">
              <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Endereço</label>
              <input type="text" id="edit-client-address" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
            </div>
            <div>
              <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Local / Edifício / Clínica</label>
              <input type="text" id="edit-client-building" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
            </div>
            <div>
              <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">CEP</label>
              <input type="text" id="edit-client-postal-code" inputmode="numeric" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
            </div>
            <div class="md:col-span-2">
              <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Ponto de Referência</label>
              <input type="text" id="edit-client-reference" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
            </div>
          </div>
          <!-- Checkbox de Urgência na Tela de Gerenciamento -->
          <div class="flex items-center space-x-2 pt-2">
            <input type="checkbox" id="edit-client-urgent" class="w-4 h-4 accent-rose-600 rounded border-zinc-300 cursor-pointer">
            <label for="edit-client-urgent" class="text-xs font-bold text-rose-700 uppercase cursor-pointer flex items-center">
              <i class="fa-solid fa-triangle-exclamation mr-1.5 text-rose-600"></i> Marcar como Caráter de Urgência (Alta Prioridade)
            </label>
          </div>
        </div>

        <!-- Seção 2: Datas de Controle (agendado, prazo de conclusão, execução) -->
        <div class="space-y-3 pt-3 border-t border-zinc-100">
          <h3 class="text-xs font-bold text-zinc-500 uppercase tracking-wider"><i class="fa-solid fa-calendar-days mr-1.5 text-zinc-400"></i> Cronograma e Datas</h3>
          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div class="p-3 bg-white rounded-lg border border-zinc-200 border-l-4 border-l-zinc-300 space-y-2">
              <span class="text-[11px] font-bold text-zinc-600 uppercase block">Cadastro</span>
              <div class="grid grid-cols-2 gap-1.5">
                <input type="date" id="edit-registration-date" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
                <input type="time" id="edit-registration-time" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
              </div>
            </div>
            <div class="p-3 bg-white rounded-lg border border-zinc-200 border-l-2 border-l-slate-400 space-y-2">
              <span class="text-[11px] font-bold text-zinc-600 uppercase block" title="Data marcada para a execução do serviço"><i class="fa-solid fa-calendar-check mr-1"></i> Agendado para</span>
              <div class="grid grid-cols-2 gap-1.5">
                <input type="date" id="edit-scheduled-date" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
                <input type="time" id="edit-scheduled-time" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
              </div>
            </div>
            <div class="p-3 bg-white rounded-lg border border-zinc-200 border-l-2 border-l-amber-500 space-y-2">
              <span class="text-[11px] font-bold text-zinc-600 uppercase block" title="Alvo de conclusão (opcional). Não é a data agendada."><i class="fa-solid fa-flag-checkered mr-1"></i> Prazo de conclusão</span>
              <div class="grid grid-cols-2 gap-1.5">
                <input type="date" id="edit-deadline-date" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
                <input type="time" id="edit-deadline-time" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
              </div>
            </div>
            <div class="p-3 bg-white rounded-lg border border-zinc-200 border-l-2 border-l-blue-500 space-y-2">
              <span class="text-[11px] font-bold text-zinc-600 uppercase block"><i class="fa-solid fa-play mr-1"></i> Início</span>
              <div class="grid grid-cols-2 gap-1.5">
                <input type="date" id="edit-start-date" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
                <input type="time" id="edit-start-time" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
              </div>
            </div>
            <div class="p-3 bg-white rounded-lg border border-zinc-200 border-l-2 border-l-emerald-500 space-y-2">
              <span class="text-[11px] font-bold text-zinc-600 uppercase block"><i class="fa-solid fa-check mr-1"></i> Conclusão</span>
              <div class="grid grid-cols-2 gap-1.5">
                <input type="date" id="edit-completion-date" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
                <input type="time" id="edit-completion-time" class="text-xs font-mono border border-zinc-300 rounded px-2 py-1.5 bg-white w-full">
              </div>
            </div>
          </div>
        </div>

        <!-- Seção 3: Status Operacional -->
        <div class="space-y-3 pt-3 border-t border-zinc-100">
          <h3 class="text-xs font-bold text-zinc-500 uppercase tracking-wider"><i class="fa-solid fa-gauge-high mr-1.5 text-zinc-400"></i> Status Operacional</h3>
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <button type="button" onclick="definirStatusInstalacaoRapido('ociosa')" id="inst-status-ociosa" class="p-3 text-xs font-bold rounded-lg border text-center transition-all bg-white text-zinc-700 hover:bg-zinc-50 shadow-2xs">Requer Agendamento</button>
            <button type="button" onclick="definirStatusInstalacaoRapido('agendada')" id="inst-status-agendada" class="p-3 text-xs font-bold rounded-lg border text-center transition-all bg-white text-zinc-700 hover:bg-zinc-50 shadow-2xs">Agendada</button>
            <button type="button" onclick="definirStatusInstalacaoRapido('andamento')" id="inst-status-andamento" class="p-3 text-xs font-bold rounded-lg border text-center transition-all bg-white text-zinc-700 hover:bg-zinc-50 shadow-2xs">Em Andamento</button>
            <button type="button" onclick="definirStatusInstalacaoRapido('concluida')" id="inst-status-concluida" class="p-3 text-xs font-bold rounded-lg border text-center transition-all bg-white text-zinc-700 hover:bg-zinc-50 shadow-2xs">Concluída</button>
            <button type="button" onclick="definirStatusInstalacaoRapido('cancelada')" id="inst-status-cancelada" class="p-3 text-xs font-bold rounded-lg border text-center transition-all bg-white text-zinc-700 hover:bg-zinc-50 shadow-2xs">Cancelada</button>
          </div>
        </div>

        <!-- Seção 4: Atividades e Checklist de Campo -->
        <div class="space-y-3 pt-3 border-t border-zinc-100">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-bold text-zinc-500 uppercase tracking-wider flex items-center">
              <i class="fa-solid fa-list-check mr-1.5 text-zinc-400"></i> Atividades e Checklist de Campo (Com Notas por Tarefa)
            </h3>
            <button type="button" onclick="adicionarTarefaGerenciamento()" class="bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-all flex items-center shadow-2xs">
              <i class="fa-solid fa-plus mr-1.5"></i> Nova Atividade
            </button>
          </div>
          <div id="management-tasks-list" class="space-y-3">
            <!-- Renderizado via JS -->
          </div>
        </div>

        <!-- Seção 5: Estoque e Materiais (instalação + atividades) -->
        <div class="space-y-3 pt-3 border-t border-zinc-100">
          <div id="management-stock-area"></div>
        </div>

        <!-- Seção 6: Observações Gerais do Cadastro -->
        <div class="space-y-3 pt-3 border-t border-zinc-100">
          <div class="flex items-center justify-between">
            <h3 class="text-xs font-bold text-zinc-500 uppercase tracking-wider flex items-center">
              <i class="fa-solid fa-comment-dots mr-1.5 text-zinc-400"></i> Observações Gerais e Histórico
            </h3>
            <button type="button" onclick="adicionarObservacaoGerenciamento()" class="bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-all flex items-center shadow-2xs">
              <i class="fa-solid fa-plus mr-1.5"></i> Adicionar Observação
            </button>
          </div>
          <div id="management-observations-list" class="space-y-2.5">
            <!-- Renderizado via JS -->
          </div>
        </div>

        <!-- Seção 7: ZONA DE EXCLUSÃO SEGURA (Isolada no Rodapé da Tela) -->
        <div class="pt-8 border-t-2 border-dashed border-rose-200 mt-10">
          <div class="bg-rose-50/70 border border-rose-200 p-4 rounded-xl flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <h4 class="font-bold text-xs text-rose-900 uppercase tracking-wider flex items-center">
                <i class="fa-solid fa-triangle-exclamation mr-2 text-rose-600"></i> Zona de Exclusão do Registro
              </h4>
              <p class="text-xs text-rose-700/80 mt-0.5">Esta ação é irreversível e removerá permanentemente o cadastro e seu histórico.</p>
            </div>
            <button type="button" onclick="excluirClientePeloGerenciamento()" class="shrink-0 bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold px-4 py-2.5 rounded-lg transition-all shadow-xs flex items-center">
              <i class="fa-solid fa-trash-can mr-2"></i> Excluir Definitivamente
            </button>
          </div>
        </div>

      </div>

      <!-- BARRA DE AÇÕES FLUTUANTE/FIXA INFERIOR (COM BOTÃO SALVAR ISOLADO) -->
      <div class="sticky bottom-4 z-20 bg-white/90 backdrop-blur-md text-zinc-800 px-6 py-4 rounded-2xl border border-zinc-200 shadow-xl flex flex-wrap items-center justify-between gap-4">
        <div class="flex items-center space-x-2 text-xs text-zinc-500">
          <i class="fa-solid fa-circle-info text-amber-500"></i>
          <span>Todas as alterações pendentes devem ser salvas antes de sair.</span>
        </div>
        <div class="flex items-center space-x-3 w-full sm:w-auto justify-end">
          <button type="button" onclick="salvarEFecharTelaGerenciamento()" class="w-full sm:w-auto bg-zinc-900 hover:bg-zinc-700 text-white font-semibold px-8 py-3 rounded-full shadow-sm transition-all flex items-center justify-center text-base cursor-pointer">
            <i class="fa-solid fa-floppy-disk mr-2"></i> Salvar Alterações
          </button>
        </div>
      </div>
`
});

  return {
    abrirTelaGerenciamento,
    adicionarObservacaoGerenciamento,
    adicionarTarefaGerenciamento,
    alternarUrgenciaTarefa,
    atualizarCamposGerenciamentoCliente,
    atualizarStatusNaTela,
    renderizarHistoricoAuditoria,
    renderizarLinhaTarefaGerenciamento,
    renderizarObservacoesGerenciamento,
    sincronizarDatasFaseNaLinha,
  };
})());
