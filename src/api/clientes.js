/* =====================================================================
 * src/api/clientes.js
 * CRUD de clientes/obras e das tarefas vinculadas
 * ---------------------------------------------------------------------
 * Os objetos devolvidos têm o MESMO formato do localStorage
 * (`simple_electric_tasks_v3`), com tasks[], history[], observations[] e
 * phaseNotes[] aninhados, para o app trocar de fonte sem mudar as views.
 * ===================================================================== */

import {
  HttpError, json, semConteudo, metodoNaoPermitido, preflight, lerJson, tratarErros,
  texto, data, hora, booleano, opcao, lista, inteiro, jsonTexto, lerJsonTexto
} from '../lib/http.js';
import {
  todos, buscar, executar, lote, stmtUpsert, novoId, idOuNovo, agoraISO
} from '../lib/db.js';

/* ---------------- Enums do domínio (espelham js/modelo/comum.js) ---------------- */
export const STATUS_INSTALACAO = ['ociosa', 'agendada', 'andamento', 'concluida', 'cancelada'];
export const STATUS_KANBAN = ['ociosa', 'agendada', 'andamento', 'concluida'];
export const TIPOS_TAREFA = [
  'instalacao', 'art', 'manutencao', 'correcao', 'compras', 'vistoria', 'outros', 'geral'
];
export const TIPOS_REGISTRO = ['obra', 'interno'];

const CAMPOS_CONHECIDOS_CLIENTE = new Set([
  'id', 'code', 'name', 'building', 'cpf', 'phone', 'email', 'address', 'postalCode', 'reference',
  'recordType', 'installationStatus', 'isUrgent', 'priorityRank',
  'registrationDate', 'registrationTime',
  'scheduledDate', 'scheduledTime', 'scheduledAtDate', 'scheduledAtTime',
  'deadlineDate', 'deadlineTime',
  'startDate', 'startTime',
  'completionDate', 'completionTime', 'completionDateOriginal', 'completionTimeOriginal',
  'cancellationDate', 'cancellationTime',
  'visitedStatuses', 'tasks', 'history', 'observations', 'phaseNotes'
]);

const CAMPOS_CONHECIDOS_TAREFA = new Set([
  'id', 'code', 'text', 'type', 'status', 'kanbanStatus', 'note', 'isUrgent', 'priorityRank',
  'registrationDate', 'registrationTime',
  'scheduledDate', 'scheduledTime', 'scheduledAtDate', 'scheduledAtTime',
  'deadlineDate', 'deadlineTime',
  'inProgressDate', 'inProgressTime', 'startDate', 'startTime',
  'completionDate', 'completionTime',
  'visitedStatuses', 'history', 'phaseNotes'
]);

/** Guarda em extra_json qualquer campo que o app tenha e o banco ainda não conheça. */
function extras(entrada, conhecidos) {
  const extra = {};
  if (!entrada || typeof entrada !== 'object') return extra;
  Object.keys(entrada).forEach((chave) => {
    if (!conhecidos.has(chave)) extra[chave] = entrada[chave];
  });
  return extra;
}

function listaDeTextos(valor) {
  return Array.isArray(valor) ? valor.filter((v) => typeof v === 'string' && v) : [];
}

/* ---------------- Linha do banco → objeto do app ---------------- */
export function linhaParaCliente(linha) {
  if (!linha) return null;
  const extra = lerJsonTexto(linha.extra_json, {});
  return {
    ...extra,
    id: linha.id,
    code: linha.code || '',
    name: linha.name || '',
    building: linha.building || '',
    cpf: linha.cpf || '',
    phone: linha.phone || '',
    email: linha.email || '',
    address: linha.address || '',
    postalCode: linha.postal_code || '',
    reference: linha.reference || '',
    recordType: linha.record_type || 'obra',
    installationStatus: linha.installation_status || 'ociosa',
    isUrgent: linha.is_urgent === 1,
    priorityRank: Number(linha.priority_rank) || 0,
    registrationDate: linha.registration_date || '',
    registrationTime: linha.registration_time || '',
    scheduledDate: linha.scheduled_date || '',
    scheduledTime: linha.scheduled_time || '',
    scheduledAtDate: linha.scheduled_at_date || '',
    scheduledAtTime: linha.scheduled_at_time || '',
    deadlineDate: linha.deadline_date || '',
    deadlineTime: linha.deadline_time || '',
    startDate: linha.start_date || '',
    startTime: linha.start_time || '',
    completionDate: linha.completion_date || '',
    completionTime: linha.completion_time || '',
    completionDateOriginal: linha.completion_date_original || '',
    completionTimeOriginal: linha.completion_time_original || '',
    cancellationDate: linha.cancellation_date || '',
    cancellationTime: linha.cancellation_time || '',
    visitedStatuses: lerJsonTexto(linha.visited_statuses_json, []),
    tasks: [],
    history: [],
    observations: []
  };
}

