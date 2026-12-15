/* =====================================================================
 * src/api/aprovacoes.js
 * Aprovações do gerente (início fora do expediente e exclusão de fotos)
 * ---------------------------------------------------------------------
 * GET  /api/aprovacoes
 * POST /api/aprovacoes/inicio/:id/aprovar
 * POST /api/aprovacoes/inicio/:id/recusar
 * POST /api/aprovacoes/foto/:id/aprovar
 * POST /api/aprovacoes/foto/:id/recusar
 * ===================================================================== */

import { HttpError, json, metodoNaoPermitido, preflight, tratarErros } from '../lib/http.js';
import { todos, buscar, executar, agoraISO } from '../lib/db.js';

async function lerMotivo(request) {
  try {
    const txt = await request.text();
    if (!txt || !txt.trim()) return { motivo: '', observacao: '' };
    const corpo = JSON.parse(txt);
    return {
      motivo: String((corpo && (corpo.motivo || corpo.observacao)) || '').slice(0, 500),
      observacao: String((corpo && corpo.observacao) || '').slice(0, 1000)
    };
  } catch (_) {
    return { motivo: '', observacao: '' };
  }
}

export function listarAprovacoes(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET']);

    const inicio = await todos(
      env.DB,
      `SELECT s.*, t.text AS tarefa_text, t.code AS tarefa_code, t.kanban_status, t.inicio_operacao_em,
              c.name AS cliente_nome, c.code AS cliente_code, c.building AS cliente_building,
              u.nome AS usuario_nome, u.login AS usuario_login,
              d.nome AS decidido_por_nome
         FROM solicitacoes_inicio s
         LEFT JOIN cliente_tarefas t ON t.id = s.tarefa_id
         LEFT JOIN clientes c ON c.id = s.cliente_id
         LEFT JOIN usuarios u ON u.id = s.usuario_id
         LEFT JOIN usuarios d ON d.id = s.decidido_por
        ORDER BY (CASE WHEN s.status = 'pendente' THEN 0 ELSE 1 END), s.solicitado_em DESC
        LIMIT 200`
    );
    const fotos = await todos(
      env.DB,
      `SELECT s.*, f.nome_arquivo, f.descricao, f.content_type, f.tarefa_id, f.cliente_id,
              c.name AS cliente_nome, t.text AS tarefa_text,
              u.nome AS usuario_nome, u.login AS usuario_login,
              d.nome AS decidido_por_nome
         FROM solicitacoes_exclusao_foto s
         LEFT JOIN fotos f ON f.id = s.foto_id
         LEFT JOIN clientes c ON c.id = f.cliente_id
         LEFT JOIN cliente_tarefas t ON t.id = f.tarefa_id
         LEFT JOIN usuarios u ON u.id = s.usuario_id
         LEFT JOIN usuarios d ON d.id = s.decidido_por
        ORDER BY (CASE WHEN s.status = 'pendente' THEN 0 ELSE 1 END), s.solicitado_em DESC
        LIMIT 200`
    );

    const inicioMapped = inicio.map((s) => ({
      id: s.id, tarefaId: s.tarefa_id, tarefaTexto: s.tarefa_text || '', tarefaCodigo: s.tarefa_code || '',
      kanbanStatus: s.kanban_status || '', inicioOperacaoEm: s.inicio_operacao_em || '',
      clienteId: s.cliente_id, clienteNome: s.cliente_nome || '', clienteCodigo: s.cliente_code || '',
      clienteLocal: s.cliente_building || '',
      usuarioId: s.usuario_id, usuarioNome: s.usuario_nome || '', usuarioLogin: s.usuario_login || '',
      solicitadoEm: s.solicitado_em || '', status: s.status,
      decididoPor: s.decidido_por || '', decididoPorNome: s.decidido_por_nome || '',
      decididoEm: s.decidido_em || '', motivo: s.motivo || '', observacao: s.observacao || ''
    }));
    const fotosMapped = fotos.map((s) => ({
      id: s.id, fotoId: s.foto_id, nomeArquivo: s.nome_arquivo || '', descricao: s.descricao || '',
      contentType: s.content_type || '', tarefaId: s.tarefa_id || null, clienteId: s.cliente_id || '',
      clienteNome: s.cliente_nome || '', tarefaTexto: s.tarefa_text || '',
      usuarioId: s.usuario_id, usuarioNome: s.usuario_nome || '', usuarioLogin: s.usuario_login || '',
      solicitadoEm: s.solicitado_em || '', status: s.status,
      decididoPor: s.decidido_por || '', decididoPorNome: s.decidido_por_nome || '',
      decididoEm: s.decidido_em || '', motivo: s.motivo || '',
      url: `/api/fotos/${encodeURIComponent(s.foto_id)}/arquivo`
    }));

    return json({
      inicio: inicioMapped,
      fotos: fotosMapped,
      pendencias: {
        inicio: inicioMapped.filter((s) => s.status === 'pendente').length,
        fotos: fotosMapped.filter((s) => s.status === 'pendente').length,
        total: inicioMapped.filter((s) => s.status === 'pendente').length + fotosMapped.filter((s) => s.status === 'pendente').length
      }
    });
  });
}

