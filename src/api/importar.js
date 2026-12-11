/* =====================================================================
 * src/api/importar.js
 * POST /api/importar — migração localStorage → D1
 * ---------------------------------------------------------------------
 * Recebe o backup exportado do navegador:
 *   { "clientes": [...], "estoque": { ... } }   (qualquer uma das chaves)
 *
 * Estratégia IDEMPOTENTE (pode rodar várias vezes):
 *   * clientes, tarefas, históricos e observações: UPSERT e substituição das
 *     coleções filhas do cadastro (o backup é a fonte da verdade);
 *   * materiais, fornecedores, preços, códigos, movimentações: UPSERT por id
 *     (nada é apagado);
 *   * rascunho de cotação: substituído integralmente.
 * ===================================================================== */

import {
  HttpError, json, lerJson, tratarErros, objeto
} from '../lib/http.js';
import { lote, stmtUpsert, novoId, agoraISO } from '../lib/db.js';

const str = (v, max = 500) => (v === undefined || v === null ? '' : String(v).slice(0, max));
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const int = (v) => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) ? n : 0;
};
const b01 = (v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);
const listaSegura = (v) => (Array.isArray(v) ? v : []);
const jsonSeguro = (v, padrao = '[]') => {
  try {
    return JSON.stringify(v === undefined ? JSON.parse(padrao) : v);
  } catch (_) {
    return padrao;
  }
};

/* ---------------- Clientes ---------------- */
function linhaCliente(c, id) {
  const agora = agoraISO();
  return {
    id,
    code: str(c.code, 40),
    name: str(c.name, 200),
    building: str(c.building, 200),
    cpf: str(c.cpf, 40),
    phone: str(c.phone, 60),
    email: str(c.email, 160),
    address: str(c.address, 300),
    postal_code: str(c.postalCode, 20),
    reference: str(c.reference, 200),
    record_type: c.recordType === 'interno' ? 'interno' : 'obra',
    installation_status: str(c.installationStatus, 30) || 'ociosa',
    is_urgent: b01(c.isUrgent),
    priority_rank: int(c.priorityRank),
    registration_date: str(c.registrationDate, 10),
    registration_time: str(c.registrationTime, 5),
    scheduled_date: str(c.scheduledDate, 10),
    scheduled_time: str(c.scheduledTime, 5),
    scheduled_at_date: str(c.scheduledAtDate, 10),
    scheduled_at_time: str(c.scheduledAtTime, 5),
    deadline_date: str(c.deadlineDate, 10),
    deadline_time: str(c.deadlineTime, 5),
    start_date: str(c.startDate, 10),
    start_time: str(c.startTime, 5),
    completion_date: str(c.completionDate, 10),
    completion_time: str(c.completionTime, 5),
    completion_date_original: str(c.completionDateOriginal, 10),
    completion_time_original: str(c.completionTimeOriginal, 5),
    cancellation_date: str(c.cancellationDate, 10),
    cancellation_time: str(c.cancellationTime, 5),
    visited_statuses_json: jsonSeguro(c.visitedStatuses),
    extra_json: jsonSeguro(c.extra, '{}'),
    created_at: agora,
    updated_at: agora
  };
}

function linhaTarefa(t, clienteId, id) {
  const agora = agoraISO();
  return {
    id,
    cliente_id: clienteId,
    code: str(t.code, 40),
    text: str(t.text, 500),
    type: str(t.type, 30) || 'geral',
    status: str(t.status, 20) || 'pending',
    kanban_status: str(t.kanbanStatus, 30) || 'ociosa',
    note: str(t.note, 2000),
    is_urgent: b01(t.isUrgent),
    priority_rank: int(t.priorityRank),
    registration_date: str(t.registrationDate, 10),
    registration_time: str(t.registrationTime, 5),
    scheduled_date: str(t.scheduledDate, 10),
    scheduled_time: str(t.scheduledTime, 5),
    scheduled_at_date: str(t.scheduledAtDate, 10),
    scheduled_at_time: str(t.scheduledAtTime, 5),
    deadline_date: str(t.deadlineDate, 10),
    deadline_time: str(t.deadlineTime, 5),
    in_progress_date: str(t.inProgressDate, 10),
    in_progress_time: str(t.inProgressTime, 5),
    start_date: str(t.startDate, 10),
    start_time: str(t.startTime, 5),
    completion_date: str(t.completionDate, 10),
    completion_time: str(t.completionTime, 5),
    visited_statuses_json: jsonSeguro(t.visitedStatuses),
    extra_json: jsonSeguro(t.extra, '{}'),
    created_at: agora,
    updated_at: agora
  };
}

