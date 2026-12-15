/* =====================================================================
 * src/api/fotos.js
 * Fotos de serviços — metadados no D1, bytes no Cloudflare R2
 * ---------------------------------------------------------------------
 * Rotas:
 *   POST   /api/fotos                 (multipart/form-data)
 *   GET    /api/fotos?clienteId=&tarefaId=
 *   GET    /api/fotos/:id/arquivo     (bytes da imagem)
 *   DELETE /api/fotos/:id
 *
 * Campos do multipart no POST:
 *   arquivo   (obrigatório) imagem jpeg/png/webp/gif/heic (até 10 MB)
 *   clienteId (obrigatório) id do cadastro em clientes
 *   tarefaId  (opcional)    id da tarefa em cliente_tarefas (deve ser do cliente)
 *   descricao (opcional)    texto livre (até 500 caracteres)
 *
 * Chave no R2: `${clienteId}/${tarefaId || 'cliente'}/${id}.${ext}`
 * ===================================================================== */

import {
  HttpError, json, semConteudo, metodoNaoPermitido, preflight, tratarErros, texto
} from '../lib/http.js';
import { todos, buscar, executar, novoId, agoraISO } from '../lib/db.js';

const LIMITE_BYTES = 10 * 1024 * 1024; // 10 MB

const TIPOS_PERMITIDOS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heic'
};

const MENSAGEM_R2_AUSENTE =
  'R2 não configurado: crie o bucket "gerenciamento-servicos-fotos" ' +
  '(npx wrangler r2 bucket create gerenciamento-servicos-fotos) e rode npx wrangler deploy.';

/** Devolve o bucket R2 ou lança 503 com mensagem clara. */
function obterBucket(env) {
  const bucket = env && env.FOTOS;
  if (!bucket || typeof bucket.put !== 'function' || typeof bucket.get !== 'function') {
    throw new HttpError(503, MENSAGEM_R2_AUSENTE);
  }
  return bucket;
}

/** Converte linha do D1 no objeto público de metadados. */
export function linhaParaFoto(linha) {
  if (!linha) return null;
  return {
    id: linha.id,
    clienteId: linha.cliente_id,
    tarefaId: linha.tarefa_id === null || linha.tarefa_id === undefined ? null : linha.tarefa_id,
    chave: linha.chave,
    nomeArquivo: linha.nome_arquivo || '',
    contentType: linha.content_type || '',
    tamanho: Number(linha.tamanho) || 0,
    descricao: linha.descricao || '',
    criadoEm: linha.criado_em || '',
    usuarioId: linha.usuario_id || '',
    url: `/api/fotos/${encodeURIComponent(linha.id)}/arquivo`
  };
}