export function decidirSolicitacaoInicio(request, env, id, acao) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['POST']);
    if (acao !== 'aprovar' && acao !== 'recusar') throw new HttpError(404, 'Ação inválida.');

    const solicitacao = await buscar(env.DB, 'SELECT * FROM solicitacoes_inicio WHERE id = ?', [id]);
    if (!solicitacao) throw new HttpError(404, 'Solicitação não encontrada.');
    if (solicitacao.status !== 'pendente') {
      throw new HttpError(409, `Esta solicitação já foi ${solicitacao.status}.`);
    }

    if (acao === 'aprovar') {
      const tarefa = await buscar(env.DB, 'SELECT * FROM cliente_tarefas WHERE id = ?', [solicitacao.tarefa_id]);
      if (!tarefa) throw new HttpError(404, 'Tarefa não encontrada.');
      if (tarefa.kanban_status === 'concluida' || tarefa.kanban_status === 'cancelada') {
        throw new HttpError(409, 'A tarefa já foi concluída ou cancelada.');
      }
      if (tarefa.inicio_operacao_em) {
        throw new HttpError(409, 'A tarefa já foi iniciada por outro usuário.');
      }
    }

    const { motivo, observacao } = await lerMotivo(request);
    const agora = agoraISO();
    const novoStatus = acao === 'aprovar' ? 'aprovada' : 'recusada';
    await executar(
      env.DB,
      `UPDATE solicitacoes_inicio
          SET status = ?, decidido_por = ?, decidido_em = ?, motivo = ?, observacao = ?
        WHERE id = ? AND status = 'pendente'`,
      [novoStatus, env.USUARIO_ATUAL.id, agora, motivo || solicitacao.motivo || '', observacao, id]
    );
    const atualizada = await buscar(env.DB, 'SELECT * FROM solicitacoes_inicio WHERE id = ?', [id]);
    return json({ ok: true, solicitacao: atualizada });
  });
}

export function decidirSolicitacaoFoto(request, env, id, acao) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['POST']);
    if (acao !== 'aprovar' && acao !== 'recusar') throw new HttpError(404, 'Ação inválida.');

    const solicitacao = await buscar(env.DB, 'SELECT * FROM solicitacoes_exclusao_foto WHERE id = ?', [id]);
    if (!solicitacao) throw new HttpError(404, 'Solicitação não encontrada.');
    if (solicitacao.status !== 'pendente') {
      throw new HttpError(409, `Esta solicitação já foi ${solicitacao.status}.`);
    }

    const { motivo } = await lerMotivo(request);
    const agora = agoraISO();
    const novoStatus = acao === 'aprovar' ? 'aprovada' : 'recusada';

    if (acao === 'aprovar') {
      const foto = await buscar(env.DB, 'SELECT * FROM fotos WHERE id = ?', [solicitacao.foto_id]);
      if (!foto) throw new HttpError(404, 'Foto não encontrada (pode já ter sido excluída).');
      const bucket = env.FOTOS;
      if (!bucket || typeof bucket.delete !== 'function') {
        throw new HttpError(503, 'R2 não configurado: crie o bucket "gerenciamento-servicos-fotos" e rode npx wrangler deploy.');
      }
      try {
        await bucket.delete(foto.chave);
      } catch (erro) {
        console.error('Falha ao excluir foto do R2 na aprovação:', erro && (erro.message || erro));
        throw new HttpError(502, 'Não foi possível excluir a imagem do R2. Tente novamente.');
      }
      await executar(
        env.DB,
        `UPDATE solicitacoes_exclusao_foto
            SET status = ?, decidido_por = ?, decidido_em = ?, motivo = ?
          WHERE id = ? AND status = 'pendente'`,
        [novoStatus, env.USUARIO_ATUAL.id, agora, motivo || '', id]
      );
      await executar(env.DB, 'DELETE FROM fotos WHERE id = ?', [foto.id]);
      return json({ ok: true, solicitacao: { ...solicitacao, status: novoStatus, decidido_em: agora } });
    }

    await executar(
      env.DB,
      `UPDATE solicitacoes_exclusao_foto
          SET status = ?, decidido_por = ?, decidido_em = ?, motivo = ?
        WHERE id = ? AND status = 'pendente'`,
      [novoStatus, env.USUARIO_ATUAL.id, agora, motivo || '', id]
    );
    const atualizada = await buscar(env.DB, 'SELECT * FROM solicitacoes_exclusao_foto WHERE id = ?', [id]);
    return json({ ok: true, solicitacao: atualizada });
  });
}
