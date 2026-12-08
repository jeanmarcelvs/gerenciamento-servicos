let dadosClientes = [];
let idClienteAtivo = null;
let filtroStatusAtual = 'all';
let idClienteLinhaTempoSelecionado = null;
let filtrarApenasTarefasPendentes = false;
let abaRelatorioAtiva = 'cycles';
let abaAnteriorAtiva = 'overview';

// Estado temporário para movimentação pendente de confirmação (Recuo/Reagendamento/Engano)
let movimentacaoPendente = null;

const CHAVE_STORAGE_PRINCIPAL = 'simple_electric_tasks_v3';
const CHAVES_STORAGE_LEGADAS = ['simple_electric_tasks_v2', 'simple_electric_tasks'];
// Versão do esquema de dados: incrementar sempre que a estrutura dos registros mudar
// (a normalização em normalizarCliente/normalizarTarefa faz a migração dos dados antigos).
const VERSAO_ESQUEMA_DADOS = 4;
const CHAVE_STORAGE_VERSAO = 'simple_electric_tasks_schema';
const CHAVE_STORAGE_SEGURANCA = 'simple_electric_tasks_v3_safety';
const CHAVE_STORAGE_CORROMPIDO = 'simple_electric_tasks_v3_corrupt';
let avisoFalhaGravacaoExibido = false;
const NOMES_MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

const gerenciadorArmazenamento = {
  obterItem(chave) {
    try {
      return window.localStorage.getItem(chave);
    } catch (erro) {
      console.warn('Falha ao ler do localStorage:', erro);
      return null;
    }
  },
  salvarItem(chave, valor) {
    try {
      window.localStorage.setItem(chave, valor);
      return true;
    } catch (erro) {
      console.error('Falha ao gravar no localStorage:', erro);
      return false;
    }
  },
  removerItem(chave) {
    try {
      window.localStorage.removeItem(chave);
      return true;
    } catch (erro) {
      console.warn('Falha ao remover do localStorage:', erro);
      return false;
    }
  }
};

// Aceita: lista pura (formato antigo) ou objeto com a lista em data/clientes/registros/qualquer chave
function extrairListaDoBackup(analisado) {
  if (Array.isArray(analisado)) return analisado;
  if (analisado && typeof analisado === 'object') {
    const preferidas = ['data', 'clientes', 'registros', 'obras'];
    const chave = preferidas.find(c => Array.isArray(analisado[c])) || Object.keys(analisado).find(c => Array.isArray(analisado[c]));
    if (chave) return analisado[chave];
    throw new Error('O arquivo JSON não contém uma lista válida.');
  }
  throw new Error('Formato JSON inválido.');
}

// Remove itens inválidos, garante ids únicos (registros e tarefas) e normaliza para o esquema atual
function sanearListaRegistros(lista) {
  const idsUsados = new Set();
  const idUnico = (idOriginal, prefixo) => {
    let id = idOriginal ? String(idOriginal) : '';
    while (!id || idsUsados.has(id)) {
      id = prefixo + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    }
    idsUsados.add(id);
    return id;
  };
  return (Array.isArray(lista) ? lista : [])
    .filter(item => item && typeof item === 'object' && !Array.isArray(item))
    .map(item => {
      const copia = JSON.parse(JSON.stringify(item));
      copia.id = idUnico(copia.id, 'c_');
      if (Array.isArray(copia.tasks)) {
        copia.tasks = copia.tasks
          .filter(tarefa => tarefa && typeof tarefa === 'object')
          .map(tarefa => Object.assign({}, tarefa, { id: idUnico(tarefa.id, 't_') }));
      }
      return normalizarCliente(copia);
    });
}

// Lê os dados do localStorage sem nunca descartar silenciosamente informação existente
function carregarDadosArmazenados() {
  let bruto = null;
  try {
    bruto = gerenciadorArmazenamento.obterItem(CHAVE_STORAGE_PRINCIPAL);
  } catch (_) {}

  if (bruto) {
    try {
      return { lista: extrairListaDoBackup(JSON.parse(bruto)), origem: 'principal' };
    } catch (erro) {
      // Dado corrompido: guarda uma cópia para recuperação antes de qualquer nova gravação
      console.error('Dados principais corrompidos no localStorage:', erro);
      gerenciadorArmazenamento.salvarItem(CHAVE_STORAGE_CORROMPIDO, bruto);
      alert('Os dados salvos neste navegador estão ilegíveis. Uma cópia foi preservada e a aplicação tentará usar uma cópia anterior, se houver.');
    }
  }

  for (const chave of [CHAVE_STORAGE_SEGURANCA, ...CHAVES_STORAGE_LEGADAS]) {
    const salvo = gerenciadorArmazenamento.obterItem(chave);
    if (!salvo) continue;
    try {
      const lista = extrairListaDoBackup(JSON.parse(salvo));
      if (lista.length > 0) return { lista, origem: chave };
    } catch (erro) {
      console.warn('Chave ignorada (ilegível):', chave, erro);
    }
  }
  return { lista: [], origem: 'vazio' };
}