/** Sanitiza o nome original do arquivo (apenas para exibição/Content-Disposition). */
function nomeArquivoLimpo(nome) {
  const base = String(nome || '').replace(/[\\/]/g, '_').replace(/[\r\n"]/g, '').trim();
  return base.slice(0, 200) || 'foto';
}

/** POST /api/fotos — multipart/form-data */
export function criarFoto(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);

    const bucket = obterBucket(env);

    const tipoConteudo = (request.headers.get('content-type') || '').toLowerCase();
    if (!tipoConteudo.includes('multipart/form-data')) {
      throw new HttpError(400, 'Envie a foto como multipart/form-data com os campos arquivo, clienteId, tarefaId (opcional) e descricao (opcional).');
    }

    let form;
    try {
      form = await request.formData();
    } catch (_) {
      throw new HttpError(400, 'Formulário multipart inválido.');
    }

    const arquivo = form.get('arquivo');
    if (!arquivo || typeof arquivo === 'string' || typeof arquivo.arrayBuffer !== 'function') {
      throw new HttpError(400, 'O campo "arquivo" (imagem) é obrigatório.');
    }
    if (!arquivo.size) {
      throw new HttpError(400, 'O arquivo enviado está vazio.');
    }
    if (arquivo.size > LIMITE_BYTES) {
      throw new HttpError(413, 'A imagem excede o limite de 10 MB.');
    }

    const tipoBruto = String(arquivo.type || '').split(';')[0].trim().toLowerCase();
    const ext = TIPOS_PERMITIDOS[tipoBruto];
    if (!ext) {
      throw new HttpError(400, 'Tipo de arquivo não permitido. Envie uma imagem JPEG, PNG, WEBP, GIF ou HEIC.');
    }
    const contentType = tipoBruto === 'image/jpg' ? 'image/jpeg' : tipoBruto;

    const usuario = env.USUARIO_ATUAL || null;
    const ehEletricista = !!(usuario && usuario.perfil !== 'gerente');
    const clienteId = texto(form.get('clienteId'), 'clienteId', { obrigatorio: true, max: 120 });
    const tarefaIdBruto = texto(form.get('tarefaId'), 'tarefaId', { max: 120 });
    const tarefaId = tarefaIdBruto && tarefaIdBruto.toLowerCase() !== 'null' ? tarefaIdBruto : null;
    const descricao = texto(form.get('descricao'), 'descricao', { max: 500 });

    if (ehEletricista && !tarefaId) {
      throw new HttpError(403, 'O eletricista só pode enviar fotos vinculadas a uma tarefa aberta.');
    }

    const cliente = await buscar(env.DB, 'SELECT id FROM clientes WHERE id = ?', [clienteId]);
    if (!cliente) throw new HttpError(404, `Cadastro (cliente) "${clienteId}" não encontrado.`);

    if (tarefaId) {
      const tarefa = await buscar(
        env.DB,
        'SELECT id, cliente_id, kanban_status, inicio_operacao_por FROM cliente_tarefas WHERE id = ?',
        [tarefaId]
      );
      if (!tarefa) throw new HttpError(404, `Tarefa "${tarefaId}" não encontrada.`);
      if (tarefa.cliente_id !== clienteId) {
        throw new HttpError(400, 'A tarefa informada não pertence ao cliente informado.');
      }
      if (ehEletricista) {
        if (tarefa.kanban_status === 'concluida' || tarefa.kanban_status === 'cancelada') {
          throw new HttpError(403, 'Tarefa concluída ou cancelada: não é possível enviar fotos.');
        }
        if (tarefa.inicio_operacao_por && tarefa.inicio_operacao_por !== usuario.id) {
          throw new HttpError(403, 'Esta tarefa está em execução por outro eletricista.');
        }
      }
    }

    const id = novoId('f_');
    const chave = `${clienteId}/${tarefaId || 'cliente'}/${id}.${ext}`;
    const nomeArquivo = nomeArquivoLimpo(arquivo.name);
    const criadoEm = agoraISO();

    try {
      await bucket.put(chave, await arquivo.arrayBuffer(), {
        httpMetadata: { contentType }
      });
    } catch (erro) {
      console.error('Falha ao gravar foto no R2:', erro && (erro.stack || erro.message || erro));
      throw new HttpError(502, 'Não foi possível gravar a imagem no R2. Tente novamente.');
    }

    try {
      await executar(
        env.DB,
        `INSERT INTO fotos (id, cliente_id, tarefa_id, chave, nome_arquivo, content_type, tamanho, descricao, criado_em, usuario_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, clienteId, tarefaId, chave, nomeArquivo, contentType, arquivo.size, descricao, criadoEm, usuario ? usuario.id : '']
      );
    } catch (erro) {
      // Rollback do objeto para não deixar lixo no bucket se o D1 falhar.
      try { await bucket.delete(chave); } catch (_) {}
      throw erro;
    }

    const linha = await buscar(env.DB, 'SELECT * FROM fotos WHERE id = ?', [id]);
    return json(linhaParaFoto(linha), 201);
  });
}

/** GET /api/fotos?clienteId=...&tarefaId=... */
export function listarFotos(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);

    const url = new URL(request.url);
    const clienteId = (url.searchParams.get('clienteId') || '').trim();
    const temTarefaId = url.searchParams.has('tarefaId');
    const tarefaIdParam = temTarefaId ? (url.searchParams.get('tarefaId') || '').trim() : '';

    const condicoes = [];
    const params = [];
    if (clienteId) {
      condicoes.push('cliente_id = ?');
      params.push(clienteId);
    }
    if (temTarefaId) {
      if (!tarefaIdParam || tarefaIdParam.toLowerCase() === 'null') {
        condicoes.push('tarefa_id IS NULL');
      } else {
        condicoes.push('tarefa_id = ?');
        params.push(tarefaIdParam);
      }
    }
    const usuario = env.USUARIO_ATUAL || null;
    if (usuario && usuario.perfil !== 'gerente') {
      condicoes.push("(usuario_id = ? OR tarefa_id IN (SELECT id FROM cliente_tarefas WHERE kanban_status NOT IN ('concluida', 'cancelada')))");
      params.push(usuario.id);
    }
    const where = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    const linhas = await todos(
      env.DB,
      `SELECT * FROM fotos ${where} ORDER BY criado_em DESC, id DESC`,
      params
    );
    const fotos = linhas.map(linhaParaFoto);
    return json({ fotos, total: fotos.length });
  });
}

/** GET /api/fotos/:id/arquivo — devolve os bytes do R2. */
export function servirArquivoFoto(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'DELETE']);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return metodoNaoPermitido(['GET']);
    }

    const bucket = obterBucket(env);
    const linha = await buscar(env.DB, 'SELECT * FROM fotos WHERE id = ?', [id]);
    if (!linha) throw new HttpError(404, 'Foto não encontrada.');

    const usuario = env.USUARIO_ATUAL || null;
    if (usuario && usuario.perfil !== 'gerente' && linha.usuario_id !== usuario.id) {
      const tarefa = linha.tarefa_id
        ? await buscar(env.DB, 'SELECT kanban_status FROM cliente_tarefas WHERE id = ?', [linha.tarefa_id])
        : null;
      const aberta = !!(tarefa && tarefa.kanban_status !== 'concluida' && tarefa.kanban_status !== 'cancelada');
      if (!aberta) throw new HttpError(403, 'Sem permissão para visualizar esta foto.');
    }

    const objeto = await bucket.get(linha.chave);
    if (!objeto) throw new HttpError(404, 'Arquivo da foto não encontrado no armazenamento (R2).');

    const cabecalhos = {
      'Content-Type': linha.content_type || 'application/octet-stream',
      'Content-Length': String(linha.tamanho || (objeto.size || 0)),
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `inline; filename="${nomeArquivoLimpo(linha.nome_arquivo || (linha.id + '.img'))}"`
    };

    if (request.method === 'HEAD' || !objeto.body) {
      return new Response(null, { status: 200, headers: cabecalhos });
    }
    return new Response(objeto.body, { status: 200, headers: cabecalhos });
  });
}

/** DELETE /api/fotos/:id — remove do R2 e do D1. */
export function removerFoto(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'DELETE']);
    if (request.method !== 'DELETE') return metodoNaoPermitido(['DELETE']);

    const usuario = env.USUARIO_ATUAL || null;
    if (usuario && usuario.perfil !== 'gerente') {
      throw new HttpError(403, 'Exclusão direta permitida apenas ao gerente. Use a solicitação de exclusão.');
    }

    const bucket = obterBucket(env);
    const linha = await buscar(env.DB, 'SELECT * FROM fotos WHERE id = ?', [id]);
    if (!linha) throw new HttpError(404, 'Foto não encontrada.');

    try {
      await bucket.delete(linha.chave);
    } catch (erro) {
      console.error('Falha ao remover foto do R2:', erro && (erro.stack || erro.message || erro));
      throw new HttpError(502, 'Não foi possível remover a imagem do R2. Tente novamente.');
    }
    await executar(env.DB, 'DELETE FROM fotos WHERE id = ?', [id]);
    return semConteudo();
  });
}

/** POST /api/fotos/:id/solicitar-exclusao — eletricista solicita exclusão de foto própria. */
export function solicitarExclusaoFoto(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['POST']);

    const usuario = env.USUARIO_ATUAL || null;
    if (!usuario) throw new HttpError(401, 'Não autenticado.');
    const foto = await buscar(env.DB, 'SELECT * FROM fotos WHERE id = ?', [id]);
    if (!foto) throw new HttpError(404, 'Foto não encontrada.');
    if (!foto.usuario_id || foto.usuario_id !== usuario.id) {
      throw new HttpError(403, 'Somente fotos enviadas por você podem ter exclusão solicitada.');
    }

    const pendente = await buscar(
      env.DB,
      "SELECT * FROM solicitacoes_exclusao_foto WHERE foto_id = ? AND usuario_id = ? AND status = 'pendente' LIMIT 1",
      [id, usuario.id]
    );
    if (pendente) {
      return json({
        ok: true, jaSolicitada: true,
        mensagem: 'Já existe uma solicitação de exclusão pendente para esta foto.',
        solicitacao: { id: pendente.id, status: pendente.status, solicitadoEm: pendente.solicitado_em }
      }, 200);
    }

    let motivo = '';
    try {
      const txt = await request.text();
      if (txt && txt.trim()) {
        const corpo = JSON.parse(txt);
        motivo = String((corpo && corpo.motivo) || '').slice(0, 500);
      }
    } catch (_) {}

    const solicitacaoId = novoId('se_');
    const agora = agoraISO();
    await executar(
      env.DB,
      `INSERT INTO solicitacoes_exclusao_foto
         (id, foto_id, usuario_id, solicitado_em, status, decidido_por, decidido_em, motivo)
       VALUES (?, ?, ?, ?, 'pendente', '', '', ?)`,
      [solicitacaoId, id, usuario.id, agora, motivo]
    );
    return json({
      ok: true,
      mensagem: 'Solicitação de exclusão enviada ao gerente.',
      solicitacao: { id: solicitacaoId, status: 'pendente', solicitadoEm: agora, motivo }
    }, 201);
  });
}
