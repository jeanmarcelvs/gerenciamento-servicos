/* =====================================================================
 * js/controlador/quadro.js
 * Controlador — interações do quadro
 * ---------------------------------------------------------------------
 * Eventos do Kanban que alteram dados: arrastar e soltar, avançar etapa,
 * confirmar movimentação com motivo/data e reordenar a fila de prioridades.
 * ===================================================================== */
Object.assign(Visao, (() => {
  'use strict';
  const {
    COLUNAS_DE_REGISTROS, COLUNAS_DE_TAREFAS, ORDEM_DAS_SITUACOES, SENHA_RETROATIVA,
    TOLERANCIA_IMEDIATA_MIN
  } = Constantes;
  const {
    compararMomentos, formatarMomentoCurto, formatarParaDDMMAAAA, minutosDesde, obterDataHojeISO,
    obterHoraAgoraHHMM
  } = Util;
  const {
    buscarTarefa, calcularLimitesCoerencia, copiarCamposDatas, garantirOrdemPrioridade,
    limparDatasPosteriores, obterContextoMovimentacao, obterListaPrioridade,
    obterListaPrioridadeNaColuna, registrarEventoHistorico, sincronizarStatusInstalacao
  } = Modelo;
  const { salvarEstado } = Armazenamento;
  const {
    abrirDialogoMovimentacao, atualizarCamposGerenciamentoCliente, exibirAviso, fecharModalMotivo,
    limparErroDialogo, mostrarErroDialogo, obterModoDataDialogo,
    preencherOpcoesFiltroTarefasPendentes, renderizarTudo
  } = Visao;
  const estado = Estado;

function moverPrioridade(tipo, clienteId, tarefaId, delta) {
  garantirOrdemPrioridade();
  const cliente = estado.dadosClientes.find(item => item.id === clienteId);
  if (!cliente) return;
  const tarefa = tipo === 'tarefa' ? (cliente.tasks || []).find(item => item.id === tarefaId) : null;
  if (tipo === 'tarefa' && !tarefa) return;

  // A prioridade é controlada DENTRO da coluna: subir/descer troca posição
  // apenas com o cartão urgente imediatamente anterior/posterior da mesma coluna.
  const status = tipo === 'tarefa'
    ? (tarefa.kanbanStatus || 'ociosa')
    : (cliente.installationStatus || 'ociosa');
  const lista = obterListaPrioridadeNaColuna(tipo, cliente, status);
  const indice = lista.findIndex(item =>
    tipo === 'cliente' ? item.cliente.id === clienteId : item.cliente.id === clienteId && item.entidade.id === tarefaId
  );
  const destino = indice + delta;
  if (indice < 0 || destino < 0 || destino >= lista.length) return;
  const a = lista[indice].entidade;
  const b = lista[destino].entidade;
  [a.priorityRank, b.priorityRank] = [b.priorityRank, a.priorityRank];
  salvarEstado();
  renderizarTudo();
  exibirAviso(`Prioridade #${destino + 1} definida nesta coluna.`);
}

function iniciarArrasteKanban(evento, id) {
  estado.idArrasteKanban = id;
  evento.dataTransfer.effectAllowed = 'move';
  try {
    evento.dataTransfer.setData('text/plain', id);
  } catch (_) {}
  evento.currentTarget.classList.add('kb-dragging');
}

function finalizarArrasteKanban(evento) {
  estado.idArrasteKanban = null;
  evento.currentTarget.classList.remove('kb-dragging');
  document.querySelectorAll('.kb-drop-over').forEach(elemento => elemento.classList.remove('kb-drop-over'));
}

function arrastarSobreKanban(evento, tipo) {
  const cliente = estado.dadosClientes.find(item => item.id === estado.idArrasteKanban);
  if (!cliente || (cliente.recordType === 'interno' ? 'interno' : 'obra') !== tipo) return;
  evento.preventDefault();
  evento.currentTarget.classList.add('kb-drop-over');
}

function sairArrasteKanban(evento) {
  evento.currentTarget.classList.remove('kb-drop-over');
}

function soltarNoKanban(evento, tipo, status) {
  evento.preventDefault();
  evento.currentTarget.classList.remove('kb-drop-over');
  const cliente = estado.dadosClientes.find(item => item.id === estado.idArrasteKanban);
  if (cliente && (cliente.recordType === 'interno' ? 'interno' : 'obra') === tipo) {
    moverClienteParaStatus(cliente.id, status);
  }
}

function iniciarArrasteTarefa(evento, clienteId, tarefaId) {
  estado.arrasteTarefa = { clienteId, tarefaId };
  evento.dataTransfer.effectAllowed = 'move';
  try {
    evento.dataTransfer.setData('text/plain', tarefaId);
  } catch (_) {}
  evento.currentTarget.classList.add('kb-dragging');
}

function finalizarArrasteTarefa(evento) {
  estado.arrasteTarefa = null;
  evento.currentTarget.classList.remove('kb-dragging');
  document.querySelectorAll('.kb-drop-over').forEach(elemento => elemento.classList.remove('kb-drop-over'));
}

function arrastarSobreTarefa(evento, tipo) {
  const arraste = estado.arrasteTarefa;
  if (!arraste || !arraste.clienteId) return;
  const cliente = estado.dadosClientes.find(item => item.id === arraste.clienteId);
  if (!cliente || (cliente.recordType === 'interno' ? 'interno' : 'obra') !== tipo) return;
  evento.preventDefault();
  evento.currentTarget.classList.add('kb-drop-over');
}

function soltarTarefa(evento, tipo, status) {
  evento.preventDefault();
  evento.currentTarget.classList.remove('kb-drop-over');
  const arraste = estado.arrasteTarefa;
  /* O quadro só arrasta TAREFAS: o cadastro é agrupador, nunca um cartão
     arrastável. Sem tarefa em arraste, o drop é ignorado. */
  if (!arraste || !arraste.clienteId) return;
  const cliente = estado.dadosClientes.find(item => item.id === arraste.clienteId);
  if (!cliente || (cliente.recordType === 'interno' ? 'interno' : 'obra') !== tipo) return;
  moverTarefaParaStatus(arraste.clienteId, arraste.tarefaId, status);
}

function moverClienteParaStatus(clienteId, novoStatus) {
  const cliente = estado.dadosClientes.find(item => item.id === clienteId);
  if (!cliente || cliente.installationStatus === novoStatus) return;

  const ordemAtual = ORDEM_DAS_SITUACOES[cliente.installationStatus || 'ociosa'] || 1;
  const ordemNova = ORDEM_DAS_SITUACOES[novoStatus] || 1;
  abrirDialogoMovimentacao(cliente, 'cliente', novoStatus, ordemNova <= ordemAtual);
}

function executarMoverCliente(cliente, novoStatus, tipoEvento, motivo, nota, dados = {}) {
  const statusAnterior = cliente.installationStatus || 'ociosa';
  const camposAnteriores = copiarCamposDatas(cliente, 'cliente');
  const historicoAnterior = JSON.parse(JSON.stringify(cliente.history || []));
  const visitadasAnterior = JSON.parse(JSON.stringify(cliente.visitedStatuses || []));

  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();
  const dataEfetiva = dados.data || hojeISO;
  const horaEfetiva = dados.hora || agoraHHMM;
  const ehRecuo = tipoEvento !== 'transition';

  cliente.installationStatus = novoStatus;
  if (ehRecuo) limparDatasPosteriores(cliente, 'cliente', novoStatus);

  if (novoStatus === 'agendada') {
    if (dados.prazoData !== undefined) {
      cliente.scheduledDate = dados.prazoData;
      cliente.scheduledTime = dados.prazoHora || '';
    }
    cliente.scheduledAtDate = dados.agendamentoEfetivo ? dados.agendamentoEfetivo.data : hojeISO;
    cliente.scheduledAtTime = dados.agendamentoEfetivo ? dados.agendamentoEfetivo.hora : agoraHHMM;
  }
  if (novoStatus === 'andamento' && (!ehRecuo || !cliente.startDate)) {
    cliente.startDate = dataEfetiva;
    cliente.startTime = horaEfetiva;
  }
  if (novoStatus === 'concluida') {
    cliente.completionDate = dataEfetiva;
    cliente.completionTime = horaEfetiva;
  }
  if (novoStatus === 'cancelada') {
    cliente.cancellationDate = hojeISO;
    cliente.cancellationTime = agoraHHMM;
  } else if (ehRecuo || statusAnterior === 'cancelada') {
    cliente.cancellationDate = '';
    cliente.cancellationTime = '';
  }

  const extraEvento = Object.assign({}, dados.extraEvento || {});
  if (ehRecuo) extraEvento.previousDates = camposAnteriores;
  registrarEventoHistorico(cliente, statusAnterior, novoStatus, tipoEvento, motivo, nota, extraEvento);

  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  renderizarTudo();
  atualizarCamposGerenciamentoCliente(cliente);

  const coluna = COLUNAS_DE_REGISTROS.find(item => item.key === novoStatus);
  const acaoDesfazer = () => {
    cliente.installationStatus = statusAnterior;
    Object.assign(cliente, camposAnteriores);
    cliente.history = historicoAnterior;
    cliente.visitedStatuses = visitadasAnterior;
    salvarEstado();
    renderizarTudo();
    atualizarCamposGerenciamentoCliente(cliente);
  };

  exibirAviso(
    'Movido para: ' + (coluna ? coluna.label[cliente.recordType === 'interno' ? 'interno' : 'obra'] : novoStatus),
    acaoDesfazer
  );
}

function avancarStatusCliente(clienteId) {
  const cliente = estado.dadosClientes.find(item => item.id === clienteId);
  if (!cliente) return;
  const ordem = COLUNAS_DE_REGISTROS.map(item => item.key);
  const indice = ordem.indexOf(cliente.installationStatus || 'ociosa');
  if (indice >= 0 && indice < ordem.length - 1) moverClienteParaStatus(clienteId, ordem[indice + 1]);
}

function moverTarefaParaStatus(clienteId, tarefaId, novoStatus) {
  const { cliente, tarefa } = buscarTarefa(clienteId, tarefaId);
  if (!cliente || !tarefa || tarefa.kanbanStatus === novoStatus) return;

  const ordemAtual = ORDEM_DAS_SITUACOES[tarefa.kanbanStatus || 'ociosa'] || 1;
  const ordemNova = ORDEM_DAS_SITUACOES[novoStatus] || 1;
  abrirDialogoMovimentacao({ clienteId, tarefaId }, 'tarefa', novoStatus, ordemNova <= ordemAtual);
}

function executarMoverTarefa(clienteId, tarefaId, novoStatus, tipoEvento, motivo, nota, dados = {}) {
  const { cliente, tarefa } = buscarTarefa(clienteId, tarefaId);
  if (!cliente || !tarefa) return;

  const statusAnterior = tarefa.kanbanStatus || 'ociosa';
  const camposAnteriores = copiarCamposDatas(tarefa, 'tarefa');
  const historicoAnterior = JSON.parse(JSON.stringify(tarefa.history || []));
  const visitadasAnterior = JSON.parse(JSON.stringify(tarefa.visitedStatuses || []));
  const instalacaoAnterior = {
    installationStatus: cliente.installationStatus || 'ociosa',
    scheduledDate: cliente.scheduledDate || '',
    scheduledTime: cliente.scheduledTime || '',
    scheduledAtDate: cliente.scheduledAtDate || '',
    scheduledAtTime: cliente.scheduledAtTime || '',
    startDate: cliente.startDate || '',
    startTime: cliente.startTime || '',
    completionDate: cliente.completionDate || '',
    completionTime: cliente.completionTime || '',
    history: JSON.parse(JSON.stringify(cliente.history || [])),
    visitedStatuses: JSON.parse(JSON.stringify(cliente.visitedStatuses || []))
  };

  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();
  const dataEfetiva = dados.data || hojeISO;
  const horaEfetiva = dados.hora || agoraHHMM;
  const ehRecuo = tipoEvento !== 'transition';

  tarefa.kanbanStatus = novoStatus;
  tarefa.status = novoStatus === 'concluida' ? 'completed' : 'pending';
  if (ehRecuo) limparDatasPosteriores(tarefa, 'tarefa', novoStatus);

  if (novoStatus === 'agendada') {
    if (dados.prazoData !== undefined) {
      tarefa.scheduledDate = dados.prazoData;
      tarefa.scheduledTime = dados.prazoHora || '';
    }
    tarefa.scheduledAtDate = dados.agendamentoEfetivo ? dados.agendamentoEfetivo.data : hojeISO;
    tarefa.scheduledAtTime = dados.agendamentoEfetivo ? dados.agendamentoEfetivo.hora : agoraHHMM;
  }

  if (novoStatus === 'andamento') {
    if (!ehRecuo || (!tarefa.inProgressDate && !tarefa.startDate)) {
      tarefa.inProgressDate = dataEfetiva;
      tarefa.inProgressTime = horaEfetiva;
    }
    tarefa.startDate = tarefa.inProgressDate;
    tarefa.startTime = tarefa.inProgressTime;
  }

  if (novoStatus === 'concluida') {
    tarefa.completionDate = dataEfetiva;
    tarefa.completionTime = horaEfetiva;
  }

  const extraEvento = Object.assign({}, dados.extraEvento || {});
  if (ehRecuo) extraEvento.previousDates = camposAnteriores;
  registrarEventoHistorico(tarefa, statusAnterior, novoStatus, tipoEvento, motivo, nota, extraEvento);

  sincronizarStatusInstalacao(cliente, { acao: 'movimentacao', tarefa });

  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  renderizarTudo();

  const acaoDesfazer = () => {
    tarefa.kanbanStatus = statusAnterior;
    tarefa.status = statusAnterior === 'concluida' ? 'completed' : 'pending';
    Object.assign(tarefa, camposAnteriores);
    tarefa.history = historicoAnterior;
    tarefa.visitedStatuses = visitadasAnterior;
    Object.assign(cliente, instalacaoAnterior);
    salvarEstado();
    renderizarTudo();
  };

  const colunaAlvo = COLUNAS_DE_TAREFAS.find(item => item.key === novoStatus);
  exibirAviso('Tarefa movida para: ' + (colunaAlvo ? colunaAlvo.label : novoStatus), acaoDesfazer);
}

function avancarStatusTarefa(clienteId, tarefaId) {
  const { tarefa } = buscarTarefa(clienteId, tarefaId);
  if (!tarefa) return;
  const ordem = COLUNAS_DE_TAREFAS.map(item => item.key);
  const indice = ordem.indexOf(tarefa.kanbanStatus);
  if (indice >= 0 && indice < ordem.length - 1) moverTarefaParaStatus(clienteId, tarefaId, ordem[indice + 1]);
}

/* ===== Mover cartão pelo celular (sem arrastar) =====
   Mesmo efeito do drag-and-drop: chama moverTarefaParaStatus/moverClienteParaStatus,
   que continuam responsáveis por motivo, datas, senha e regras de conclusão. */
function abrirModalMoverMobile(tipo, clienteId, tarefaId) {
  const cliente = estado.dadosClientes.find(item => item.id === clienteId);
  if (!cliente) return;
  const tarefa = tipo === 'tarefa' ? (cliente.tasks || []).find(item => item.id === tarefaId) : null;
  if (tipo === 'tarefa' && !tarefa) return;

  estado.moverMobile = { tipo, clienteId, tarefaId: tarefaId || '' };
  const atual = tipo === 'tarefa' ? (tarefa.kanbanStatus || 'ociosa') : (cliente.installationStatus || 'ociosa');
  const tipoRegistro = cliente.recordType === 'interno' ? 'interno' : 'obra';
  const colunas = tipo === 'tarefa' ? COLUNAS_DE_TAREFAS : COLUNAS_DE_REGISTROS;

  const titulo = document.getElementById('mm-title');
  if (titulo) titulo.textContent = tipo === 'tarefa' ? 'Mover tarefa' : 'Mover instalação';
  const subtitulo = document.getElementById('mm-sub');
  if (subtitulo) {
    subtitulo.textContent = tipo === 'tarefa'
      ? `${tarefa.code ? tarefa.code + ' · ' : ''}${tarefa.text || ''}`
      : `${cliente.code || ''} · ${cliente.name || ''}`;
  }

  const corpo = document.getElementById('mm-corpo');
  if (corpo) {
    corpo.innerHTML = colunas
      .map(coluna => {
        const rotulo = typeof coluna.label === 'string' ? coluna.label : coluna.label[tipoRegistro];
        const selecionada = coluna.key === atual;
        return `<button type="button" class="mm-etapa ${selecionada ? 'mm-etapa-atual' : ''}"
          onclick="executarMoverMobile('${coluna.key}')" aria-pressed="${selecionada}">
          <span class="mm-etapa-icone"><i class="fa-solid ${coluna.icon}"></i></span>
          <span class="mm-etapa-rotulo">${rotulo}</span>
          ${selecionada ? '<span class="mm-etapa-selo">Atual</span>' : '<i class="fa-solid fa-chevron-right mm-etapa-seta"></i>'}
        </button>`;
      })
      .join('');
  }

  const modal = document.getElementById('modal-mover-mobile');
  if (modal) modal.classList.remove('hidden');
}

function fecharModalMoverMobile() {
  const modal = document.getElementById('modal-mover-mobile');
  if (modal) modal.classList.add('hidden');
  estado.moverMobile = null;
}

function executarMoverMobile(novoStatus) {
  const alvo = estado.moverMobile;
  if (!alvo) return;
  const { tipo, clienteId, tarefaId } = alvo;
  fecharModalMoverMobile();
  if (tipo === 'tarefa') moverTarefaParaStatus(clienteId, tarefaId, novoStatus);
  else moverClienteParaStatus(clienteId, novoStatus);
}

function abrirCartaoDoSeletorMobile() {
  const alvo = estado.moverMobile;
  if (!alvo) return;
  const { clienteId, tarefaId } = alvo;
  fecharModalMoverMobile();
  Visao.abrirTelaGerenciamento(clienteId, tarefaId || '');
}

function confirmarMotivoMovimentacao() {
  const mov = estado.movimentacaoPendente;
  if (!mov) return;
  const contexto = obterContextoMovimentacao(mov);
  if (!contexto) {
    fecharModalMotivo();
    return;
  }
  const elemento = id => document.getElementById(id);
  limparErroDialogo();

  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();

  // 1) Motivo (apenas recuos / reagendamentos)
  let tipoEvento = 'transition';
  let motivoFinal = contexto.tipo === 'cliente' ? 'Avanço de etapa operacional' : 'Avanço de etapa da tarefa';
  let notaTexto = '';
  if (mov.ehRecuo) {
    const motivoPreset = elemento('md-reason-preset').value;
    notaTexto = elemento('md-reason-text').value.trim();
    const ehEngano = elemento('md-is-correction').checked;
    if (!ehEngano && !motivoPreset && !notaTexto) {
      return mostrarErroDialogo('Selecione um motivo, digite uma justificativa ou marque que foi um engano.');
    }
    motivoFinal = ehEngano ? 'Correção de seleção (coluna errada)' : motivoPreset || 'Recuo / reagendamento de fase';
    tipoEvento = ehEngano ? 'correction' : 'regression';
  }

  // 2) Datas + coerência
  const modo = obterModoDataDialogo(mov);
  const dados = {};
  let retroativo = false;

  if (modo === 'agendar') {
    const dataPrazo = elemento('md-sched-date').value;
    const horaPrazo = elemento('md-sched-time').value;
    if (!dataPrazo) return mostrarErroDialogo('Informe a data para a qual a tarefa foi agendada.');
    if (!horaPrazo) return mostrarErroDialogo('Informe também a hora do agendamento.');
    /* Agendamento pode ser anterior ao cadastro: o cadastro é a data em que o
       usuário lançou o registro, não a data real do agendamento. */
    retroativo = dataPrazo < hojeISO;
    dados.prazoData = dataPrazo;
    dados.prazoHora = horaPrazo;
    if (retroativo) {
      dados.extraEvento = { retroactive: true, effectiveDate: dataPrazo, effectiveTime: horaPrazo };
      // Agendamento retroativo autorizado: o momento real do agendamento é o
      // informado, não o instante da digitação (senão "início" ficaria bloqueado).
      dados.agendamentoEfetivo = { data: dataPrazo, hora: horaPrazo };
    }
    if (!notaTexto) notaTexto = 'Agendada para ' + formatarMomentoCurto(dataPrazo, horaPrazo);
  } else if (modo === 'momento') {
    const retroAtivo = elemento('md-retro-toggle').checked;
    let data = hojeISO;
    let hora = agoraHHMM;
    if (retroAtivo) {
      data = elemento('md-when-date').value;
      hora = elemento('md-when-time').value;
      if (!data || !hora) return mostrarErroDialogo('Informe a data e a hora do registro retroativo.');
    }
    /* Só os fatos reais limitam a data de execução: início depois de início
       anterior (se houver) e conclusão antes de início (se houver). A data
       agendada, o prazo e a data de cadastro NÃO são limites. */
    const limites = calcularLimitesCoerencia(contexto.entidade, contexto.tipo, mov.statusDestino);
    if (limites.min && compararMomentos(data, hora, limites.min.data, limites.min.hora) < 0) {
      return mostrarErroDialogo(
        `Data incoerente: não pode ser anterior a ${limites.min.rotulo.toLowerCase()} (${formatarMomentoCurto(limites.min.data, limites.min.hora)}).`
      );
    }
    if (limites.max && compararMomentos(data, hora, limites.max.data, limites.max.hora) > 0) {
      return mostrarErroDialogo(
        `Data incoerente: não pode ser posterior a ${limites.max.rotulo.toLowerCase()} (${formatarMomentoCurto(limites.max.data, limites.max.hora)}).`
      );
    }
    if (compararMomentos(data, hora, hojeISO, agoraHHMM) > 0) {
      return mostrarErroDialogo('Não é permitido registrar data/hora futura nesta etapa.');
    }
    retroativo = retroAtivo && minutosDesde(data, hora) > TOLERANCIA_IMEDIATA_MIN;
    dados.data = data;
    dados.hora = hora;
    if (retroativo) dados.extraEvento = { retroactive: true, effectiveDate: data, effectiveTime: hora };
  }

  // 3) Autorização para registros retroativos
  // Gerente logado tem permissão total e não precisa informar senha.
  if (retroativo) {
    const gerenteLogado = typeof Auth !== 'undefined' && Auth.ehGerente && Auth.ehGerente();
    if (!gerenteLogado) {
      const senha = elemento('md-pass').value;
      if (senha !== SENHA_RETROATIVA) {
        elemento('md-pass').value = '';
        return mostrarErroDialogo(
          senha ? 'Senha incorreta. Registro retroativo não autorizado.' : 'Informe a senha de autorização para registrar uma data retroativa.'
        );
      }
    }
    motivoFinal += gerenteLogado ? ' (registro retroativo — gerente)' : ' (registro retroativo autorizado)';
  }

  const { alvo, tipoEntidade, statusDestino } = mov;
  fecharModalMotivo();

  if (tipoEntidade === 'cliente') {
    executarMoverCliente(alvo, statusDestino, tipoEvento, motivoFinal, notaTexto, dados);
  } else {
    executarMoverTarefa(alvo.clienteId, alvo.tarefaId, statusDestino, tipoEvento, motivoFinal, notaTexto, dados);
  }
}

  return {
    arrastarSobreKanban,
    arrastarSobreTarefa,
    avancarStatusCliente,
    avancarStatusTarefa,
    abrirCartaoDoSeletorMobile,
    abrirModalMoverMobile,
    executarMoverMobile,
    fecharModalMoverMobile,
    confirmarMotivoMovimentacao,
    executarMoverCliente,
    executarMoverTarefa,
    finalizarArrasteKanban,
    finalizarArrasteTarefa,
    iniciarArrasteKanban,
    iniciarArrasteTarefa,
    moverClienteParaStatus,
    moverPrioridade,
    moverTarefaParaStatus,
    sairArrasteKanban,
    soltarNoKanban,
    soltarTarefa,
  };
})());