function normalizarTexto(texto) {
  if (!texto) return '';
  return texto
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function obterDataHojeISO() {
  const agora = new Date();
  return (
    agora.getFullYear() +
    '-' +
    String(agora.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(agora.getDate()).padStart(2, '0')
  );
}

function obterHoraAgoraHHMM() {
  const agora = new Date();
  return String(agora.getHours()).padStart(2, '0') + ':' + String(agora.getMinutes()).padStart(2, '0');
}

function atribuirCodigosMinimalistas() {
  const ordenados = [...dadosClientes].sort((a, b) =>
    (a.registrationDate || '').localeCompare(b.registrationDate || '')
  );
  let contadorExterno = 0;
  let contadorInterno = 0;

  ordenados.forEach(cliente => {
    const tipo = cliente.recordType === 'interno' ? 'interno' : 'obra';
    if (tipo === 'interno') {
      contadorInterno++;
      cliente.code = 'INT-' + String(contadorInterno).padStart(2, '0');
    } else {
      contadorExterno++;
      cliente.code = 'EXT-' + String(contadorExterno).padStart(2, '0');
    }
    if (Array.isArray(cliente.tasks)) {
      cliente.tasks.forEach((tarefa, indice) => {
        tarefa.code = cliente.code + '-' + (indice + 1);
      });
    }
  });
}

const STATUS_KANBAN_TAREFA = ['ociosa', 'agendada', 'andamento', 'concluida'];
const ORDEM_STATUS = { ociosa: 1, agendada: 2, andamento: 3, concluida: 4 };

// Preenche horas ausentes (data registrada sem hora) usando o histórico da própria entidade
const PARES_DATA_HORA_ETAPAS = [
  ['scheduledAtDate', 'scheduledAtTime', 'agendada'],
  ['inProgressDate', 'inProgressTime', 'andamento'],
  ['startDate', 'startTime', 'andamento'],
  ['completionDate', 'completionTime', 'concluida'],
  ['cancellationDate', 'cancellationTime', 'cancelada']
];

function completarHorasAusentes(entidade) {
  const historico = Array.isArray(entidade.history) ? entidade.history : [];
  // Momento do agendamento ausente (dados antigos): recupera do histórico
  if (!entidade.scheduledAtDate && entidade.scheduledDate) {
    const evtAgenda = historico.find(evt => evt.toStatus === 'agendada' && evt.date && evt.time);
    if (evtAgenda) {
      entidade.scheduledAtDate = evtAgenda.date;
      entidade.scheduledAtTime = evtAgenda.time;
    }
  }
  PARES_DATA_HORA_ETAPAS.forEach(([campoData, campoHora, etapa]) => {
    const data = entidade[campoData];
    if (!data || entidade[campoHora]) return;
    const evento = historico.find(evt => evt.toStatus === etapa && evt.date === data && evt.time);
    if (evento) {
      entidade[campoHora] = evento.time;
    } else if (entidade.registrationDate === data && entidade.registrationTime) {
      entidade[campoHora] = entidade.registrationTime;
    }
  });
  // Etapa de início espelha "em andamento" nas tarefas
  if (entidade.inProgressDate && entidade.inProgressDate === entidade.startDate) {
    const hora = entidade.inProgressTime || entidade.startTime || '';
    entidade.inProgressTime = hora;
    entidade.startTime = hora;
  }
}

function normalizarTarefa(tarefa) {
  const hojeISO = obterDataHojeISO();
  const statusKanbanValido = STATUS_KANBAN_TAREFA.includes(tarefa.kanbanStatus) ? tarefa.kanbanStatus : null;
  let statusKanban = statusKanbanValido;
  if (!statusKanban) {
    statusKanban = tarefa.status === 'completed' ? 'concluida' : tarefa.scheduledDate ? 'agendada' : 'ociosa';
  }

  const dataAndamento = tarefa.inProgressDate || tarefa.startDate || '';
  const horaAndamento = tarefa.inProgressTime || tarefa.startTime || '';

  const historico = Array.isArray(tarefa.history) ? tarefa.history : [];
  const colunasVisitadas = Array.isArray(tarefa.visitedStatuses)
    ? Array.from(new Set([...tarefa.visitedStatuses, statusKanban]))
    : Array.from(new Set(['ociosa', statusKanban].filter(Boolean)));

  if (historico.length === 0) {
    historico.unshift({
      id: 'evt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      timestamp: new Date().toISOString(),
      date: tarefa.registrationDate || hojeISO,
      time: tarefa.registrationTime || obterHoraAgoraHHMM(),
      fromStatus: null,
      toStatus: statusKanban,
      type: 'creation',
      reason: 'Cadastro inicial da tarefa',
      userNote: '',
      alreadyVisitedTarget: false
    });
  }

  const resultado = {
    id: tarefa.id || 't_' + Math.random().toString(36).slice(2, 8),
    text: tarefa.text || '',
    status: statusKanban === 'concluida' ? 'completed' : 'pending',
    kanbanStatus: statusKanban,
    note: tarefa.note || '',
    isUrgent: !!tarefa.isUrgent,
    priorityRank: tarefa.isUrgent ? Number(tarefa.priorityRank) || 0 : 0,
    registrationDate: tarefa.registrationDate || hojeISO,
    registrationTime: tarefa.registrationTime || '',
    scheduledDate: tarefa.scheduledDate || '',
    scheduledTime: tarefa.scheduledTime || '',
    scheduledAtDate: tarefa.scheduledAtDate || '',
    scheduledAtTime: tarefa.scheduledAtTime || '',
    inProgressDate: dataAndamento,
    inProgressTime: horaAndamento,
    startDate: dataAndamento,
    startTime: horaAndamento,
    completionDate: tarefa.completionDate || '',
    completionTime: tarefa.completionTime || '',
    visitedStatuses: colunasVisitadas,
    history: historico,
    phaseNotes: Array.isArray(tarefa.phaseNotes) ? tarefa.phaseNotes : []
  };
  completarHorasAusentes(resultado);
  return resultado;
}

function normalizarCliente(cliente) {
  const copia = JSON.parse(JSON.stringify(cliente || {}));
  if (!Array.isArray(copia.tasks)) copia.tasks = [];
  if (!Array.isArray(copia.observations)) copia.observations = [];
  if (!Array.isArray(copia.history)) copia.history = [];
  if (copia.building === undefined) copia.building = '';
  if (!copia.installationStatus) copia.installationStatus = 'ociosa';

  copia.recordType = copia.recordType || 'obra';
  copia.isUrgent = !!copia.isUrgent;
  copia.priorityRank = copia.isUrgent ? Number(copia.priorityRank) || 0 : 0;

  if (!copia.registrationDate) {
    if (copia.id && copia.id.startsWith('c_')) {
      const timestamp = parseInt(copia.id.replace('c_', ''), 10);
      if (!isNaN(timestamp)) {
        const dataObj = new Date(timestamp);
        copia.registrationDate = dataObj.toISOString().split('T')[0];
        copia.registrationTime =
          String(dataObj.getHours()).padStart(2, '0') + ':' + String(dataObj.getMinutes()).padStart(2, '0');
      }
    }
    if (!copia.registrationDate) {
      copia.registrationDate = obterDataHojeISO();
      copia.registrationTime = '';
    }
  }

  copia.scheduledDate = copia.scheduledDate || '';
  copia.scheduledTime = copia.scheduledTime || '';
  copia.startDate = copia.startDate || '';
  copia.startTime = copia.startTime || '';
  copia.completionDate = copia.completionDate || '';
  copia.completionTime = copia.completionTime || '';
  copia.cancellationDate = copia.cancellationDate || '';
  copia.cancellationTime = copia.cancellationTime || '';
  copia.scheduledAtDate = copia.scheduledAtDate || '';
  copia.scheduledAtTime = copia.scheduledAtTime || '';

  copia.visitedStatuses = Array.isArray(copia.visitedStatuses)
    ? Array.from(new Set([...copia.visitedStatuses, copia.installationStatus]))
    : Array.from(new Set(['ociosa', copia.installationStatus].filter(Boolean)));

  if (copia.history.length === 0) {
    copia.history.unshift({
      id: 'evt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      timestamp: new Date().toISOString(),
      date: copia.registrationDate,
      time: copia.registrationTime || obterHoraAgoraHHMM(),
      fromStatus: null,
      toStatus: copia.installationStatus,
      type: 'creation',
      reason: 'Cadastro inicial do registro',
      userNote: '',
      alreadyVisitedTarget: false
    });
  }

  if (!Array.isArray(copia.phaseNotes)) copia.phaseNotes = [];
  completarHorasAusentes(copia);
  copia.tasks = copia.tasks.map(normalizarTarefa);
  return copia;
}

function registrarEventoHistorico(entidade, fromStatus, toStatus, tipo, motivo, notaUsuario = '', extra = {}) {
  if (!Array.isArray(entidade.history)) {
    entidade.history = [];
  }
  if (!Array.isArray(entidade.visitedStatuses)) {
    entidade.visitedStatuses = fromStatus ? [fromStatus] : [];
  }

  const jaPassouPelaColuna = toStatus ? entidade.visitedStatuses.includes(toStatus) : false;
  const agora = new Date();

  // Evita poluição de "vai e vem" quando o usuário corrige um engano voltando para uma coluna já visitada
  if (tipo === 'correction' && jaPassouPelaColuna) {
    const eventoAnteriorErrado = entidade.history.find(
      item => item.toStatus === fromStatus && item.type !== 'correction'
    );
    if (eventoAnteriorErrado) {
      eventoAnteriorErrado.supersededByCorrection = true;
    }
  }

  const evento = {
    id: 'evt_' + agora.getTime() + '_' + Math.random().toString(36).slice(2, 6),
    timestamp: agora.toISOString(),
    date: obterDataHojeISO(),
    time: obterHoraAgoraHHMM(),
    fromStatus: fromStatus,
    toStatus: toStatus,
    type: tipo, // 'creation', 'transition', 'reschedule', 'regression', 'correction'
    reason: motivo || 'Movimentação de fase',
    userNote: notaUsuario,
    alreadyVisitedTarget: jaPassouPelaColuna,
    supersededByCorrection: false
  };
  Object.assign(evento, extra);

  if (toStatus && !entidade.visitedStatuses.includes(toStatus)) {
    entidade.visitedStatuses.push(toStatus);
  }

  entidade.history.unshift(evento);
  return evento;
}

function salvarEstado() {
  atribuirCodigosMinimalistas();
  garantirOrdemPrioridade();
  const gravou = gerenciadorArmazenamento.salvarItem(CHAVE_STORAGE_PRINCIPAL, JSON.stringify(dadosClientes));
  if (gravou) {
    gerenciadorArmazenamento.salvarItem(CHAVE_STORAGE_VERSAO, String(VERSAO_ESQUEMA_DADOS));
    avisoFalhaGravacaoExibido = false;
  } else if (!avisoFalhaGravacaoExibido) {
    avisoFalhaGravacaoExibido = true;
    alert('ATENÇÃO: não foi possível salvar os dados neste navegador (armazenamento cheio ou bloqueado). Exporte um backup agora (botão de download) para não perder alterações.');
  }
  return gravou;
}

function alternarCaixaFinanceiraPrivada() {
  const cartao = document.getElementById('private-financial-card');
  if (cartao) {
    cartao.classList.toggle('hidden');
  }
}

function inicializarAplicacao() {
  const { lista, origem } = carregarDadosArmazenados();
  let versaoSalva = 0;
  try {
    versaoSalva = Number(gerenciadorArmazenamento.obterItem(CHAVE_STORAGE_VERSAO)) || 0;
  } catch (_) {}

  // Guarda cópia de segurança antes de migrar dados de uma versão anterior do esquema
  if (origem === 'principal' && versaoSalva < VERSAO_ESQUEMA_DADOS && lista.length > 0) {
    gerenciadorArmazenamento.salvarItem(CHAVE_STORAGE_SEGURANCA, JSON.stringify(lista));
  }

  dadosClientes = sanearListaRegistros(lista);
  atribuirCodigosMinimalistas();
  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  renderizarAplicacao();
}

// Mantém várias abas/janelas sincronizadas e evita sobrescrever dados alterados em outra aba
window.addEventListener('storage', evento => {
  if (evento.key !== CHAVE_STORAGE_PRINCIPAL || !evento.newValue) return;
  try {
    dadosClientes = sanearListaRegistros(extrairListaDoBackup(JSON.parse(evento.newValue)));
    atribuirCodigosMinimalistas();
    preencherOpcoesFiltroTarefasPendentes();
    renderizarAplicacao();
    exibirToast('Dados atualizados por outra aba deste navegador.');
  } catch (erro) {
    console.warn('Falha ao sincronizar dados de outra aba:', erro);
  }
});

function abrirModalAdicionarCliente() {
  const modal = document.getElementById('modal-add-client');
  if (modal) modal.classList.remove('hidden');
}

function fecharModalAdicionarCliente() {
  const modal = document.getElementById('modal-add-client');
  if (modal) modal.classList.add('hidden');
}

function fecharTelaGerenciamento() {
  alternarAba(abaAnteriorAtiva || 'overview');
}

function excluirClientePeloGerenciamento() {
  if (!idClienteAtivo) return;
  const cliente = dadosClientes.find(c => c.id === idClienteAtivo);
  if (!cliente) return;

  if (
    confirm(
      `Tem certeza absoluta que deseja excluir definitivamente o registro "${cliente.name}"?\nEsta ação não poderá ser desfeita.`
    )
  ) {
    dadosClientes = dadosClientes.filter(c => c.id !== idClienteAtivo);
    salvarEstado();
    preencherOpcoesFiltroTarefasPendentes();
    idClienteAtivo = null;
    renderizarAplicacao();
    alternarAba(abaAnteriorAtiva || 'overview');
    exibirToast('Registro excluído com sucesso.');
  }
}

function salvarEFecharTelaGerenciamento() {
  const cliente = dadosClientes.find(c => c.id === idClienteAtivo);
  if (!cliente) return;

  const campoNome = document.getElementById('edit-client-name');
  if (campoNome) cliente.name = campoNome.value.trim();

  const campoLocal = document.getElementById('edit-client-building');
  if (campoLocal) cliente.building = campoLocal.value.trim();

  const campoTipo = document.getElementById('edit-client-type');
  if (campoTipo) cliente.recordType = campoTipo.value;

  const campoUrgente = document.getElementById('edit-client-urgent');
  if (campoUrgente) {
    cliente.isUrgent = campoUrgente.checked;
    if (!cliente.isUrgent) cliente.priorityRank = 0;
  }

  const campoDataCadastro = document.getElementById('edit-registration-date');
  const campoHoraCadastro = document.getElementById('edit-registration-time');
  if (campoDataCadastro) cliente.registrationDate = campoDataCadastro.value;
  if (campoHoraCadastro) cliente.registrationTime = campoHoraCadastro.value;

  const campoDataAgendada = document.getElementById('edit-scheduled-date');
  const campoHoraAgendada = document.getElementById('edit-scheduled-time');
  if (campoDataAgendada) cliente.scheduledDate = campoDataAgendada.value;
  if (campoHoraAgendada) cliente.scheduledTime = campoHoraAgendada.value;

  const campoDataInicio = document.getElementById('edit-start-date');
  const campoHoraInicio = document.getElementById('edit-start-time');
  if (campoDataInicio) cliente.startDate = campoDataInicio.value;
  if (campoHoraInicio) cliente.startTime = campoHoraInicio.value;

  const campoDataConclusao = document.getElementById('edit-completion-date');
  const campoHoraConclusao = document.getElementById('edit-completion-time');
  if (campoDataConclusao) cliente.completionDate = campoDataConclusao.value;
  if (campoHoraConclusao) cliente.completionTime = campoHoraConclusao.value;

  const linhasObservacao = document.querySelectorAll('#management-observations-list .obs-mgmt-row');
  cliente.observations = [];
  linhasObservacao.forEach(linha => {
    const entrada = linha.querySelector('.obs-text');
    if (entrada && entrada.value.trim()) {
      cliente.observations.push({
        id: 'obs_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        date: obterDataHojeISO(),
        text: entrada.value.trim()
      });
    }
  });

  const linhasTarefa = document.querySelectorAll('#management-tasks-list .task-mgmt-row');
  const tarefasAtualizadas = [];
  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();

  linhasTarefa.forEach(linha => {
    const entradaTexto = linha.querySelector('.task-text-input');
    const entradaNota = linha.querySelector('.task-note-input');
    const entradaDataPrazo = linha.querySelector('.task-date-input');
    const entradaHoraPrazo = linha.querySelector('.task-time-input');
    const caixaConclusao = linha.querySelector('.task-status-checkbox');
    const seletorFase = linha.querySelector('.task-kstatus-select');

    const entradaDataCadastro = linha.querySelector('.task-reg-date-input');
    const entradaHoraCadastro = linha.querySelector('.task-reg-time-input');
    const entradaDataAgendadaFase = linha.querySelector('.task-sched-phase-date-input');
    const entradaHoraAgendadaFase = linha.querySelector('.task-sched-phase-time-input');
    const entradaDataAndamento = linha.querySelector('.task-progress-date-input');
    const entradaHoraAndamento = linha.querySelector('.task-progress-time-input');
    const entradaDataConclusao = linha.querySelector('.task-done-date-input');
    const entradaHoraConclusao = linha.querySelector('.task-done-time-input');

    if (entradaTexto && entradaTexto.value.trim()) {
      const idExistente = linha.dataset.taskId;
      const tarefaAntiga = (cliente.tasks || []).find(t => t.id === idExistente);

      const dataLimite = entradaDataPrazo ? entradaDataPrazo.value : '';
      const horaLimite = entradaHoraPrazo ? entradaHoraPrazo.value : '';
      let fase = seletorFase ? seletorFase.value : 'ociosa';

      if (caixaConclusao && caixaConclusao.checked) {
        fase = 'concluida';
      } else if (fase === 'concluida' && caixaConclusao && !caixaConclusao.checked) {
        fase = dataLimite ? 'agendada' : 'ociosa';
      }

      if (fase === 'ociosa' && dataLimite) fase = 'agendada';

      const dataCadastro = (entradaDataCadastro ? entradaDataCadastro.value : '') || linha.dataset.regDate || hojeISO;
      const horaCadastro = (entradaHoraCadastro ? entradaHoraCadastro.value : '') || linha.dataset.regTime || '';

      let dataAgendadaFase =
        (entradaDataAgendadaFase ? entradaDataAgendadaFase.value : '') || linha.dataset.scheduledAtDate || '';
      let horaAgendadaFase =
        (entradaHoraAgendadaFase ? entradaHoraAgendadaFase.value : '') || linha.dataset.scheduledAtTime || '';
      if ((fase === 'agendada' || dataLimite) && !dataAgendadaFase) {
        dataAgendadaFase = hojeISO;
        horaAgendadaFase = agoraHHMM;
      }

      let dataAndamento =
        (entradaDataAndamento ? entradaDataAndamento.value : '') ||
        linha.dataset.inProgressDate ||
        linha.dataset.startDate ||
        '';
      let horaAndamento =
        (entradaHoraAndamento ? entradaHoraAndamento.value : '') ||
        linha.dataset.inProgressTime ||
        linha.dataset.startTime ||
        '';
      if (fase === 'andamento' && !dataAndamento) {
        dataAndamento = hojeISO;
        horaAndamento = agoraHHMM;
      }

      let dataConclusao = (entradaDataConclusao ? entradaDataConclusao.value : '') || linha.dataset.completionDate || '';
      let horaConclusao = (entradaHoraConclusao ? entradaHoraConclusao.value : '') || linha.dataset.completionTime || '';
      if (fase === 'concluida') {
        if (!dataConclusao) {
          dataConclusao = hojeISO;
          horaConclusao = agoraHHMM;
        }
      } else {
        dataConclusao = '';
        horaConclusao = '';
      }

      const historicoObj = tarefaAntiga ? [...(tarefaAntiga.history || [])] : [];
      const visitadasObj = tarefaAntiga ? [...(tarefaAntiga.visitedStatuses || [])] : ['ociosa'];
      const faseAntiga = tarefaAntiga ? tarefaAntiga.kanbanStatus : null;

      if (faseAntiga && faseAntiga !== fase) {
        const ordemAntiga = ORDEM_STATUS[faseAntiga] || 1;
        const ordemNova = ORDEM_STATUS[fase] || 1;
        const tipoEvento = ordemNova < ordemAntiga ? 'regression' : 'transition';
        const motivoEvento =
          ordemNova < ordemAntiga ? 'Recuo de fase via Gerenciamento' : 'Avanço de fase via Gerenciamento';

        if (!visitadasObj.includes(fase)) visitadasObj.push(fase);

        historicoObj.unshift({
          id: 'evt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          timestamp: new Date().toISOString(),
          date: hojeISO,
          time: agoraHHMM,
          fromStatus: faseAntiga,
          toStatus: fase,
          type: tipoEvento,
          reason: motivoEvento,
          userNote: '',
          alreadyVisitedTarget: visitadasObj.includes(fase),
          supersededByCorrection: false
        });
      }

      tarefasAtualizadas.push({
        id: idExistente || 't_' + Math.random().toString(36).slice(2, 8),
        text: entradaTexto.value.trim(),
        note: entradaNota ? entradaNota.value.trim() : '',
        status: fase === 'concluida' ? 'completed' : 'pending',
        kanbanStatus: fase,
        isUrgent: linha.dataset.isUrgent === 'true',
        priorityRank: linha.dataset.isUrgent === 'true' ? Number(linha.dataset.priorityRank) || 0 : 0,
        registrationDate: dataCadastro,
        registrationTime: horaCadastro,
        scheduledDate: dataLimite,
        scheduledTime: horaLimite,
        scheduledAtDate: dataAgendadaFase,
        scheduledAtTime: horaAgendadaFase,
        inProgressDate: dataAndamento,
        inProgressTime: horaAndamento,
        startDate: dataAndamento,
        startTime: horaAndamento,
        completionDate: dataConclusao,
        completionTime: horaConclusao,
        visitedStatuses: visitadasObj,
        history: historicoObj,
        phaseNotes: tarefaAntiga && Array.isArray(tarefaAntiga.phaseNotes) ? tarefaAntiga.phaseNotes : []
      });
    }
  });

  cliente.tasks = tarefasAtualizadas;

  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  idClienteLinhaTempoSelecionado = null;
  renderizarAplicacao();
  alternarAba(abaAnteriorAtiva || 'overview');
  exibirToast('Registro salvo no navegador!');
}

function escaparAtributo(valor) {
  if (!valor) return '';
  return valor
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function lidarComAdicionarCliente(evento) {
  evento.preventDefault();
  const nome = document.getElementById('new-client-name').value.trim();
  const local = document.getElementById('new-client-building').value.trim();
  const tipoRegistro = document.getElementById('new-client-type')
    ? document.getElementById('new-client-type').value
    : 'obra';
  const urgente = document.getElementById('new-client-urgent')
    ? document.getElementById('new-client-urgent').checked
    : false;
  const dataAgendada = document.getElementById('new-client-scheduled-date').value;
  const horaAgendada = document.getElementById('new-client-scheduled-time').value;
  const observacaoInicial = document.getElementById('new-client-obs').value.trim();

  if (!nome) return;
  if (dataAgendada && !horaAgendada) {
    exibirToast('Informe também a hora agendada.');
    document.getElementById('new-client-scheduled-time').focus();
    return;
  }

  const dataCadastro = obterDataHojeISO();
  const horaCadastro = obterHoraAgoraHHMM();
  const statusInicial = dataAgendada ? 'agendada' : 'ociosa';

  const novoCliente = normalizarCliente({
    id: 'c_' + Date.now(),
    name: nome,
    building: local,
    recordType: tipoRegistro,
    isUrgent: urgente,
    registrationDate: dataCadastro,
    registrationTime: horaCadastro,
    installationStatus: statusInicial,
    scheduledDate: dataAgendada,
    scheduledTime: horaAgendada,
    scheduledAtDate: dataAgendada ? dataCadastro : '',
    scheduledAtTime: dataAgendada ? horaCadastro : '',
    startDate: '',
    startTime: '',
    completionDate: '',
    completionTime: '',
    cancellationDate: '',
    cancellationTime: '',
    tasks: [],
    visitedStatuses: Array.from(new Set(['ociosa', statusInicial])),
    history: [
      {
        id: 'evt_' + Date.now() + '_init',
        timestamp: new Date().toISOString(),
        date: dataCadastro,
        time: horaCadastro,
        fromStatus: null,
        toStatus: statusInicial,
        type: 'creation',
        reason: 'Cadastro inicial da obra',
        userNote: '',
        alreadyVisitedTarget: false,
        supersededByCorrection: false
      }
    ],
    observations: observacaoInicial
      ? [
          {
            id: 'obs_' + Date.now(),
            date: dataCadastro,
            text: observacaoInicial
          }
        ]
      : []
  });

  dadosClientes.unshift(novoCliente);
  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  fecharModalAdicionarCliente();
  renderizarAplicacao();
  alternarAba('overview');
  exibirToast('Registro cadastrado e salvo!');
}

function alternarAba(idAba) {
  if (idAba !== 'manage') {
    abaAnteriorAtiva = idAba;
  }
  ['overview', 'table', 'gantt', 'schedule', 'manage'].forEach(aba => {
    const conteudo = document.getElementById('tab-content-' + aba);
    if (conteudo) conteudo.classList.add('hidden');
    const botao = document.getElementById('nav-tab-' + aba);
    if (botao) {
      botao.className =
        'py-3 px-4 text-sm font-semibold border-b-2 border-transparent text-zinc-500 hover:text-zinc-900 transition-all flex items-center whitespace-nowrap';
    }
  });

  const conteudoAlvo = document.getElementById('tab-content-' + idAba);
  if (conteudoAlvo) conteudoAlvo.classList.remove('hidden');

  const botaoAtivo = document.getElementById('nav-tab-' + idAba);
  if (botaoAtivo) {
    botaoAtivo.className =
      'py-3 px-4 text-sm font-semibold border-b-2 border-zinc-900 text-zinc-900 transition-all flex items-center whitespace-nowrap';
  }

  const barraNavegacao = document.getElementById('main-navbar');
  if (barraNavegacao) {
    barraNavegacao.style.display = idAba === 'manage' ? 'none' : 'block';
  }
}

function alternarAbaEFiltrar(status) {
  definirFiltroStatus(status);
  alternarAba('table');
}

function formatarParaDDMMAAAA(dataStr) {
  if (!dataStr) return 'N/I';
  const partes = dataStr.split('-');
  if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
  return dataStr;
}

function formatarDataInteligente(dataStr, horaStr) {
  if (!dataStr) return 'N/I';
  const dataFormatada = formatarParaDDMMAAAA(dataStr);
  const sufixoHora = horaStr ? ` às ${horaStr}` : '';
  const partes = dataStr.split('-');
  if (partes.length !== 3) return dataFormatada + sufixoHora;

  const dataAlvo = new Date(parseInt(partes[0], 10), parseInt(partes[1], 10) - 1, parseInt(partes[2], 10));
  if (isNaN(dataAlvo.getTime())) return dataFormatada + sufixoHora;

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const diferencaDias = Math.round((dataAlvo.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));

  if (diferencaDias === 0) return `Hoje (${dataFormatada})${sufixoHora}`;
  if (diferencaDias === -1) return `Ontem (${dataFormatada})${sufixoHora}`;
  if (diferencaDias === 1) return `Amanhã (${dataFormatada})${sufixoHora}`;
  if (diferencaDias >= 2 && diferencaDias <= 6) {
    const diasSemana = [
      'Domingo',
      'Segunda-feira',
      'Terça-feira',
      'Quarta-feira',
      'Quinta-feira',
      'Sexta-feira',
      'Sábado'
    ];
    return `${diasSemana[dataAlvo.getDay()]} (${dataFormatada})${sufixoHora}`;
  }
  return `${dataFormatada}${sufixoHora}`;
}

function obterClassesCorData(dataStr) {
  if (!dataStr) {
    return {
      bg: 'bg-zinc-100',
      text: 'text-zinc-600',
      border: 'border-zinc-200',
      icon: '<i class="fa-solid fa-clock text-zinc-500"></i>'
    };
  }
  const partes = dataStr.split('-');
  if (partes.length !== 3) {
    return {
      bg: 'bg-zinc-100',
      text: 'text-zinc-600',
      border: 'border-zinc-200',
      icon: '<i class="fa-solid fa-calendar text-zinc-400"></i>'
    };
  }

  const dataAlvo = new Date(parseInt(partes[0], 10), parseInt(partes[1], 10) - 1, parseInt(partes[2], 10));
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const diferencaDias = Math.round((dataAlvo.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));

  if (diferencaDias < 0) {
    return {
      bg: 'bg-rose-50',
      text: 'text-rose-800',
      border: 'border-rose-300',
      icon: '<i class="fa-solid fa-triangle-exclamation text-rose-600"></i>'
    };
  }
  if (diferencaDias === 0) {
    return {
      bg: 'bg-amber-50',
      text: 'text-amber-900',
      border: 'border-amber-300',
      icon: '<i class="fa-solid fa-bolt text-amber-600"></i>'
    };
  }
  if (diferencaDias >= 1 && diferencaDias <= 7) {
    return {
      bg: 'bg-purple-50',
      text: 'text-purple-800',
      border: 'border-purple-200',
      icon: '<i class="fa-solid fa-calendar-day text-purple-600"></i>'
    };
  }
  return {
    bg: 'bg-zinc-100',
    text: 'text-zinc-600',
    border: 'border-zinc-200',
    icon: '<i class="fa-solid fa-calendar text-[#404040]"></i>'
  };
}

function preencherOpcoesFiltroTarefasPendentes() {
  const seletor = document.getElementById('filter-task-type');
  if (!seletor) return;
  const valorAtual = seletor.value;
  const conjuntoTarefasPendentes = new Set();

  dadosClientes.forEach(cliente => {
    if (cliente.installationStatus !== 'cancelada' && Array.isArray(cliente.tasks)) {
      cliente.tasks.forEach(tarefa => {
        if (tarefa.text && tarefa.status !== 'completed') {
          conjuntoTarefasPendentes.add(tarefa.text.trim());
        }
      });
    }
  });

  seletor.innerHTML = '<option value="all">Todas</option>';
  conjuntoTarefasPendentes.forEach(nomeTarefa => {
    const opcao = document.createElement('option');
    opcao.value = nomeTarefa;
    opcao.textContent = nomeTarefa;
    if (nomeTarefa === valorAtual) opcao.selected = true;
    seletor.appendChild(opcao);
  });
}

function definirFiltroStatus(status) {
  filtroStatusAtual = status;
  filtrarApenasTarefasPendentes = false;
  ['all', 'ociosa', 'agendada', 'andamento', 'concluida', 'cancelada'].forEach(chave => {
    const botao = document.getElementById('btn-filter-' + chave);
    if (botao) {
      botao.className =
        chave === status
          ? 'px-3 py-1.5 rounded-lg text-xs font-bold transition-all bg-zinc-900 text-white shadow-xs'
          : 'px-3 py-1.5 rounded-lg text-xs font-bold transition-all bg-zinc-100 text-zinc-700 hover:bg-zinc-200';
    }
  });
  const botaoPendentes = document.getElementById('btn-filter-pending-only');
  if (botaoPendentes) {
    botaoPendentes.className =
      'px-3.5 py-2 rounded-lg text-sm font-semibold transition-all bg-white text-zinc-700 hover:bg-zinc-50 border border-zinc-300 whitespace-nowrap';
  }
  renderizarAplicacao();
}

function alternarFiltroPendentes() {
  filtrarApenasTarefasPendentes = !filtrarApenasTarefasPendentes;
  filtroStatusAtual = 'all';

  ['all', 'ociosa', 'agendada', 'andamento', 'concluida', 'cancelada'].forEach(chave => {
    const botao = document.getElementById('btn-filter-' + chave);
    if (botao) {
      botao.className =
        'px-3 py-1.5 rounded-lg text-xs font-bold transition-all bg-zinc-100 text-zinc-700 hover:bg-zinc-200';
    }
  });

  const botaoPendentes = document.getElementById('btn-filter-pending-only');
  if (botaoPendentes) {
    botaoPendentes.className = filtrarApenasTarefasPendentes
      ? 'px-3.5 py-2 rounded-lg text-sm font-semibold transition-all bg-zinc-900 text-white shadow-xs border border-zinc-900 whitespace-nowrap'
      : 'px-3.5 py-2 rounded-lg text-sm font-semibold transition-all bg-white text-zinc-700 hover:bg-zinc-50 border border-zinc-300 whitespace-nowrap';
  }

  renderizarAplicacao();
}

function exportarDadosJSON() {
  const pacote = {
    app: 'quadro-controle-obras',
    schemaVersion: VERSAO_ESQUEMA_DADOS,
    exportedAt: new Date().toISOString(),
    count: dadosClientes.length,
    data: dadosClientes
  };
  const blob = new Blob([JSON.stringify(pacote, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const linkDownload = document.createElement('a');
  linkDownload.href = url;
  linkDownload.download = 'backup_obras_' + obterDataHojeISO() + '.json';
  document.body.appendChild(linkDownload);
  linkDownload.click();
  document.body.removeChild(linkDownload);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  exibirToast('Backup exportado com sucesso!');
}

function importarDadosJSON(evento) {
  const entrada = evento.target;
  const arquivo = entrada.files && entrada.files[0];
  if (!arquivo) return;

  const leitor = new FileReader();
  leitor.onload = function(e) {
    try {
      const dadosAnalisados = JSON.parse(e.target.result);
      const dadosBrutos = extrairListaDoBackup(dadosAnalisados);
      const importados = sanearListaRegistros(dadosBrutos);

      if (dadosBrutos.length > 0 && importados.length === 0) {
        throw new Error('Nenhum registro válido encontrado no arquivo.');
      }
      const versaoArquivo = dadosAnalisados && !Array.isArray(dadosAnalisados) ? Number(dadosAnalisados.schemaVersion) || 0 : 0;
      if (versaoArquivo > VERSAO_ESQUEMA_DADOS) {
        if (!confirm('Este backup foi gerado por uma versão mais nova da aplicação. Alguns campos podem ser ignorados. Continuar?')) {
          entrada.value = '';
          return;
        }
      }
      if (
        !confirm(
          `Importar ${importados.length} registro(s) substituirá os ${dadosClientes.length} registro(s) atuais.\nUma cópia de segurança dos dados atuais será mantida no navegador. Continuar?`
        )
      ) {
        entrada.value = '';
        return;
      }

      // Cópia de segurança dos dados atuais antes de substituir
      gerenciadorArmazenamento.salvarItem(CHAVE_STORAGE_SEGURANCA, JSON.stringify(dadosClientes));

      dadosClientes = importados;
      atribuirCodigosMinimalistas();
      salvarEstado();
      preencherOpcoesFiltroTarefasPendentes();
      renderizarAplicacao();
      exibirToast(`Backup importado: ${importados.length} registro(s) salvos no navegador!`);
      entrada.value = '';
    } catch (erro) {
      console.error('Erro ao importar JSON:', erro);
      alert('Erro ao importar: o arquivo selecionado não é compatível.\n' + (erro && erro.message ? erro.message : ''));
      entrada.value = '';
    }
  };
  leitor.onerror = function() {
    alert('Não foi possível ler o arquivo selecionado.');
    entrada.value = '';
  };
  leitor.readAsText(arquivo);
}

function exibirToast(mensagem, acaoDesfazer = null) {
  const toast = document.getElementById('toast');
  if (!toast) return;

  if (acaoDesfazer) {
    toast.innerHTML = `
      <div class="flex items-center gap-3">
        <span>${mensagem}</span>
        <button id="toast-undo-btn" class="bg-white/10 hover:bg-white/20 text-orange-300 text-xs px-2.5 py-1 rounded-full font-bold uppercase tracking-wider transition-all">Desfazer</button>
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

function renderizarAplicacao() {
  calcularERenderizarFinanceiro();
  renderizarEstatisticasEGraficos();
  renderizarQuadroKanban();
  renderizarGantt();
  renderizarTabela();
  renderizarWidgetLinhaTempo();
  atualizarBadgeSinoPendencias();
}

function calcularERenderizarFinanceiro() {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const diaAtual = hoje.getDate();
  let inicioCiclo, fimCiclo, proximoDia5;

  if (diaAtual <= 5) {
    inicioCiclo = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 6);
    fimCiclo = new Date(hoje.getFullYear(), hoje.getMonth(), 5, 23, 59, 59);
    proximoDia5 = new Date(hoje.getFullYear(), hoje.getMonth(), 5);
  } else {
    inicioCiclo = new Date(hoje.getFullYear(), hoje.getMonth(), 6);
    fimCiclo = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 5, 23, 59, 59);
    proximoDia5 = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 5);
  }

  const rotuloProximaData = document.getElementById('lbl-next-date');
  if (rotuloProximaData) {
    rotuloProximaData.textContent = `Apuração do ciclo: 06/${String(inicioCiclo.getMonth() + 1).padStart(2, '0')} a 05/${String(
      proximoDia5.getMonth() + 1
    ).padStart(2, '0')}/${proximoDia5.getFullYear()}`;
  }

  let concluidasNoCiclo = 0;
  dadosClientes.forEach(cliente => {
    const tipo = cliente.recordType || 'obra';
    if (tipo === 'obra' && cliente.installationStatus === 'concluida') {
      if (cliente.completionDate) {
        const partesConclusao = cliente.completionDate.split('-');
        if (partesConclusao.length === 3) {
          const dataConclusao = new Date(
            parseInt(partesConclusao[0], 10),
            parseInt(partesConclusao[1], 10) - 1,
            parseInt(partesConclusao[2], 10)
          );
          if (dataConclusao >= inicioCiclo && dataConclusao <= fimCiclo) concluidasNoCiclo++;
        }
      } else {
        concluidasNoCiclo++;
      }
    }
  });

  const valorVariavel = concluidasNoCiclo * 100.0;
  const totalPrevisto = 3800.0 + valorVariavel;

  const elementoFinanceiro = document.getElementById('dash-financial-next5');
  if (elementoFinanceiro) {
    elementoFinanceiro.textContent = `R$ ${totalPrevisto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
  }

  const rotuloQuantidade = document.getElementById('lbl-completed-count');
  if (rotuloQuantidade) rotuloQuantidade.textContent = concluidasNoCiclo;

  const rotuloVariavel = document.getElementById('lbl-variable-amount');
  if (rotuloVariavel) rotuloVariavel.textContent = `+ R$ ${valorVariavel.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
}

// ===================== KANBAN =====================
let visualizacaoKanban = 'tarefas';
let filtroTipoKanban = 'all';
let buscaKanban = '';
let apenasAtrasadasKanban = false;
const raiasRecolhidasKanban = {};
let idArrasteKanban = null;
let arrasteTarefa = null;
const LIMITE_CONCLUIDAS_TAREFAS = 8;

const RAIAS_TAREFAS = [
  { type: 'obra', title: 'Instalações Externas — Tarefas de Clientes', icon: 'fa-building', accent: 'text-zinc-800' },
  { type: 'interno', title: 'Grupo Cycosa Motors — Tarefas Internas', icon: 'fa-screwdriver-wrench', accent: 'text-zinc-800' }
];

const COLUNAS_TAREFAS = [
  { key: 'ociosa', icon: 'fa-inbox', color: 'amber', label: 'Ociosas' },
  { key: 'agendada', icon: 'fa-calendar-check', color: 'purple', label: 'Agendadas' },
  { key: 'andamento', icon: 'fa-bolt', color: 'sky', label: 'Em Andamento' },
  { key: 'concluida', icon: 'fa-circle-check', color: 'emerald', label: 'Concluídas' }
];

const COLUNAS_KANBAN = [
  { key: 'ociosa', icon: 'fa-inbox', color: 'amber', label: { obra: 'A Agendar', interno: 'A Fazer' } },
  { key: 'agendada', icon: 'fa-calendar-check', color: 'purple', label: { obra: 'Agendadas', interno: 'Programadas' } },
  { key: 'andamento', icon: 'fa-bolt', color: 'sky', label: { obra: 'Em Andamento', interno: 'Em Execução' } },
  { key: 'concluida', icon: 'fa-circle-check', color: 'emerald', label: { obra: 'Concluídas', interno: 'Feitas' } }
];

const RAIAS_KANBAN = [
  { type: 'obra', title: 'Instalações Externas (Obras de Clientes)', icon: 'fa-building', accent: 'text-zinc-800' },
  { type: 'interno', title: 'Serviços e Tarefas Internas', icon: 'fa-screwdriver-wrench', accent: 'text-zinc-800' }
];

const LIMITE_CONCLUIDAS_KANBAN = 6;

function definirTipoKanban(tipo) {
  filtroTipoKanban = tipo;
  renderizarQuadroKanban();
}

function definirBuscaKanban(valor) {
  buscaKanban = (valor || '').toLowerCase().trim();
  renderizarQuadroKanban();
}

function alternarAtrasadasKanban() {
  apenasAtrasadasKanban = !apenasAtrasadasKanban;
  renderizarQuadroKanban();
}

function alternarRaiaKanban(tipo) {
  raiasRecolhidasKanban[tipo] = !raiasRecolhidasKanban[tipo];
  renderizarQuadroKanban();
}

function definirVisualizacaoKanban(visualizacao) {
  visualizacaoKanban = visualizacao;
  renderizarQuadroKanban();
}

function clienteEstaAtrasadoKanban(cliente) {
  if (cliente.installationStatus === 'concluida') return false;
  const hoje = obterDataHojeISO();
  if (cliente.scheduledDate && cliente.scheduledDate < hoje) return true;
  return (cliente.tasks || []).some(
    tarefa => tarefa.status !== 'completed' && tarefa.scheduledDate && tarefa.scheduledDate < hoje
  );
}

function chaveOrdenacaoKanban(cliente) {
  return cliente.scheduledDate ? cliente.scheduledDate + 'T' + (cliente.scheduledTime || '00:00') : '9999-12-31';
}

// ===================== MOVIMENTAÇÃO: DATAS, COERÊNCIA E AUTORIZAÇÃO RETROATIVA =====================
const SENHA_RETROATIVA = '18192320'; // senha provisória (improvisada) exigida para registros retroativos
const TOLERANCIA_IMEDIATO_MIN = 5; // até 5 min antes de "agora" ainda conta como registro imediato
const CAMPOS_DATAS_TAREFA = [
  'scheduledDate', 'scheduledTime', 'scheduledAtDate', 'scheduledAtTime',
  'inProgressDate', 'inProgressTime', 'startDate', 'startTime', 'completionDate', 'completionTime'
];
const CAMPOS_DATAS_CLIENTE = [
  'scheduledDate', 'scheduledTime', 'scheduledAtDate', 'scheduledAtTime',
  'startDate', 'startTime', 'completionDate', 'completionTime', 'cancellationDate', 'cancellationTime'
];

function copiarCamposDatas(entidade, tipo) {
  const copia = {};
  (tipo === 'tarefa' ? CAMPOS_DATAS_TAREFA : CAMPOS_DATAS_CLIENTE).forEach(campo => {
    copia[campo] = entidade[campo] || '';
  });
  return copia;
}

// Ao recuar de etapa, as datas das etapas posteriores deixam de valer (ficam guardadas no histórico).
function limparDatasPosteriores(entidade, tipo, destino) {
  const ordem = ORDEM_STATUS[destino];
  if (!ordem) return;
  const zerar = campos => campos.forEach(campo => (entidade[campo] = ''));
  if (ordem < 2) zerar(['scheduledDate', 'scheduledTime', 'scheduledAtDate', 'scheduledAtTime']);
  if (ordem < 3) {
    zerar(tipo === 'tarefa' ? ['inProgressDate', 'inProgressTime', 'startDate', 'startTime'] : ['startDate', 'startTime']);
  }
  if (ordem < 4) zerar(['completionDate', 'completionTime']);
}

function compararMomentos(dataA, horaA, dataB, horaB) {
  if (dataA !== dataB) return dataA < dataB ? -1 : 1;
  if (!horaA || !horaB) return 0;
  return horaA < horaB ? -1 : horaA > horaB ? 1 : 0;
}

function minutosDesde(data, hora) {
  return (Date.now() - new Date(data + 'T' + (hora || '00:00') + ':00').getTime()) / 60000;
}

function formatarMomentoCurto(data, hora) {
  return formatarParaDDMMAAAA(data) + (hora ? ' às ' + hora : '');
}

function obterMomentosFases(entidade, tipo) {
  if (tipo === 'tarefa') {
    return [
      { rotulo: 'Cadastro', data: entidade.registrationDate, hora: entidade.registrationTime },
      { rotulo: 'Agendamento', data: entidade.scheduledAtDate, hora: entidade.scheduledAtTime },
      { rotulo: 'Início', data: entidade.inProgressDate || entidade.startDate, hora: entidade.inProgressTime || entidade.startTime },
      { rotulo: 'Conclusão', data: entidade.completionDate, hora: entidade.completionTime }
    ];
  }
  return [
    { rotulo: 'Cadastro', data: entidade.registrationDate, hora: entidade.registrationTime },
    { rotulo: 'Agendamento', data: entidade.scheduledAtDate, hora: entidade.scheduledAtTime },
    { rotulo: 'Início', data: entidade.startDate, hora: entidade.startTime },
    { rotulo: 'Conclusão', data: entidade.completionDate, hora: entidade.completionTime }
  ];
}

// Limites de coerência: a data de uma etapa não pode ficar antes das etapas anteriores já registradas
// nem depois das etapas posteriores já registradas.
function calcularLimitesCoerencia(entidade, tipo, fase) {
  const indiceAlvo = fase === 'concluida' ? 3 : fase === 'andamento' ? 2 : fase === 'agendada' ? 1 : 0;
  let min = null;
  let max = null;
  obterMomentosFases(entidade, tipo).forEach((momento, indice) => {
    if (!momento.data) return;
    if (indice < indiceAlvo) {
      if (!min || compararMomentos(momento.data, momento.hora, min.data, min.hora) > 0) min = momento;
    } else if (indice > indiceAlvo) {
      if (!max || compararMomentos(momento.data, momento.hora, max.data, max.hora) < 0) max = momento;
    }
  });
  return { min, max };
}

function obterContextoMovimentacao(mov) {
  if (mov.tipoEntidade === 'cliente') return { tipo: 'cliente', entidade: mov.alvo, cliente: mov.alvo };
  const { cliente, tarefa } = buscarTarefa(mov.alvo.clienteId, mov.alvo.tarefaId);
  return cliente && tarefa ? { tipo: 'tarefa', entidade: tarefa, cliente } : null;
}

// 'agendar' = pede a data para a qual foi agendada; 'momento' = início/conclusão (imediato, retroativo só com senha)
function obterModoDataDialogo(mov) {
  if (mov.statusDestino === 'agendada') return 'agendar';
  if (!mov.ehRecuo && (mov.statusDestino === 'andamento' || mov.statusDestino === 'concluida')) return 'momento';
  return null;
}

function mostrarErroDialogo(mensagem) {
  const caixa = document.getElementById('md-error');
  if (!caixa) return;
  caixa.textContent = mensagem;
  caixa.classList.remove('hidden');
}

function limparErroDialogo() {
  const caixa = document.getElementById('md-error');
  if (caixa) caixa.classList.add('hidden');
}

function abrirDialogoMovimentacao(alvo, tipoEntidade, statusDestino, ehRecuo) {
  const mov = { alvo, tipoEntidade, statusDestino, ehRecuo };
  const ctx = obterContextoMovimentacao(mov);
  const modal = document.getElementById('modal-move-dialog');
  if (!ctx || !modal) return;
  movimentacaoPendente = mov;

  const el = id => document.getElementById(id);
  const nome = ctx.tipo === 'tarefa' ? ctx.entidade.text : ctx.entidade.name;
  const rotuloOrigem = obterRotuloFaseNotas(ctx, obterFaseAtualNotas(ctx));
  const rotuloDestino = obterRotuloFaseNotas(ctx, statusDestino);

  el('md-title').textContent = ehRecuo ? 'Recuar / reagendar etapa' : 'Mover para: ' + rotuloDestino;
  el('md-subtitle').innerHTML = `<span class="font-mono text-xs bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700 mr-1">${escaparAtributo(
    ctx.entidade.code || ''
  )}</span>${escaparAtributo(nome)} · ${escaparAtributo(rotuloOrigem)} ➔ <strong>${escaparAtributo(rotuloDestino)}</strong>`;

  el('md-reason-section').classList.toggle('hidden', !ehRecuo);
  el('md-reason-text').value = '';
  el('md-reason-preset').value = '';
  el('md-is-correction').checked = false;

  const modo = obterModoDataDialogo(mov);
  el('md-date-section').classList.toggle('hidden', !modo);
  el('md-sched-block').classList.toggle('hidden', modo !== 'agendar');
  el('md-when-block').classList.toggle('hidden', modo !== 'momento');
  el('md-pass').value = '';
  el('md-pass-block').classList.add('hidden');
  limparErroDialogo();

  if (modo === 'agendar') {
    el('md-sched-date').value = ctx.entidade.scheduledDate || '';
    el('md-sched-date').min = ctx.entidade.registrationDate || '';
    el('md-sched-time').value = ctx.entidade.scheduledTime || '';
    atualizarEstadoDialogoMovimentacao();
  } else if (modo === 'momento') {
    el('md-when-label').textContent = statusDestino === 'andamento' ? 'Data e hora de início' : 'Data e hora de conclusão';
    el('md-retro-toggle').checked = false;
    const limites = calcularLimitesCoerencia(ctx.entidade, ctx.tipo, statusDestino);
    el('md-when-date').min = limites.min ? limites.min.data : '';
    el('md-when-date').max = obterDataHojeISO();
    alternarRetroDialogo();
  }

  modal.classList.remove('hidden');
  setTimeout(() => {
    const foco = ehRecuo ? el('md-reason-preset') : modo === 'agendar' ? el('md-sched-date') : el('md-confirm');
    if (foco) foco.focus();
  }, 50);
}

function alternarRetroDialogo() {
  const el = id => document.getElementById(id);
  el('md-when-date').value = obterDataHojeISO();
  el('md-when-time').value = obterHoraAgoraHHMM();
  el('md-pass').value = '';
  limparErroDialogo();
  atualizarEstadoDialogoMovimentacao();
}

function atualizarEstadoDialogoMovimentacao() {
  const mov = movimentacaoPendente;
  if (!mov) return;
  const ctx = obterContextoMovimentacao(mov);
  if (!ctx) return;
  const el = id => document.getElementById(id);
  const modo = obterModoDataDialogo(mov);
  let senhaNecessaria = false;

  if (modo === 'momento') {
    const ativo = el('md-retro-toggle').checked;
    el('md-when-date').disabled = !ativo;
    el('md-when-time').disabled = !ativo;
    if (ativo) {
      senhaNecessaria = true;
      const limites = calcularLimitesCoerencia(ctx.entidade, ctx.tipo, mov.statusDestino);
      const inferior = limites.min
        ? `${formatarMomentoCurto(limites.min.data, limites.min.hora)} (${limites.min.rotulo.toLowerCase()})`
        : 'o cadastro';
      const superior = limites.max
        ? ` e ${formatarMomentoCurto(limites.max.data, limites.max.hora)} (${limites.max.rotulo.toLowerCase()})`
        : ' e agora';
      el('md-hint').textContent = `Registro retroativo: informe uma data/hora entre ${inferior}${superior}. Exige a senha de autorização.`;
    } else {
      el('md-hint').textContent =
        'O registro será feito automaticamente com a data e a hora de agora. Marque a opção acima somente para registro retroativo.';
    }
  } else if (modo === 'agendar') {
    const dataEscolhida = el('md-sched-date').value;
    senhaNecessaria = !!dataEscolhida && dataEscolhida < obterDataHojeISO();
    el('md-hint').textContent = senhaNecessaria
      ? 'Data anterior a hoje é registro retroativo e exige a senha de autorização.'
      : 'Informe para qual data e hora a tarefa foi agendada. O momento do agendamento é registrado automaticamente.';
  }
  el('md-pass-block').classList.toggle('hidden', !senhaNecessaria);
}

function fecharModalMotivo() {
  movimentacaoPendente = null;
  const modal = document.getElementById('modal-move-dialog');
  if (modal) modal.classList.add('hidden');
}

function confirmarMotivoMovimentacao() {
  const mov = movimentacaoPendente;
  if (!mov) return;
  const ctx = obterContextoMovimentacao(mov);
  if (!ctx) {
    fecharModalMotivo();
    return;
  }
  const el = id => document.getElementById(id);
  limparErroDialogo();

  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();

  // 1) Motivo (apenas recuos / reagendamentos)
  let tipoEvento = 'transition';
  let motivoFinal = ctx.tipo === 'cliente' ? 'Avanço de etapa operacional' : 'Avanço de etapa da tarefa';
  let notaTexto = '';
  if (mov.ehRecuo) {
    const motivoPreset = el('md-reason-preset').value;
    notaTexto = el('md-reason-text').value.trim();
    const ehEngano = el('md-is-correction').checked;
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
    const dataPrazo = el('md-sched-date').value;
    const horaPrazo = el('md-sched-time').value;
    if (!dataPrazo) return mostrarErroDialogo('Informe a data para a qual a tarefa foi agendada.');
    if (!horaPrazo) return mostrarErroDialogo('Informe também a hora do agendamento.');
    const cadastro = ctx.entidade.registrationDate;
    if (cadastro && dataPrazo < cadastro) {
      return mostrarErroDialogo(`Data incoerente: o agendamento não pode ser anterior ao cadastro (${formatarParaDDMMAAAA(cadastro)}).`);
    }
    retroativo = dataPrazo < hojeISO;
    dados.prazoData = dataPrazo;
    dados.prazoHora = horaPrazo;
    if (retroativo) dados.extraEvento = { retroactive: true, effectiveDate: dataPrazo, effectiveTime: horaPrazo };
    if (!notaTexto) notaTexto = 'Agendada para ' + formatarMomentoCurto(dataPrazo, horaPrazo);
  } else if (modo === 'momento') {
    const retroAtivo = el('md-retro-toggle').checked;
    let data = hojeISO;
    let hora = agoraHHMM;
    if (retroAtivo) {
      data = el('md-when-date').value;
      hora = el('md-when-time').value;
      if (!data || !hora) return mostrarErroDialogo('Informe a data e a hora do registro retroativo.');
    }
    const limites = calcularLimitesCoerencia(ctx.entidade, ctx.tipo, mov.statusDestino);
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
    retroativo = retroAtivo && minutosDesde(data, hora) > TOLERANCIA_IMEDIATO_MIN;
    dados.data = data;
    dados.hora = hora;
    if (retroativo) dados.extraEvento = { retroactive: true, effectiveDate: data, effectiveTime: hora };
  }

  // 3) Autorização para registros retroativos
  if (retroativo) {
    const senha = el('md-pass').value;
    if (senha !== SENHA_RETROATIVA) {
      el('md-pass').value = '';
      return mostrarErroDialogo(
        senha ? 'Senha incorreta. Registro retroativo não autorizado.' : 'Informe a senha de autorização para registrar uma data retroativa.'
      );
    }
    motivoFinal += ' (registro retroativo autorizado)';
  }

  const { alvo, tipoEntidade, statusDestino } = mov;
  fecharModalMotivo();

  if (tipoEntidade === 'cliente') {
    executarMoverCliente(alvo, statusDestino, tipoEvento, motivoFinal, notaTexto, dados);
  } else {
    executarMoverTarefa(alvo.clienteId, alvo.tarefaId, statusDestino, tipoEvento, motivoFinal, notaTexto, dados);
  }
}

function moverClienteParaStatus(clienteId, novoStatus) {
  const cliente = dadosClientes.find(item => item.id === clienteId);
  if (!cliente || cliente.installationStatus === novoStatus) return;

  const ordemAtual = ORDEM_STATUS[cliente.installationStatus || 'ociosa'] || 1;
  const ordemNova = ORDEM_STATUS[novoStatus] || 1;
  abrirDialogoMovimentacao(cliente, 'cliente', novoStatus, ordemNova <= ordemAtual);
}

// Mantém a tela de gerenciamento coerente quando o status é alterado por ela (evita sobrescrever datas ao salvar)
function atualizarCamposGerenciamentoCliente(cliente) {
  if (idClienteAtivo !== cliente.id) return;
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
  atualizarUIStatusGerenciamento(cliente);
  renderizarHistoricoAuditoria(cliente, 'management-client-history-list');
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
    cliente.scheduledAtDate = hojeISO;
    cliente.scheduledAtTime = agoraHHMM;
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
  renderizarAplicacao();
  atualizarCamposGerenciamentoCliente(cliente);

  const coluna = COLUNAS_KANBAN.find(item => item.key === novoStatus);
  const acaoDesfazer = () => {
    cliente.installationStatus = statusAnterior;
    Object.assign(cliente, camposAnteriores);
    cliente.history = historicoAnterior;
    cliente.visitedStatuses = visitadasAnterior;
    salvarEstado();
    renderizarAplicacao();
    atualizarCamposGerenciamentoCliente(cliente);
  };

  exibirToast(
    'Movido para: ' + (coluna ? coluna.label[cliente.recordType === 'interno' ? 'interno' : 'obra'] : novoStatus),
    acaoDesfazer
  );
}

function avancarStatusCliente(clienteId) {
  const cliente = dadosClientes.find(item => item.id === clienteId);
  if (!cliente) return;
  const ordem = COLUNAS_KANBAN.map(item => item.key);
  const indice = ordem.indexOf(cliente.installationStatus || 'ociosa');
  if (indice >= 0 && indice < ordem.length - 1) moverClienteParaStatus(clienteId, ordem[indice + 1]);
}

function iniciarArrasteKanban(evento, id) {
  idArrasteKanban = id;
  evento.dataTransfer.effectAllowed = 'move';
  try {
    evento.dataTransfer.setData('text/plain', id);
  } catch (_) {}
  evento.currentTarget.classList.add('kb-dragging');
}

function finalizarArrasteKanban(evento) {
  idArrasteKanban = null;
  evento.currentTarget.classList.remove('kb-dragging');
  document.querySelectorAll('.kb-drop-over').forEach(elemento => elemento.classList.remove('kb-drop-over'));
}

function arrastarSobreKanban(evento, tipo) {
  const cliente = dadosClientes.find(item => item.id === idArrasteKanban);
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
  const cliente = dadosClientes.find(item => item.id === idArrasteKanban);
  if (cliente && (cliente.recordType === 'interno' ? 'interno' : 'obra') === tipo) {
    moverClienteParaStatus(cliente.id, status);
  }
}

function construirCartaoKanban(cliente, chaveColuna) {
  const tipo = cliente.recordType === 'interno' ? 'interno' : 'obra';
  const atrasado = clienteEstaAtrasadoKanban(cliente);
  const tarefas = cliente.tasks || [];
  const concluidas = tarefas.filter(tarefa => tarefa.status === 'completed').length;
  const pendentes = tarefas.filter(tarefa => tarefa.status !== 'completed' && tarefa.text);
  const percentual = tarefas.length ? Math.round((concluidas / tarefas.length) * 100) : 0;
  const bordaLateral = cliente.isUrgent
    ? 'border-l-rose-600 bg-rose-50/30 kb-card-urgent'
    : atrasado
      ? 'border-l-rose-500'
      : tipo === 'interno'
        ? 'border-l-indigo-400'
        : 'border-l-amber-400';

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

  const badgeUrgente = cliente.isUrgent ? htmlBadgePrioridade(cliente, 'cliente', cliente.id, '', false) : '';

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

  const botaoNota = htmlBotaoNotaFase(cliente, chaveColuna, cliente.id, '');
  const botaoDatas = htmlBotaoDatasCartao(cliente.id, '');
  const ordem = COLUNAS_KANBAN.map(item => item.key);
  const proximaColuna = COLUNAS_KANBAN[ordem.indexOf(chaveColuna) + 1];
  const botaoAvancar = proximaColuna
    ? `<button onclick="event.stopPropagation();avancarStatusCliente('${cliente.id}')" class="kb-btn-adv" title="Mover para ${proximaColuna.label[tipo]}">
        ${proximaColuna.label[tipo]} <i class="fa-solid fa-arrow-right"></i></button>`
    : '';

  return `
  <div id="kb-card-c-${cliente.id}" class="kb-card border-l-4 ${bordaLateral}" draggable="true"
       ondragstart="iniciarArrasteKanban(event,'${cliente.id}')" ondragend="finalizarArrasteKanban(event)"
       onclick="abrirTelaGerenciamento('${cliente.id}')">
    <div class="min-w-0">
      <div class="break-words">
        <span class="font-mono text-[10px] bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700 mr-1">${cliente.code || ''}</span>
        <h4 class="font-bold text-zinc-900 text-sm leading-snug inline">${escaparAtributo(cliente.name)}</h4>
      </div>
    </div>
    ${
      badgeUrgente || (atrasado && !cliente.isUrgent)
        ? `<div class="flex flex-wrap items-center gap-1">${badgeUrgente}${
            atrasado && !cliente.isUrgent
              ? '<span class="kb-chip bg-rose-100 text-rose-800 border-rose-300"><i class="fa-solid fa-triangle-exclamation"></i> Atrasada</span>'
              : ''
          }</div>`
        : ''
    }
    <p class="text-xs text-zinc-500 truncate"><i class="fa-solid fa-location-dot mr-1 text-zinc-400"></i>${escaparAtributo(
      cliente.building || 'Local não informado'
    )}</p>
    ${chipData ? `<div>${chipData}</div>` : ''}
    ${
      tarefas.length
        ? `
    <div>
      <div class="flex items-center justify-between text-[11px] text-zinc-500 mb-1">
        <span>Tarefas</span><span class="font-mono font-semibold">${concluidas}/${tarefas.length}</span>
      </div>
      <div class="w-full bg-zinc-100 rounded-full h-1.5"><div class="h-1.5 rounded-full ${
        percentual === 100 ? 'bg-emerald-500' : 'bg-brand'
      }" style="width:${percentual}%"></div></div>
    </div>
    ${htmlPendentes || maisPendentes ? `<ul class="space-y-1 text-xs">${htmlPendentes}${maisPendentes}</ul>` : ''}`
        : ''
    }
    <div class="pt-2 border-t border-zinc-100 space-y-2">
      <div class="kb-dates">${htmlDatasCartao(cliente, 'cliente')}</div>
      <div class="flex items-center justify-between gap-2 pt-1.5 border-t border-dashed border-zinc-200">
        <div class="flex items-center gap-1">${botaoDatas}${botaoNota}</div>
        ${botaoAvancar}
      </div>
    </div>
  </div>`;
}

function renderizarFiltrosKanban() {
  const barra = document.getElementById('kanban-filters');
  if (!barra) return;
  const chip = (valor, rotulo, icone) =>
    `<button onclick="definirTipoKanban('${valor}')" class="kb-filter ${
      filtroTipoKanban === valor ? 'kb-filter-on' : ''
    }"><i class="fa-solid ${icone} mr-1.5"></i>${rotulo}</button>`;
  const alternador = (valor, rotulo, icone) =>
    `<button onclick="definirVisualizacaoKanban('${valor}')" class="kb-seg ${
      visualizacaoKanban === valor ? 'kb-seg-on' : ''
    }"><i class="fa-solid ${icone} mr-1.5"></i>${rotulo}</button>`;
  barra.innerHTML = `
    <div class="kb-segmented">${alternador('tarefas', 'Por Tarefa', 'fa-list-check')}${alternador(
    'instalacoes',
    'Por Instalação',
    'fa-building'
  )}</div>
    ${chip('all', 'Tudo', 'fa-layer-group')}
    ${chip('obra', 'Instalações Externas', 'fa-building')}
    ${chip('interno', 'Cycosa Motors (Interno)', 'fa-screwdriver-wrench')}
    <button onclick="alternarAtrasadasKanban()" class="kb-filter ${
      apenasAtrasadasKanban ? 'kb-filter-danger' : ''
    }"><i class="fa-solid fa-triangle-exclamation mr-1.5"></i>Só atrasadas</button>`;
}

// ===================== PRIORIDADES (URGÊNCIA) COM ORDEM =====================
// priorityRank: 1 = mais urgente. Registros e tarefas têm filas separadas.
function entidadeEstaAbertaParaPrioridade(entidade, tipo) {
  const status = tipo === 'tarefa' ? entidade.kanbanStatus : entidade.installationStatus;
  return status !== 'concluida' && status !== 'cancelada';
}

function obterListaPrioridade(tipo) {
  const lista = [];
  dadosClientes.forEach(cliente => {
    if (tipo === 'cliente') {
      if (cliente.isUrgent && entidadeEstaAbertaParaPrioridade(cliente, 'cliente')) lista.push({ cliente, entidade: cliente });
    } else {
      (cliente.tasks || []).forEach(tarefa => {
        if (tarefa.isUrgent && entidadeEstaAbertaParaPrioridade(tarefa, 'tarefa')) lista.push({ cliente, entidade: tarefa });
      });
    }
  });
  return lista.sort((a, b) => (a.entidade.priorityRank || 1e9) - (b.entidade.priorityRank || 1e9));
}

// Garante que toda entidade urgente tenha posição única; novas urgências entram no fim da fila
function garantirOrdemPrioridade() {
  ['cliente', 'tarefa'].forEach(tipo => {
    const todas = [];
    dadosClientes.forEach(cliente => {
      if (tipo === 'cliente') todas.push(cliente);
      else (cliente.tasks || []).forEach(tarefa => todas.push(tarefa));
    });
    todas.forEach(item => {
      if (!item.isUrgent) item.priorityRank = 0;
    });
    const urgentes = todas.filter(item => item.isUrgent);
    const comPosicao = urgentes.filter(item => item.priorityRank > 0).sort((a, b) => a.priorityRank - b.priorityRank);
    const semPosicao = urgentes
      .filter(item => !(item.priorityRank > 0))
      .sort((a, b) => ((a.registrationDate || '') + (a.registrationTime || '')).localeCompare((b.registrationDate || '') + (b.registrationTime || '')));
    [...comPosicao, ...semPosicao].forEach((item, indice) => {
      item.priorityRank = indice + 1;
    });
  });
}

function obterPosicaoPrioridade(entidade, tipo) {
  if (!entidade.isUrgent || !entidadeEstaAbertaParaPrioridade(entidade, tipo)) return 0;
  const lista = obterListaPrioridade(tipo);
  const indice = lista.findIndex(item => item.entidade === entidade);
  return indice >= 0 ? indice + 1 : 0;
}

// Peso de ordenação nas colunas: menor = aparece antes
function pesoUrgenciaKanban(cliente, tarefa) {
  if (tarefa) {
    if (tarefa.isUrgent) return tarefa.priorityRank || 1e6;
    if (cliente.isUrgent) return 1e7 + (cliente.priorityRank || 0);
    return 1e9;
  }
  return cliente.isUrgent ? cliente.priorityRank || 1e6 : 1e9;
}

function moverPrioridade(tipo, clienteId, tarefaId, delta) {
  garantirOrdemPrioridade();
  const lista = obterListaPrioridade(tipo);
  const indice = lista.findIndex(item =>
    tipo === 'cliente' ? item.cliente.id === clienteId : item.cliente.id === clienteId && item.entidade.id === tarefaId
  );
  const destino = indice + delta;
  if (indice < 0 || destino < 0 || destino >= lista.length) return;
  const a = lista[indice].entidade;
  const b = lista[destino].entidade;
  [a.priorityRank, b.priorityRank] = [b.priorityRank, a.priorityRank];
  salvarEstado();
  renderizarAplicacao();
  exibirToast(`Prioridade #${destino + 1} definida.`);
}

function htmlBadgePrioridade(entidade, tipo, clienteId, tarefaId, herdada) {
  if (herdada) {
    return `<span class="kb-chip bg-rose-600 text-white border-rose-700 font-extrabold" title="Registro marcado como urgente"><i class="fa-solid fa-triangle-exclamation"></i> URGENTE</span>`;
  }
  const posicao = obterPosicaoPrioridade(entidade, tipo);
  const total = obterListaPrioridade(tipo).length;
  const rotulo = posicao ? `URGENTE #${posicao}` : 'URGENTE';
  const setas =
    total > 1 && posicao
      ? `<span class="kb-prio-arrows">
          <button type="button" ${posicao === 1 ? 'disabled' : ''} onclick="event.stopPropagation();moverPrioridade('${tipo}','${clienteId}','${tarefaId || ''}',-1)" title="Subir prioridade"><i class="fa-solid fa-chevron-up"></i></button>
          <button type="button" ${posicao === total ? 'disabled' : ''} onclick="event.stopPropagation();moverPrioridade('${tipo}','${clienteId}','${tarefaId || ''}',1)" title="Descer prioridade"><i class="fa-solid fa-chevron-down"></i></button>
        </span>`
      : '';
  return `<span class="kb-prio"><span class="kb-chip bg-rose-600 text-white border-rose-700 font-extrabold ${
    posicao === 1 ? 'animate-pulse' : ''
  }"><i class="fa-solid fa-triangle-exclamation"></i> ${rotulo}</span>${setas}</span>`;
}

// Rola até o cartão da fila de prioridades, expandindo a raia se estiver recolhida
function irParaCartaoPrioridade(tipo, clienteId, tarefaId) {
  const idCartao = tipo === 'tarefa' ? 'kb-card-t-' + tarefaId : 'kb-card-c-' + clienteId;
  const cliente = dadosClientes.find(c => c.id === clienteId);
  let cartao = document.getElementById(idCartao);

  if (!cartao && cliente) {
    // Raia recolhida ou filtro escondendo o cartão: expande a raia e limpa os filtros que o ocultam
    raiasRecolhidasKanban[cliente.recordType === 'interno' ? 'interno' : 'obra'] = false;
    if (filtroTipoKanban !== 'all' && filtroTipoKanban !== (cliente.recordType === 'interno' ? 'interno' : 'obra')) filtroTipoKanban = 'all';
    buscaKanban = '';
    apenasAtrasadasKanban = false;
    const campoBusca = document.querySelector('input[oninput^="setKanbanSearch"]');
    if (campoBusca) campoBusca.value = '';
    renderizarQuadroKanban();
    cartao = document.getElementById(idCartao);
  }
  if (!cartao) {
    exibirToast('Cartão não está visível no quadro (pode estar entre as concluídas antigas).');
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
  const tipo = visualizacaoKanban === 'instalacoes' ? 'cliente' : 'tarefa';
  const lista = obterListaPrioridade(tipo).filter(item => {
    const t = item.cliente.recordType === 'interno' ? 'interno' : 'obra';
    return filtroTipoKanban === 'all' || filtroTipoKanban === t;
  });
  if (!lista.length) {
    faixa.innerHTML = '';
    faixa.classList.add('hidden');
    return;
  }
  const itens = lista
    .slice(0, 8)
    .map((item, indice) => {
      const nome = tipo === 'tarefa' ? item.entidade.text : item.entidade.name;
      const contexto = tipo === 'tarefa' ? ` <span class="opacity-70">· ${escaparAtributo(item.cliente.name)}</span>` : '';
      const tarefaId = tipo === 'tarefa' ? item.entidade.id : '';
      return `<button type="button" class="kb-prio-item kb-prio-link" onclick="irParaCartaoPrioridade('${tipo}','${item.cliente.id}','${tarefaId}')" title="Ir até o cartão"><b>#${indice + 1}</b> ${escaparAtributo(nome || '—')}${contexto}</button>`;
    })
    .join('');
  const resto = lista.length > 8 ? `<span class="kb-prio-item opacity-70">+${lista.length - 8}</span>` : '';
  faixa.classList.remove('hidden');
  faixa.innerHTML = `<span class="kb-prio-title"><i class="fa-solid fa-triangle-exclamation"></i> Fila de prioridades</span>${itens}${resto}`;
}

function renderizarQuadroKanban() {
  renderizarFiltrosKanban();
  renderizarFaixaPrioridades();
  if (visualizacaoKanban === 'instalacoes') renderizarKanbanInstalacoes();
  else renderizarKanbanTarefas();
}

function tarefaEstaAtrasada(tarefa) {
  return tarefa.kanbanStatus !== 'concluida' && tarefa.scheduledDate && tarefa.scheduledDate < obterDataHojeISO();
}

function buscarTarefa(clienteId, tarefaId) {
  const cliente = dadosClientes.find(item => item.id === clienteId);
  const tarefa = cliente && (cliente.tasks || []).find(item => item.id === tarefaId);
  return { cliente, tarefa };
}

function moverTarefaParaStatus(clienteId, tarefaId, novoStatus) {
  const { cliente, tarefa } = buscarTarefa(clienteId, tarefaId);
  if (!cliente || !tarefa || tarefa.kanbanStatus === novoStatus) return;

  const ordemAtual = ORDEM_STATUS[tarefa.kanbanStatus || 'ociosa'] || 1;
  const ordemNova = ORDEM_STATUS[novoStatus] || 1;
  abrirDialogoMovimentacao({ clienteId, tarefaId }, 'tarefa', novoStatus, ordemNova <= ordemAtual);
}

function executarMoverTarefa(clienteId, tarefaId, novoStatus, tipoEvento, motivo, nota, dados = {}) {
  const { cliente, tarefa } = buscarTarefa(clienteId, tarefaId);
  if (!cliente || !tarefa) return;

  const statusAnterior = tarefa.kanbanStatus || 'ociosa';
  const camposAnteriores = copiarCamposDatas(tarefa, 'tarefa');
  const historicoAnterior = JSON.parse(JSON.stringify(tarefa.history || []));
  const visitadasAnterior = JSON.parse(JSON.stringify(tarefa.visitedStatuses || []));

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
    tarefa.scheduledAtDate = hojeISO;
    tarefa.scheduledAtTime = agoraHHMM;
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

  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  renderizarAplicacao();

  const acaoDesfazer = () => {
    tarefa.kanbanStatus = statusAnterior;
    tarefa.status = statusAnterior === 'concluida' ? 'completed' : 'pending';
    Object.assign(tarefa, camposAnteriores);
    tarefa.history = historicoAnterior;
    tarefa.visitedStatuses = visitadasAnterior;
    salvarEstado();
    renderizarAplicacao();
  };

  const colunaAlvo = COLUNAS_TAREFAS.find(item => item.key === novoStatus);
  exibirToast('Tarefa movida para: ' + (colunaAlvo ? colunaAlvo.label : novoStatus), acaoDesfazer);
}

function avancarStatusTarefa(clienteId, tarefaId) {
  const { tarefa } = buscarTarefa(clienteId, tarefaId);
  if (!tarefa) return;
  const ordem = COLUNAS_TAREFAS.map(item => item.key);
  const indice = ordem.indexOf(tarefa.kanbanStatus);
  if (indice >= 0 && indice < ordem.length - 1) moverTarefaParaStatus(clienteId, tarefaId, ordem[indice + 1]);
}

function iniciarArrasteTarefa(evento, clienteId, tarefaId) {
  arrasteTarefa = { clienteId, tarefaId };
  evento.dataTransfer.effectAllowed = 'move';
  try {
    evento.dataTransfer.setData('text/plain', tarefaId);
  } catch (_) {}
  evento.currentTarget.classList.add('kb-dragging');
}

function finalizarArrasteTarefa(evento) {
  arrasteTarefa = null;
  evento.currentTarget.classList.remove('kb-dragging');
  document.querySelectorAll('.kb-drop-over').forEach(elemento => elemento.classList.remove('kb-drop-over'));
}

function arrastarSobreTarefa(evento, tipo) {
  if (!arrasteTarefa) return;
  const cliente = dadosClientes.find(item => item.id === arrasteTarefa.clienteId);
  if (!cliente || (cliente.recordType === 'interno' ? 'interno' : 'obra') !== tipo) return;
  evento.preventDefault();
  evento.currentTarget.classList.add('kb-drop-over');
}

function soltarTarefa(evento, tipo, status) {
  evento.preventDefault();
  evento.currentTarget.classList.remove('kb-drop-over');
  if (!arrasteTarefa) return;
  const cliente = dadosClientes.find(item => item.id === arrasteTarefa.clienteId);
  if (cliente && (cliente.recordType === 'interno' ? 'interno' : 'obra') === tipo) {
    moverTarefaParaStatus(arrasteTarefa.clienteId, arrasteTarefa.tarefaId, status);
  }
}

function construirCartaoTarefa(cliente, tarefa, chaveColuna) {
  const tipo = cliente.recordType === 'interno' ? 'interno' : 'obra';
  const atrasada = tarefaEstaAtrasada(tarefa);
  const urgenteProprio = !!tarefa.isUrgent;
  const urgenteHerdada = !urgenteProprio && !!cliente.isUrgent;
  const bordaLateral = urgenteProprio || urgenteHerdada
    ? 'border-l-rose-600 bg-rose-50/30 kb-card-urgent'
    : atrasada
      ? 'border-l-rose-500'
      : tipo === 'interno'
        ? 'border-l-indigo-400'
        : 'border-l-amber-400';

  const dataAndamento = tarefa.inProgressDate || tarefa.startDate || '';
  const horaAndamento = tarefa.inProgressTime || tarefa.startTime || '';

  let chipData = '';
  if (chaveColuna === 'concluida' && tarefa.completionDate) {
    chipData = `<span class="kb-chip bg-emerald-50 text-emerald-800 border-emerald-200"><i class="fa-solid fa-check"></i> Concluída: ${formatarDataInteligente(
      tarefa.completionDate,
      tarefa.completionTime
    )}</span>`;
  } else if (chaveColuna === 'andamento' && dataAndamento) {
    chipData = `<span class="kb-chip bg-sky-50 text-sky-800 border-sky-200"><i class="fa-solid fa-bolt"></i> Iniciada em: ${formatarDataInteligente(
      dataAndamento,
      horaAndamento
    )}</span>`;
  } else if (tarefa.scheduledDate) {
    const metaCor = obterClassesCorData(tarefa.scheduledDate);
    chipData = `<span class="kb-chip ${metaCor.bg} ${metaCor.text} ${metaCor.border}">${metaCor.icon} Prazo: ${formatarDataInteligente(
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
    ? htmlBadgePrioridade(tarefa, 'tarefa', cliente.id, tarefa.id, false)
    : urgenteHerdada
      ? htmlBadgePrioridade(cliente, 'cliente', cliente.id, '', true)
      : '';

  const botaoNota = htmlBotaoNotaFase(tarefa, chaveColuna, cliente.id, tarefa.id);
  const botaoDatas = htmlBotaoDatasCartao(cliente.id, tarefa.id);
  const indiceColuna = COLUNAS_TAREFAS.findIndex(item => item.key === chaveColuna);
  const proximaColuna = COLUNAS_TAREFAS[indiceColuna + 1];
  const botaoAvancar = proximaColuna
    ? `<button onclick="event.stopPropagation();avancarStatusTarefa('${cliente.id}','${tarefa.id}')" class="kb-btn-adv" title="Mover para ${proximaColuna.label}">${proximaColuna.label} <i class="fa-solid fa-arrow-right"></i></button>`
    : '';

  return `
  <div id="kb-card-t-${tarefa.id}" class="kb-card border-l-4 ${bordaLateral}" draggable="true"
       ondragstart="iniciarArrasteTarefa(event,'${cliente.id}','${tarefa.id}')" ondragend="finalizarArrasteTarefa(event)"
       onclick="abrirTelaGerenciamento('${cliente.id}', '${tarefa.id}')">
    <div class="min-w-0">
      <div class="break-words">
        <span class="font-mono text-[10px] bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700 mr-1">${tarefa.code || ''}</span>
        <h4 class="font-bold text-zinc-900 text-sm leading-snug inline ${
          chaveColuna === 'concluida' ? 'line-through text-zinc-500' : ''
        }">${escaparAtributo(tarefa.text)}</h4>
      </div>
    </div>
    ${
      badgeUrgente || (atrasada && !cliente.isUrgent)
        ? `<div class="flex flex-wrap items-center gap-1">${badgeUrgente}${
            atrasada && !cliente.isUrgent
              ? '<span class="kb-chip bg-rose-100 text-rose-800 border-rose-300"><i class="fa-solid fa-triangle-exclamation"></i> Atrasada</span>'
              : ''
          }</div>`
        : ''
    }
    <p class="text-xs text-zinc-600 truncate"><i class="fa-solid ${
      tipo === 'interno' ? 'fa-gears' : 'fa-user'
    } mr-1 text-zinc-400"></i><strong><span class="font-mono text-[10px] text-zinc-500 mr-1">${
    cliente.code || ''
  }</span>${escaparAtributo(cliente.name)}</strong>${cliente.building ? ' · ' + escaparAtributo(cliente.building) : ''}</p>
    ${tarefa.note ? `<p class="text-xs text-zinc-500 italic line-clamp-2">${escaparAtributo(tarefa.note)}</p>` : ''}
    <div class="flex flex-wrap gap-1.5">${chipData}${badgePai}</div>
    <div class="pt-2 border-t border-zinc-100 space-y-2">
      <div class="kb-dates">${htmlDatasCartao(tarefa, 'tarefa')}</div>
      <div class="flex items-center justify-between gap-2 pt-1.5 border-t border-dashed border-zinc-200">
        <div class="flex items-center gap-1">${botaoDatas}${botaoNota}</div>
        ${botaoAvancar}
      </div>
    </div>
  </div>`;
}

function renderizarKanbanTarefas() {
  const quadro = document.getElementById('kanban-board');
  if (!quadro) return;

  const correspondeTarefa = (cliente, tarefa) => {
    if (cliente.installationStatus === 'cancelada') return false;
    if (!tarefa.text || !tarefa.text.trim()) return false;
    if (apenasAtrasadasKanban && !tarefaEstaAtrasada(tarefa)) return false;
    if (!buscaKanban) return true;
    return (
      tarefa.text.toLowerCase().includes(buscaKanban) ||
      (tarefa.note || '').toLowerCase().includes(buscaKanban) ||
      (cliente.name || '').toLowerCase().includes(buscaKanban) ||
      (cliente.building || '').toLowerCase().includes(buscaKanban) ||
      (tarefa.code || '').toLowerCase().includes(buscaKanban) ||
      (cliente.code || '').toLowerCase().includes(buscaKanban)
    );
  };

  let html = '';
  RAIAS_TAREFAS.forEach(raia => {
    if (filtroTipoKanban !== 'all' && filtroTipoKanban !== raia.type) return;
    const registros = dadosClientes.filter(
      c => (c.recordType === 'interno' ? 'interno' : 'obra') === raia.type && c.installationStatus !== 'cancelada'
    );
    const itens = [];
    registros.forEach(cliente =>
      (cliente.tasks || []).forEach(tarefa => {
        if (correspondeTarefa(cliente, tarefa)) itens.push({ cliente, tarefa });
      })
    );
    const abertas = itens.filter(item => item.tarefa.kanbanStatus !== 'concluida').length;
    const atrasadas = itens.filter(item => tarefaEstaAtrasada(item.tarefa)).length;
    const urgentesRaia = itens.filter(
      item => (item.tarefa.isUrgent || item.cliente.isUrgent) && item.tarefa.kanbanStatus !== 'concluida'
    ).length;
    const semTarefas = registros.filter(c => !(c.tasks || []).length && c.installationStatus !== 'cancelada').length;
    const recolhida = !!raiasRecolhidasKanban[raia.type];

    html += `
    <section class="kb-lane">
      <div class="kb-lane-head" role="button" tabindex="0" onclick="alternarRaiaKanban('${raia.type}')">
        <span class="flex items-center gap-2 font-bold text-sm uppercase tracking-wide ${raia.accent}">
          <i class="fa-solid ${recolhida ? 'fa-chevron-right' : 'fa-chevron-down'} text-xs text-zinc-400 w-3"></i>
          <i class="fa-solid ${raia.icon}"></i> ${raia.title}
        </span>
        <span class="flex items-center gap-2 text-xs">
          <span class="kb-chip bg-white text-zinc-700 border-zinc-300">${abertas} em aberto</span>
          ${urgentesRaia ? `<span class="kb-chip bg-rose-600 text-white border-rose-700 font-extrabold"><i class="fa-solid fa-triangle-exclamation"></i> ${urgentesRaia} urgente(s)</span>` : ''}
          ${
            atrasadas
              ? `<span class="kb-chip bg-rose-100 text-rose-800 border-rose-300">${atrasadas} atrasada(s)</span>`
              : ''
          }
          <button onclick="event.stopPropagation();abrirModalTarefaRapida('${
            raia.type
          }')" class="kb-btn-adv"><i class="fa-solid fa-plus mr-1"></i> Nova tarefa</button>
        </span>
      </div>`;

    if (!recolhida) {
      html += '<div class="kb-cols">';
      COLUNAS_TAREFAS.forEach(coluna => {
        let lista = itens.filter(item => item.tarefa.kanbanStatus === coluna.key);
        const total = lista.length;
        if (coluna.key === 'concluida') {
          lista.sort((a, b) => (b.tarefa.completionDate || '').localeCompare(a.tarefa.completionDate || ''));
          lista = lista.slice(0, LIMITE_CONCLUIDAS_TAREFAS);
        } else {
          lista.sort((a, b) => {
            const oa = tarefaEstaAtrasada(a.tarefa) ? 0 : 1;
            const ob = tarefaEstaAtrasada(b.tarefa) ? 0 : 1;
            const da = a.tarefa.scheduledDate ? a.tarefa.scheduledDate + (a.tarefa.scheduledTime || '') : '9999';
            const db = b.tarefa.scheduledDate ? b.tarefa.scheduledDate + (b.tarefa.scheduledTime || '') : '9999';
            return (
              pesoUrgenciaKanban(a.cliente, a.tarefa) - pesoUrgenciaKanban(b.cliente, b.tarefa) ||
              oa - ob ||
              da.localeCompare(db)
            );
          });
        }
        const cartoes =
          lista.map(item => construirCartaoTarefa(item.cliente, item.tarefa, coluna.key)).join('') ||
          '<div class="kb-empty">Arraste uma tarefa para cá</div>';
        const ocultas = total - lista.length;
        html += `
        <div class="kb-col kb-col-${coluna.color}">
          <div class="kb-col-head">
            <span class="flex items-center gap-1.5"><i class="fa-solid ${coluna.icon}"></i> ${coluna.label}</span>
            <span class="kb-count">${total}</span>
          </div>
          <div class="kb-drop" ondragover="arrastarSobreTarefa(event,'${raia.type}')" ondragleave="sairArrasteKanban(event)" ondrop="soltarTarefa(event,'${raia.type}','${coluna.key}')">
            ${cartoes}
            ${
              ocultas > 0
                ? `<div class="text-center text-xs text-zinc-400 py-1">+ ${ocultas} concluída(s) mais antiga(s)</div>`
                : ''
            }
          </div>
        </div>`;
      });
      html += '</div>';
      if (semTarefas > 0) {
        html += `<div class="px-4 pb-3 text-xs text-zinc-500"><i class="fa-solid fa-circle-info mr-1"></i> ${semTarefas} registro(s) deste grupo ainda sem tarefas cadastradas. <button onclick="definirVisualizacaoKanban('instalacoes')" class="font-bold text-brand hover:underline">Ver por instalação</button></div>`;
      }
    }
    html += '</section>';
  });

  quadro.innerHTML = html || '<div class="text-center py-10 text-zinc-400 text-sm italic">Nenhum filtro selecionado.</div>';
}

function renderizarKanbanInstalacoes() {
  const quadro = document.getElementById('kanban-board');
  if (!quadro) return;

  const correspondeCliente = cliente => {
    if (cliente.installationStatus === 'cancelada') return false;
    if (apenasAtrasadasKanban && !clienteEstaAtrasadoKanban(cliente)) return false;
    if (!buscaKanban) return true;
    return (
      (cliente.name || '').toLowerCase().includes(buscaKanban) ||
      (cliente.building || '').toLowerCase().includes(buscaKanban) ||
      (cliente.code || '').toLowerCase().includes(buscaKanban) ||
      (cliente.tasks || []).some(
        tarefa =>
          (tarefa.text || '').toLowerCase().includes(buscaKanban) ||
          (tarefa.code || '').toLowerCase().includes(buscaKanban)
      )
    );
  };

  let html = '';
  RAIAS_KANBAN.forEach(raia => {
    if (filtroTipoKanban !== 'all' && filtroTipoKanban !== raia.type) return;
    const itensRaia = dadosClientes.filter(
      c => (c.recordType === 'interno' ? 'interno' : 'obra') === raia.type && correspondeCliente(c)
    );
    const abertos = itensRaia.filter(c => c.installationStatus !== 'concluida').length;
    const atrasados = itensRaia.filter(clienteEstaAtrasadoKanban).length;
    const urgentesRaia = itensRaia.filter(c => c.isUrgent && c.installationStatus !== 'concluida').length;
    const recolhida = !!raiasRecolhidasKanban[raia.type];

    html += `
    <section class="kb-lane">
      <button onclick="alternarRaiaKanban('${raia.type}')" class="kb-lane-head">
        <span class="flex items-center gap-2 font-bold text-sm uppercase tracking-wide ${raia.accent}">
          <i class="fa-solid ${recolhida ? 'fa-chevron-right' : 'fa-chevron-down'} text-xs text-zinc-400 w-3"></i>
          <i class="fa-solid ${raia.icon}"></i> ${raia.title}
        </span>
        <span class="flex items-center gap-2 text-xs">
          <span class="kb-chip bg-white text-zinc-700 border-zinc-300">${abertos} em aberto</span>
          ${urgentesRaia ? `<span class="kb-chip bg-rose-600 text-white border-rose-700 font-extrabold"><i class="fa-solid fa-triangle-exclamation"></i> ${urgentesRaia} urgente(s)</span>` : ''}
          ${
            atrasados
              ? `<span class="kb-chip bg-rose-100 text-rose-800 border-rose-300">${atrasados} atrasada(s)</span>`
              : ''
          }
        </span>
      </button>`;

    if (!recolhida) {
      html += '<div class="kb-cols">';
      COLUNAS_KANBAN.forEach(coluna => {
        let itens = itensRaia.filter(c => (c.installationStatus || 'ociosa') === coluna.key);
        const total = itens.length;
        if (coluna.key === 'concluida') {
          itens.sort((a, b) => (b.completionDate || '').localeCompare(a.completionDate || ''));
          itens = itens.slice(0, LIMITE_CONCLUIDAS_KANBAN);
        } else {
          itens.sort((a, b) => {
            const oa = clienteEstaAtrasadoKanban(a) ? 0 : 1;
            const ob = clienteEstaAtrasadoKanban(b) ? 0 : 1;
            return (
              pesoUrgenciaKanban(a) - pesoUrgenciaKanban(b) ||
              oa - ob ||
              chaveOrdenacaoKanban(a).localeCompare(chaveOrdenacaoKanban(b))
            );
          });
        }
        const cartoes =
          itens.map(cliente => construirCartaoKanban(cliente, coluna.key)).join('') ||
          '<div class="kb-empty">Arraste um cartão para cá</div>';
        const ocultos = total - itens.length;
        html += `
        <div class="kb-col kb-col-${coluna.color}">
          <div class="kb-col-head">
            <span class="flex items-center gap-1.5"><i class="fa-solid ${coluna.icon}"></i> ${
          coluna.label[raia.type]
        }</span>
            <span class="kb-count">${total}</span>
          </div>
          <div class="kb-drop" ondragover="arrastarSobreKanban(event,'${raia.type}')" ondragleave="sairArrasteKanban(event)" ondrop="soltarNoKanban(event,'${raia.type}','${coluna.key}')">
            ${cartoes}
            ${
              ocultos > 0
                ? `<button onclick="alternarAbaEFiltrar('concluida')" class="kb-more">Ver mais ${ocultos} na lista <i class="fa-solid fa-arrow-right ml-1"></i></button>`
                : ''
            }
          </div>
        </div>`;
      });
      html += '</div>';
    }
    html += '</section>';
  });

  quadro.innerHTML = html || '<div class="text-center py-10 text-zinc-400 text-sm italic">Nenhum filtro selecionado.</div>';
}

// ===================== ALTERAÇÃO RETROATIVA DE DATAS (COM SENHA) =====================
let edicaoDatas = null;

function htmlBotaoDatasCartao(clienteId, tarefaId) {
  return `<button type="button" onclick="event.stopPropagation();abrirModalEditarDatas('${clienteId}','${tarefaId || ''}')" class="kb-note-btn" title="Alterar datas (retroativo — requer senha)"><i class="fa-regular fa-calendar-days"></i></button>`;
}

function definirCamposEdicaoDatas(tipo) {
  const tarefa = tipo === 'tarefa';
  return [
    { chave: 'agendamento', rotulo: 'Agendamento (momento em que foi agendada)', minOrdem: 2, campos: [['scheduledAtDate', 'scheduledAtTime']] },
    { chave: 'prazo', rotulo: 'Prazo (data para a qual foi agendada)', minOrdem: 2, campos: [['scheduledDate', 'scheduledTime']] },
    {
      chave: 'inicio',
      rotulo: 'Início (entrou em andamento)',
      minOrdem: 3,
      campos: tarefa ? [['inProgressDate', 'inProgressTime'], ['startDate', 'startTime']] : [['startDate', 'startTime']]
    },
    { chave: 'conclusao', rotulo: 'Conclusão', minOrdem: 4, campos: [['completionDate', 'completionTime']] }
  ];
}

function abrirModalEditarDatas(clienteId, tarefaId) {
  const cliente = dadosClientes.find(item => item.id === clienteId);
  const modal = document.getElementById('modal-edit-dates');
  if (!cliente || !modal) return;
  let tipo = 'cliente';
  let entidade = cliente;
  if (tarefaId) {
    const tarefa = (cliente.tasks || []).find(item => item.id === tarefaId);
    if (!tarefa) return;
    tipo = 'tarefa';
    entidade = tarefa;
  }
  const ctx = { tipo, entidade, cliente };
  const ordemAtual = ORDEM_STATUS[obterFaseAtualNotas(ctx)] || 1;

  const lerValor = (def, indice) => entidade[def.campos[0][indice]] || (def.campos[1] ? entidade[def.campos[1][indice]] || '' : '');
  const defs = definirCamposEdicaoDatas(tipo).filter(def => def.minOrdem <= ordemAtual || lerValor(def, 0));
  const original = {};
  defs.forEach(def => {
    original[def.chave] = { data: lerValor(def, 0), hora: lerValor(def, 1) };
  });
  edicaoDatas = { ctx, defs, original };

  const nome = tipo === 'tarefa' ? entidade.text : entidade.name;
  document.getElementById('ed-subtitle').innerHTML = `<span class="font-mono text-xs bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700 mr-1">${escaparAtributo(
    entidade.code || ''
  )}</span>${escaparAtributo(nome)} · etapa atual: <strong>${escaparAtributo(obterRotuloFaseNotas(ctx, obterFaseAtualNotas(ctx)))}</strong>`;

  const entradaCss = 'w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50';
  let campos = `<div class="text-xs text-zinc-500 bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2"><strong>Cadastro:</strong> ${formatarMomentoCurto(
    entidade.registrationDate,
    entidade.registrationTime
  )} <span class="text-zinc-400">(não editável)</span></div>`;
  if (!defs.length) campos += '<p class="text-xs text-zinc-500 italic">Esta etapa ainda não possui datas além do cadastro.</p>';
  defs.forEach(def => {
    campos += `<div class="space-y-1">
      <label class="block text-xs font-bold text-zinc-700 uppercase">${def.rotulo}</label>
      <div class="grid grid-cols-2 gap-2">
        <input type="date" id="ed-${def.chave}-date" value="${escaparAtributo(original[def.chave].data)}" class="${entradaCss}">
        <input type="time" id="ed-${def.chave}-time" value="${escaparAtributo(original[def.chave].hora)}" class="${entradaCss}">
      </div></div>`;
  });
  document.getElementById('ed-fields').innerHTML = campos;
  document.getElementById('ed-pass').value = '';
  document.getElementById('ed-error').classList.add('hidden');
  modal.classList.remove('hidden');
}

function fecharModalEditarDatas() {
  edicaoDatas = null;
  const modal = document.getElementById('modal-edit-dates');
  if (modal) modal.classList.add('hidden');
}

function salvarEdicaoDatas() {
  const estado = edicaoDatas;
  if (!estado) return;
  const { ctx, defs, original } = estado;
  const entidade = ctx.entidade;
  const el = id => document.getElementById(id);
  const erro = mensagem => {
    el('ed-error').textContent = mensagem;
    el('ed-error').classList.remove('hidden');
  };
  el('ed-error').classList.add('hidden');

  const novos = {};
  let mudou = false;
  for (const def of defs) {
    const data = el(`ed-${def.chave}-date`).value;
    const hora = el(`ed-${def.chave}-time`).value;
    const antes = original[def.chave];
    if (antes.data && !data) return erro(`${def.rotulo}: não é possível apagar uma data já registrada.`);
    if (!data && hora) return erro(`${def.rotulo}: informe a data junto com a hora.`);
    if (antes.data !== data || antes.hora !== hora) mudou = true;
    novos[def.chave] = { data, hora };
  }
  if (!mudou) {
    fecharModalEditarDatas();
    exibirToast('Nenhuma data foi alterada.');
    return;
  }

  // Coerência cronológica: cadastro <= agendamento <= início <= conclusão, sem datas futuras
  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();
  const sequencia = [
    { rotulo: 'Cadastro', data: entidade.registrationDate, hora: entidade.registrationTime },
    ...['agendamento', 'inicio', 'conclusao']
      .filter(chave => novos[chave] && novos[chave].data)
      .map(chave => ({
        rotulo: chave === 'agendamento' ? 'Agendamento' : chave === 'inicio' ? 'Início' : 'Conclusão',
        data: novos[chave].data,
        hora: novos[chave].hora
      }))
  ];
  let anterior = null;
  for (const momento of sequencia) {
    if (momento.data && compararMomentos(momento.data, momento.hora, hojeISO, agoraHHMM) > 0) {
      return erro(`${momento.rotulo}: não é permitido informar data/hora futura.`);
    }
    if (anterior && compararMomentos(momento.data, momento.hora, anterior.data, anterior.hora) < 0) {
      return erro(
        `Data incoerente: ${momento.rotulo.toLowerCase()} não pode ser anterior a ${anterior.rotulo.toLowerCase()} (${formatarMomentoCurto(anterior.data, anterior.hora)}).`
      );
    }
    anterior = momento;
  }
  if (novos.prazo && novos.prazo.data && entidade.registrationDate && novos.prazo.data < entidade.registrationDate) {
    return erro(`Data incoerente: o prazo não pode ser anterior ao cadastro (${formatarParaDDMMAAAA(entidade.registrationDate)}).`);
  }

  // Autorização
  const senha = el('ed-pass').value;
  if (senha !== SENHA_RETROATIVA) {
    el('ed-pass').value = '';
    return erro(senha ? 'Senha incorreta. Alteração não autorizada.' : 'Informe a senha de autorização para alterar datas.');
  }

  // Aplica
  const resumo = [];
  defs.forEach(def => {
    const antes = original[def.chave];
    const depois = novos[def.chave];
    if (antes.data === depois.data && antes.hora === depois.hora) return;
    def.campos.forEach(([campoData, campoHora]) => {
      entidade[campoData] = depois.data;
      entidade[campoHora] = depois.hora;
    });
    resumo.push(
      `${def.chave === 'prazo' ? 'Prazo' : def.rotulo.split(' (')[0]}: ${antes.data ? formatarMomentoCurto(antes.data, antes.hora) : '—'} ➔ ${formatarMomentoCurto(
        depois.data,
        depois.hora
      )}`
    );
  });

  const fase = obterFaseAtualNotas(ctx);
  registrarEventoHistorico(entidade, fase, fase, 'datefix', 'Correção retroativa de datas (autorizada por senha)', resumo.join(' | '));

  salvarEstado();
  fecharModalEditarDatas();
  renderizarAplicacao();
  atualizarCamposGerenciamentoCliente(ctx.cliente);
  exibirToast('Datas atualizadas e registradas no histórico!');
}

// ===================== DATAS VISÍVEIS NOS CARTÕES =====================
function htmlDatasCartao(entidade, tipo) {
  const hoje = obterDataHojeISO();
  const linha = (rotulo, titulo, data, hora, classe) =>
    data
      ? `<div class="kb-date-line ${classe}" title="${titulo}"><span class="kb-date-lbl">${rotulo}</span><span>${formatarParaDDMMAAAA(
          data
        )}${hora ? ' ' + hora : ''}</span></div>`
      : '';
  const concluido = tipo === 'tarefa' ? entidade.kanbanStatus === 'concluida' : entidade.installationStatus === 'concluida';
  const prazoAtrasado = !concluido && entidade.scheduledDate && entidade.scheduledDate < hoje;
  const inicioData = tipo === 'tarefa' ? entidade.inProgressDate || entidade.startDate : entidade.startDate;
  const inicioHora = tipo === 'tarefa' ? entidade.inProgressTime || entidade.startTime : entidade.startTime;
  return (
    linha('Cad.', 'Data de cadastro', entidade.registrationDate, entidade.registrationTime, 'kb-date-reg') +
    linha('Agend.', 'Momento em que foi agendada', entidade.scheduledAtDate, entidade.scheduledAtTime, 'kb-date-sched') +
    linha('Prazo', 'Data para a qual foi agendada', entidade.scheduledDate, entidade.scheduledTime, prazoAtrasado ? 'kb-date-late' : 'kb-date-prazo') +
    linha('Início', 'Entrou em andamento', inicioData, inicioHora, 'kb-date-prog') +
    linha('Concl.', 'Data de conclusão', entidade.completionDate, entidade.completionTime, 'kb-date-done') +
    linha('Cancel.', 'Data de cancelamento', entidade.cancellationDate, entidade.cancellationTime, 'kb-date-late')
  );
}

// ===================== OBSERVAÇÕES POR ETAPA (CARDS DO KANBAN) =====================
// Cada observação fica vinculada à etapa (coluna) em que foi criada e permanece
// no cartão mesmo depois que ele é movido para outra etapa.
let alvoNotasFase = null;
let idNotaFaseEmEdicao = null;

function htmlBotaoNotaFase(entidade, chaveColuna, clienteId, tarefaId) {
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

function obterContextoNotasFase() {
  if (!alvoNotasFase) return null;
  const cliente = dadosClientes.find(item => item.id === alvoNotasFase.clienteId);
  if (!cliente) return null;
  if (alvoNotasFase.tarefaId) {
    const tarefa = (cliente.tasks || []).find(item => item.id === alvoNotasFase.tarefaId);
    return tarefa ? { tipo: 'tarefa', entidade: tarefa, cliente } : null;
  }
  return { tipo: 'cliente', entidade: cliente, cliente };
}

function obterFaseAtualNotas(contexto) {
  return contexto.tipo === 'tarefa'
    ? contexto.entidade.kanbanStatus || 'ociosa'
    : contexto.entidade.installationStatus || 'ociosa';
}

function obterRotuloFaseNotas(contexto, chave) {
  if (contexto.tipo === 'tarefa') {
    const coluna = COLUNAS_TAREFAS.find(item => item.key === chave);
    return coluna ? coluna.label : chave;
  }
  const coluna = COLUNAS_KANBAN.find(item => item.key === chave);
  if (coluna) return coluna.label[contexto.cliente.recordType === 'interno' ? 'interno' : 'obra'];
  return chave === 'cancelada' ? 'Cancelada' : chave;
}

function abrirModalNotasFase(clienteId, tarefaId) {
  alvoNotasFase = { clienteId, tarefaId: tarefaId || '' };
  idNotaFaseEmEdicao = null;
  const modal = document.getElementById('modal-phase-notes');
  if (!modal) return;
  renderizarModalNotasFase();
  modal.classList.remove('hidden');
  const campo = document.getElementById('pn-text');
  if (campo) setTimeout(() => campo.focus(), 50);
}

function fecharModalNotasFase() {
  alvoNotasFase = null;
  idNotaFaseEmEdicao = null;
  const modal = document.getElementById('modal-phase-notes');
  if (modal) modal.classList.add('hidden');
}

function renderizarModalNotasFase() {
  const contexto = obterContextoNotasFase();
  if (!contexto) return;
  const faseAtual = obterFaseAtualNotas(contexto);
  const notas = Array.isArray(contexto.entidade.phaseNotes) ? contexto.entidade.phaseNotes : [];
  const notaEditada = idNotaFaseEmEdicao ? notas.find(nota => nota.id === idNotaFaseEmEdicao) : null;
  if (idNotaFaseEmEdicao && !notaEditada) idNotaFaseEmEdicao = null;

  const titulo = document.getElementById('pn-title');
  if (titulo) {
    const nomeEntidade = contexto.tipo === 'tarefa' ? contexto.entidade.text : contexto.entidade.name;
    titulo.innerHTML = `<span class="font-mono text-xs bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700 mr-1.5">${escaparAtributo(
      contexto.entidade.code || ''
    )}</span>${escaparAtributo(nomeEntidade)}`;
  }

  const rotuloEtapa = document.getElementById('pn-phase');
  if (rotuloEtapa) {
    const faseForm = notaEditada ? notaEditada.status : faseAtual;
    rotuloEtapa.textContent = notaEditada
      ? `Editando observação da etapa: ${obterRotuloFaseNotas(contexto, faseForm)}`
      : `Nova observação na etapa atual: ${obterRotuloFaseNotas(contexto, faseForm)}`;
  }

  const campo = document.getElementById('pn-text');
  if (campo) campo.value = notaEditada ? notaEditada.text : '';
  const botaoSalvar = document.getElementById('pn-submit');
  if (botaoSalvar) botaoSalvar.textContent = notaEditada ? 'Salvar edição' : 'Adicionar observação';
  const botaoCancelar = document.getElementById('pn-cancel-edit');
  if (botaoCancelar) botaoCancelar.classList.toggle('hidden', !notaEditada);

  const lista = document.getElementById('pn-list');
  if (!lista) return;

  const statusPresentes = Array.from(new Set(notas.map(nota => nota.status)));
  const ordemGrupos = [faseAtual, ...statusPresentes.filter(s => s !== faseAtual).sort((a, b) => (ORDEM_STATUS[a] || 9) - (ORDEM_STATUS[b] || 9))];

  const formatarCarimbo = (data, hora) => `${formatarParaDDMMAAAA(data)}${hora ? ' às ' + hora : ''}`;

  let html = '';
  ordemGrupos.forEach(status => {
    const doGrupo = notas.filter(nota => nota.status === status);
    const ehAtual = status === faseAtual;
    if (!doGrupo.length && !ehAtual) return;
    html += `<div class="space-y-2">
      <div class="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide ${ehAtual ? 'text-brand' : 'text-zinc-500'}">
        <span>${escaparAtributo(obterRotuloFaseNotas(contexto, status))}</span>
        ${ehAtual ? '<span class="kb-chip bg-brand/10 text-brand-strong border-brand/30">etapa atual</span>' : ''}
      </div>`;
    if (!doGrupo.length) {
      html += '<div class="text-xs text-zinc-400 italic">Nenhuma observação nesta etapa ainda.</div>';
    }
    doGrupo.forEach(nota => {
      html += `<div class="p-3 rounded-lg border ${
        nota.id === idNotaFaseEmEdicao ? 'border-brand/60 bg-brand/5' : 'border-zinc-200 bg-white'
      } text-sm space-y-1.5">
        <p class="text-zinc-800 whitespace-pre-wrap break-words">${escaparAtributo(nota.text)}</p>
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="text-[11px] font-mono text-zinc-400">
            <i class="fa-regular fa-clock mr-1"></i>Criada em ${formatarCarimbo(nota.createdDate, nota.createdTime)}${
        nota.updatedDate ? ` · <span class="text-zinc-500">Atualizada em ${formatarCarimbo(nota.updatedDate, nota.updatedTime)}</span>` : ''
      }
          </span>
          <span class="flex items-center gap-1">
            <button type="button" onclick="editarNotaFase('${nota.id}')" class="text-xs text-zinc-500 hover:text-brand px-1.5 py-0.5" title="Editar"><i class="fa-solid fa-pen"></i></button>
            <button type="button" onclick="excluirNotaFase('${nota.id}')" class="text-xs text-zinc-400 hover:text-rose-600 px-1.5 py-0.5" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
          </span>
        </div>
      </div>`;
    });
    html += '</div>';
  });
  lista.innerHTML = html;
}

function salvarNotaFase() {
  const contexto = obterContextoNotasFase();
  if (!contexto) return;
  const campo = document.getElementById('pn-text');
  const texto = campo ? campo.value.trim() : '';
  if (!texto) {
    if (campo) campo.focus();
    return;
  }

  if (!Array.isArray(contexto.entidade.phaseNotes)) contexto.entidade.phaseNotes = [];
  const notas = contexto.entidade.phaseNotes;
  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();

  const notaEditada = idNotaFaseEmEdicao ? notas.find(nota => nota.id === idNotaFaseEmEdicao) : null;
  if (notaEditada) {
    if (notaEditada.text !== texto) {
      notaEditada.text = texto;
      notaEditada.updatedDate = hojeISO;
      notaEditada.updatedTime = agoraHHMM;
    }
    exibirToast('Observação atualizada!');
  } else {
    notas.unshift({
      id: 'pn_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      status: obterFaseAtualNotas(contexto),
      text: texto,
      createdDate: hojeISO,
      createdTime: agoraHHMM,
      updatedDate: '',
      updatedTime: ''
    });
    exibirToast('Observação registrada!');
  }

  idNotaFaseEmEdicao = null;
  salvarEstado();
  renderizarQuadroKanban();
  renderizarModalNotasFase();
}

function editarNotaFase(idNota) {
  idNotaFaseEmEdicao = idNota;
  renderizarModalNotasFase();
  const campo = document.getElementById('pn-text');
  if (campo) campo.focus();
}

function cancelarEdicaoNotaFase() {
  idNotaFaseEmEdicao = null;
  renderizarModalNotasFase();
}

function excluirNotaFase(idNota) {
  const contexto = obterContextoNotasFase();
  if (!contexto || !Array.isArray(contexto.entidade.phaseNotes)) return;
  if (!confirm('Excluir esta observação?')) return;
  contexto.entidade.phaseNotes = contexto.entidade.phaseNotes.filter(nota => nota.id !== idNota);
  if (idNotaFaseEmEdicao === idNota) idNotaFaseEmEdicao = null;
  salvarEstado();
  renderizarQuadroKanban();
  renderizarModalNotasFase();
}

// ===================== GANTT =====================
let zoomGantt = 'mes';
let ancoraGantt = null;
let tipoGantt = 'all';
let exibirConcluidasGantt = true;
const registrosRecolhidosGantt = {};
const ZOOMS_GANTT = {
  semana: { days: 14, dw: 56, label: 'Semanas' },
  mes: { days: 42, dw: 28, label: 'Mês' },
  trimestre: { days: 120, dw: 12, label: 'Trimestre' }
};
const LARGURA_ESQUERDA_GANTT = 270;
const ALTURA_CABECALHO_GANTT = 52;
const DIAS_SEMANA_GANTT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function indiceDiaGantt(dataStr) {
  if (!dataStr) return null;
  const partes = dataStr.split('-');
  if (partes.length !== 3) return null;
  const valor = Math.floor(Date.UTC(+partes[0], +partes[1] - 1, +partes[2]) / 86400000);
  return isNaN(valor) ? null : valor;
}

function strDiaGantt(indice) {
  return new Date(indice * 86400000).toISOString().split('T')[0];
}

function curtoDiaGantt(indice) {
  return formatarParaDDMMAAAA(strDiaGantt(indice)).slice(0, 5);
}

function completoDiaGantt(indice) {
  return formatarParaDDMMAAAA(strDiaGantt(indice));
}

function redefinirAncoraGantt() {
  const zoom = ZOOMS_GANTT[zoomGantt];
  ancoraGantt = indiceDiaGantt(obterDataHojeISO()) - Math.round(zoom.days * 0.2);
}

function definirZoomGantt(novoZoom) {
  zoomGantt = novoZoom;
  redefinirAncoraGantt();
  renderizarGantt();
}

function deslocarGantt(direcao) {
  ancoraGantt += direcao * Math.round(ZOOMS_GANTT[zoomGantt].days / 2);
  renderizarGantt();
}

function irParaHojeGantt() {
  redefinirAncoraGantt();
  renderizarGantt();
}

function definirTipoGantt(tipo) {
  tipoGantt = tipo;
  renderizarGantt();
}

function alternarConcluidasGantt() {
  exibirConcluidasGantt = !exibirConcluidasGantt;
  renderizarGantt();
}

function alternarRegistroGantt(id) {
  registrosRecolhidosGantt[id] = !registrosRecolhidosGantt[id];
  renderizarGantt();
}

function intervaloTarefaGantt(tarefa) {
  const hoje = indiceDiaGantt(obterDataHojeISO());
  const agendada = indiceDiaGantt(tarefa.scheduledDate);
  const inicio = indiceDiaGantt(tarefa.inProgressDate || tarefa.startDate);
  const conclusao = indiceDiaGantt(tarefa.completionDate);
  let s = inicio;
  let e;
  if (tarefa.kanbanStatus === 'concluida') e = conclusao !== null ? conclusao : agendada !== null ? agendada : inicio;
  else e = agendada;
  if (s === null && e === null) return null;
  if (e === null) e = tarefa.kanbanStatus === 'andamento' ? Math.max(s, hoje) : s;
  if (s === null) s = e;
  if (e < s) e = s;
  return { s, e };
}

function intervaloRegistroGantt(cliente, intervalosTarefas) {
  const hoje = indiceDiaGantt(obterDataHojeISO());
  const agendada = indiceDiaGantt(cliente.scheduledDate);
  const inicio = indiceDiaGantt(cliente.startDate);
  const conclusao = indiceDiaGantt(cliente.completionDate);
  let s = inicio !== null ? inicio : agendada;
  let e;
  if (cliente.installationStatus === 'concluida') e = conclusao !== null ? conclusao : agendada !== null ? agendada : s;
  else e = agendada;
  if (s !== null && e === null) e = cliente.installationStatus === 'andamento' ? Math.max(s, hoje) : s;
  if (s === null && e !== null) s = e;
  if (s === null) {
    const validos = intervalosTarefas.filter(Boolean);
    if (!validos.length) return null;
    return { s: Math.min(...validos.map(x => x.s)), e: Math.max(...validos.map(x => x.e)), derived: true };
  }
  if (e < s) e = s;
  return { s, e };
}

function intervaloVisivelGantt(intervalo, concluido, inicioJanela, fimJanela) {
  if (!intervalo) return false;
  if (intervalo.e >= inicioJanela && intervalo.s <= fimJanela) return true;
  return !concluido;
}

function htmlBarraGantt(intervalo, inicioJanela, fimJanela, larguraDia, classeCor, titulo, clienteId, progresso) {
  const clique = `onclick="abrirTelaGerenciamento('${clienteId}')"`;
  if (intervalo.e < inicioJanela) {
    return `<div class="g-edge g-edge-l ${classeCor}" ${clique} title="${titulo}">◂ ${curtoDiaGantt(intervalo.e)}</div>`;
  }
  if (intervalo.s > fimJanela) {
    return `<div class="g-edge g-edge-r ${classeCor}" ${clique} title="${titulo}">${curtoDiaGantt(intervalo.s)} ▸</div>`;
  }
  const s = Math.max(intervalo.s, inicioJanela);
  const e = Math.min(intervalo.e, fimJanela);
  const esquerda = (s - inicioJanela) * larguraDia;
  if (intervalo.s === intervalo.e) {
    return `<div class="g-diamond ${classeCor}" style="left:${
      esquerda + larguraDia / 2 - 8
    }px" ${clique} title="${titulo}"></div>`;
  }
  const largura = (e - s + 1) * larguraDia - 2;
  const corte = (intervalo.s < inicioJanela ? ' g-clip-l' : '') + (intervalo.e > fimJanela ? ' g-clip-r' : '');
  const rotulo = largura >= 96 ? `${curtoDiaGantt(intervalo.s)} → ${curtoDiaGantt(intervalo.e)}` : '';
  const barraProgresso = progresso > 0 ? `<span class="g-prog" style="width:${progresso}%"></span>` : '';
  return `<div class="g-bar ${classeCor}${corte}" style="left:${
    esquerda + 1
  }px;width:${largura}px" ${clique} title="${titulo}">${barraProgresso}<span class="g-bar-txt">${rotulo}</span></div>`;
}

function htmlCabecalhoGantt(inicioJanela, quantidadeDias, larguraDia, indiceHoje) {
  let meses = '';
  let dias = '';
  let inicioSegmento = 0;
  let chaveSegmento = null;
  const fecharSegmento = fim => {
    if (chaveSegmento === null) return;
    const largura = (fim - inicioSegmento) * larguraDia;
    const dataObj = new Date((inicioJanela + inicioSegmento) * 86400000);
    const rotulo =
      largura >= 70
        ? `${NOMES_MESES_CURTOS[dataObj.getUTCMonth()]}/${dataObj.getUTCFullYear()}`
        : NOMES_MESES_CURTOS[dataObj.getUTCMonth()];
    meses += `<div class="g-month" style="width:${largura}px">${rotulo}</div>`;
  };
  for (let i = 0; i < quantidadeDias; i++) {
    const dataObj = new Date((inicioJanela + i) * 86400000);
    const chave = dataObj.getUTCFullYear() * 12 + dataObj.getUTCMonth();
    if (chave !== chaveSegmento) {
      fecharSegmento(i);
      inicioSegmento = i;
      chaveSegmento = chave;
    }
    const diaSemana = dataObj.getUTCDay();
    const diaMes = dataObj.getUTCDate();
    const ehHoje = inicioJanela + i === indiceHoje;
    let rotulo = '';
    if (larguraDia >= 40) rotulo = `<span class="text-[9px] block leading-none">${DIAS_SEMANA_GANTT[diaSemana]}</span>${diaMes}`;
    else if (larguraDia >= 22) rotulo = String(diaMes);
    else if (diaSemana === 1 || diaMes === 1) rotulo = String(diaMes);
    dias += `<div class="g-day ${diaSemana === 0 || diaSemana === 6 ? 'g-day-we' : ''} ${
      ehHoje ? 'g-day-today' : ''
    }" style="width:${larguraDia}px">${rotulo}</div>`;
  }
  fecharSegmento(quantidadeDias);
  return `<div class="g-head">
    <div class="g-left g-head-left">Registro / Tarefa</div>
    <div class="g-track-head" style="width:${quantidadeDias * larguraDia}px"><div class="flex" style="height:22px">${meses}</div><div class="flex" style="height:30px">${dias}</div></div>
  </div>`;
}

function renderizarGantt() {
  const grafico = document.getElementById('gantt-chart');
  if (!grafico) return;
  if (ancoraGantt === null) redefinirAncoraGantt();
  const zoom = ZOOMS_GANTT[zoomGantt];
  const larguraDia = zoom.dw;
  const quantidadeDias = zoom.days;
  const inicioJanela = ancoraGantt;
  const fimJanela = inicioJanela + quantidadeDias - 1;
  const indiceHoje = indiceDiaGantt(obterDataHojeISO());
  const larguraTrilha = quantidadeDias * larguraDia;

  let atrasadas = 0;
  let proximos7Dias = 0;
  let emAndamento = 0;
  let semDataCount = 0;

  dadosClientes.forEach(cliente => {
    if (cliente.installationStatus === 'cancelada') return;
    (cliente.tasks || []).forEach(tarefa => {
      if (!tarefa.text || tarefa.kanbanStatus === 'concluida') return;
      if (tarefaEstaAtrasada(tarefa)) atrasadas++;
      const dataAgendada = indiceDiaGantt(tarefa.scheduledDate);
      if (dataAgendada !== null && dataAgendada >= indiceHoje && dataAgendada <= indiceHoje + 7) proximos7Dias++;
      if (tarefa.kanbanStatus === 'andamento') emAndamento++;
      if (!intervaloTarefaGantt(tarefa)) semDataCount++;
    });
  });

  const resumo = document.getElementById('gantt-summary');
  if (resumo) {
    const cartao = (rotulo, valor, corNumero, corPonto) =>
      `<div class="kpi cursor-default"><span class="kpi-label"><i class="kpi-dot ${corPonto}"></i>${rotulo}</span><span class="kpi-value ${corNumero}">${valor}</span></div>`;
    resumo.innerHTML =
      cartao(
        'Tarefas atrasadas',
        atrasadas,
        atrasadas ? 'text-rose-600' : 'text-zinc-900',
        atrasadas ? 'bg-rose-500' : 'bg-zinc-300'
      ) +
      cartao('Vencem em 7 dias', proximos7Dias, proximos7Dias ? 'text-amber-600' : 'text-zinc-900', 'bg-amber-500') +
      cartao('Em andamento', emAndamento, 'text-sky-600', 'bg-sky-500') +
      cartao('Abertas sem data', semDataCount, 'text-zinc-900', 'bg-zinc-300');
  }

  const barraFerramentas = document.getElementById('gantt-toolbar');
  if (barraFerramentas) {
    const botaoZoom = chave =>
      `<button onclick="definirZoomGantt('${chave}')" class="kb-seg ${
        zoomGantt === chave ? 'kb-seg-on' : ''
      }">${ZOOMS_GANTT[chave].label}</button>`;
    const chip = (valor, rotulo, icone) =>
      `<button onclick="definirTipoGantt('${valor}')" class="kb-filter ${
        tipoGantt === valor ? 'kb-filter-on' : ''
      }"><i class="fa-solid ${icone} mr-1.5"></i>${rotulo}</button>`;
    barraFerramentas.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <div class="kb-segmented">${botaoZoom('semana')}${botaoZoom('mes')}${botaoZoom('trimestre')}</div>
        <div class="flex items-center gap-1">
          <button onclick="deslocarGantt(-1)" class="kb-filter" title="Voltar no tempo"><i class="fa-solid fa-chevron-left"></i></button>
          <button onclick="irParaHojeGantt()" class="kb-filter">Hoje</button>
          <button onclick="deslocarGantt(1)" class="kb-filter" title="Avançar no tempo"><i class="fa-solid fa-chevron-right"></i></button>
        </div>
        <span class="text-xs font-mono text-zinc-500">${completoDiaGantt(inicioJanela)} – ${completoDiaGantt(
      fimJanela
    )}</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        ${chip('all', 'Tudo', 'fa-layer-group')}
        ${chip('obra', 'Instalações Externas', 'fa-building')}
        ${chip('interno', 'Cycosa Motors', 'fa-screwdriver-wrench')}
        <button onclick="alternarConcluidasGantt()" class="kb-filter ${
          exibirConcluidasGantt ? '' : 'kb-filter-on'
        }"><i class="fa-solid ${exibirConcluidasGantt ? 'fa-eye' : 'fa-eye-slash'} mr-1.5"></i>Concluídas</button>
      </div>`;
  }

  let htmlLinhas = '';
  const itensSemData = [];
  RAIAS_TAREFAS.forEach(raia => {
    if (tipoGantt !== 'all' && tipoGantt !== raia.type) return;
    const registros = dadosClientes.filter(
      c => (c.recordType === 'interno' ? 'interno' : 'obra') === raia.type && c.installationStatus !== 'cancelada'
    );
    const blocos = [];
    registros.forEach(cliente => {
      const tarefas = (cliente.tasks || []).filter(
        t => t.text && t.text.trim() && (exibirConcluidasGantt || t.kanbanStatus !== 'concluida')
      );
      const intervalosTarefas = tarefas.map(intervaloTarefaGantt);
      const intervaloRegistro = intervaloRegistroGantt(cliente, intervalosTarefas);
      const registroConcluido = cliente.installationStatus === 'concluida';
      const registroVisivel =
        (exibirConcluidasGantt || !registroConcluido) &&
        intervaloVisivelGantt(intervaloRegistro, registroConcluido, inicioJanela, fimJanela);
      const tarefasVisiveis = tarefas
        .map((tarefa, indice) => ({ tarefa, intervalo: intervalosTarefas[indice] }))
        .filter(item =>
          intervaloVisivelGantt(item.intervalo, item.tarefa.kanbanStatus === 'concluida', inicioJanela, fimJanela)
        );
      tarefas.forEach((tarefa, indice) => {
        if (!intervalosTarefas[indice] && tarefa.kanbanStatus !== 'concluida') itensSemData.push({ cliente, tarefa });
      });
      if (!intervaloRegistro && !tarefas.length && !registroConcluido) itensSemData.push({ cliente, tarefa: null });
      if (!registroVisivel && !tarefasVisiveis.length) return;
      tarefasVisiveis.sort((a, b) => a.intervalo.s - b.intervalo.s || a.intervalo.e - b.intervalo.e);
      blocos.push({
        cliente,
        intervaloRegistro: registroVisivel ? intervaloRegistro : null,
        tarefasVisiveis,
        chave: intervaloRegistro ? intervaloRegistro.s : tarefasVisiveis[0] ? tarefasVisiveis[0].intervalo.s : 1e9,
        total: (cliente.tasks || []).length,
        concluidas: (cliente.tasks || []).filter(t => t.kanbanStatus === 'concluida').length
      });
    });
    blocos.sort((a, b) => a.chave - b.chave);

    htmlLinhas += `<div class="g-row g-lane"><div class="g-left g-lane-left ${raia.accent}"><i class="fa-solid ${raia.icon}"></i><span class="truncate">${raia.title}</span></div><div class="g-track" style="width:${larguraTrilha}px"></div></div>`;
    if (!blocos.length) {
      htmlLinhas += `<div class="g-row"><div class="g-left text-xs italic text-zinc-400">Nada nesta janela</div><div class="g-track" style="width:${larguraTrilha}px"></div></div>`;
    }
    blocos.forEach(bloco => {
      const cliente = bloco.cliente;
      const recolhido = !!registrosRecolhidosGantt[cliente.id];
      const statusRegistro = cliente.installationStatus || 'ociosa';
      const classeRegistro = cliente.isUrgent
        ? 'g-late'
        : clienteEstaAtrasadoKanban(cliente)
          ? 'g-late'
          : 'g-' + statusRegistro;
      const percentual = bloco.total ? Math.round((bloco.concluidas / bloco.total) * 100) : 0;
      const titulo = escaparAtributo(
        `${cliente.code} - ${cliente.name} · ${statusRegistro}` +
          (cliente.isUrgent ? ' · URGENTE' : '') +
          (bloco.intervaloRegistro
            ? ` · ${completoDiaGantt(bloco.intervaloRegistro.s)} → ${completoDiaGantt(bloco.intervaloRegistro.e)}`
            : '') +
          (bloco.total ? ` · ${bloco.concluidas}/${bloco.total} tarefas` : '')
      );
      htmlLinhas += `<div class="g-row g-rec">
        <div class="g-left">
          ${
            bloco.tarefasVisiveis.length
              ? `<button onclick="alternarRegistroGantt('${cliente.id}')" class="g-chev"><i class="fa-solid ${
                  recolhido ? 'fa-chevron-right' : 'fa-chevron-down'
                }"></i></button>`
              : '<span class="g-chev"></span>'
          }
          <div class="min-w-0 cursor-pointer" onclick="abrirTelaGerenciamento('${cliente.id}')">
            <div class="font-bold text-[13px] text-zinc-900 truncate"><span class="font-mono text-[10px] bg-zinc-100 border border-zinc-200 px-1 rounded mr-1">${
              cliente.code || ''
            }</span>${cliente.isUrgent ? '<span class="text-rose-600 font-extrabold mr-1">⚠️</span>' : ''}${escaparAtributo(
        cliente.name
      )}</div>
            <div class="text-[10px] text-zinc-500 truncate">${escaparAtributo(cliente.building || '—')}${
        bloco.total ? ` · ${bloco.concluidas}/${bloco.total} tarefas` : ''
      }</div>
          </div>
        </div>
        <div class="g-track" style="width:${larguraTrilha}px;background-size:${larguraDia}px 100%">${
        bloco.intervaloRegistro
          ? htmlBarraGantt(
              bloco.intervaloRegistro,
              inicioJanela,
              fimJanela,
              larguraDia,
              classeRegistro + ' g-rec-bar',
              titulo,
              cliente.id,
              percentual
            )
          : ''
      }</div>
      </div>`;
      if (!recolhido) {
        bloco.tarefasVisiveis.forEach(({ tarefa, intervalo }) => {
          const classeTarefa = cliente.isUrgent
            ? 'g-late'
            : tarefaEstaAtrasada(tarefa)
              ? 'g-late'
              : 'g-' + tarefa.kanbanStatus;
          const tituloTarefa = escaparAtributo(
            `${tarefa.code} - ${tarefa.text} · ${tarefa.kanbanStatus}` +
              ` · ${completoDiaGantt(intervalo.s)}${
                intervalo.s !== intervalo.e ? ' → ' + completoDiaGantt(intervalo.e) : ''
              }` +
              (cliente.isUrgent ? ' · URGENTE' : '')
          );
          htmlLinhas += `<div class="g-row g-task">
            <div class="g-left g-task-left" onclick="abrirTelaGerenciamento('${cliente.id}', '${
            tarefa.id
          }')"><span class="g-dot ${classeTarefa}"></span><span class="font-mono text-[9px] bg-zinc-100 border border-zinc-200 px-1 rounded text-zinc-600 shrink-0">${
            tarefa.code || ''
          }</span><span class="truncate text-xs ${
            tarefa.kanbanStatus === 'concluida' ? 'line-through text-zinc-400' : 'text-zinc-700'
          }">${escaparAtributo(tarefa.text)}</span></div>
            <div class="g-track" style="width:${larguraTrilha}px;background-size:${larguraDia}px 100%">${htmlBarraGantt(
            intervalo,
            inicioJanela,
            fimJanela,
            larguraDia,
            classeTarefa,
            tituloTarefa,
            cliente.id,
            0
          )}</div>
          </div>`;
        });
      }
    });
  });

  let finsDeSemana = '';
  for (let i = 0; i < quantidadeDias; i++) {
    const diaSemana = new Date((inicioJanela + i) * 86400000).getUTCDay();
    if (diaSemana === 0 || diaSemana === 6) {
      finsDeSemana += `<div class="g-we" style="left:${i * larguraDia}px;width:${larguraDia}px"></div>`;
    }
  }
  const linhaHoje =
    indiceHoje >= inicioJanela && indiceHoje <= fimJanela
      ? `<div class="g-today" style="left:${
          LARGURA_ESQUERDA_GANTT + (indiceHoje - inicioJanela) * larguraDia + Math.floor(larguraDia / 2)
        }px;top:${ALTURA_CABECALHO_GANTT}px"></div>`
      : '';

  grafico.innerHTML = `<div class="gantt-inner" style="width:${LARGURA_ESQUERDA_GANTT + larguraTrilha}px">
    ${htmlCabecalhoGantt(inicioJanela, quantidadeDias, larguraDia, indiceHoje)}
    <div class="g-we-layer" style="left:${LARGURA_ESQUERDA_GANTT}px;top:${ALTURA_CABECALHO_GANTT}px;width:${larguraTrilha}px">${finsDeSemana}</div>
    ${linhaHoje}
    ${htmlLinhas || '<div class="p-8 text-center text-sm text-zinc-400 italic">Nenhum item para exibir.</div>'}
  </div>`;

  const containerSemData = document.getElementById('gantt-nodate');
  if (containerSemData) {
    if (!itensSemData.length) {
      containerSemData.innerHTML = '';
    } else {
      const chips = itensSemData
        .slice(0, 30)
        .map(
          item =>
            `<button onclick="abrirTelaGerenciamento('${item.cliente.id}', '${
              item.tarefa ? item.tarefa.id : ''
            }')" class="g-nd-chip"><i class="fa-solid ${
              item.cliente.recordType === 'interno' ? 'fa-gears' : 'fa-building'
            } mr-1.5 text-zinc-400"></i><span class="font-mono text-[9px] bg-zinc-100 px-1 rounded mr-1">${
              item.tarefa ? item.tarefa.code : item.cliente.code
            }</span><strong>${escaparAtributo(item.tarefa ? item.tarefa.text : item.cliente.name)}</strong>${
              item.tarefa
                ? '<span class="text-zinc-400"> · ' + escaparAtributo(item.cliente.name) + '</span>'
                : '<span class="text-zinc-400"> · registro sem tarefas</span>'
            }</button>`
        )
        .join('');
      containerSemData.innerHTML = `<div class="bg-white border border-zinc-200 rounded-xl p-4 space-y-2">
        <h4 class="text-xs font-bold uppercase tracking-wider text-zinc-600"><i class="fa-regular fa-calendar mr-1.5 text-brand"></i> Sem data definida (${
          itensSemData.length
        }) — não aparecem no gráfico até receberem uma data</h4>
        <div class="flex flex-wrap gap-2">${chips}${
        itensSemData.length > 30 ? `<span class="text-xs text-zinc-400 self-center">+ ${itensSemData.length - 30}</span>` : ''
      }</div>
      </div>`;
    }
  }
}