export function linhaParaTarefa(linha) {
  if (!linha) return null;
  const extra = lerJsonTexto(linha.extra_json, {});
  return {
    ...extra,
    id: linha.id,
    clienteId: linha.cliente_id,
    code: linha.code || '',
    text: linha.text || '',
    type: linha.type || 'geral',
    status: linha.status || 'pending',
    kanbanStatus: linha.kanban_status || 'ociosa',
    note: linha.note || '',
    isUrgent: linha.is_urgent === 1,
    priorityRank: Number(linha.priority_rank) || 0,
    registrationDate: linha.registration_date || '',
    registrationTime: linha.registration_time || '',
    scheduledDate: linha.scheduled_date || '',
    scheduledTime: linha.scheduled_time || '',
    scheduledAtDate: linha.scheduled_at_date || '',
    scheduledAtTime: linha.scheduled_at_time || '',
    deadlineDate: linha.deadline_date || '',
    deadlineTime: linha.deadline_time || '',
    inProgressDate: linha.in_progress_date || '',
    inProgressTime: linha.in_progress_time || '',
    startDate: linha.start_date || '',
    startTime: linha.start_time || '',
    completionDate: linha.completion_date || '',
    completionTime: linha.completion_time || '',
    visitedStatuses: lerJsonTexto(linha.visited_statuses_json, []),
    history: [],
    phaseNotes: []
  };
}

function linhaParaEvento(linha) {
  const extra = lerJsonTexto(linha.extra_json, {});
  return {
    ...extra,
    id: linha.id,
    fromStatus: linha.from_status === null ? null : linha.from_status,
    toStatus: linha.to_status === null ? null : linha.to_status,
    type: linha.type || 'transition',
    reason: linha.reason || '',
    userNote: linha.user_note || '',
    date: linha.date || '',
    time: linha.time || '',
    timestamp: linha.timestamp || '',
    alreadyVisitedTarget: linha.already_visited_target === 1,
    supersededByCorrection: linha.superseded_by_correction === 1
  };
}

/* ---------------- Objeto do app → coluna do banco ---------------- */
export function camposDoCliente(entrada, id) {
  const e = entrada || {};
  const recordType = opcao(e.recordType, 'recordType', TIPOS_REGISTRO, 'obra');
  const status = opcao(e.installationStatus, 'installationStatus', STATUS_INSTALACAO, 'ociosa');
  const agora = agoraISO();
  return {
    id,
    code: texto(e.code, 'code', { max: 40 }),
    name: texto(e.name, 'name', { obrigatorio: true, max: 200 }),
    building: texto(e.building, 'building', { max: 200 }),
    cpf: texto(e.cpf, 'cpf', { max: 40 }),
    phone: texto(e.phone, 'phone', { max: 60 }),
    email: texto(e.email, 'email', { max: 160 }),
    address: texto(e.address, 'address', { max: 300 }),
    postal_code: texto(e.postalCode, 'postalCode', { max: 20 }),
    reference: texto(e.reference, 'reference', { max: 200 }),
    record_type: recordType,
    installation_status: status,
    is_urgent: booleano(e.isUrgent),
    priority_rank: inteiro(e.priorityRank, 'priorityRank', { padrao: 0, min: 0 }),
    registration_date: data(e.registrationDate, 'registrationDate'),
    registration_time: hora(e.registrationTime, 'registrationTime'),
    scheduled_date: data(e.scheduledDate, 'scheduledDate'),
    scheduled_time: hora(e.scheduledTime, 'scheduledTime'),
    scheduled_at_date: data(e.scheduledAtDate, 'scheduledAtDate'),
    scheduled_at_time: hora(e.scheduledAtTime, 'scheduledAtTime'),
    deadline_date: data(e.deadlineDate, 'deadlineDate'),
    deadline_time: hora(e.deadlineTime, 'deadlineTime'),
    start_date: data(e.startDate, 'startDate'),
    start_time: hora(e.startTime, 'startTime'),
    completion_date: data(e.completionDate, 'completionDate'),
    completion_time: hora(e.completionTime, 'completionTime'),
    completion_date_original: data(e.completionDateOriginal, 'completionDateOriginal'),
    completion_time_original: hora(e.completionTimeOriginal, 'completionTimeOriginal'),
    cancellation_date: data(e.cancellationDate, 'cancellationDate'),
    cancellation_time: hora(e.cancellationTime, 'cancellationTime'),
    visited_statuses_json: jsonTexto(listaDeTextos(e.visitedStatuses), '[]'),
    extra_json: jsonTexto(extras(e, CAMPOS_CONHECIDOS_CLIENTE), '{}'),
    created_at: agora,
    updated_at: agora
  };
}

