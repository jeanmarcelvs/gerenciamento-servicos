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
            </button>
            <button type="button" onclick="abrirModalFotosTarefa('${tarefa.id}')" class="fotos-task-btn text-xs px-2 py-1 rounded font-bold transition-all shrink-0 flex items-center bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-zinc-800" title="Fotos desta atividade">
              <i class="fa-solid fa-camera mr-1"></i> Fotos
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
  const titulo = document.getElementById('manage-client-title');
  if (titulo) titulo.textContent = cliente.name || 'Gerenciamento do registro';

  /* Padrão de divulgação progressiva: Resumo e Tarefas abertos, o resto
     recolhido. A escolha do usuário não é persistida entre aberturas. */
  document.querySelectorAll('#tab-content-manage .mgmt-sec').forEach(secao => {
    secao.open = secao.getAttribute('data-default-open') === 'true';
  });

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
  const status = (typeof Modelo !== 'undefined' && Modelo && typeof Modelo.obterStatusPorTarefas === 'function')
    ? Modelo.obterStatusPorTarefas(cliente)
    : (cliente.installationStatus || 'ociosa');
  ['ociosa', 'agendada', 'andamento', 'concluida', 'cancelada'].forEach(chave => {
    const botao = document.getElementById('inst-status-' + chave);
    if (botao) {
      botao.className =
        'mgmt-status-btn ' +
        (chave === status ? 'mgmt-status-btn-ativo mgmt-status-' + chave : '');
      botao.setAttribute('aria-pressed', String(chave === status));
    }
  });

  const selo = document.getElementById('manage-status-pill');
  if (selo) {
    const rotulos = {
      ociosa: 'Requer agendamento',
      agendada: 'Agendada',
      andamento: 'Em andamento',
      concluida: 'Concluída',
      cancelada: 'Cancelada'
    };
    selo.className = 'mgmt-status-pill mgmt-status-' + status;
    selo.textContent = rotulos[status] || status;
  }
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
      <div class="mgmt-shell">

        <!-- Cabeçalho enxuto e fixo: identidade + estado + ações principais -->
        <div class="mgmt-head">
          <div class="mgmt-head-top">
            <button type="button" onclick="fecharTelaGerenciamento()" class="mgmt-back" aria-label="Voltar à lista">
              <i class="fa-solid fa-arrow-left"></i>
            </button>
            <div class="mgmt-head-id">
              <h2 id="manage-client-title" class="mgmt-title">Gerenciamento do registro</h2>
              <p id="manage-client-subtitle" class="mgmt-subtitle">Local / Edifício: —</p>
            </div>
          </div>
          <div class="mgmt-head-actions">
            <button type="button" onclick="const cb = document.getElementById('edit-client-urgent'); cb.checked = !cb.checked; cb.dispatchEvent(new Event('change'));"
                    class="mgmt-btn mgmt-btn-urgent" title="Alternar urgência global do registro">
              <i class="fa-solid fa-triangle-exclamation"></i><span>Urgência</span>
            </button>
            <button type="button" onclick="abrirModalFotosCliente()" class="mgmt-btn mgmt-btn-soft" title="Fotos gerais do serviço/cliente">
              <i class="fa-solid fa-camera"></i><span>Fotos</span>
            </button>
            <button type="button" onclick="salvarEFecharTelaGerenciamento()" class="mgmt-btn mgmt-btn-primary">
              <i class="fa-solid fa-floppy-disk"></i><span>Salvar</span>
            </button>
          </div>
        </div>

        <!-- 1. RESUMO: identidade, status e datas-chave (aberto por padrão) -->
        <details class="mgmt-sec" data-default-open="true" open>
          <summary>
            <span><i class="fa-solid fa-id-card"></i> Resumo</span>
            <span class="mgmt-sec-hint">status, datas-chave e identificação</span>
          </summary>
          <div class="mgmt-sec-body">
            <div class="mgmt-grid">
              <div class="mgmt-field mgmt-col-2">
                <label for="edit-client-name">Nome / título *</label>
                <input type="text" id="edit-client-name">
              </div>
              <div class="mgmt-field">
                <label for="edit-client-type">Classificação</label>
                <select id="edit-client-type">
                  <option value="obra">Obra (instalação de cliente)</option>
                  <option value="interno">Serviço interno (oficina/manutenção)</option>
                </select>
              </div>
              <div class="mgmt-field">
                <label for="edit-client-urgent">Prioridade</label>
                <label class="mgmt-check" for="edit-client-urgent">
                  <input type="checkbox" id="edit-client-urgent">
                  <span>Marcar como urgente</span>
                </label>
              </div>
            </div>

            <div class="mgmt-block">
              <h3 class="mgmt-block-title"><i class="fa-solid fa-calendar-days"></i> Datas-chave</h3>
              <div class="mgmt-dates-grid">
                <div class="mgmt-date">
                  <span class="mgmt-date-lbl">Cadastro</span>
                  <div class="mgmt-date-inputs">
                    <input type="date" id="edit-registration-date">
                    <input type="time" id="edit-registration-time">
                  </div>
                </div>
                <div class="mgmt-date">
                  <span class="mgmt-date-lbl">Agendado para</span>
                  <div class="mgmt-date-inputs">
                    <input type="date" id="edit-scheduled-date">
                    <input type="time" id="edit-scheduled-time">
                  </div>
                </div>
                <div class="mgmt-date">
                  <span class="mgmt-date-lbl">Prazo de conclusão</span>
                  <div class="mgmt-date-inputs">
                    <input type="date" id="edit-deadline-date">
                    <input type="time" id="edit-deadline-time">
                  </div>
                </div>
                <div class="mgmt-date">
                  <span class="mgmt-date-lbl">Início</span>
                  <div class="mgmt-date-inputs">
                    <input type="date" id="edit-start-date">
                    <input type="time" id="edit-start-time">
                  </div>
                </div>
                <div class="mgmt-date">
                  <span class="mgmt-date-lbl">Conclusão</span>
                  <div class="mgmt-date-inputs">
                    <input type="date" id="edit-completion-date">
                    <input type="time" id="edit-completion-time">
                  </div>
                </div>
              </div>
            </div>
          </div>
        </details>

        <!-- 2. CONTATO E ENDEREÇO (recolhido por padrão) -->
        <details class="mgmt-sec" data-default-open="false">
          <summary>
            <span><i class="fa-solid fa-address-book"></i> Contato e endereço</span>
            <span class="mgmt-sec-hint">CPF, telefone, e-mail, local</span>
          </summary>
          <div class="mgmt-sec-body">
            <div class="mgmt-grid">
              <div class="mgmt-field">
                <label for="edit-client-cpf">CPF</label>
                <input type="text" id="edit-client-cpf" inputmode="numeric">
              </div>
              <div class="mgmt-field">
                <label for="edit-client-phone">Telefone</label>
                <input type="tel" id="edit-client-phone">
              </div>
              <div class="mgmt-field">
                <label for="edit-client-email">E-mail</label>
                <input type="email" id="edit-client-email">
              </div>
              <div class="mgmt-field mgmt-col-2">
                <label for="edit-client-address">Endereço</label>
                <input type="text" id="edit-client-address">
              </div>
              <div class="mgmt-field">
                <label for="edit-client-building">Local / edifício / clínica</label>
                <input type="text" id="edit-client-building">
              </div>
              <div class="mgmt-field">
                <label for="edit-client-postal-code">CEP</label>
                <input type="text" id="edit-client-postal-code" inputmode="numeric">
              </div>
              <div class="mgmt-field mgmt-col-2">
                <label for="edit-client-reference">Ponto de referência</label>
                <input type="text" id="edit-client-reference">
              </div>
            </div>
          </div>
        </details>

        <!-- 3. TAREFAS (aberto por padrão) -->
        <details class="mgmt-sec" data-default-open="true" open>
          <summary>
            <span><i class="fa-solid fa-list-check"></i> Tarefas</span>
            <span class="mgmt-sec-hint">checklist de campo, datas por etapa e notas</span>
          </summary>
          <div class="mgmt-sec-body">
            <div class="mgmt-sec-actions">
              <button type="button" onclick="adicionarTarefaGerenciamento()" class="mgmt-btn mgmt-btn-soft">
                <i class="fa-solid fa-plus"></i><span>Nova atividade</span>
              </button>
            </div>
            <div id="management-tasks-list" class="space-y-3"></div>
          </div>
        </details>

        <!-- 4. MATERIAIS / ESTOQUE (recolhido) -->
        <details class="mgmt-sec" data-default-open="false">
          <summary>
            <span><i class="fa-solid fa-boxes-stacked"></i> Materiais e estoque</span>
            <span class="mgmt-sec-hint">lançamentos da instalação e das atividades</span>
          </summary>
          <div class="mgmt-sec-body">
            <div id="management-stock-area"></div>
          </div>
        </details>

        <!-- 5. OBSERVAÇÕES E HISTÓRICO (recolhido) -->
        <details class="mgmt-sec" data-default-open="false">
          <summary>
            <span><i class="fa-solid fa-comment-dots"></i> Observações e histórico</span>
            <span class="mgmt-sec-hint">anotações e auditoria de mudanças</span>
          </summary>
          <div class="mgmt-sec-body">
            <div class="mgmt-sec-actions">
              <button type="button" onclick="adicionarObservacaoGerenciamento()" class="mgmt-btn mgmt-btn-soft">
                <i class="fa-solid fa-plus"></i><span>Adicionar observação</span>
              </button>
            </div>
            <div id="management-observations-list" class="space-y-2.5"></div>
            <div class="mgmt-block">
              <h3 class="mgmt-block-title"><i class="fa-solid fa-clock-rotate-left"></i> Histórico do cadastro</h3>
              <div id="management-client-history-list" class="space-y-2 max-h-80 overflow-y-auto pr-1"></div>
            </div>
          </div>
        </details>

        <!-- 6. ZONA DE EXCLUSÃO (recolhida e isolada) -->
        <details class="mgmt-sec mgmt-sec-danger" data-default-open="false">
          <summary>
            <span><i class="fa-solid fa-triangle-exclamation"></i> Zona de exclusão</span>
            <span class="mgmt-sec-hint">ação irreversível</span>
          </summary>
          <div class="mgmt-sec-body">
            <p class="mgmt-danger-text">Esta ação remove permanentemente o cadastro e seu histórico.</p>
            <button type="button" onclick="excluirClientePeloGerenciamento()" class="mgmt-btn mgmt-btn-danger">
              <i class="fa-solid fa-trash-can"></i><span>Excluir definitivamente</span>
            </button>
          </div>
        </details>

        <!-- Barra de ações fixa no rodapé (mobile) / inline no desktop -->
        <div class="mgmt-savebar">
          <span class="mgmt-savebar-hint"><i class="fa-solid fa-circle-info"></i> Salve antes de sair.</span>
          <button type="button" onclick="salvarEFecharTelaGerenciamento()" class="mgmt-btn mgmt-btn-primary mgmt-btn-save">
            <i class="fa-solid fa-floppy-disk"></i><span>Salvar alterações</span>
          </button>
        </div>
      </div>