function obterTodasTarefasPendentes() {
  const listaPendentes = [];
  dadosClientes.forEach(cliente => {
    if (cliente.installationStatus !== 'cancelada' && Array.isArray(cliente.tasks)) {
      const pendentesAtivas = cliente.tasks.filter(
        tarefa => tarefa.status !== 'completed' && tarefa.text && tarefa.text.trim() !== ''
      );
      if (pendentesAtivas.length > 0) {
        listaPendentes.push({
          client: cliente,
          tasks: pendentesAtivas
        });
      }
    }
  });
  return listaPendentes;
}

function atualizarBadgeSinoPendencias() {
  const dadosPendentes = obterTodasTarefasPendentes();
  const totalTarefas = dadosPendentes.reduce((soma, item) => soma + item.tasks.length, 0);
  const badge = document.getElementById('pending-tasks-badge');
  if (badge) {
    badge.textContent = totalTarefas;
    if (totalTarefas > 0) {
      badge.classList.remove('bg-zinc-200', 'text-zinc-600');
      badge.classList.add('bg-rose-500', 'text-white');
    } else {
      badge.classList.remove('bg-rose-500', 'text-white');
      badge.classList.add('bg-zinc-200', 'text-zinc-600');
    }
  }
}

function abrirModalTarefasPendentes() {
  renderizarConteudoModalTarefasPendentes();
  document.getElementById('modal-pending-tasks').classList.remove('hidden');
}

