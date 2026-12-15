/* =====================================================================
 * src/api/operacao.js
 * Módulo de operação do eletricista
 * ---------------------------------------------------------------------
 * Rotas (perfil eletricista; gerente também pode consultar):
 *   GET  /api/operacao/tarefas
 *   POST /api/operacao/tarefas/:id/iniciar
 *   GET  /api/operacao/solicitacoes
 *   GET  /api/operacao/expediente
 *
 * Regras:
 *  - o servidor registra o início (data/hora nunca vêm do cliente);
 *  - fora do expediente cria solicitação de autorização (status pendente);
 *  - tarefa já iniciada por outro usuário => 409;
 *  - aprovação vale por N minutos (padrão 120) e no mesmo dia local.
 * ===================================================================== */

import { HttpError, json, metodoNaoPermitido, preflight, tratarErros, lerJson } from '../lib/http.js';
import { todos, buscar, executar, novoId, agoraISO } from '../lib/db.js';
import { obterExpediente, verificarExpediente, aprovacaoValida, agoraNoFuso } from './expediente.js';

const STATUS_ENCERRADOS = ['concluida', 'cancelada'];

function linhaTarefaOperacao(linha, usuario, solicitacao) {
  const iniciadaEm = linha.inicio_operacao_em || '';
  const iniciadaPor = linha.inicio_operacao_por || '';
  return {
    id: linha.id,
    clienteId: linha.cliente_id,
    clienteNome: linha.cliente_nome || '',
    clienteCodigo: linha.cliente_code || '',
    clienteLocal: [linha.cliente_building, linha.cliente_address].filter(Boolean).join(' · '),
    tarefaCodigo: linha.code || '',
    text: linha.text || '',
    type: linha.type || 'geral',
    kanbanStatus: linha.kanban_status || 'ociosa',
    scheduledDate: linha.scheduled_date || '',
    scheduledTime: linha.scheduled_time || '',
    inicioOperacaoEm: iniciadaEm,
    inicioOperacaoPor: iniciadaPor,
    iniciadaPorNome: linha.iniciada_por_nome || '',
    iniciadaPorMim: !!(iniciadaEm && iniciadaPor === usuario.id),
    iniciadaPorOutro: !!(iniciadaEm && iniciadaPor && iniciadaPor !== usuario.id),
    solicitacao: solicitacao
      ? {
          id: solicitacao.id,
          status: solicitacao.status,
          solicitadoEm: solicitacao.solicitado_em || '',
          decididoEm: solicitacao.decidido_em || '',
          motivo: solicitacao.motivo || '',
          observacao: solicitacao.observacao || ''
        }
      : null
  };
}

/** GET /api/operacao/tarefas — tarefas abertas (com status de início/solicitação). */
export function listarTarefasOperacao(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET']);

    const usuario = env.USUARIO_ATUAL;
    const linhas = await todos(
      env.DB,
      `SELECT t.*, c.name AS cliente_nome, c.code AS cliente_code,
              c.building AS cliente_building, c.address AS cliente_address,
              u.nome AS iniciada_por_nome
         FROM cliente_tarefas t
         JOIN clientes c ON c.id = t.cliente_id
         LEFT JOIN usuarios u ON u.id = t.inicio_operacao_por
        WHERE t.kanban_status NOT IN ('concluida', 'cancelada')
          AND COALESCE(t.status, 'pending') <> 'completed'
        ORDER BY (CASE WHEN t.inicio_operacao_em <> '' THEN 0 ELSE 1 END),
                 t.scheduled_date ASC, t.registration_date ASC, t.id ASC`
    );

    const solicitacoes = await todos(
      env.DB,
      `SELECT * FROM solicitacoes_inicio
        WHERE usuario_id = ? AND status IN ('pendente', 'aprovada')
        ORDER BY solicitado_em DESC`,
      [usuario.id]
    );
    const cfg = await obterExpediente(env.DB);
    const agora = new Date();
    const porTarefa = new Map();
    solicitacoes.forEach((s) => {
      if (s.status === 'pendente') {
        if (!porTarefa.has(s.tarefa_id)) porTarefa.set(s.tarefa_id, s);
      } else if (aprovacaoValida(s, cfg, agora)) {
        if (!porTarefa.has(s.tarefa_id)) porTarefa.set(s.tarefa_id, s);
      }
    });

    const tarefas = linhas.map((linha) => linhaTarefaOperacao(linha, usuario, porTarefa.get(linha.id) || null));
    return json({ tarefas, total: tarefas.length, usuario: { id: usuario.id, nome: usuario.nome, perfil: usuario.perfil } });
  });
}