function linhaEvento(e, colunaFk, fkId) {
  return {
    id: e.id ? String(e.id) : novoId('evt_'),
    [colunaFk]: fkId,
    from_status: e.fromStatus == null ? null : str(e.fromStatus, 30),
    to_status: e.toStatus == null ? null : str(e.toStatus, 30),
    type: str(e.type, 30) || 'transition',
    reason: str(e.reason, 500),
    user_note: str(e.userNote, 2000),
    date: str(e.date, 10),
    time: str(e.time, 5),
    timestamp: str(e.timestamp, 40),
    already_visited_target: b01(e.alreadyVisitedTarget),
    superseded_by_correction: b01(e.supersededByCorrection),
    extra_json: jsonSeguro(e.extra, '{}')
  };
}

function statementsDeClientes(db, clientes) {
  const statements = [];
  const contagem = { clientes: 0, tarefas: 0, historicos: 0, observacoes: 0 };

  clientes.forEach((c) => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return;
    const clienteId = c.id ? String(c.id) : novoId('c_');
    statements.push(stmtUpsert(db, 'clientes', linhaCliente(c, clienteId), ['id']));
    contagem.clientes += 1;

    // O backup é a fonte da verdade para as coleções filhas do cadastro.
    statements.push(db.prepare('DELETE FROM cliente_tarefas WHERE cliente_id = ?').bind(clienteId));
    statements.push(db.prepare('DELETE FROM cliente_historico WHERE cliente_id = ?').bind(clienteId));
    statements.push(db.prepare('DELETE FROM cliente_observacoes WHERE cliente_id = ?').bind(clienteId));

    listaSegura(c.tasks).forEach((t) => {
      if (!t || typeof t !== 'object') return;
      const tarefaId = t.id ? String(t.id) : novoId('t_');
      statements.push(stmtUpsert(db, 'cliente_tarefas', linhaTarefa(t, clienteId, tarefaId), ['id']));
      contagem.tarefas += 1;

      listaSegura(t.history).forEach((evt) => {
        if (!evt || typeof evt !== 'object') return;
        statements.push(
          stmtUpsert(db, 'tarefa_historico', linhaEvento(evt, 'tarefa_id', tarefaId), ['id'])
        );
        contagem.historicos += 1;
      });

      listaSegura(t.phaseNotes).forEach((nota) => {
        if (!nota || typeof nota !== 'object') return;
        statements.push(stmtUpsert(db, 'tarefa_fases_notas', {
          id: nota.id ? String(nota.id) : novoId('pn_'),
          tarefa_id: tarefaId,
          status: str(nota.status, 30) || 'ociosa',
          text: str(nota.text, 4000),
          created_date: str(nota.createdDate, 10),
          created_time: str(nota.createdTime, 5),
          updated_date: str(nota.updatedDate, 10),
          updated_time: str(nota.updatedTime, 5)
        }, ['id']));
      });
    });

    listaSegura(c.history).forEach((evt) => {
      if (!evt || typeof evt !== 'object') return;
      statements.push(
        stmtUpsert(db, 'cliente_historico', linhaEvento(evt, 'cliente_id', clienteId), ['id'])
      );
      contagem.historicos += 1;
    });

    listaSegura(c.observations).forEach((obs) => {
      if (!obs || typeof obs !== 'object') return;
      statements.push(stmtUpsert(db, 'cliente_observacoes', {
        id: obs.id ? String(obs.id) : novoId('obs_'),
        cliente_id: clienteId,
        date: str(obs.date, 10),
        text: str(obs.text, 4000)
      }, ['id']));
      contagem.observacoes += 1;
    });
  });

  return { statements, contagem };
}