function fecharModalTarefasPendentes() {
  document.getElementById('modal-pending-tasks').classList.add('hidden');
}

function renderizarConteudoModalTarefasPendentes() {
  const container = document.getElementById('pending-modal-list');
  const contador = document.getElementById('popup-pending-count');
  if (!container) return;

  const dadosPendentes = obterTodasTarefasPendentes();
  const totalTarefas = dadosPendentes.reduce((soma, item) => soma + item.tasks.length, 0);
  if (contador) contador.textContent = `${totalTarefas} pendência(s) em ${dadosPendentes.length} obra(s)`;

  if (totalTarefas === 0) {
    container.innerHTML = `
      <div class="text-center py-10 space-y-3">
        <i class="fa-solid fa-circle-check text-4xl text-emerald-500"></i>
        <p class="text-base font-bold text-zinc-800">Parabéns! Todas as atividades estão concluídas.</p>
        <p class="text-sm text-zinc-500">Não existem tarefas pendentes em registros ativos.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = '';

  dadosPendentes.forEach(item => {
    const cartao = document.createElement('div');
    cartao.className = 'p-4 bg-zinc-50 rounded-lg border border-zinc-200 space-y-3 shadow-2xs';

    let htmlTarefas = '';
    item.tasks.forEach(tarefa => {
      const infoAgendamento = tarefa.scheduledDate
        ? `<span class="text-xs font-mono text-amber-800 bg-amber-100 px-2 py-0.5 rounded ml-2"><i class="fa-solid fa-clock mr-1"></i>${formatarDataInteligente(
            tarefa.scheduledDate,
            tarefa.scheduledTime
          )}</span>`
        : '';

      htmlTarefas += `
        <div class="flex items-center justify-between p-2.5 bg-white rounded-md border border-amber-200 hover:border-amber-300 text-sm gap-2">
          <div class="flex items-center space-x-2.5 overflow-hidden">
            <span class="font-mono text-[10px] bg-zinc-100 border border-zinc-200 px-1 rounded text-zinc-600 shrink-0">${
              tarefa.code || ''
            }</span>
            <i class="fa-solid fa-triangle-exclamation text-amber-600 shrink-0"></i>
            <span class="font-medium text-zinc-800 truncate">${escaparAtributo(tarefa.text)}</span>
            ${infoAgendamento}
          </div>
          <button onclick="concluirTarefaRapidoPeloPopup('${item.client.id}', '${
        tarefa.id
      }')" class="shrink-0 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs px-2.5 py-1 rounded font-semibold transition-all flex items-center" title="Marcar como Concluída">
            <i class="fa-solid fa-check mr-1"></i> Concluir
          </button>
        </div>
      `;
    });

    cartao.innerHTML = `
      <div class="flex items-center justify-between border-b border-zinc-200 pb-2">
        <div>
          <h4 class="font-bold text-zinc-900 text-sm flex items-center">
            <span class="font-mono text-xs bg-zinc-100 border border-zinc-200 px-1.5 rounded mr-2 text-zinc-700">${
              item.client.code || ''
            }</span>
            <i class="fa-solid fa-building text-brand mr-2 text-xs"></i>
            ${escaparAtributo(item.client.name)}
          </h4>
          <p class="text-xs text-zinc-500">${escaparAtributo(item.client.building || 'Local não informado')}</p>
        </div>
        <button onclick="abrirGerenciamentoPeloPopup('${
          item.client.id
        }')" class="text-xs bg-zinc-800 hover:bg-zinc-700 text-white font-medium px-3 py-1.5 rounded transition-all flex items-center shadow-2xs">
          <i class="fa-solid fa-folder-open mr-1.5 text-xs text-brand"></i> Gerenciar
        </button>
      </div>
      <div class="space-y-2">
        ${htmlTarefas}
      </div>
    `;
    container.appendChild(cartao);
  });
}

function concluirTarefaRapidoPeloPopup(clienteId, tarefaId) {
  const cliente = dadosClientes.find(c => c.id === clienteId);
  if (!cliente) return;
  const tarefa = cliente.tasks.find(t => t.id === tarefaId);
  if (!tarefa) return;

  const statusAnterior = tarefa.kanbanStatus || 'ociosa';
  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();

  tarefa.status = 'completed';
  tarefa.kanbanStatus = 'concluida';

  if (!tarefa.inProgressDate && !tarefa.startDate) {
    tarefa.inProgressDate = hojeISO;
    tarefa.inProgressTime = agoraHHMM;
    tarefa.startDate = hojeISO;
    tarefa.startTime = agoraHHMM;
  }
  if (!tarefa.completionDate) {
    tarefa.completionDate = hojeISO;
    tarefa.completionTime = agoraHHMM;
  }

  registrarEventoHistorico(tarefa, statusAnterior, 'concluida', 'transition', 'Conclusão rápida via Popup', '');

  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  renderizarAplicacao();
  renderizarConteudoModalTarefasPendentes();
  exibirToast('Atividade concluída!');
}

function abrirGerenciamentoPeloPopup(clienteId) {
  fecharModalTarefasPendentes();
  abrirTelaGerenciamento(clienteId);
}

function irFiltrarPendentesNaTabela() {
  fecharModalTarefasPendentes();
  alternarAba('table');
  if (!filtrarApenasTarefasPendentes) {
    alternarFiltroPendentes();
  }
}

function abrirModalTarefaRapida(tipo = 'obra') {
  const modal = document.getElementById('modal-quick-task');
  if (!modal) return;

  const tipoNormalizado = tipo === 'interno' ? 'interno' : 'obra';
  const entradaTipo = document.getElementById('qt-type');
  const tituloModal = document.getElementById('qt-title');
  const seletorCliente = document.getElementById('qt-client');
  const entradaTexto = document.getElementById('qt-text');
  const entradaInicio = document.getElementById('qt-start');
  const entradaData = document.getElementById('qt-date');
  const entradaHora = document.getElementById('qt-time');

  if (entradaTipo) entradaTipo.value = tipoNormalizado;
  if (tituloModal) {
    tituloModal.textContent =
      tipoNormalizado === 'interno' ? 'Nova Tarefa — Serviço Interno' : 'Nova Tarefa — Instalação Externa';
  }

  if (seletorCliente) {
    const candidatos = dadosClientes.filter(
      c => c.installationStatus !== 'cancelada' && (c.recordType === 'interno' ? 'interno' : 'obra') === tipoNormalizado
    );

    if (candidatos.length === 0) {
      seletorCliente.innerHTML = '<option value="">Nenhum registro ativo disponível</option>';
    } else {
      seletorCliente.innerHTML = candidatos
        .map(
          c =>
            `<option value="${escaparAtributo(c.id)}">${escaparAtributo(c.code ? c.code + ' - ' : '')}${escaparAtributo(
              c.name
            )}${c.building ? ' (' + escaparAtributo(c.building) + ')' : ''}</option>`
        )
        .join('');
    }
  }

  if (entradaTexto) entradaTexto.value = '';
  if (entradaInicio) entradaInicio.value = '';
  if (entradaData) entradaData.value = '';
  if (entradaHora) entradaHora.value = '';

  modal.classList.remove('hidden');
  if (entradaTexto) setTimeout(() => entradaTexto.focus(), 50);
}

function fecharModalTarefaRapida() {
  const modal = document.getElementById('modal-quick-task');
  if (modal) modal.classList.add('hidden');
}

function salvarTarefaRapida(evento) {
  evento.preventDefault();

  const clienteId = document.getElementById('qt-client')?.value;
  const texto = document.getElementById('qt-text')?.value.trim();
  const dataInicio = document.getElementById('qt-start')?.value || '';
  const dataAgendada = document.getElementById('qt-date')?.value || '';
  const horaAgendada = document.getElementById('qt-time')?.value || '';

  if (!texto) return;
  if (dataAgendada && !horaAgendada) {
    exibirToast('Informe também a hora do agendamento.');
    document.getElementById('qt-time')?.focus();
    return;
  }

  const cliente = dadosClientes.find(c => c.id === clienteId);
  if (!cliente) {
    alert('Selecione um registro válido para vincular a tarefa.');
    return;
  }

  if (!Array.isArray(cliente.tasks)) cliente.tasks = [];

  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();
  const statusKanban = dataInicio ? 'andamento' : dataAgendada ? 'agendada' : 'ociosa';

  const novaTarefa = normalizarTarefa({
    id: 't_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    text: texto,
    status: 'pending',
    kanbanStatus: statusKanban,
    registrationDate: hojeISO,
    registrationTime: agoraHHMM,
    scheduledDate: dataAgendada,
    scheduledTime: horaAgendada,
    scheduledAtDate: dataAgendada ? hojeISO : '',
    scheduledAtTime: dataAgendada ? agoraHHMM : '',
    inProgressDate: dataInicio,
    inProgressTime: dataInicio ? agoraHHMM : '',
    startDate: dataInicio,
    startTime: dataInicio ? agoraHHMM : '',
    visitedStatuses: Array.from(new Set(['ociosa', statusKanban])),
    history: [
      {
        id: 'evt_' + Date.now() + '_init',
        timestamp: new Date().toISOString(),
        date: hojeISO,
        time: agoraHHMM,
        fromStatus: null,
        toStatus: statusKanban,
        type: 'creation',
        reason: 'Cadastro via Tarefa Rápida',
        userNote: '',
        alreadyVisitedTarget: false,
        supersededByCorrection: false
      }
    ]
  });

  cliente.tasks.push(novaTarefa);
  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  renderizarAplicacao();
  fecharModalTarefaRapida();
  exibirToast('Tarefa criada e salva!');
}

function renderizarEstatisticasEGraficos() {
  const total = dadosClientes.length;
  const contagens = { concluida: 0, andamento: 0, agendada: 0, ociosa: 0, cancelada: 0 };

  dadosClientes.forEach(cliente => {
    const status = cliente.installationStatus || 'ociosa';
    if (contagens[status] !== undefined) contagens[status]++;
  });

  const definirTextoElemento = (id, valor) => {
    const elemento = document.getElementById(id);
    if (elemento) elemento.textContent = valor;
  };

  definirTextoElemento('stat-total', total);
  definirTextoElemento('stat-completed', contagens.concluida);
  definirTextoElemento('stat-progress', contagens.andamento);
  definirTextoElemento('stat-scheduled', contagens.agendada);
  definirTextoElemento('stat-idle', contagens.ociosa);
  definirTextoElemento('stat-cancelled', contagens.cancelada);

  const totalAtivo = contagens.concluida + contagens.andamento + contagens.agendada + contagens.ociosa;

  const definirBarra = chaveStatus => {
    const valor = contagens[chaveStatus];
    const percentual = totalAtivo > 0 ? Math.round((valor / totalAtivo) * 100) : 0;
    definirTextoElemento(`bar-val-${chaveStatus}`, `${valor} (${percentual}%)`);
    const barra = document.getElementById(`bar-${chaveStatus}`);
    if (barra) barra.style.width = percentual + '%';
  };

  definirBarra('concluida');
  definirBarra('andamento');
  definirBarra('agendada');
  definirBarra('ociosa');
}

function renderizarWidgetLinhaTempo() {
  const container = document.getElementById('timeline-container-full');
  if (!container) return;
  container.innerHTML = '';
  const todosEventos = [];

  dadosClientes.forEach(cliente => {
    if (cliente.installationStatus === 'cancelada') return;

    if (cliente.scheduledDate && cliente.installationStatus !== 'concluida') {
      todosEventos.push({
        clientId: cliente.id,
        code: cliente.code,
        isUrgent: cliente.isUrgent,
        date: cliente.scheduledDate,
        time: cliente.scheduledTime || '',
        title: 'Instalação Agendada',
        clientName: cliente.name,
        building: cliente.building || 'Local não informado'
      });
    }

    if (Array.isArray(cliente.tasks)) {
      cliente.tasks.forEach(tarefa => {
        if (tarefa.scheduledDate && tarefa.status !== 'completed') {
          todosEventos.push({
            clientId: cliente.id,
            taskId: tarefa.id,
            code: tarefa.code,
            isUrgent: cliente.isUrgent,
            date: tarefa.scheduledDate,
            time: tarefa.scheduledTime || '',
            title: tarefa.text || 'Tarefa Pendente',
            clientName: cliente.name,
            building: cliente.building || 'Local não informado'
          });
        }
      });
    }
  });

  if (todosEventos.length === 0) {
    container.innerHTML =
      '<div class="col-span-full text-center py-6 text-zinc-400 text-sm italic">Nenhum evento ou prazo agendado no momento.</div>';
    return;
  }

  todosEventos.sort((a, b) => {
    if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
    return new Date(a.date + (a.time ? 'T' + a.time : '')) - new Date(b.date + (b.time ? 'T' + b.time : ''));
  });

  todosEventos.forEach(evento => {
    const metaCor = obterClassesCorData(evento.date);
    const cartao = document.createElement('div');
    const destaqueUrgente = evento.isUrgent
      ? 'border-2 border-rose-600 bg-rose-50/70 text-rose-950'
      : `${metaCor.bg} ${metaCor.text} ${metaCor.border}`;
    cartao.className = `p-3.5 rounded-lg border text-sm space-y-2 transition-all cursor-pointer shadow-2xs ${destaqueUrgente} hover:opacity-90`;

    cartao.onclick = function() {
      abrirTelaGerenciamento(evento.clientId, evento.taskId || null);
    };

    cartao.innerHTML = `
      <div class="flex items-center justify-between">
        <span class="font-bold truncate flex items-center gap-1.5">
          <span class="font-mono text-[10px] bg-white/90 border border-zinc-300 px-1 rounded">${evento.code || ''}</span>
          ${
            evento.isUrgent
              ? '<span class="bg-rose-600 text-white text-[10px] px-1.5 py-0.5 rounded font-extrabold">URGENTE</span>'
              : ''
          }
          ${metaCor.icon} <span class="truncate">${escaparAtributo(evento.title)}</span>
        </span>
        <span class="text-xs font-mono px-2 py-0.5 rounded bg-white/90 border border-zinc-200 shrink-0">${formatarDataInteligente(
          evento.date,
          evento.time
        )}</span>
      </div>
      <div class="text-sm opacity-90 truncate"><strong>${escaparAtributo(
        evento.clientName
      )}</strong> <span class="text-xs">(${escaparAtributo(evento.building)})</span></div>
    `;
    container.appendChild(cartao);
  });
}

function renderizarTabela() {
  const corpoTabela = document.getElementById('client-table-body');
  if (!corpoTabela) return;
  const termoBusca = (document.getElementById('search-input').value || '').toLowerCase().trim();
  const filtroTarefaSelecionado = document.getElementById('filter-task-type').value;
  corpoTabela.innerHTML = '';

  const filtrados = dadosClientes.filter(cliente => {
    if (filtrarApenasTarefasPendentes) {
      if (cliente.installationStatus === 'cancelada') return false;
      if (!cliente.tasks || !cliente.tasks.some(t => t.status !== 'completed')) return false;
    }

    const correspondeObs =
      cliente.observations && cliente.observations.some(o => (o.text || '').toLowerCase().includes(termoBusca));
    const correspondeBusca =
      (cliente.name || '').toLowerCase().includes(termoBusca) ||
      (cliente.building || '').toLowerCase().includes(termoBusca) ||
      (cliente.code || '').toLowerCase().includes(termoBusca) ||
      correspondeObs ||
      (cliente.tasks &&
        cliente.tasks.some(
          t =>
            (t.text || '').toLowerCase().includes(termoBusca) ||
            (t.note || '').toLowerCase().includes(termoBusca) ||
            (t.code || '').toLowerCase().includes(termoBusca)
        ));
    if (!correspondeBusca) return false;

    if (filtroStatusAtual !== 'all' && (cliente.installationStatus || 'ociosa') !== filtroStatusAtual) return false;

    if (filtroTarefaSelecionado !== 'all') {
      if (cliente.installationStatus === 'cancelada') return false;
      if (
        !cliente.tasks ||
        !cliente.tasks.some(t => (t.text || '').trim() === filtroTarefaSelecionado && t.status !== 'completed')
      ) {
        return false;
      }
    }

    return true;
  });

  filtrados.sort((a, b) => {
    if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
    const dataHoraA = (a.registrationDate || '1970-01-01') + 'T' + (a.registrationTime || '00:00');
    const dataHoraB = (b.registrationDate || '1970-01-01') + 'T' + (b.registrationTime || '00:00');
    return new Date(dataHoraB) - new Date(dataHoraA);
  });

  if (filtrados.length === 0) {
    corpoTabela.innerHTML =
      '<tr><td colspan="5" class="p-6 text-center text-zinc-400 text-sm italic">Nenhum registro encontrado.</td></tr>';
    return;
  }

  filtrados.forEach(cliente => {
    const linha = document.createElement('tr');
    linha.className = cliente.isUrgent
      ? 'bg-rose-50/60 hover:bg-rose-100/50 transition-colors border-l-4 border-l-rose-600'
      : cliente.installationStatus === 'cancelada'
        ? 'hover:bg-rose-50/40 bg-rose-50/20 transition-colors'
        : 'hover:bg-zinc-50 transition-colors';

    const status = cliente.installationStatus || 'ociosa';
    let badgeStatus = '';
    if (status === 'cancelada') {
      badgeStatus = `<span class="bg-rose-100 text-rose-800 border border-rose-200 text-xs px-2.5 py-1 rounded-md font-medium inline-flex items-center"><i class="fa-solid fa-ban mr-1.5 text-xs"></i> Cancelada</span>`;
    } else if (status === 'concluida') {
      badgeStatus = `<span class="bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs px-2.5 py-1 rounded-md font-medium inline-flex items-center"><i class="fa-solid fa-circle-check mr-1.5 text-xs"></i> Concluída</span>`;
    } else if (status === 'agendada') {
      badgeStatus = `<span class="bg-purple-50 text-purple-800 border border-purple-200 text-xs px-2.5 py-1 rounded-md font-medium inline-flex items-center"><i class="fa-solid fa-calendar-check mr-1.5 text-xs"></i> Agendada</span>`;
    } else if (status === 'andamento') {
      badgeStatus = `<span class="bg-sky-50 text-sky-700 border border-sky-200 text-xs px-2.5 py-1 rounded-md font-medium inline-flex items-center"><i class="fa-solid fa-bolt mr-1.5 text-xs"></i> Em Andamento</span>`;
    } else {
      badgeStatus = `<span class="bg-amber-100 text-amber-900 border border-amber-300 text-xs px-2.5 py-1 rounded-md font-bold inline-flex items-center"><i class="fa-solid fa-clock mr-1.5 text-xs"></i> A Agendar</span>`;
    }

    const tarefas = cliente.tasks || [];
    const totalTarefas = tarefas.length;
    const concluidasTarefas = tarefas.filter(t => t.status === 'completed').length;
    const pendentesTarefas = totalTarefas - concluidasTarefas;

    let htmlStatusTarefa = '';
    if (status === 'cancelada') {
      htmlStatusTarefa = `<span class="text-zinc-400 text-sm italic">Cancelado</span>`;
    } else if (pendentesTarefas > 0) {
      htmlStatusTarefa = `<span class="text-amber-800 font-bold text-sm">${pendentesTarefas} pendente(s)</span>`;
    } else {
      htmlStatusTarefa = `<span class="text-emerald-700 font-semibold text-sm">Concluídas (${concluidasTarefas}/${totalTarefas})</span>`;
    }

    let htmlDataExibicao = '';
    if (cliente.scheduledDate) {
      htmlDataExibicao = `<div class="text-xs font-mono text-purple-800 mt-1"><i class="fa-solid fa-calendar-day mr-1"></i>${formatarDataInteligente(
        cliente.scheduledDate,
        cliente.scheduledTime
      )}</div>`;
    } else if (cliente.completionDate) {
      htmlDataExibicao = `<div class="text-xs font-mono text-emerald-800 mt-1"><i class="fa-solid fa-check mr-1"></i>${formatarDataInteligente(
        cliente.completionDate,
        cliente.completionTime
      )}</div>`;
    }

    const dataCadastroFormatada = formatarParaDDMMAAAA(cliente.registrationDate);
    const ehInterno = cliente.recordType === 'interno';
    const badgeTipo = ehInterno
      ? `<span class="bg-zinc-100 text-zinc-600 border border-zinc-200 text-[10px] px-2 py-0.5 rounded font-bold uppercase mr-1.5 inline-flex items-center"><i class="fa-solid fa-screwdriver-wrench mr-1"></i> Interno</span>`
      : `<span class="bg-zinc-100 text-zinc-600 border border-zinc-200 text-[10px] px-2 py-0.5 rounded font-bold uppercase mr-1.5 inline-flex items-center"><i class="fa-solid fa-building mr-1"></i> Obra</span>`;

    const badgeUrgente = cliente.isUrgent
      ? `<span class="bg-rose-600 text-white text-[10px] font-extrabold px-2 py-0.5 rounded uppercase mr-1.5 inline-flex items-center shadow-xs"><i class="fa-solid fa-triangle-exclamation mr-1"></i> URGENTE</span>`
      : '';

    linha.innerHTML = `
      <td class="p-3.5 text-center font-mono text-xs text-zinc-600 font-semibold whitespace-nowrap">
        <div class="font-bold text-zinc-900 mb-0.5"><span class="bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded">${
          cliente.code || ''
        }</span></div>
        <div class="text-[11px] text-zinc-500"><i class="fa-solid fa-calendar-plus mr-1"></i>${dataCadastroFormatada}</div>
      </td>
      <td class="p-3.5">
        <div class="flex items-center gap-1.5 mb-0.5 flex-wrap">
          ${badgeTipo}
          ${badgeUrgente}
          <span class="font-bold text-base text-zinc-900 ${
            status === 'cancelada' ? 'line-through text-zinc-400' : ''
          }">${escaparAtributo(cliente.name)}</span>
        </div>
        <div class="text-sm text-zinc-500">${escaparAtributo(cliente.building || 'Local não informado')}</div>
      </td>
      <td class="p-3.5 text-center">
        ${badgeStatus}
        ${htmlDataExibicao}
      </td>
      <td class="p-3.5 text-center">${htmlStatusTarefa}</td>
      <td class="p-3.5 text-right">
        <button onclick="abrirTelaGerenciamento('${
          cliente.id
        }')" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-sm px-3.5 py-2 rounded-lg transition-all font-semibold inline-flex items-center shadow-2xs">
          <i class="fa-solid fa-folder-open mr-2 text-sm text-brand"></i> Gerenciar
        </button>
      </td>
    `;
    corpoTabela.appendChild(linha);
  });
}

// ===================== MÓDULO DE RELATÓRIO EXECUTIVO PERSONALIZADO =====================
function abrirModalConfiguracaoRelatorio() {
  const dataInicio = document.getElementById('rep-date-start');
  const dataFim = document.getElementById('rep-date-end');
  const hojeISO = obterDataHojeISO();
  if (dataInicio) dataInicio.value = hojeISO;
  if (dataFim) dataFim.value = hojeISO;
  gerarCartoesMesesReferenciaUI();
  alternarAbaRelatorio('cycles');
  const modalRelatorio = document.getElementById('modal-report-config');
  if (modalRelatorio) modalRelatorio.classList.remove('hidden');
}

function alternarAbaRelatorio(aba) {
  abaRelatorioAtiva = aba;
  const botaoCiclos = document.getElementById('tab-btn-cycles');
  const botaoPersonalizado = document.getElementById('tab-btn-custom');
  if (botaoCiclos) {
    botaoCiclos.className =
      aba === 'cycles'
        ? 'py-2 text-sm font-bold rounded-md transition-all bg-white text-zinc-900 shadow-2xs'
        : 'py-2 text-sm font-semibold rounded-md transition-all text-zinc-600 hover:text-zinc-900';
  }
  if (botaoPersonalizado) {
    botaoPersonalizado.className =
      aba === 'custom'
        ? 'py-2 text-sm font-bold rounded-md transition-all bg-white text-zinc-900 shadow-2xs'
        : 'py-2 text-sm font-semibold rounded-md transition-all text-zinc-600 hover:text-zinc-900';
  }

  const secaoCiclos = document.getElementById('report-section-cycles');
  const secaoPersonalizada = document.getElementById('report-section-custom');
  if (secaoCiclos) secaoCiclos.classList.toggle('hidden', aba !== 'cycles');
  if (secaoPersonalizada) secaoPersonalizada.classList.toggle('hidden', aba !== 'custom');
}

function gerarCartoesMesesReferenciaUI() {
  const container = document.getElementById('ref-months-grid');
  if (!container) return;
  container.innerHTML = '';
  const hoje = new Date();

  for (let i = -10; i <= 2; i++) {
    const ponteiro = new Date(hoje.getFullYear(), hoje.getMonth() + i, 1);
    const mes = ponteiro.getMonth();
    const ano = ponteiro.getFullYear();
    const dataInicial = new Date(ano, mes - 1, 6);
    const dataFinal = new Date(ano, mes, 5, 23, 59, 59);
    const nomeReferencia = `${NOMES_MESES_CURTOS[mes]}/${ano}`;

    const rotuloCartao = document.createElement('label');
    rotuloCartao.className = 'relative block cursor-pointer select-none group';
    rotuloCartao.innerHTML = `
      <input type="checkbox" name="ref-month-card" value="${dataInicial.toISOString().split('T')[0]}|${
      dataFinal.toISOString().split('T')[0]
    }|${nomeReferencia}" ${i === 0 ? 'checked' : ''} class="cycle-card-input sr-only">
      <div class="cycle-card-box p-2.5 rounded-lg border border-zinc-200 bg-white transition-all flex flex-col justify-between h-full">
        <span class="text-xs font-bold text-zinc-900">${nomeReferencia}</span>
        <span class="text-[10px] text-zinc-500 font-mono mt-0.5">06/${String(mes).padStart(2, '0')} a 05/${String(
      mes + 1
    ).padStart(2, '0')}</span>
      </div>
    `;
    container.appendChild(rotuloCartao);
  }
}

function selecionarTodosMesesReferencia(marcado) {
  document.querySelectorAll('input[name="ref-month-card"]').forEach(checkbox => {
    checkbox.checked = marcado;
  });
}

function fecharModalConfiguracaoRelatorio() {
  const modalRelatorio = document.getElementById('modal-report-config');
  if (modalRelatorio) modalRelatorio.classList.add('hidden');
}

function gerarRelatorioPDFParametrizado() {
  const tipoEscopo = document.getElementById('rep-scope-type') ? document.getElementById('rep-scope-type').value : 'all';
  const filtroStatus = document.getElementById('rep-status-filter')
    ? document.getElementById('rep-status-filter').value
    : 'all';
  const filtroStatusNormalizado = normalizarTexto(filtroStatus);
  const filtroLocal = document.getElementById('rep-building-filter')
    ? document.getElementById('rep-building-filter').value.toLowerCase().trim()
    : '';
  const filtroNomeCliente = document.getElementById('rep-client-filter')
    ? document.getElementById('rep-client-filter').value.toLowerCase().trim()
    : '';
  const filtrarApenasPendentes = document.getElementById('rep-filter-only-pending-tasks')
    ? document.getElementById('rep-filter-only-pending-tasks').checked
    : false;

  const incluirTarefas = document.getElementById('rep-inc-tasks')
    ? document.getElementById('rep-inc-tasks').checked
    : true;
  const incluirObservacoes = document.getElementById('rep-inc-obs')
    ? document.getElementById('rep-inc-obs').checked
    : true;

  const intervalosDatas = [];
  if (abaRelatorioAtiva === 'cycles') {
    const selecionados = document.querySelectorAll('input[name="ref-month-card"]:checked');
    if (selecionados.length === 0) {
      alert('Selecione ao menos um mês de referência.');
      return;
    }
    selecionados.forEach(cb => {
      const partes = cb.value.split('|');
      intervalosDatas.push({ start: partes[0], end: partes[1] });
    });
  } else {
    const dataInicio = document.getElementById('rep-date-start');
    const dataFim = document.getElementById('rep-date-end');
    intervalosDatas.push({ start: dataInicio ? dataInicio.value : '', end: dataFim ? dataFim.value : '' });
  }

  function estaNoIntervalo(data) {
    return data && intervalosDatas.some(intervalo => data >= intervalo.start && data <= intervalo.end);
  }

  const clientesRelatorio = dadosClientes.filter(cliente => {
    if (tipoEscopo !== 'all' && (cliente.recordType || 'obra') !== tipoEscopo) return false;

    const statusClienteNormalizado = normalizarTexto(cliente.installationStatus || 'ociosa');
    if (filtroStatusNormalizado !== 'ALL' && statusClienteNormalizado !== filtroStatusNormalizado) return false;

    if (filtroLocal && !(cliente.building || '').toLowerCase().includes(filtroLocal)) return false;
    if (
      filtroNomeCliente &&
      !(cliente.name || '').toLowerCase().includes(filtroNomeCliente) &&
      !(cliente.code || '').toLowerCase().includes(filtroNomeCliente)
    ) {
      return false;
    }

    if (filtrarApenasPendentes) {
      if (cliente.installationStatus === 'cancelada') return false;
      const temPendente =
        cliente.tasks && cliente.tasks.some(t => t.status !== 'completed' && t.text && t.text.trim() !== '');
      if (!temPendente) return false;
    }

    if (intervalosDatas.length > 0 && intervalosDatas[0].start) {
      const correspondeAlgumaData =
        estaNoIntervalo(cliente.registrationDate) ||
        estaNoIntervalo(cliente.scheduledDate) ||
        estaNoIntervalo(cliente.startDate) ||
        estaNoIntervalo(cliente.completionDate) ||
        estaNoIntervalo(cliente.cancellationDate);
      if (!correspondeAlgumaData) return false;
    }

    return true;
  });

  clientesRelatorio.sort((a, b) => {
    if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
    return 0;
  });

  const dataAtual = formatarParaDDMMAAAA(obterDataHojeISO());
  const descricaoEscopo =
    tipoEscopo === 'interno'
      ? 'Serviços Internos'
      : tipoEscopo === 'obra'
        ? 'Instalações Externas (Obras)'
        : 'Geral (Obras & Serviços)';

  let html = `
    <div style="font-family: 'Inter', Arial, sans-serif; color: #1e293b; max-width: 100%; padding: 0;">
      <div style="border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-end;">
        <div>
          <h1 style="font-size: 16pt; font-weight: 900; color: #0f172a; margin: 0; text-transform: uppercase; letter-spacing: -0.5px;">RELATÓRIO EXECUTIVO PERSONALIZADO</h1>
          <p style="font-size: 10pt; color: #475569; margin: 4px 0 0 0; font-weight: 600;">Jean Marcel — Engenheiro Eletricista | ${descricaoEscopo}</p>
        </div>
        <div style="text-align: right; font-size: 8.5pt; color: #64748b;">
          <p style="margin: 0;">Data de Emissão: <strong>${dataAtual}</strong></p>
          <p style="margin: 2px 0 0 0;">Filtro de Status: <strong style="color:#18181b;">${filtroStatus.toUpperCase()}</strong></p>
          <p style="margin: 2px 0 0 0;">Total Consolidado: <strong style="color:#0f172a;">${
            clientesRelatorio.length
          }</strong> registro(s)</p>
        </div>
      </div>
  `;

  if (clientesRelatorio.length === 0) {
    html += `
      <div style="text-align: center; color: #64748b; font-style: italic; font-weight: 500; padding: 40px; border: 1px dashed #cbd5e1; border-radius: 6px; background-color: #f8fafc;">
        Nenhum registro encontrado correspondente aos parâmetros e filtros rigorosos selecionados.
      </div>
    `;
  } else {
    html += `
      <table style="width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 9pt;">
        <thead>
          <tr style="background-color: #f1f5f9; color: #0f172a; border-top: 1px solid #cbd5e1; border-bottom: 2px solid #0f172a; text-align: left;">
            <th style="padding: 10px 8px; width: 14%;">CÓD / CADASTRO</th>
            <th style="padding: 10px 8px; width: 28%;">CLIENTE / LOCAL DO PROJETO</th>
            <th style="padding: 10px 8px; width: 15%;">STATUS / ETAPA</th>
            <th style="padding: 10px 8px; width: 43%;">DETALHAMENTO E ATIVIDADES</th>
          </tr>
        </thead>
        <tbody>
    `;

    clientesRelatorio.forEach((cliente, indice) => {
      const ehInterno = cliente.recordType === 'interno';
      const rotuloTipo = ehInterno ? 'SERVIÇO INTERNO' : 'INSTALAÇÃO EXTERNA';
      const corTipo = ehInterno ? '#4f46e5' : '#d97706';

      const rotuloStatus = (cliente.installationStatus || 'ociosa').toUpperCase();
      const dataCadastroFormatada = formatarParaDDMMAAAA(cliente.registrationDate);

      let dataExecucao = '';
      if (cliente.completionDate) {
        dataExecucao = `<br><span style="font-size: 7.5pt; color: #10b981; font-weight: 600;">Concluído: ${formatarParaDDMMAAAA(
          cliente.completionDate
        )}</span>`;
      } else if (cliente.scheduledDate) {
        dataExecucao = `<br><span style="font-size: 7.5pt; color: #6366f1; font-weight: 600;">Agendado: ${formatarParaDDMMAAAA(
          cliente.scheduledDate
        )} ${cliente.scheduledTime ? 'às ' + cliente.scheduledTime : ''}</span>`;
      }

      let tarefasFiltradas = cliente.tasks || [];
      if (filtrarApenasPendentes) {
        tarefasFiltradas = tarefasFiltradas.filter(t => t.status !== 'completed');
      }

      let htmlTarefas = '';
      if (incluirTarefas && tarefasFiltradas.length > 0) {
        tarefasFiltradas.sort((a, b) => (a.status === 'completed') - (b.status === 'completed'));

        htmlTarefas += `<div style="margin-top: 2px;">
          <strong style="color: #334155; font-size: 8pt; text-transform: uppercase;">Atividades Mapeadas:</strong>
          <ul style="margin: 4px 0 0 0; padding-left: 0; list-style-type: none;">`;

        tarefasFiltradas.forEach((tarefa, indiceTarefa) => {
          const concluida = tarefa.status === 'completed';
          const iconeStatus = concluida
            ? '<span style="color: #64748b; font-weight: normal; margin-right: 4px;">✓</span>'
            : '<span style="color: #0f172a; font-weight: bold; margin-right: 4px;">—</span>';
          const estiloTexto = concluida ? 'color: #64748b; font-weight: normal;' : 'color: #0f172a; font-weight: bold;';
          const notaSub = tarefa.note
            ? ` <em style="color:#64748b; font-size: 7.5pt; font-weight: normal;">— ${escaparAtributo(tarefa.note)}</em>`
            : '';
          const dataTarefa = tarefa.scheduledDate
            ? ` <span style="font-family:monospace; font-size:7.5pt; background:#f1f5f9; border: 1px solid #e2e8f0; padding:1px 4px; border-radius:3px; margin-left: 4px; font-weight: normal;">Prazo: ${formatarParaDDMMAAAA(
                tarefa.scheduledDate
              )}</span>`
            : '';
          const inicioTarefa =
            tarefa.inProgressDate || tarefa.startDate
              ? ` <span style="font-family:monospace; font-size:7.5pt; background:#e0f2fe; border: 1px solid #bae6fd; color:#0369a1; padding:1px 4px; border-radius:3px; margin-left: 4px; font-weight: normal;">Andamento: ${formatarParaDDMMAAAA(
                  tarefa.inProgressDate || tarefa.startDate
                )}</span>`
              : '';
          const numItem = `<span style="font-weight: ${concluida ? 'normal' : 'bold'}; color: ${
            concluida ? '#64748b' : '#0f172a'
          }; margin-right: 4px;">${indiceTarefa + 1}.</span>`;
          const spanCodigoTarefa = `<span style="font-family: monospace; font-size: 7.5pt; background: #f1f5f9; border: 1px solid #cbd5e1; padding: 1px 4px; border-radius: 3px; font-weight: bold; color: #334155; margin-right: 4px;">${
            tarefa.code || ''
          }</span>`;

          htmlTarefas += `<li style="margin-bottom: 5px; ${estiloTexto}; display: flex; align-items: start;">${numItem}${spanCodigoTarefa}${iconeStatus} <span style="flex: 1;">${escaparAtributo(
            tarefa.text
          )}${inicioTarefa}${dataTarefa}${notaSub}</span></li>`;
        });
        htmlTarefas += `</ul></div>`;
      } else if (incluirTarefas && filtrarApenasPendentes && cliente.tasks && cliente.tasks.length > 0) {
        htmlTarefas += `<div style="margin-top: 2px; color: #10b981; font-size: 8pt; font-weight: bold;">✓ Todas as atividades internas deste registro estão concluídas.</div>`;
      }

      let htmlObservacoes = '';
      if (incluirObservacoes && cliente.observations && cliente.observations.length > 0) {
        htmlObservacoes += `<div style="margin-top: 8px; color: #475569; font-size: 8pt; background-color: #f8fafc; border-left: 2px solid #cbd5e1; padding: 4px 8px;"><strong>Observações Administrativas:</strong> `;
        cliente.observations.forEach(obs => {
          htmlObservacoes += `${escaparAtributo(obs.text)} `;
        });
        htmlObservacoes += `</div>`;
      }

      const badgeUrgentePdf = cliente.isUrgent
        ? `<div style="margin-bottom: 4px;"><span style="background: #dc2626; color: #ffffff; font-weight: 900; font-size: 7.5pt; padding: 2px 6px; border-radius: 4px; display: inline-block; letter-spacing: 0.5px;">⚠️ URGENTE / PRIORIDADE</span></div>`
        : '';

      const fundoLinha = cliente.isUrgent ? '#fff1f2' : indice % 2 === 0 ? '#ffffff' : '#f8fafc';
      const bordaLinha = cliente.isUrgent
        ? 'border-left: 3px solid #dc2626; border-bottom: 1px solid #fecdd3;'
        : 'border-bottom: 1px solid #e2e8f0;';

      html += `
        <tr style="background-color: ${fundoLinha}; ${bordaLinha} vertical-align: top;">
          <td style="padding: 12px 8px; color: #475569; font-family: monospace; font-size: 8.5pt;">
            <div style="font-weight: 900; color: #0f172a; font-size: 9.5pt; margin-bottom: 2px;"><span style="background: #e2e8f0; padding: 2px 5px; border-radius: 3px;">${
              cliente.code || ''
            }</span></div>
            <div>${dataCadastroFormatada}</div>
          </td>
          <td style="padding: 12px 8px;">
            ${badgeUrgentePdf}
            <div style="font-weight: bold; color: #0f172a; font-size: 9.5pt; margin-bottom: 2px;">${escaparAtributo(
              cliente.name
            )}</div>
            <div style="color: #475569; font-size: 8pt; margin-bottom: 4px;">${escaparAtributo(
              cliente.building || 'Local não informado'
            )}</div>
            <span style="font-size: 7pt; font-weight: 800; color: ${corTipo}; background: ${
        ehInterno ? '#e0e7ff' : '#fef3c7'
      }; padding: 2px 6px; border-radius: 4px;">${rotuloTipo}</span>
          </td>
          <td style="padding: 12px 8px;">
            <span style="font-weight: 800; font-size: 7.5pt; color: #334155; background: #e2e8f0; padding: 3px 6px; border-radius: 4px; display:inline-block; letter-spacing: 0.5px;">${rotuloStatus}</span>
            ${dataExecucao}
          </td>
          <td style="padding: 12px 8px; font-size: 8.5pt; color: #334155;">
            ${htmlTarefas}
            ${htmlObservacoes}
          </td>
        </tr>
      `;
    });

    html += `
        </tbody>
      </table>
    `;
  }

  html += `
      <div style="margin-top: 40px; border-top: 1px solid #cbd5e1; padding-top: 12px; font-size: 8pt; color: #64748b; text-align: center; display:flex; justify-content:space-between;">
        <span>Relatório Estratégico Corporativo — Cycosa Veículos</span>
        <span>Eng. Eletricista Jean Marcel (CREA-AL 021480154-3)</span>
      </div>
    </div>
  `;

  const conteudoImpressao = document.getElementById('print-executive-content');
  if (conteudoImpressao) {
    conteudoImpressao.innerHTML = html;
    fecharModalConfiguracaoRelatorio();
    window.print();
  } else {
    console.warn("Div 'print-executive-content' não encontrada no layout.");
  }
}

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
      classeIcone = 'fa-wand-magic-sparkles text-purple-600 bg-purple-50';
      badgeTipo = `<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-800"><i class="fa-solid fa-wrench mr-1"></i>CORREÇÃO DE ERRO</span>`;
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
                ? '<span class="text-[10px] font-semibold text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded">Anulado por correção</span>'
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