export function camposDaTarefa(entrada, clienteId, id) {
  const e = entrada || {};
  const tipo = opcao(e.type, 'type', TIPOS_TAREFA, 'geral');
  const kanban = opcao(e.kanbanStatus, 'kanbanStatus', STATUS_KANBAN, 'ociosa');
  const status = kanban === 'concluida' ? 'completed' : 'pending';
  const agora = agoraISO();
  return {
    id,
    cliente_id: clienteId,
    code: texto(e.code, 'code', { max: 40 }),
    text: texto(e.text, 'text', { obrigatorio: true, max: 500 }),
    type: tipo,
    status,
    kanban_status: kanban,
    note: texto(e.note, 'note', { max: 2000 }),
    is_urgent: booleano(e.isUrgent),
    priority_rank: inteiro(e.priorityRank, 'priorityRank', { padrao: 0, min: 0 }),
    registration_date: data(e.registrationDate, 'registrationDate'),
    registration_time: hora(e.registrationTime, 'registrationTime'),
    scheduled_date: data(e.scheduledDate, 'scheduledDate'),
    scheduled_time: hora(e.scheduledTime, 'scheduledTime'),
    scheduled_at_date: data(e.scheduledAtDate, 'scheduledAtDate'),
    scheduled_at_time: hora(e.scheduledAtTime, 'scheduledAtTime'),
    deadline_date: data(e.deadlineDate, 'deadlineDate'),
    deadline_time: hora(e.deadlineTime, 'deadlineTime'),
    in_progress_date: data(e.inProgressDate, 'inProgressDate'),
    in_progress_time: hora(e.inProgressTime, 'inProgressTime'),
    start_date: data(e.startDate, 'startDate'),
    start_time: hora(e.startTime, 'startTime'),
    completion_date: data(e.completionDate, 'completionDate'),
    completion_time: hora(e.completionTime, 'completionTime'),
    visited_statuses_json: jsonTexto(listaDeTextos(e.visitedStatuses), '[]'),
    extra_json: jsonTexto(extras(e, CAMPOS_CONHECIDOS_TAREFA), '{}'),
    created_at: agora,
    updated_at: agora
  };
}

/** Statements de histórico (tarefa ou cliente). */
function statementsDeHistorico(db, tabela, colunaFk, fkId, eventos) {
  const statements = [];
  lista(eventos, 'history').forEach((evt) => {
    if (!evt || typeof evt !== 'object') return;
    const linha = {
      id: idOuNovo(evt.id, 'evt_'),
      [colunaFk]: fkId,
      from_status: evt.fromStatus == null ? null : texto(evt.fromStatus, 'fromStatus', { max: 30 }),
      to_status: evt.toStatus == null ? null : texto(evt.toStatus, 'toStatus', { max: 30 }),
      type: texto(evt.type, 'type', { max: 30, padrao: 'transition' }),
      reason: texto(evt.reason, 'reason', { max: 500 }),
      user_note: texto(evt.userNote, 'userNote', { max: 2000 }),
      date: data(evt.date, 'date'),
      time: hora(evt.time, 'time'),
      timestamp: texto(evt.timestamp, 'timestamp', { max: 40 }),
      already_visited_target: booleano(evt.alreadyVisitedTarget),
      superseded_by_correction: booleano(evt.supersededByCorrection),
      extra_json: jsonTexto(extras(evt, new Set([
        'id', 'fromStatus', 'toStatus', 'type', 'reason', 'userNote', 'date', 'time', 'timestamp',
        'alreadyVisitedTarget', 'supersededByCorrection'
      ])), '{}')
    };
    statements.push(stmtUpsert(db, tabela, linha, ['id']));
  });
  return statements;
}

