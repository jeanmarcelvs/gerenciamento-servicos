/* =====================================================================
 * js/modelo/dados.js
 * Modelo de dados e regras
 * ---------------------------------------------------------------------
 * Normalização/migração do esquema (localStorage v4), códigos legíveis, fila de
 * prioridades e ordenação dos cartões, histórico de auditoria, datas por etapa e
 * limites de coerência. Não conhece DOM nem tela.
 * ===================================================================== */
const Modelo = (() => {
  'use strict';
  const {
    CAMPOS_DE_DATA_DA_TAREFA, CAMPOS_DE_DATA_DO_REGISTRO, COLUNAS_DE_REGISTROS, COLUNAS_DE_TAREFAS,
    ORDEM_DAS_SITUACOES, PARES_DE_DATA_E_HORA, SITUACOES_DA_TAREFA, TIPOS_DE_TAREFA
  } = Constantes;
  const { compararMomentos, obterDataHojeISO, obterHoraAgoraHHMM } = Util;
  const estado = Estado;

  /* ---------------- Tipos de tarefa ---------------- */
  const MAPA_TIPOS_DE_TAREFA = new Map(TIPOS_DE_TAREFA.map(item => [item.key, item]));

  /** Chave de tipo válida; qualquer valor desconhecido/ausente vira 'geral'. */
  function normalizarTipoTarefa(valor) {
    const chave = valor == null ? '' : String(valor).trim().toLowerCase();
    return MAPA_TIPOS_DE_TAREFA.has(chave) ? chave : 'geral';
  }

  /** Rótulo legível do tipo de tarefa. */
  function rotuloTipoTarefa(valor) {
    const item = MAPA_TIPOS_DE_TAREFA.get(normalizarTipoTarefa(valor));
    return item ? item.label : 'Geral';
  }

  /** Descrição completa do tipo (ícone, cores) para as telas. */
  function obterTipoTarefa(valor) {
    return MAPA_TIPOS_DE_TAREFA.get(normalizarTipoTarefa(valor)) || MAPA_TIPOS_DE_TAREFA.get('geral');
  }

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
  PARES_DE_DATA_E_HORA.forEach(([campoData, campoHora, etapa]) => {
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
  const statusKanbanValido = SITUACOES_DA_TAREFA.includes(tarefa.kanbanStatus) ? tarefa.kanbanStatus : null;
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
    type: normalizarTipoTarefa(tarefa.type), // migração: tarefa antiga sem tipo vira 'geral'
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
    deadlineDate: tarefa.deadlineDate || '',
    deadlineTime: tarefa.deadlineTime || '',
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
  /* Campos de contato/endereço (esquema 5). Dados antigos recebem vazio. */
  ['cpf', 'phone', 'email', 'address', 'postalCode', 'reference'].forEach(campo => {
    if (copia[campo] === undefined || copia[campo] === null) copia[campo] = '';
    else copia[campo] = String(copia[campo]);
  });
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
  copia.deadlineDate = copia.deadlineDate || '';
  copia.deadlineTime = copia.deadlineTime || '';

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
  /* No carregamento normalizado o status da instalação também é derivado das
     tarefas (sem gerar evento de auditoria para não poluir a migração) e a data
     de conclusão é reconciliada com a tarefa de instalação. */
  reconciliarConclusaoInstalacao(copia);
  if (Array.isArray(copia.visitedStatuses) && !copia.visitedStatuses.includes(copia.installationStatus)) {
    copia.visitedStatuses.push(copia.installationStatus);
  }
  return copia;
}

function atribuirCodigosMinimalistas() {
  const ordenados = [...estado.dadosClientes].sort((a, b) =>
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

function entidadeEstaAbertaParaPrioridade(entidade, tipo) {
  const status = tipo === 'tarefa' ? entidade.kanbanStatus : entidade.installationStatus;
  return status !== 'concluida' && status !== 'cancelada';
}

function obterListaPrioridade(tipo) {
  const lista = [];
  estado.dadosClientes.forEach(cliente => {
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

function garantirOrdemPrioridade() {
  ['cliente', 'tarefa'].forEach(tipo => {
    const todas = [];
    estado.dadosClientes.forEach(cliente => {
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

/**
 * Prioridade DENTRO DE UMA COLUNA do Kanban.
 *
 * A prioridade global continua existindo (fila de prioridades), mas o cartão
 * precisa competir com os urgentes que estão na mesma coluna. Assim, subir/
 * descer altera a posição visível naquela coluna e não troca com um cartão
 * distante em outra etapa.
 */
function obterListaPrioridadeNaColuna(tipo, clienteReferencia, status) {
  const recordType = clienteReferencia && clienteReferencia.recordType === 'interno' ? 'interno' : 'obra';
  return obterListaPrioridade(tipo)
    .filter(item => {
      const cliente = item.cliente;
      if ((cliente.recordType === 'interno' ? 'interno' : 'obra') !== recordType) return false;
      const statusItem = tipo === 'cliente' ? cliente.installationStatus : item.entidade.kanbanStatus;
      return statusItem === status;
    })
    .sort((a, b) => {
      const rankA = posicaoValida(a.entidade);
      const rankB = posicaoValida(b.entidade);
      if (rankA !== rankB) return rankA - rankB;
      return String(a.entidade.id || '').localeCompare(String(b.entidade.id || ''));
    });
}

function obterPosicaoPrioridadeNaColuna(entidade, tipo, status, clienteReferencia) {
  if (!entidade || !entidade.isUrgent) return 0;
  const lista = obterListaPrioridadeNaColuna(tipo, clienteReferencia, status);
  const indice = lista.findIndex(item => item.entidade === entidade);
  return indice >= 0 ? indice + 1 : 0;
}

function posicaoValida(item) {
  const numero = Number(item && item.priorityRank);
  return numero > 0 ? numero : Infinity;
}

/* Chave usada para jogar ao fim as entidades sem data (ordenação do quadro). */
const DATA_VAZIA = '9999-12-31 99:99';

function chaveDoPrazo(entidade) {
  if (!entidade || !entidade.scheduledDate) return DATA_VAZIA;
  return entidade.scheduledDate + ' ' + (entidade.scheduledTime || '00:00');
}

function chaveDoCadastro(entidade) {
  if (!entidade || !entidade.registrationDate) return DATA_VAZIA;
  return entidade.registrationDate + ' ' + (entidade.registrationTime || '00:00');
}

function tarefasAbertasDoRegistro(cliente) {
  return (cliente.tasks || []).filter(
    tarefa => tarefa.kanbanStatus !== 'concluida' && tarefa.kanbanStatus !== 'cancelada'
  );
}

/* Tarefa de INSTALAÇÃO concluída (fonte de verdade da conclusão do cadastro). */
function obterTarefaInstalacaoConcluida(cliente) {
  if (!cliente || !Array.isArray(cliente.tasks)) return null;
  return (
    cliente.tasks.find(
      tarefa =>
        tarefa &&
        normalizarTipoTarefa(tarefa.type) === 'instalacao' &&
        tarefa.kanbanStatus === 'concluida'
    ) || null
  );
}

/*
 * Data de conclusão VIGENTE da INSTALAÇÃO — fonte única para o faturamento.
 *
 * Ordem de precedência:
 *  1. data da tarefa type 'instalacao' concluída (inclusive retroativa editada);
 *  2. data do cadastro (`cliente.completionDate`), para conclusões manuais/legado;
 *  3. vazio (legado concluído sem qualquer data — o faturamento trata no ciclo).
 */
function obterDataConclusaoInstalacao(cliente) {
  if (!cliente) return '';
  const tarefaInstalacao = obterTarefaInstalacaoConcluida(cliente);
  if (tarefaInstalacao && tarefaInstalacao.completionDate) return tarefaInstalacao.completionDate;
  return cliente.completionDate || '';
}

function obterHoraConclusaoInstalacao(cliente) {
  if (!cliente) return '';
  const tarefaInstalacao = obterTarefaInstalacaoConcluida(cliente);
  if (tarefaInstalacao && tarefaInstalacao.completionDate) {
    return tarefaInstalacao.completionTime || cliente.completionTime || '';
  }
  return cliente.completionTime || '';
}

/*
 * Derivação do status da INSTALAÇÃO a partir das TAREFAS (ponto único).
 *
 * O cadastro (cliente/obra/serviço interno) é apenas o AGRUPADOR: não é
 * arrastável, não vira cartão de coluna e seu status não é um campo editável
 * pelo quadro. A única fonte de verdade é `cliente.tasks`.
 *
 * Regras (decisão do usuário):
 *  - tarefa de type 'instalacao' CONCLUÍDA ⇒ instalação concluída;
 *  - tarefa de type 'instalacao' em andamento ⇒ instalação em andamento;
 *  - concluir tarefas de outros tipos (ART, compras, manutenção...) NUNCA
 *    conclui a instalação;
 *  - sem tarefa 'instalacao', o status agregado das tarefas abertas é
 *    andamento > agendada > ociosa — mas só AVANÇA: dados legados em andamento
 *    não são rebaixados só porque as tarefas gerais estão ociosas;
 *  - cancelada só quando explícita (o quadro nunca cancela sozinho);
 *  - datas coerentes são preservadas/backfilladas, e o evento de histórico só
 *    é gravado quando o status realmente muda (idempotente).
 */
function derivarStatusDoRegistro(cliente, origem = {}) {
  if (!cliente) return null;
  if (!Array.isArray(cliente.tasks)) cliente.tasks = [];

  const statusAtual = cliente.installationStatus || 'ociosa';
  /* Cancelamento é sempre uma decisão explícita: nenhuma derivação o altera. */
  if (statusAtual === 'cancelada') {
    return { statusAnterior: statusAtual, statusNovo: statusAtual, evento: null, alterou: false };
  }

  const tarefas = cliente.tasks.filter(tarefa => tarefa && String(tarefa.text || '').trim());
  const tarefaInstalacao = tarefas.find(tarefa => normalizarTipoTarefa(tarefa.type) === 'instalacao') || null;
  const abertas = tarefas.filter(
    tarefa => tarefa.kanbanStatus !== 'concluida' && tarefa.kanbanStatus !== 'cancelada'
  );

  let destino = null;
  if (tarefaInstalacao && tarefaInstalacao.kanbanStatus === 'concluida') {
    destino = 'concluida';
  } else if (tarefaInstalacao && tarefaInstalacao.kanbanStatus === 'andamento') {
    destino = 'andamento';
  } else if (abertas.some(tarefa => tarefa.kanbanStatus === 'andamento')) {
    destino = 'andamento';
  } else if (abertas.some(tarefa => tarefa.kanbanStatus === 'agendada')) {
    destino = 'agendada';
  } else {
    /* Sem candidato de avanço: preserva o status atual. Isso evita que dados
       antigos (tarefas 'geral') regridam sozinhos e garante que concluir
       tarefas não-instalação jamais conclua a instalação. */
    destino = statusAtual;
  }

  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();
  const maisAntigo = lista =>
    lista
      .filter(item => item.data)
      .sort((a, b) => (a.data + (a.hora || '00:00')).localeCompare(b.data + (b.hora || '00:00')))[0] || null;

  /* ---- Datas coerentes com o status derivado ---- */
  if (destino === 'concluida') {
    /* A data da tarefa de instalação é a fonte única: sincroniza SEMPRE (não
       apenas quando o cadastro está vazio). Isso propaga uma data retroativa
       editada DEPOIS da conclusão e corrige cadastro com data divergente. */
    const fonte = tarefaInstalacao && tarefaInstalacao.kanbanStatus === 'concluida' ? tarefaInstalacao : null;
    const dataFonte = (fonte && fonte.completionDate) || '';
    const dataVigente = dataFonte || cliente.completionDate || hojeISO;
    const horaVigente = (dataFonte ? fonte.completionTime : '') || cliente.completionTime || agoraHHMM;

    /* Primeira conclusão: guarda a data original para histórico/relatório.
       Reconclusões não sobrescrevem esse marco. */
    if (!cliente.completionDateOriginal && dataVigente) {
      cliente.completionDateOriginal = dataVigente;
      cliente.completionTimeOriginal = horaVigente;
    }

    cliente.completionDate = dataVigente;
    cliente.completionTime = horaVigente;
  } else if (statusAtual === 'concluida' && destino !== 'concluida' && tarefaInstalacao) {
    /* Reabertura explícita pela tarefa de instalação: a conclusão deixa de ser
       fato. `completionDateOriginal` permanece como histórico. */
    cliente.completionDate = '';
    cliente.completionTime = '';
  }

  if (destino === 'andamento' && !cliente.startDate) {
    const inicio = maisAntigo(
      abertas.map(tarefa => ({
        data: tarefa.inProgressDate || tarefa.startDate || '',
        hora: tarefa.inProgressTime || tarefa.startTime || ''
      }))
    );
    cliente.startDate = (inicio && inicio.data) || hojeISO;
    cliente.startTime = (inicio && inicio.hora) || agoraHHMM;
  }

  if (destino === 'agendada' && !cliente.scheduledDate) {
    const agendamento = maisAntigo(
      abertas.map(tarefa => ({ data: tarefa.scheduledDate || '', hora: tarefa.scheduledTime || '' }))
    );
    cliente.scheduledDate = (agendamento && agendamento.data) || hojeISO;
    cliente.scheduledTime = (agendamento && agendamento.hora) || agoraHHMM;
    if (!cliente.scheduledAtDate) {
      cliente.scheduledAtDate = hojeISO;
      cliente.scheduledAtTime = agoraHHMM;
    }
  }

  if (destino === statusAtual) {
    return { statusAnterior: statusAtual, statusNovo: statusAtual, evento: null, alterou: false };
  }

  const acao = origem.acao || 'sincronizacao';
  const rotulos = { ociosa: 'A Agendar', agendada: 'Agendada', andamento: 'Em Andamento', concluida: 'Concluída' };
  let motivoPadrao;
  if (destino === 'concluida') {
    motivoPadrao = 'Tarefa de instalação concluída — instalação concluída';
  } else if (destino === 'andamento') {
    motivoPadrao = acao === 'criacao' ? 'Tarefa iniciada' : 'Tarefa em andamento';
  } else if (destino === 'agendada') {
    motivoPadrao = acao === 'criacao' ? 'Tarefa agendada' : 'Tarefa reagendada';
  } else {
    motivoPadrao = 'Status sincronizado';
  }
  const motivo =
    origem.motivo ||
    (destino === 'concluida'
      ? `${motivoPadrao} — instalação: ${rotulos[destino]}`
      : `${motivoPadrao} — instalação: ${rotulos[destino] || destino}`);

  const extra = {
    origem: 'tarefa',
    acao: destino === 'concluida' ? (acao === 'carregamento' ? 'conclusao-instalacao' : 'conclusao-instalacao') : acao,
    tarefaId: (origem.tarefa && origem.tarefa.id) || (tarefaInstalacao && tarefaInstalacao.id) || '',
    tarefaTexto: (origem.tarefa && origem.tarefa.text) || (tarefaInstalacao && tarefaInstalacao.text) || '',
    sincronizacaoAutomatica: true
  };

  cliente.installationStatus = destino;

  let evento = null;
  if (!origem.silencioso) {
    evento = registrarEventoHistorico(cliente, statusAtual, destino, 'sync', motivo, '', extra);
  }

  return { statusAnterior: statusAtual, statusNovo: destino, evento, alterou: true };
}

/* Compatibilidade: a API antiga agora delega para a regra única. */
function sincronizarStatusInstalacao(cliente, origem = {}) {
  return derivarStatusDoRegistro(cliente, origem);
}

/*
 * Reconciliação defensiva (carga/migração) entre TAREFA de instalação e
 * CADASTRO. Idempotente: rodar duas vezes não muda nada na segunda passada e
 * nunca apaga histórico.
 *
 *  - tarefa 'instalacao' concluída e cadastro não concluído ⇒ deriva o status;
 *  - cadastro concluído com data vazia e tarefa com data ⇒ preenche;
 *  - cadastro concluído com data divergente da tarefa ⇒ alinha na tarefa;
 *  - cadastro concluído sem nenhuma data ⇒ mantém (legado do ciclo corrente).
 */
function reconciliarConclusaoInstalacao(cliente) {
  if (!cliente) return cliente;
  if (!Array.isArray(cliente.tasks)) cliente.tasks = [];

  const tarefaInstalacao = obterTarefaInstalacaoConcluida(cliente);
  const statusAtual = cliente.installationStatus || 'ociosa';
  const dataVigente = obterDataConclusaoInstalacao(cliente);

  const precisaDerivar = !!tarefaInstalacao && statusAtual !== 'concluida';
  const precisaAlinharData =
    statusAtual === 'concluida' && !!dataVigente && dataVigente !== (cliente.completionDate || '');
  /* Cadastro já concluído por dados antigos: registra o marco original uma vez. */
  const precisaRegistrarOriginal =
    statusAtual === 'concluida' && !!dataVigente && !cliente.completionDateOriginal;

  if (precisaDerivar || precisaAlinharData || precisaRegistrarOriginal) {
    derivarStatusDoRegistro(cliente, { silencioso: true, acao: 'carregamento' });
  }

  return cliente;
}

function descreverOrdemKanban(cliente, tarefa) {
  const hoje = obterDataHojeISO();
  const registroConcluido = (cliente.installationStatus || 'ociosa') === 'concluida';
  const abertas = tarefasAbertasDoRegistro(cliente);
  const rankTarefasUrgentes = abertas
    .filter(item => item.isUrgent)
    .reduce((menor, item) => Math.min(menor, posicaoValida(item)), Infinity);

  let entidade;
  let concluida;
  let faixa;
  let rank;
  let atrasada;

  if (tarefa) {
    entidade = tarefa;
    concluida = tarefa.kanbanStatus === 'concluida';
    const urgentePropria = !!tarefa.isUrgent && !concluida;
    const registroUrgente = !!cliente.isUrgent && !registroConcluido;

    faixa = urgentePropria ? 0 : registroUrgente ? 1 : 2;
    rank = faixa === 0 ? posicaoValida(tarefa) : faixa === 1 ? posicaoValida(cliente) : Infinity;
    atrasada = !concluida && !!dataDeReferenciaDeConclusao(tarefa) && dataDeReferenciaDeConclusao(tarefa) < hoje;
  } else {
    entidade = cliente;
    concluida = registroConcluido;
    const urgentePorTarefa = rankTarefasUrgentes !== Infinity;

    faixa = !concluida && (!!cliente.isUrgent || urgentePorTarefa) ? 0 : 2;
    rank = cliente.isUrgent ? posicaoValida(cliente) : rankTarefasUrgentes;
    atrasada =
      !concluida &&
      ((!!dataDeReferenciaDeConclusao(cliente) && dataDeReferenciaDeConclusao(cliente) < hoje) ||
        abertas.some(item => dataDeReferenciaDeConclusao(item) && dataDeReferenciaDeConclusao(item) < hoje));
  }

  return {
    faixa,
    rank,
    atrasada,
    prazo: chaveDoPrazo(entidade),
    cadastro: chaveDoCadastro(entidade),
    codigo: String(entidade.code || ''),
    concluida,
  };
}

function compararCartoesKanban(a, b) {
  const da = descreverOrdemKanban(a.cliente, a.tarefa || null);
  const db = descreverOrdemKanban(b.cliente, b.tarefa || null);

  if (da.faixa !== db.faixa) return da.faixa - db.faixa;

  if (da.rank !== db.rank) return da.rank < db.rank ? -1 : 1;

  if (da.atrasada !== db.atrasada) return da.atrasada ? -1 : 1;

  const porPrazo = da.prazo.localeCompare(db.prazo);
  if (porPrazo) return porPrazo;

  const porCadastro = da.cadastro.localeCompare(db.cadastro);
  if (porCadastro) return porCadastro;

  return da.codigo.localeCompare(db.codigo, 'pt-BR', { numeric: true });
}

function pesoUrgenciaKanban(cliente, tarefa) {
  const descritor = descreverOrdemKanban(cliente, tarefa || null);
  const rank = descritor.rank === Infinity ? 1e9 - 1 : Math.min(descritor.rank, 1e9 - 1);
  return descritor.faixa * 1e12 + rank;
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

function copiarCamposDatas(entidade, tipo) {
  const copia = {};
  (tipo === 'tarefa' ? CAMPOS_DE_DATA_DA_TAREFA : CAMPOS_DE_DATA_DO_REGISTRO).forEach(campo => {
    copia[campo] = entidade[campo] || '';
  });
  return copia;
}

function limparDatasPosteriores(entidade, tipo, destino) {
  const ordem = ORDEM_DAS_SITUACOES[destino];
  if (!ordem) return;
  const zerar = campos => campos.forEach(campo => (entidade[campo] = ''));
  if (ordem < 2) zerar(['scheduledDate', 'scheduledTime', 'scheduledAtDate', 'scheduledAtTime', 'deadlineDate', 'deadlineTime']);
  if (ordem < 3) {
    zerar(tipo === 'tarefa' ? ['inProgressDate', 'inProgressTime', 'startDate', 'startTime'] : ['startDate', 'startTime']);
  }
  if (ordem < 4) zerar(['completionDate', 'completionTime']);
}

/**
 * Momento efetivo do agendamento.
 *
 * `scheduledAtDate/Hora` guarda o instante em que o agendamento foi REGISTRADO.
 * Quando o agendamento é informado de forma retroativa (prazo anterior a esse
 * instante), o momento real é o prazo — senão a ordem cronológica fica
 * impossível ("início" nunca poderia ser anterior ao dia da digitação).
 * Vale o mais ANTIGO dos dois, o que também corrige dados já gravados assim.
 */
function obterMomentoAgendamento(entidade) {
  const registro = { data: entidade.scheduledAtDate, hora: entidade.scheduledAtTime };
  const prazo = { data: entidade.scheduledDate, hora: entidade.scheduledTime };
  if (!registro.data) return prazo;
  if (!prazo.data) return registro;
  return compararMomentos(prazo.data, prazo.hora, registro.data, registro.hora) < 0 ? prazo : registro;
}

/**
 * Fatos cronológicos REAIS da entidade.
 *
 * A data agendada (e o instante em que o agendamento foi registrado) é um
 * PLANEJAMENTO e não entra nesta sequência: pode ficar antes do cadastro, ser
 * antecipada ou remarcada sem que a execução fique incoerente. O prazo de
 * conclusão também é um alvo, não um fato.
 *
 * Sequência validada: Cadastro → Início → Conclusão.
 */
function obterMomentosFases(entidade, tipo) {
  if (tipo === 'tarefa') {
    return [
      { rotulo: 'Cadastro', data: entidade.registrationDate, hora: entidade.registrationTime },
      { rotulo: 'Início', data: entidade.inProgressDate || entidade.startDate, hora: entidade.inProgressTime || entidade.startTime },
      { rotulo: 'Conclusão', data: entidade.completionDate, hora: entidade.completionTime }
    ];
  }
  return [
    { rotulo: 'Cadastro', data: entidade.registrationDate, hora: entidade.registrationTime },
    { rotulo: 'Início', data: entidade.startDate, hora: entidade.startTime },
    { rotulo: 'Conclusão', data: entidade.completionDate, hora: entidade.completionTime }
  ];
}

function calcularLimitesCoerencia(entidade, tipo, fase) {
  /* Limites operacionais, SEM o cadastro: o cadastro é a data de digitação e
     pode ser posterior ao agendamento/início quando o lançamento é retroativo.
     Ordem considerada: agendamento (0) → início (1) → conclusão (2). */
  const momentos = obterMomentosFases(entidade, tipo).filter(momento => momento.rotulo !== 'Cadastro');
  // após remover o cadastro: Início = 0, Conclusão = 1
  const indiceAlvo = fase === 'concluida' ? 1 : 0;
  let min = null;
  let max = null;
  momentos.forEach((momento, indice) => {
    if (!momento.data) return;
    if (indice < indiceAlvo) {
      if (!min || compararMomentos(momento.data, momento.hora, min.data, min.hora) > 0) min = momento;
    } else if (indice > indiceAlvo) {
      if (!max || compararMomentos(momento.data, momento.hora, max.data, max.hora) < 0) max = momento;
    }
  });
  return { min, max };
}

function obterContextoNotasFase() {
  if (!estado.alvoNotasFase) return null;
  const cliente = estado.dadosClientes.find(item => item.id === estado.alvoNotasFase.clienteId);
  if (!cliente) return null;
  if (estado.alvoNotasFase.tarefaId) {
    const tarefa = (cliente.tasks || []).find(item => item.id === estado.alvoNotasFase.tarefaId);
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
    const coluna = COLUNAS_DE_TAREFAS.find(item => item.key === chave);
    return coluna ? coluna.label : chave;
  }
  const coluna = COLUNAS_DE_REGISTROS.find(item => item.key === chave);
  if (coluna) return coluna.label[contexto.cliente.recordType === 'interno' ? 'interno' : 'obra'];
  return chave === 'cancelada' ? 'Cancelada' : chave;
}

function buscarTarefa(clienteId, tarefaId) {
  const cliente = estado.dadosClientes.find(item => item.id === clienteId);
  const tarefa = cliente && (cliente.tasks || []).find(item => item.id === tarefaId);
  return { cliente, tarefa };
}

function obterContextoMovimentacao(mov) {
  if (mov.tipoEntidade === 'cliente') return { tipo: 'cliente', entidade: mov.alvo, cliente: mov.alvo };
  const { cliente, tarefa } = buscarTarefa(mov.alvo.clienteId, mov.alvo.tarefaId);
  return cliente && tarefa ? { tipo: 'tarefa', entidade: tarefa, cliente } : null;
}

/* Data de referência para "atrasado": o prazo de conclusão, quando informado;
   caso contrário, a data agendada. */
function dataDeReferenciaDeConclusao(entidade) {
  if (!entidade) return '';
  return entidade.deadlineDate || entidade.scheduledDate || '';
}

function registroEstaAtrasado(cliente) {
  if (cliente.installationStatus === 'concluida') return false;
  const hoje = obterDataHojeISO();
  const referencia = dataDeReferenciaDeConclusao(cliente);
  if (referencia && referencia < hoje) return true;
  return (cliente.tasks || []).some(
    tarefa => tarefa.status !== 'completed' && dataDeReferenciaDeConclusao(tarefa) && dataDeReferenciaDeConclusao(tarefa) < hoje
  );
}

function tarefaEstaAtrasada(tarefa) {
  const referencia = dataDeReferenciaDeConclusao(tarefa);
  return tarefa.kanbanStatus !== 'concluida' && !!referencia && referencia < obterDataHojeISO();
}

function obterTodasTarefasPendentes() {
  const listaPendentes = [];
  estado.dadosClientes.forEach(cliente => {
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

function verificarIntegridade(lista = estado.dadosClientes) {
  const problemas = [];
  const idsClientes = new Set();
  const idsTarefas = new Set();

  (lista || []).forEach(cliente => {
    const ref = `${cliente.code || cliente.id} (${cliente.name || 'sem nome'})`;

    if (!cliente.id) problemas.push({ tipo: 'registro-sem-id', ref });
    if (cliente.id && idsClientes.has(cliente.id)) problemas.push({ tipo: 'id-duplicado', ref, id: cliente.id });
    idsClientes.add(cliente.id);

    if (!ORDEM_DAS_SITUACOES[cliente.installationStatus || 'ociosa']) {
      problemas.push({ tipo: 'status-invalido', ref, valor: cliente.installationStatus });
    }
    if (cliente.installationStatus === 'concluida' && !cliente.completionDate) {
      problemas.push({ tipo: 'concluido-sem-data', ref });
    }
    if (cliente.isUrgent && !(cliente.priorityRank > 0)) {
      problemas.push({ tipo: 'urgente-sem-posicao', ref });
    }

    // Coerência cronológica operacional (o cadastro pode ser posterior a um
    // lançamento retroativo, então não participa da comparação).
    const momentos = obterMomentosFases(cliente, 'cliente').filter(momento => momento.rotulo !== 'Cadastro');
    for (let i = 1; i < momentos.length; i++) {
      const anterior = momentos[i - 1];
      const atual = momentos[i];
      if (anterior.data && atual.data && compararMomentos(atual.data, atual.hora, anterior.data, anterior.hora) < 0) {
        problemas.push({ tipo: 'data-fora-de-ordem', ref, etapa: atual.rotulo, antesDe: anterior.rotulo });
      }
    }

    (cliente.tasks || []).forEach(tarefa => {
      const refTarefa = `${tarefa.code || tarefa.id} (${cliente.code || cliente.id})`;
      if (tarefa.id && idsTarefas.has(tarefa.id)) {
        problemas.push({ tipo: 'id-tarefa-duplicado', ref: refTarefa, id: tarefa.id });
      }
      idsTarefas.add(tarefa.id);

      if (!tarefa.text || !tarefa.text.trim()) problemas.push({ tipo: 'tarefa-sem-texto', ref: refTarefa });
      if (!SITUACOES_DA_TAREFA.includes(tarefa.kanbanStatus)) {
        problemas.push({ tipo: 'tarefa-status-invalido', ref: refTarefa, valor: tarefa.kanbanStatus });
      }
      if (!MAPA_TIPOS_DE_TAREFA.has(String(tarefa.type || '').toLowerCase())) {
        problemas.push({ tipo: 'tarefa-tipo-invalido', ref: refTarefa, valor: tarefa.type });
      }
      if ((tarefa.status === 'completed') !== (tarefa.kanbanStatus === 'concluida')) {
        problemas.push({ tipo: 'tarefa-status-divergente', ref: refTarefa });
      }
      if (tarefa.kanbanStatus === 'concluida' && !tarefa.completionDate) {
        problemas.push({ tipo: 'tarefa-concluida-sem-data', ref: refTarefa });
      }
      if (tarefa.isUrgent && !(tarefa.priorityRank > 0)) {
        problemas.push({ tipo: 'tarefa-urgente-sem-posicao', ref: refTarefa });
      }
    });
  });

  const totalTarefas = (lista || []).reduce((soma, c) => soma + (c.tasks || []).length, 0);
  return {
    registros: (lista || []).length,
    tarefas: totalTarefas,
    problemas,
    ok: problemas.length === 0
  };
}

  /* Tarefas de tipo 'instalacao' concluídas — fonte única do faturamento.
     Cada uma vale R$ 100,00 no período em que foi movida para Concluída. */
  function tarefasInstalacaoConcluidas(cliente) {
    if (!cliente || !Array.isArray(cliente.tasks)) return [];
    return cliente.tasks.filter(
      tarefa =>
        tarefa &&
        String(tarefa.text || '').trim() &&
        normalizarTipoTarefa(tarefa.type) === 'instalacao' &&
        tarefa.kanbanStatus === 'concluida'
    );
  }

  /* Status do cadastro derivado SOMENTE das tarefas (não é campo editável).
     O cadastro é apenas o agrupador; o Kanban trabalha só com tarefas. */
  function obterStatusPorTarefas(cliente) {
    if (!cliente) return 'ociosa';
    if (cliente.installationStatus === 'cancelada') return 'cancelada';
    const tarefas = (cliente.tasks || []).filter(t => t && String(t.text || '').trim());
    if (!tarefas.length) return 'ociosa';
    if (tarefasInstalacaoConcluidas(cliente).length) return 'concluida';
    if (tarefas.some(t => t.kanbanStatus === 'andamento')) return 'andamento';
    if (tarefas.some(t => t.kanbanStatus === 'agendada')) return 'agendada';
    if (tarefas.every(t => t.kanbanStatus === 'concluida' || t.kanbanStatus === 'cancelada')) return 'concluida';
    return 'ociosa';
  }

  return {
    atribuirCodigosMinimalistas,
    buscarTarefa,
    calcularLimitesCoerencia,
    chaveDoCadastro,
    chaveDoPrazo,
    compararCartoesKanban,
    dataDeReferenciaDeConclusao,
    derivarStatusDoRegistro,
    completarHorasAusentes,
    copiarCamposDatas,
    descreverOrdemKanban,
    entidadeEstaAbertaParaPrioridade,
    extrairListaDoBackup,
    garantirOrdemPrioridade,
    limparDatasPosteriores,
    normalizarCliente,
    normalizarTarefa,
    normalizarTipoTarefa,
    obterDataConclusaoInstalacao,
    obterHoraConclusaoInstalacao,
    obterTarefaInstalacaoConcluida,
    reconciliarConclusaoInstalacao,
    obterContextoMovimentacao,
    obterContextoNotasFase,
    obterFaseAtualNotas,
    obterListaPrioridade,
    obterListaPrioridadeNaColuna,
    obterMomentosFases,
    obterPosicaoPrioridade,
    obterPosicaoPrioridadeNaColuna,
    obterRotuloFaseNotas,
    obterTipoTarefa,
    obterTodasTarefasPendentes,
    pesoUrgenciaKanban,
    posicaoValida,
    registrarEventoHistorico,
    registroEstaAtrasado,
    rotuloTipoTarefa,
    sanearListaRegistros,
    sincronizarStatusInstalacao,
    tarefaEstaAtrasada,
    tarefasAbertasDoRegistro,
    tarefasInstalacaoConcluidas,
    obterStatusPorTarefas,
    verificarIntegridade,
  };
})();