/** POST /api/operacao/tarefas/:id/iniciar */
export function iniciarTarefaOperacao(request, env, tarefaId) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['POST']);

    const usuario = env.USUARIO_ATUAL;
    let corpo = {};
    try {
      const textoCorpo = await request.text();
      if (textoCorpo && textoCorpo.trim()) corpo = JSON.parse(textoCorpo);
    } catch (_) {
      corpo = {};
    }

    const linha = await buscar(
      env.DB,
      `SELECT t.*, c.name AS cliente_nome, c.code AS cliente_code,
              c.building AS cliente_building, c.address AS cliente_address,
              u.nome AS iniciada_por_nome
         FROM cliente_tarefas t
         JOIN clientes c ON c.id = t.cliente_id
         LEFT JOIN usuarios u ON u.id = t.inicio_operacao_por
        WHERE t.id = ?`,
      [tarefaId]
    );
    if (!linha) throw new HttpError(404, 'Tarefa não encontrada.');
    if (STATUS_ENCERRADOS.includes(linha.kanban_status)) {
      throw new HttpError(409, 'Esta tarefa já foi concluída ou cancelada.');
    }

    if (linha.inicio_operacao_em) {
      if (linha.inicio_operacao_por === usuario.id) {
        return json({
          ok: true, jaIniciada: true,
          mensagem: 'Esta tarefa já foi iniciada por você.',
          tarefa: linhaTarefaOperacao(linha, usuario, null)
        });
      }
      throw new HttpError(409, 'Esta tarefa já foi iniciada por outro eletricista.');
    }

    const cfg = await obterExpediente(env.DB);
    const agora = new Date();
    const exp = verificarExpediente(cfg, agora);
    let solicitacaoUsada = null;

    if (!exp.dentro) {
      const candidatas = await todos(
        env.DB,
        `SELECT * FROM solicitacoes_inicio
          WHERE tarefa_id = ? AND usuario_id = ? AND status = 'aprovada'
          ORDER BY decidido_em DESC`,
        [tarefaId, usuario.id]
      );
      const valida = candidatas.find((s) => {
        if (corpo && corpo.solicitacaoId && s.id !== corpo.solicitacaoId) return false;
        return aprovacaoValida(s, cfg, agora);
      });
      if (valida) {
        solicitacaoUsada = valida;
      } else {
        const pendente = await buscar(
          env.DB,
          `SELECT * FROM solicitacoes_inicio
            WHERE tarefa_id = ? AND usuario_id = ? AND status = 'pendente'
            ORDER BY solicitado_em DESC LIMIT 1`,
          [tarefaId, usuario.id]
        );
        let solicitacao = pendente;
        if (!solicitacao) {
          const id = novoId('si_');
          const solicitadoEm = agora.toISOString();
          await executar(
            env.DB,
            `INSERT INTO solicitacoes_inicio
               (id, tarefa_id, cliente_id, usuario_id, solicitado_em, status, decidido_por, decidido_em, motivo, observacao)
             VALUES (?, ?, ?, ?, ?, 'pendente', '', '', ?, '')`,
            [id, tarefaId, linha.cliente_id, usuario.id, solicitadoEm, exp.motivo || 'Fora do expediente']
          );
          solicitacao = await buscar(env.DB, 'SELECT * FROM solicitacoes_inicio WHERE id = ?', [id]);
        }
        return json({
          foraDoExpediente: true,
          mensagem: 'Fora do expediente: solicitação enviada ao gerente.',
          motivo: exp.motivo,
          solicitacao: {
            id: solicitacao.id,
            status: solicitacao.status,
            solicitadoEm: solicitacao.solicitado_em || ''
          }
        }, 202);
      }
    }

    const agoraISOStr = agora.toISOString();
    const resultado = await executar(
      env.DB,
      `UPDATE cliente_tarefas
          SET inicio_operacao_em = ?, inicio_operacao_por = ?,
              kanban_status = 'andamento', updated_at = ?
        WHERE id = ? AND (inicio_operacao_em IS NULL OR inicio_operacao_em = '')`,
      [agoraISOStr, usuario.id, agoraISOStr, tarefaId]
    );
    const alteradas = resultado && resultado.meta ? Number(resultado.meta.changes) || 0 : 0;
    if (alteradas === 0) {
      const atual = await buscar(env.DB, 'SELECT * FROM cliente_tarefas WHERE id = ?', [tarefaId]);
      if (atual && atual.inicio_operacao_por === usuario.id) {
        return json({ ok: true, jaIniciada: true, mensagem: 'Esta tarefa já foi iniciada por você.' });
      }
      throw new HttpError(409, 'Esta tarefa já foi iniciada por outro eletricista.');
    }

    try {
      const local = agoraNoFuso(cfg.timezone, agora);
      await executar(
        env.DB,
        `INSERT INTO tarefa_historico
           (id, tarefa_id, from_status, to_status, type, reason, user_note, date, time, timestamp,
            already_visited_target, superseded_by_correction, extra_json)
         VALUES (?, ?, ?, 'andamento', 'transition', ?, '', ?, ?, ?, 0, 0, ?)`,
        [
          novoId('evt_'), tarefaId, linha.kanban_status || 'ociosa',
          'Início registrado pelo eletricista', local.dataLocal, local.hora, agoraISOStr,
          JSON.stringify({ origem: 'operacao-eletricista', usuarioId: usuario.id, usuarioNome: usuario.nome })
        ]
      );
    } catch (erro) {
      console.warn('Falha ao registrar histórico do início:', erro && erro.message);
    }

    const atualizada = await buscar(
      env.DB,
      `SELECT t.*, c.name AS cliente_nome, c.code AS cliente_code,
              c.building AS cliente_building, c.address AS cliente_address,
              u.nome AS iniciada_por_nome
         FROM cliente_tarefas t
         JOIN clientes c ON c.id = t.cliente_id
         LEFT JOIN usuarios u ON u.id = t.inicio_operacao_por
        WHERE t.id = ?`,
      [tarefaId]
    );
    return json({
      ok: true,
      mensagem: solicitacaoUsada
        ? 'Início confirmado com a autorização do gerente.'
        : 'Tarefa iniciada.',
      tarefa: linhaTarefaOperacao(atualizada, usuario, null)
    });
  });
}