`
});

/* =====================================================================
 * Fotos de serviços (R2 + D1) — modal de upload, miniaturas e ampliação
 * ---------------------------------------------------------------------
 * As fotos NÃO entram no JSON de clientes nem no localStorage: vivem no
 * servidor e são carregadas sob demanda pelo modal.
 * ===================================================================== */
const fotosEstado = { clienteId: null, tarefaId: null, fotos: [] };

function escaparTextoFotos(valor) {
  return String(valor == null ? '' : valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function garantirModalFotos() {
  let modal = document.getElementById('modal-fotos-servico');
  if (modal) return modal;
  modal = document.createElement('div');
  modal.id = 'modal-fotos-servico';
  modal.className = 'fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.innerHTML = `
    <div class="fotos-modal-painel bg-white rounded-xl max-w-2xl w-full shadow-xl border border-zinc-200 flex flex-col max-h-[92vh] overflow-hidden">
      <div class="flex items-start justify-between gap-3 border-b border-zinc-200 p-4">
        <div class="min-w-0">
          <h3 id="fotos-modal-titulo" class="font-bold text-base text-zinc-900">Fotos do serviço</h3>
          <p id="fotos-modal-sub" class="text-xs text-zinc-500 mt-0.5"></p>
        </div>
        <button type="button" onclick="fecharModalFotos()" class="text-zinc-400 hover:text-zinc-700 p-1" aria-label="Fechar fotos"><i class="fa-solid fa-xmark text-lg"></i></button>
      </div>
      <div class="p-4 space-y-3 border-b border-zinc-100 bg-zinc-50/60">
        <div class="flex flex-col sm:flex-row gap-2 sm:items-center">
          <label class="fotos-upload-btn flex-1">
            <i class="fa-solid fa-camera"></i>
            <span id="fotos-upload-rotulo">Selecionar / tirar fotos</span>
            <input type="file" id="fotos-input-arquivo" accept="image/*" capture="environment" multiple class="hidden">
          </label>
          <input type="text" id="fotos-input-descricao" maxlength="500" placeholder="Descrição (opcional)" class="fotos-desc-input text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white flex-1">
        </div>
        <p id="fotos-status" class="text-xs text-zinc-500 min-h-[16px]"></p>
      </div>
      <div class="p-4 overflow-y-auto flex-1">
        <div id="fotos-lista" class="fotos-grid"></div>
      </div>
    </div>`;
  document.body.appendChild(modal);

  const input = modal.querySelector('#fotos-input-arquivo');
  if (input) {
    input.addEventListener('change', () => { enviarFotosModal(); });
  }
  return modal;
}

function garantirVisualizadorFoto() {
  let visor = document.getElementById('foto-ampliada-overlay');
  if (visor) return visor;
  visor = document.createElement('div');
  visor.id = 'foto-ampliada-overlay';
  visor.className = 'fixed inset-0 z-[60] bg-black/90 hidden items-center justify-center p-4 no-print';
  visor.innerHTML = `
    <button type="button" onclick="fecharFotoAmpliada()" class="absolute top-4 right-4 text-white/80 hover:text-white bg-black/50 rounded-full w-11 h-11 flex items-center justify-center" aria-label="Fechar foto"><i class="fa-solid fa-xmark text-xl"></i></button>
    <img id="foto-ampliada-img" alt="Foto ampliada" class="max-w-full max-h-full object-contain rounded-lg shadow-2xl">
    <p id="foto-ampliada-legenda" class="absolute bottom-4 left-4 right-4 text-center text-xs text-white/80"></p>`;
  visor.addEventListener('click', (evt) => {
    if (evt.target === visor) fecharFotoAmpliada();
  });
  document.body.appendChild(visor);
  return visor;
}

function ampliarFotoModal(id) {
  const foto = (fotosEstado.fotos || []).find(f => f.id === id);
  if (!foto) return;
  const visor = garantirVisualizadorFoto();
  const img = visor.querySelector('#foto-ampliada-img');
  const legenda = visor.querySelector('#foto-ampliada-legenda');
  const api = window.ApiD1;
  if (img) img.src = api && api.fotos ? api.fotos.urlArquivo(foto) : (foto.url || '');
  if (legenda) {
    const partes = [foto.nomeArquivo, foto.descricao].filter(Boolean);
    legenda.textContent = partes.join(' · ');
  }
  visor.classList.remove('hidden');
  visor.classList.add('flex');
}

function fecharFotoAmpliada() {
  const visor = document.getElementById('foto-ampliada-overlay');
  if (!visor) return;
  visor.classList.add('hidden');
  visor.classList.remove('flex');
  const img = visor.querySelector('#foto-ampliada-img');
  if (img) img.removeAttribute('src');
}

function abrirModalFotosServico(clienteId, tarefaId, tituloTarefa) {
  if (!clienteId) {
    if (typeof exibirAviso === 'function') exibirAviso('Abra um cadastro para ver as fotos.');
    return;
  }
  const tarefa = tarefaId ? String(tarefaId) : null;
  fotosEstado.clienteId = clienteId;
  fotosEstado.tarefaId = tarefa;
  fotosEstado.fotos = [];

  const modal = garantirModalFotos();
  const titulo = modal.querySelector('#fotos-modal-titulo');
  const sub = modal.querySelector('#fotos-modal-sub');
  const input = modal.querySelector('#fotos-input-arquivo');
  const desc = modal.querySelector('#fotos-input-descricao');
  if (titulo) titulo.textContent = tarefa ? 'Fotos da atividade' : 'Fotos gerais do serviço';
  if (sub) {
    const cliente = (estado.dadosClientes || []).find(c => c.id === clienteId);
    const tarefaObj = tarefa && cliente ? (cliente.tasks || []).find(t => t.id === tarefa) : null;
    const partes = [];
    if (cliente) partes.push((cliente.code ? cliente.code + ' · ' : '') + (cliente.name || ''));
    if (tarefaObj) partes.push(tarefaObj.text || tarefaObj.code || '');
    else if (tarefa && tituloTarefa) partes.push(tituloTarefa);
    sub.textContent = partes.join(' — ') || 'Fotos armazenadas no servidor (R2).';
  }
  if (input) input.value = '';
  if (desc) desc.value = '';
  modal.classList.remove('hidden');
  carregarFotosModal();
}

function abrirModalFotosCliente() {
  abrirModalFotosServico(estado.idClienteAtivo, null);
}

function abrirModalFotosTarefa(tarefaId) {
  abrirModalFotosServico(estado.idClienteAtivo, tarefaId);
}

function fecharModalFotos() {
  fecharFotoAmpliada();
  const modal = document.getElementById('modal-fotos-servico');
  if (modal) modal.classList.add('hidden');
  fotosEstado.clienteId = null;
  fotosEstado.tarefaId = null;
  fotosEstado.fotos = [];
}

function definirStatusFotos(mensagem, tipo) {
  const status = document.getElementById('fotos-status');
  if (!status) return;
  status.textContent = mensagem || '';
  status.className = 'text-xs min-h-[16px] ' + (tipo === 'erro' ? 'text-rose-700 font-semibold' : tipo === 'ok' ? 'text-emerald-700' : 'text-zinc-500');
}

function renderizarFotosModal(fotos) {
  const lista = document.getElementById('fotos-lista');
  if (!lista) return;
  lista.innerHTML = '';
  const api = window.ApiD1;
  if (!fotos || fotos.length === 0) {
    lista.innerHTML = '<p class="fotos-vazio text-xs text-zinc-400 italic col-span-full">Nenhuma foto enviada ainda. Use “Selecionar / tirar fotos” para enviar.</p>';
    return;
  }
  fotos.forEach(foto => {
    const url = api && api.fotos ? api.fotos.urlArquivo(foto) : (foto.url || '');
    const card = document.createElement('div');
    card.className = 'foto-card group';
    card.innerHTML = `
      <button type="button" class="foto-miniatura-btn" onclick="ampliarFotoModal('${escaparTextoFotos(foto.id)}')" title="Ampliar foto">
        <img src="${escaparTextoFotos(url)}" alt="${escaparTextoFotos(foto.descricao || foto.nomeArquivo || 'Foto')}" loading="lazy">
      </button>
      <button type="button" class="foto-excluir-btn" onclick="excluirFotoModal('${escaparTextoFotos(foto.id)}')" title="Excluir foto" aria-label="Excluir foto">
        <i class="fa-solid fa-trash-can"></i>
      </button>
      <div class="foto-meta">
        <span class="foto-nome" title="${escaparTextoFotos(foto.nomeArquivo || '')}">${escaparTextoFotos(foto.descricao || foto.nomeArquivo || 'Foto')}</span>
        <span class="foto-data">${escaparTextoFotos((foto.criadoEm || '').slice(0, 10).split('-').reverse().join('/'))}</span>
      </div>`;
    const img = card.querySelector('img');
    if (img) {
      img.addEventListener('error', () => {
        img.alt = 'Não foi possível carregar a imagem';
        img.classList.add('foto-img-erro');
      });
    }
    lista.appendChild(card);
  });
}

async function carregarFotosModal() {
  const lista = document.getElementById('fotos-lista');
  if (lista) lista.innerHTML = '<p class="fotos-vazio text-xs text-zinc-400 italic col-span-full">Carregando fotos…</p>';
  definirStatusFotos('', '');
  const api = window.ApiD1;
  if (!api || !api.fotos) {
    if (lista) lista.innerHTML = '<p class="fotos-vazio text-xs text-rose-600 col-span-full">Fotos indisponíveis: cliente da API não carregado.</p>';
    return;
  }
  try {
    const fotos = await api.fotos.listar(fotosEstado.clienteId, fotosEstado.tarefaId);
    fotosEstado.fotos = fotos;
    renderizarFotosModal(fotos);
  } catch (erro) {
    fotosEstado.fotos = [];
    if (lista) {
      lista.innerHTML = `<p class="fotos-vazio text-xs text-rose-600 col-span-full">Não foi possível carregar as fotos: ${escaparTextoFotos((erro && erro.message) || 'falha na API')}</p>`;
    }
    definirStatusFotos('Falha ao carregar as fotos. Verifique a conexão e tente novamente.', 'erro');
  }
}

async function enviarFotosModal() {
  const input = document.getElementById('fotos-input-arquivo');
  const descInput = document.getElementById('fotos-input-descricao');
  if (!input || !input.files || input.files.length === 0) return;
  const api = window.ApiD1;
  if (!api || !api.fotos) {
    definirStatusFotos('Fotos indisponíveis: cliente da API não carregado.', 'erro');
    input.value = '';
    return;
  }
  const arquivos = Array.from(input.files);
  const descricao = descInput ? descInput.value.trim() : '';
  let enviadas = 0;
  const falhas = [];

  for (let i = 0; i < arquivos.length; i++) {
    const arquivo = arquivos[i];
    definirStatusFotos(`Enviando ${i + 1} de ${arquivos.length}: ${arquivo.name}…`, '');
    try {
      await api.fotos.enviar({
        clienteId: fotosEstado.clienteId,
        tarefaId: fotosEstado.tarefaId,
        descricao: descricao,
        arquivo: arquivo
      });
      enviadas += 1;
    } catch (erro) {
      falhas.push(`${arquivo.name}: ${(erro && erro.message) || 'falha no envio'}`);
    }
  }

  input.value = '';
  if (descInput && enviadas > 0) descInput.value = '';

  if (falhas.length === 0) {
    definirStatusFotos(`${enviadas} foto(s) enviada(s) com sucesso.`, 'ok');
  } else if (enviadas > 0) {
    definirStatusFotos(`${enviadas} enviada(s); ${falhas.length} falhou(aram): ${falhas.join(' | ')}`, 'erro');
  } else {
    definirStatusFotos(`Não foi possível enviar: ${falhas.join(' | ')}`, 'erro');
  }
  await carregarFotosModal();
}

async function excluirFotoModal(id) {
  const foto = (fotosEstado.fotos || []).find(f => f.id === id);
  if (!foto) return;
  if (!confirm('Excluir esta foto definitivamente? Ela será removida do servidor.')) return;
  const api = window.ApiD1;
  if (!api || !api.fotos) {
    definirStatusFotos('Fotos indisponíveis: cliente da API não carregado.', 'erro');
    return;
  }
  try {
    definirStatusFotos('Excluindo foto…', '');
    await api.fotos.excluir(id);
    fecharFotoAmpliada();
    await carregarFotosModal();
    definirStatusFotos('Foto excluída.', 'ok');
  } catch (erro) {
    definirStatusFotos(`Não foi possível excluir: ${(erro && erro.message) || 'falha na API'}`, 'erro');
  }
}

  return {
    abrirTelaGerenciamento,
    abrirModalFotosCliente,
    abrirModalFotosTarefa,
    abrirModalFotosServico,
    ampliarFotoModal,
    enviarFotosModal,
    excluirFotoModal,
    fecharFotoAmpliada,
    fecharModalFotos,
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