function abrirTelaGerenciamento(clienteId, idTarefaDestaque = null) {
  idClienteAtivo = clienteId;
  const cliente = dadosClientes.find(c => c.id === clienteId);
  if (!cliente) return;

  const subtitulo = document.getElementById('manage-client-subtitle');
  if (subtitulo) {
    subtitulo.textContent = `Código: [${cliente.code || 'N/A'}] | Local / Edifício: ${
      cliente.building || 'Local não informado'
    }`;
  }

  const entradaNome = document.getElementById('edit-client-name');
  if (entradaNome) entradaNome.value = cliente.name || '';

  const entradaLocal = document.getElementById('edit-client-building');
  if (entradaLocal) entradaLocal.value = cliente.building || '';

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
  definirValor('edit-start-date', cliente.startDate);
  definirValor('edit-start-time', cliente.startTime);
  definirValor('edit-completion-date', cliente.completionDate);
  definirValor('edit-completion-time', cliente.completionTime);
  definirValor('edit-cancellation-date', cliente.cancellationDate);
  definirValor('edit-cancellation-time', cliente.cancellationTime);

  atualizarUIStatusGerenciamento(cliente);
  renderizarObservacoesGerenciamento(cliente);
  renderizarHistoricoAuditoria(cliente, 'management-client-history-list');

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

    tarefasOrdenadas.forEach(tarefa => {
      const linha = renderizarLinhaTarefaGerenciamento(tarefa);
      if (tarefa.id === idTarefaDestaque) {
        linha.style.border = '2px solid #e95420';
        linha.style.backgroundColor = '#fff7ed';
        setTimeout(() => {
          linha.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 200);
      }
      containerTarefas.appendChild(linha);
    });
  }

  alternarAba('manage');
  if (!idTarefaDestaque) {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function definirStatusInstalacaoRapido(novoStatus) {
  const cliente = dadosClientes.find(c => c.id === idClienteAtivo);
  if (!cliente) return;

  moverClienteParaStatus(cliente.id, novoStatus);
  atualizarUIStatusGerenciamento(cliente);
}

function atualizarUIStatusGerenciamento(cliente) {
  const status = cliente.installationStatus || 'ociosa';
  ['ociosa', 'agendada', 'andamento', 'concluida', 'cancelada'].forEach(chave => {
    const botao = document.getElementById('inst-status-' + chave);
    if (botao) {
      botao.className =
        chave === status
          ? 'p-3 text-xs font-bold rounded-lg border text-center transition-all shadow-sm ' +
            ({
              ociosa: 'bg-amber-50 text-amber-800 border-amber-400 ring-1 ring-amber-400',
              agendada: 'bg-purple-50 text-purple-800 border-purple-400 ring-1 ring-purple-400',
              andamento: 'bg-sky-50 text-sky-800 border-sky-400 ring-1 ring-sky-400',
              concluida: 'bg-emerald-50 text-emerald-800 border-emerald-400 ring-1 ring-emerald-400',
              cancelada: 'bg-rose-50 text-rose-800 border-rose-400 ring-1 ring-rose-400'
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
      <i class="fa-solid fa-comment-dots text-brand text-base"></i>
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
    <i class="fa-solid fa-comment-dots text-brand text-base"></i>
    <input type="text" class="obs-text w-full text-sm bg-transparent focus:outline-none" placeholder="Nova observação...">
    <button onclick="this.closest('.obs-mgmt-row').remove()" class="text-zinc-400 hover:text-rose-600 p-1.5"><i class="fa-solid fa-xmark text-lg"></i></button>
  `;
  container.appendChild(linha);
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
      <input type="checkbox" class="task-status-checkbox mt-1.5 w-4 h-4 text-brand rounded border-zinc-300 focus:ring-brand/30" ${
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
        </div>

        <input type="text" class="task-note-input w-full text-xs text-zinc-500 border-0 border-b border-zinc-100 px-0 py-1 focus:ring-0 focus:border-zinc-300 bg-transparent" value="${escaparAtributo(
          tarefa.note || ''
        )}" placeholder="Nota adicional de engenharia/serviço (opcional)">

        <div class="flex items-center gap-3 pt-1 flex-wrap">
          <div class="flex items-center gap-1.5 text-xs text-zinc-600">
            <span class="font-semibold text-zinc-500">Prazo / Agendamento:</span>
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

          <div class="p-2 rounded bg-purple-50/60 border border-purple-200 space-y-1">
            <span class="font-bold text-purple-900 uppercase block">2. Entrou em Agendada</span>
            <div class="flex items-center gap-1">
              <input type="date" class="task-sched-phase-date-input font-mono text-[11px] border border-purple-200 rounded px-1.5 py-0.5 bg-white w-full" value="${escaparAtributo(
                dataAgendadaFase
              )}">
              <input type="time" class="task-sched-phase-time-input font-mono text-[11px] border border-purple-200 rounded px-1 py-0.5 bg-white" value="${escaparAtributo(
                horaAgendadaFase
              )}">
            </div>
          </div>

          <div class="p-2 rounded bg-sky-50/70 border border-sky-200 space-y-1">
            <span class="font-bold text-sky-900 uppercase block">3. Entrou em Andamento</span>
            <div class="flex items-center gap-1">
              <input type="date" class="task-progress-date-input font-mono text-[11px] border border-sky-200 rounded px-1.5 py-0.5 bg-white w-full" value="${escaparAtributo(
                dataAndamento
              )}">
              <input type="time" class="task-progress-time-input font-mono text-[11px] border border-sky-200 rounded px-1 py-0.5 bg-white" value="${escaparAtributo(
                horaAndamento
              )}">
            </div>
          </div>

          <div class="p-2 rounded bg-emerald-50/60 border border-emerald-200 space-y-1">
            <span class="font-bold text-emerald-900 uppercase block">4. Concluída</span>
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
              <i class="fa-solid fa-clock-rotate-left text-brand"></i> Histórico de Movimentações da Tarefa (${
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

// Aliases para manter compatibilidade
const init = inicializarAplicacao;
const saveState = salvarEstado;
const renderApp = renderizarAplicacao;
const showToast = exibirToast;
const escapeAttr = escaparAtributo;
const openAddClientModal = abrirModalAdicionarCliente;
const closeAddClientModal = fecharModalAdicionarCliente;
const closeManagementScreen = fecharTelaGerenciamento;
const deleteClientFromManagement = excluirClientePeloGerenciamento;
const saveAndCloseManagementScreen = salvarEFecharTelaGerenciamento;
const handleAddClient = lidarComAdicionarCliente;
const switchTab = alternarAba;
const switchTabAndFilter = alternarAbaEFiltrar;
const formatToDDMMYYYY = formatarParaDDMMAAAA;
const formatSmartDate = formatarDataInteligente;
const getDateColorClasses = obterClassesCorData;
const populatePendingTaskFilterOptions = preencherOpcoesFiltroTarefasPendentes;
const setStatusFilter = definirFiltroStatus;
const setPendingFilterToggle = alternarFiltroPendentes;
const exportDataJSON = exportarDadosJSON;
const importDataJSON = importarDadosJSON;
const togglePrivateFinancialBox = alternarCaixaFinanceiraPrivada;
const setKanbanType = definirTipoKanban;
const setKanbanSearch = definirBuscaKanban;
const toggleKanbanOverdue = alternarAtrasadasKanban;
const toggleKanbanLane = alternarRaiaKanban;
const setKanbanView = definirVisualizacaoKanban;
const moveClientToStatus = moverClienteParaStatus;
const advanceClientStatus = avancarStatusCliente;
const kanbanDragStart = iniciarArrasteKanban;
const kanbanDragEnd = finalizarArrasteKanban;
const kanbanDragOver = arrastarSobreKanban;
const kanbanDragLeave = sairArrasteKanban;
const kanbanDrop = soltarNoKanban;
const renderKanbanBoard = renderizarQuadroKanban;
const moveTaskToStatus = moverTarefaParaStatus;
const advanceTaskStatus = avancarStatusTarefa;
const taskDragStart = iniciarArrasteTarefa;
const taskDragEnd = finalizarArrasteTarefa;
const taskDragOver = arrastarSobreTarefa;
const taskDrop = soltarTarefa;
const setGanttZoom = definirZoomGantt;
const ganttShift = deslocarGantt;
const ganttToday = irParaHojeGantt;
const setGanttType = definirTipoGantt;
const toggleGanttDone = alternarConcluidasGantt;
const toggleGanttRecord = alternarRegistroGantt;
const renderGantt = renderizarGantt;
const openPendingTasksModal = abrirModalTarefasPendentes;
const closePendingTasksModal = fecharModalTarefasPendentes;
const quickCompleteTaskFromPopup = concluirTarefaRapidoPeloPopup;
const openManagementFromPopup = abrirGerenciamentoPeloPopup;
const goFilterPendingInTable = irFiltrarPendentesNaTabela;
const openQuickTaskModal = abrirModalTarefaRapida;
const closeQuickTaskModal = fecharModalTarefaRapida;
const saveQuickTask = salvarTarefaRapida;
const openReportConfigModal = abrirModalConfiguracaoRelatorio;
const switchReportTab = alternarAbaRelatorio;
const selectAllRefMonths = selecionarTodosMesesReferencia;
const closeReportConfigModal = fecharModalConfiguracaoRelatorio;
const generateParametrizedReportPDF = gerarRelatorioPDFParametrizado;
const openManagementScreen = abrirTelaGerenciamento;
const setInstallationStatusQuick = definirStatusInstalacaoRapido;
const addManagementObservation = adicionarObservacaoGerenciamento;
const toggleTaskUrgency = alternarUrgenciaTarefa;
const addManagementTask = adicionarTarefaGerenciamento;

window.onload = function() {
  inicializarAplicacao();
};