/* ---------------- Estoque ---------------- */
function statementsDeEstoque(db, estoque) {
  const statements = [];
  const contagem = {
    materiais: 0, movimentacoes: 0, fornecedores: 0, precos: 0, codigos: 0,
    categorias: 0, unidades: 0, cotacaoItens: 0, camadas: 0
  };

  // Catálogos primeiro (FK dos materiais). Inclui valores usados nos materiais.
  const categorias = new Set(listaSegura(estoque.categorias).map((c) => str(c && c.nome ? c.nome : c, 80)).filter(Boolean));
  const unidades = new Map();
  listaSegura(estoque.unidades).forEach((u) => {
    if (!u) return;
    if (typeof u === 'object') {
      const sigla = str(u.sigla, 10).toUpperCase();
      if (sigla) unidades.set(sigla, str(u.nome, 60) || sigla);
    } else {
      const sigla = str(u, 10).toUpperCase();
      if (sigla) unidades.set(sigla, sigla);
    }
  });
  listaSegura(estoque.materiais).forEach((m) => {
    if (!m || typeof m !== 'object') return;
    const categoria = str(m.categoria, 80) || 'Outros';
    categorias.add(categoria);
    const un = (str(m.un, 10) || 'UN').toUpperCase();
    if (!unidades.has(un)) unidades.set(un, un);
  });

  categorias.forEach((nome) => {
    statements.push(db.prepare('INSERT OR IGNORE INTO estoque_categorias (nome) VALUES (?)').bind(nome));
    contagem.categorias += 1;
  });
  unidades.forEach((nome, sigla) => {
    statements.push(
      db.prepare('INSERT OR IGNORE INTO estoque_unidades (sigla, nome) VALUES (?, ?)').bind(sigla, nome)
    );
    contagem.unidades += 1;
  });

  // Fornecedores antes de preços/códigos/alocações.
  listaSegura(estoque.fornecedores).forEach((f) => {
    if (!f || typeof f !== 'object') return;
    const id = f.id ? String(f.id) : novoId('f_');
    const agora = agoraISO();
    statements.push(stmtUpsert(db, 'estoque_fornecedores', {
      id,
      nome: str(f.nome, 200),
      documento: str(f.documento, 30),
      nome_fantasia: str(f.nomeFantasia, 200),
      email: str(f.email, 160),
      telefone: str(f.telefone, 60),
      municipio: str(f.municipio, 120),
      uf: str(f.uf, 2).toUpperCase(),
      extra_json: jsonSeguro(f.extra, '{}'),
      criado_em: str(f.criadoEm, 40) || agora,
      atualizado_em: str(f.atualizadoEm, 40) || agora
    }, ['id']));
    contagem.fornecedores += 1;
  });

  const idsMateriais = new Set();
  listaSegura(estoque.materiais).forEach((m) => {
    if (!m || typeof m !== 'object') return;
    const id = int(m.id);
    if (id <= 0) return;
    idsMateriais.add(id);
    const agora = agoraISO();
    statements.push(stmtUpsert(db, 'estoque_materiais', {
      id,
      desc: str(m.desc, 300),
      categoria: str(m.categoria, 80) || 'Outros',
      un: (str(m.un, 10) || 'UN').toUpperCase(),
      preco_unitario: num(m.precoUnitario),
      ciclo_custo: Math.max(1, int(m.cicloCusto) || 1),
      ciclo_fechado_em: str(m.cicloFechadoEm, 40),
      preco_anterior: num(m.precoAnterior),
      custo_medio_em: str(m.custoMedioEm, 40),
      qtd_estoque: num(m.qtdEstoque),
      qtd_minima: num(m.qtdMinima),
      descricao_original: str(m.descricaoOriginal, 1000),
      descricoes_originais_json: jsonSeguro(m.descricoesOriginais),
      conversoes_json: jsonSeguro(m.conversoes),
      extra_json: jsonSeguro(m.extra, '{}'),
      updated_at: agora
    }, ['id']));
    contagem.materiais += 1;
  });

  // Movimentações com id explícito (histórico, nada é apagado).
  listaSegura(estoque.movimentacoes).forEach((mov, indice) => {
    if (!mov || typeof mov !== 'object') return;
    const id = int(mov.id) > 0 ? int(mov.id) : null;
    const materialId = int(mov.materialId);
    const linha = {
      data: str(mov.data, 40) || agoraISO(),
      material_id: idsMateriais.has(materialId) ? materialId : null,
      desc: str(mov.desc, 300),
      tipo: str(mov.tipo, 20) || 'AJUSTE',
      qtd: num(mov.qtd),
      saldo_anterior: num(mov.saldoAnterior),
      saldo_novo: num(mov.saldoNovo),
      un: str(mov.un, 10).toUpperCase(),
      valor_unitario: num(mov.valorUnitario),
      grupo_id: str(mov.grupoId, 80),
      origem_json: jsonSeguro(mov.origem === undefined ? null : mov.origem, 'null'),
      obs: str(mov.obs, 2000),
      tipo_original: str(mov.tipoOriginal, 20),
      reclassificado_em: str(mov.reclassificadoEm, 40),
      reclassificado_motivo: str(mov.reclassificadoMotivo, 500)
    };
    if (id) linha.id = id;
    else linha.id = 100000000 + indice; // faixa improvável para não colidir
    statements.push(stmtUpsert(db, 'estoque_movimentacoes', linha, ['id']));
    contagem.movimentacoes += 1;
  });

  listaSegura(estoque.precosFornecedor).forEach((p) => {
    if (!p || typeof p !== 'object') return;
    const materialId = int(p.materialId);
    const fornecedorId = str(p.fornecedorId, 60);
    if (!idsMateriais.has(materialId) || !fornecedorId) return;
    statements.push(stmtUpsert(db, 'estoque_precos_fornecedor', {
      id: p.id ? String(p.id) : novoId('pr_'),
      fornecedor_id: fornecedorId,
      material_id: materialId,
      fornecedor_nome: str(p.fornecedor, 160),
      codigo: str(p.codigo, 80),
      descricao_fornecedor: str(p.descricaoFornecedor, 200),
      un_fornecedor: str(p.unFornecedor, 8).toUpperCase(),
      preco: num(p.preco),
      quantidade: num(p.quantidade),
      data: str(p.data, 30),
      documento_id: str(p.documentoId, 120),
      documento_numero: str(p.documentoNumero, 60),
      origem: str(p.origem, 40),
      criado_em: str(p.criadoEm, 40) || agoraISO(),
      extra_json: jsonSeguro(p.extra, '{}')
    }, ['id']));
    contagem.precos += 1;
  });

  listaSegura(estoque.codigosFornecedor).forEach((c) => {
    if (!c || typeof c !== 'object') return;
    const materialId = int(c.materialId);
    const fornecedorId = str(c.fornecedorId, 60);
    if (!idsMateriais.has(materialId) || !fornecedorId || !str(c.codigo, 80)) return;
    statements.push(stmtUpsert(db, 'estoque_codigos_fornecedor', {
      id: c.id ? String(c.id) : novoId('cf_'),
      fornecedor_id: fornecedorId,
      material_id: materialId,
      codigo: str(c.codigo, 80),
      descricao_fornecedor: str(c.descricaoFornecedor, 200),
      un_fornecedor: str(c.unFornecedor, 8).toUpperCase(),
      ultimo_preco: num(c.ultimoPreco),
      atualizado_em: str(c.atualizadoEm, 40) || agoraISO()
    }, ['id']));
    contagem.codigos += 1;
  });

  // Camadas de custo (v7): espelho do localStorage. Upsert por id.
  listaSegura(estoque.camadasCusto).forEach((c) => {
    if (!c || typeof c !== 'object') return;
    const materialId = int(c.materialId);
    if (!idsMateriais.has(materialId)) return;
    const id = c.id ? String(c.id) : novoId('cm_');
    statements.push(stmtUpsert(db, 'estoque_camadas_custo', {
      id,
      material_id: materialId,
      ciclo: Math.max(1, int(c.ciclo) || 1),
      fornecedor_id: str(c.fornecedorId, 80),
      fornecedor_nome: str(c.fornecedorNome, 200),
      quantidade: num(c.quantidade),
      quantidade_restante: num(c.quantidadeRestante),
      preco_unitario: num(c.precoUnitario),
      data: str(c.data, 40),
      documento: str(c.documento, 120),
      descricao_original: str(c.descricaoOriginal, 300),
      criado_em: str(c.criadoEm, 40) || agoraISO(),
      encerrada_em: str(c.encerradaEm, 40)
    }, ['id']));
    contagem.camadas += 1;
  });

  // Cotação: rascunho, substituído por inteiro.
  const cotacao = estoque.cotacao && typeof estoque.cotacao === 'object' ? estoque.cotacao : null;
  if (cotacao) {
    statements.push(db.prepare('DELETE FROM estoque_cotacao_itens'));
    statements.push(db.prepare('DELETE FROM estoque_cotacao_alocacoes'));

    listaSegura(cotacao.itens).forEach((item, indice) => {
      if (!item || typeof item !== 'object') return;
      const materialId = int(item.materialId);
      const chave = str(item.chave, 60) || (materialId > 0 ? `m${materialId}` : `x${indice + 1}`);
      statements.push(stmtUpsert(db, 'estoque_cotacao_itens', {
        chave,
        material_id: idsMateriais.has(materialId) ? materialId : null,
        desc: str(item.desc, 220),
        desc_original: str(item.descOriginal, 220),
        categoria: str(item.categoria, 60),
        un: (str(item.un, 6) || 'UN').toUpperCase(),
        qtd: num(item.qtd),
        extra_json: jsonSeguro(item.extra, '{}')
      }, ['chave']));
      contagem.cotacaoItens += 1;
    });

    listaSegura(cotacao.alocacoes).forEach((a) => {
      if (!a || typeof a !== 'object') return;
      const materialId = int(a.materialId);
      const fornecedorId = str(a.fornecedorId, 60);
      if (!idsMateriais.has(materialId) || !fornecedorId) return;
      statements.push(db.prepare(
        'INSERT OR IGNORE INTO estoque_cotacao_alocacoes (material_id, fornecedor_id) VALUES (?, ?)'
      ).bind(materialId, fornecedorId));
    });

    const cabecalho = {
      'cotacao.numero': str(cotacao.numero, 40),
      'cotacao.fornecedor': str(cotacao.fornecedor, 120),
      'cotacao.contato': str(cotacao.contato, 120),
      'cotacao.necessidade': str(cotacao.necessidade, 4000),
      'cotacao.obs': str(cotacao.obs, 800),
      'cotacao.contador': String(int(cotacao.contador))
    };
    Object.entries(cabecalho).forEach(([chave, valor]) => {
      statements.push(db.prepare(
        'INSERT INTO meta (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor'
      ).bind(chave, valor));
    });
  }

  if (estoque.dataAtualizacao) {
    statements.push(db.prepare(
      'INSERT INTO meta (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor'
    ).bind('estoque.dataAtualizacao', str(estoque.dataAtualizacao, 40)));
  }
  if (estoque.schemaVersion) {
    statements.push(db.prepare(
      'INSERT INTO meta (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor'
    ).bind('schema.estoque', str(estoque.schemaVersion, 20)));
  }

  return { statements, contagem };
}