function statementsDeNotas(db, tarefaId, notas) {
  const statements = [];
  lista(notas, 'phaseNotes').forEach((nota) => {
    if (!nota || typeof nota !== 'object') return;
    statements.push(stmtUpsert(db, 'tarefa_fases_notas', {
      id: idOuNovo(nota.id, 'pn_'),
      tarefa_id: tarefaId,
      status: texto(nota.status, 'status', { max: 30, padrao: 'ociosa' }),
      text: texto(nota.text, 'text', { max: 4000 }),
      created_date: data(nota.createdDate, 'createdDate'),
      created_time: hora(nota.createdTime, 'createdTime'),
      updated_date: data(nota.updatedDate, 'updatedDate'),
      updated_time: hora(nota.updatedTime, 'updatedTime')
    }, ['id']));
  });
  return statements;
}

function statementsDeObservacoes(db, clienteId, observacoes) {
  const statements = [];
  lista(observacoes, 'observations').forEach((obs) => {
    if (!obs || typeof obs !== 'object') return;
    statements.push(stmtUpsert(db, 'cliente_observacoes', {
      id: idOuNovo(obs.id, 'obs_'),
      cliente_id: clienteId,
      date: data(obs.date, 'date'),
      text: texto(obs.text, 'text', { max: 4000 })
    }, ['id']));
  });
  return statements;
}

/** Statements completos de uma tarefa (tarefa + histórico + notas). */
export function statementsDaTarefa(db, clienteId, tarefa, idForcado) {
  const id = idForcado || idOuNovo(tarefa && tarefa.id, 't_');
  const statements = [stmtUpsert(db, 'cliente_tarefas', camposDaTarefa(tarefa, clienteId, id), ['id'])];
  statements.push(...statementsDeHistorico(db, 'tarefa_historico', 'tarefa_id', id, tarefa && tarefa.history));
  statements.push(...statementsDeNotas(db, id, tarefa && tarefa.phaseNotes));
  return { id, statements };
}

/** Statements completos de um cliente (cliente + tarefas + histórico + observações). */
export function statementsDoCliente(db, cliente, idForcado) {
  const id = idForcado || idOuNovo(cliente && cliente.id, 'c_');
  const statements = [stmtUpsert(db, 'clientes', camposDoCliente(cliente, id), ['id'])];
  statements.push(
    ...statementsDeHistorico(db, 'cliente_historico', 'cliente_id', id, cliente && cliente.history)
  );
  statements.push(...statementsDeObservacoes(db, id, cliente && cliente.observations));
  lista(cliente && cliente.tasks, 'tasks').forEach((tarefa) => {
    if (!tarefa || typeof tarefa !== 'object') return;
    statements.push(...statementsDaTarefa(db, id, tarefa).statements);
  });
  return { id, statements };
}

/* ---------------- Leitura ---------------- */
/**
 * Carrega clientes completos (com tarefas, históricos, notas e observações).
 * `clienteId` opcional limita a um único cadastro.
 */