/** GET /api/operacao/solicitacoes — solicitações do próprio eletricista. */
export function listarSolicitacoesOperacao(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET']);
    const usuario = env.USUARIO_ATUAL;
    const inicio = await todos(
      env.DB,
      `SELECT s.*, t.text AS tarefa_text, t.code AS tarefa_code, c.name AS cliente_nome
         FROM solicitacoes_inicio s
         LEFT JOIN cliente_tarefas t ON t.id = s.tarefa_id
         LEFT JOIN clientes c ON c.id = s.cliente_id
        WHERE s.usuario_id = ?
        ORDER BY s.solicitado_em DESC LIMIT 100`,
      [usuario.id]
    );
    const fotos = await todos(
      env.DB,
      `SELECT s.*, f.nome_arquivo, f.descricao, f.tarefa_id
         FROM solicitacoes_exclusao_foto s
         LEFT JOIN fotos f ON f.id = s.foto_id
        WHERE s.usuario_id = ?
        ORDER BY s.solicitado_em DESC LIMIT 100`,
      [usuario.id]
    );
    return json({
      inicio: inicio.map((s) => ({
        id: s.id, tarefaId: s.tarefa_id, tarefaTexto: s.tarefa_text || '', tarefaCodigo: s.tarefa_code || '',
        clienteId: s.cliente_id, clienteNome: s.cliente_nome || '',
        solicitadoEm: s.solicitado_em || '', status: s.status,
        decididoEm: s.decidido_em || '', motivo: s.motivo || '', observacao: s.observacao || ''
      })),
      fotos: fotos.map((s) => ({
        id: s.id, fotoId: s.foto_id, nomeArquivo: s.nome_arquivo || '', descricao: s.descricao || '',
        solicitadoEm: s.solicitado_em || '', status: s.status,
        decididoEm: s.decidido_em || '', motivo: s.motivo || ''
      }))
    });
  });
}

/** GET /api/operacao/expediente — leitura do expediente (qualquer perfil). */
export function obterExpedienteOperacao(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET']);
    const cfg = await obterExpediente(env.DB);
    const agora = new Date();
    const exp = verificarExpediente(cfg, agora);
    return json({ expediente: cfg, agora: exp.local, dentroDoExpediente: exp.dentro, motivo: exp.motivo });
  });
}