/* ---------------- Handler ---------------- */
export function importar(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['POST']);

    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com as chaves "clientes" e/ou "estoque".');
    }

    const temClientes = Array.isArray(corpo.clientes);
    const temEstoque = corpo.estoque && typeof corpo.estoque === 'object' && !Array.isArray(corpo.estoque);
    if (!temClientes && !temEstoque) {
      throw new HttpError(400, 'Informe "clientes" (lista) e/ou "estoque" (objeto) no corpo da requisição.');
    }

    const inicio = Date.now();
    const contagem = {
      clientes: 0, tarefas: 0, historicos: 0, observacoes: 0,
      materiais: 0, movimentacoes: 0, fornecedores: 0, precos: 0, codigos: 0,
      categorias: 0, unidades: 0, cotacaoItens: 0, camadas: 0
    };

    const statements = [];
    if (temClientes) {
      const parte = statementsDeClientes(env.DB, corpo.clientes);
      statements.push(...parte.statements);
      Object.keys(parte.contagem).forEach((k) => { contagem[k] += parte.contagem[k]; });
    }
    if (temEstoque) {
      const parte = statementsDeEstoque(env.DB, objeto(corpo.estoque, 'estoque'));
      statements.push(...parte.statements);
      Object.keys(parte.contagem).forEach((k) => { contagem[k] += parte.contagem[k]; });
    }

    await lote(env.DB, statements, 40);

    return json({
      ok: true,
      mensagem: 'Importação concluída.',
      contagem,
      statements: statements.length,
      duracaoMs: Date.now() - inicio
    });
  });
}