export async function carregarClientes(clientesDb, clienteId = null) {
  const filtro = clienteId ? 'WHERE id = ?' : '';
  const filtroCliente = clienteId ? 'WHERE cliente_id = ?' : '';
  const params = clienteId ? [clienteId] : [];

  const linhasClientes = await todos(
    clientesDb,
    `SELECT * FROM clientes ${filtro} ORDER BY registration_date ASC, id ASC`,
    params
  );
  if (linhasClientes.length === 0) return [];

  const linhasTarefas = await todos(
    clientesDb,
    `SELECT * FROM cliente_tarefas ${filtroCliente} ORDER BY registration_date ASC, id ASC`,
    params
  );

  const linhasHistoricoTarefa = await todos(
    clientesDb,
    `SELECT h.* FROM tarefa_historico h
       ${clienteId ? 'JOIN cliente_tarefas t ON t.id = h.tarefa_id WHERE t.cliente_id = ?' : ''}
     ORDER BY h.date ASC, h.time ASC, h.id ASC`,
    params
  );
  const linhasNotas = await todos(
    clientesDb,
    `SELECT n.* FROM tarefa_fases_notas n
       ${clienteId ? 'JOIN cliente_tarefas t ON t.id = n.tarefa_id WHERE t.cliente_id = ?' : ''}
     ORDER BY n.created_date ASC, n.created_time ASC, n.id ASC`,
    params
  );
  const linhasHistoricoCliente = await todos(
    clientesDb,
    `SELECT * FROM cliente_historico ${filtroCliente} ORDER BY date ASC, time ASC, id ASC`,
    params
  );
  const linhasObservacoes = await todos(
    clientesDb,
    `SELECT * FROM cliente_observacoes ${filtroCliente} ORDER BY date ASC, id ASC`,
    params
  );

  const historicoPorTarefa = new Map();
  linhasHistoricoTarefa.forEach((linha) => {
    if (!historicoPorTarefa.has(linha.tarefa_id)) historicoPorTarefa.set(linha.tarefa_id, []);
    historicoPorTarefa.get(linha.tarefa_id).push(linhaParaEvento(linha));
  });

  const notasPorTarefa = new Map();
  linhasNotas.forEach((linha) => {
    if (!notasPorTarefa.has(linha.tarefa_id)) notasPorTarefa.set(linha.tarefa_id, []);
    notasPorTarefa.get(linha.tarefa_id).push({
      id: linha.id,
      status: linha.status || '',
      text: linha.text || '',
      createdDate: linha.created_date || '',
      createdTime: linha.created_time || '',
      updatedDate: linha.updated_date || '',
      updatedTime: linha.updated_time || ''
    });
  });

  const tarefasPorCliente = new Map();
  linhasTarefas.forEach((linha) => {
    const tarefa = linhaParaTarefa(linha);
    tarefa.history = historicoPorTarefa.get(linha.id) || [];
    tarefa.phaseNotes = notasPorTarefa.get(linha.id) || [];
    if (!tarefasPorCliente.has(linha.cliente_id)) tarefasPorCliente.set(linha.cliente_id, []);
    tarefasPorCliente.get(linha.cliente_id).push(tarefa);
  });

  const historicoPorCliente = new Map();
  linhasHistoricoCliente.forEach((linha) => {
    if (!historicoPorCliente.has(linha.cliente_id)) historicoPorCliente.set(linha.cliente_id, []);
    historicoPorCliente.get(linha.cliente_id).push(linhaParaEvento(linha));
  });

  const observacoesPorCliente = new Map();
  linhasObservacoes.forEach((linha) => {
    if (!observacoesPorCliente.has(linha.cliente_id)) observacoesPorCliente.set(linha.cliente_id, []);
    observacoesPorCliente.get(linha.cliente_id).push({
      id: linha.id,
      date: linha.date || '',
      text: linha.text || ''
    });
  });

  return linhasClientes.map((linha) => {
    const cliente = linhaParaCliente(linha);
    cliente.tasks = tarefasPorCliente.get(linha.id) || [];
    cliente.history = historicoPorCliente.get(linha.id) || [];
    cliente.observations = observacoesPorCliente.get(linha.id) || [];
    return cliente;
  });
}

/* ---------------- Handlers ---------------- */
export function listarClientes(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);
    const clientes = await carregarClientes(env.DB);
    return json({ clientes, total: clientes.length });
  });
}

export function criarCliente(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);

    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com os dados do cadastro.');
    }

    const id = idOuNovo(corpo.id, 'c_');
    const existente = await buscar(env.DB, 'SELECT id FROM clientes WHERE id = ?', [id]);
    if (existente) {
      throw new HttpError(409, `Já existe um cadastro com o id "${id}". Use PUT para atualizar.`);
    }

    const { statements } = statementsDoCliente(env.DB, corpo, id);
    await lote(env.DB, statements);
    const [cliente] = await carregarClientes(env.DB, id);
    return json(cliente, 201);
  });
}

export function obterCliente(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const [cliente] = await carregarClientes(env.DB, id);
    if (!cliente) throw new HttpError(404, 'Cadastro não encontrado.');
    return json(cliente);
  });
}

/**
 * PUT é upsert: cria se o id ainda não existir (usado pelo adaptador do app).
 * As coleções enviadas (tasks/history/observations) SUBSTITUEM as existentes;
 * coleções ausentes são preservadas.
 */
export function atualizarCliente(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'PUT') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);

    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com os dados do cadastro.');
    }

    const existente = await buscar(env.DB, 'SELECT id FROM clientes WHERE id = ?', [id]);
    const statements = [stmtUpsert(env.DB, 'clientes', camposDoCliente(corpo, id), ['id'])];

    if (Array.isArray(corpo.tasks)) {
      // CASCADE remove histórico/notas das tarefas substituídas.
      statements.push(env.DB.prepare('DELETE FROM cliente_tarefas WHERE cliente_id = ?').bind(id));
      corpo.tasks.forEach((tarefa) => {
        if (!tarefa || typeof tarefa !== 'object') return;
        statements.push(...statementsDaTarefa(env.DB, id, tarefa).statements);
      });
    }
    if (Array.isArray(corpo.history)) {
      statements.push(env.DB.prepare('DELETE FROM cliente_historico WHERE cliente_id = ?').bind(id));
      statements.push(...statementsDeHistorico(env.DB, 'cliente_historico', 'cliente_id', id, corpo.history));
    }
    if (Array.isArray(corpo.observations)) {
      statements.push(env.DB.prepare('DELETE FROM cliente_observacoes WHERE cliente_id = ?').bind(id));
      statements.push(...statementsDeObservacoes(env.DB, id, corpo.observations));
    }

    await lote(env.DB, statements);
    const [cliente] = await carregarClientes(env.DB, id);
    return json(cliente, existente ? 200 : 201);
  });
}

export function removerCliente(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'DELETE') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const resultado = await executar(env.DB, 'DELETE FROM clientes WHERE id = ?', [id]);
    const alteradas = resultado && resultado.meta ? Number(resultado.meta.changes) || 0 : 0;
    if (alteradas === 0) throw new HttpError(404, 'Cadastro não encontrado.');
    return semConteudo();
  });
}

/* ---------------- Tarefas de um cliente ---------------- */
export function listarTarefasDoCliente(request, env, clienteId) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);
    const cliente = await buscar(env.DB, 'SELECT id FROM clientes WHERE id = ?', [clienteId]);
    if (!cliente) throw new HttpError(404, 'Cadastro não encontrado.');
    const [completo] = await carregarClientes(env.DB, clienteId);
    return json({ tarefas: completo ? completo.tasks : [] });
  });
}

export function criarTarefa(request, env, clienteId) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);
    const cliente = await buscar(env.DB, 'SELECT id FROM clientes WHERE id = ?', [clienteId]);
    if (!cliente) throw new HttpError(404, 'Cadastro não encontrado.');

    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com os dados da tarefa.');
    }
    const { id, statements } = statementsDaTarefa(env.DB, clienteId, corpo);
    await lote(env.DB, statements);
    const [completo] = await carregarClientes(env.DB, clienteId);
    const tarefa = completo ? completo.tasks.find((t) => t.id === id) : null;
    return json(tarefa, 201);
  });
}

export function obterTarefa(request, env, tarefaId) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const linha = await buscar(env.DB, 'SELECT * FROM cliente_tarefas WHERE id = ?', [tarefaId]);
    if (!linha) throw new HttpError(404, 'Tarefa não encontrada.');
    const [completo] = await carregarClientes(env.DB, linha.cliente_id);
    const tarefa = completo ? completo.tasks.find((t) => t.id === tarefaId) : null;
    return json(tarefa);
  });
}

export function atualizarTarefa(request, env, tarefaId) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'PUT') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const linha = await buscar(env.DB, 'SELECT * FROM cliente_tarefas WHERE id = ?', [tarefaId]);
    if (!linha) throw new HttpError(404, 'Tarefa não encontrada.');

    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com os dados da tarefa.');
    }

    const statements = [stmtUpsert(env.DB, 'cliente_tarefas', camposDaTarefa(corpo, linha.cliente_id, tarefaId), ['id'])];
    if (Array.isArray(corpo.history)) {
      statements.push(env.DB.prepare('DELETE FROM tarefa_historico WHERE tarefa_id = ?').bind(tarefaId));
      statements.push(...statementsDeHistorico(env.DB, 'tarefa_historico', 'tarefa_id', tarefaId, corpo.history));
    }
    if (Array.isArray(corpo.phaseNotes)) {
      statements.push(env.DB.prepare('DELETE FROM tarefa_fases_notas WHERE tarefa_id = ?').bind(tarefaId));
      statements.push(...statementsDeNotas(env.DB, tarefaId, corpo.phaseNotes));
    }
    await lote(env.DB, statements);
    const [completo] = await carregarClientes(env.DB, linha.cliente_id);
    const tarefa = completo ? completo.tasks.find((t) => t.id === tarefaId) : null;
    return json(tarefa);
  });
}

export function removerTarefa(request, env, tarefaId) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'DELETE') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const resultado = await executar(env.DB, 'DELETE FROM cliente_tarefas WHERE id = ?', [tarefaId]);
    const alteradas = resultado && resultado.meta ? Number(resultado.meta.changes) || 0 : 0;
    if (alteradas === 0) throw new HttpError(404, 'Tarefa não encontrada.');
    return semConteudo();
  });
}

/** Reexport usado pelo worker para padronizar ids novos. */
export { novoId };
