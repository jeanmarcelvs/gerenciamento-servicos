/* =====================================================================
 * src/api/usuarios.js
 * CRUD de usuários (somente gerente)
 * ---------------------------------------------------------------------
 * GET    /api/usuarios
 * POST   /api/usuarios            { login, nome, senha, perfil, ativo }
 * PUT    /api/usuarios/:id        { nome, perfil, ativo, senha? }
 * DELETE /api/usuarios/:id
 *
 * Regras: não excluir/desativar o próprio usuário; não rebaixar/remover o
 * último gerente ativo; login único (case-insensitive).
 * ===================================================================== */

import { HttpError, json, semConteudo, metodoNaoPermitido, preflight, lerJson, tratarErros, texto } from '../lib/http.js';
import { todos, buscar, executar, agoraISO, novoId } from '../lib/db.js';
import { hashSenha, usuarioPublico } from './auth.js';

const PERFIS = ['gerente', 'eletricista'];

function normalizarPerfil(valor) {
  const p = String(valor || '').trim().toLowerCase();
  if (!PERFIS.includes(p)) throw new HttpError(400, 'O perfil deve ser "gerente" ou "eletricista".');
  return p;
}

function validarSenha(senha) {
  const s = String(senha === undefined || senha === null ? '' : senha);
  if (s.length < 4) throw new HttpError(400, 'A senha deve ter pelo menos 4 caracteres.');
  if (s.length > 200) throw new HttpError(400, 'A senha é muito longa.');
  return s;
}

async function contarGerentesAtivos(db, excetoId = null) {
  const linhas = await todos(db, "SELECT id FROM usuarios WHERE perfil = 'gerente' AND ativo = 1");
  return linhas.filter((l) => l.id !== excetoId).length;
}

export function listarUsuarios(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);
    const linhas = await todos(env.DB, 'SELECT * FROM usuarios ORDER BY perfil DESC, nome ASC, login ASC');
    const usuarios = linhas.map(usuarioPublico);
    return json({ usuarios, total: usuarios.length });
  });
}

export function criarUsuario(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);

    const corpo = await lerJson(request);
    const login = texto(corpo && corpo.login, 'login', { obrigatorio: true, max: 80 }).toLowerCase();
    if (!/^[a-z0-9._-]+$/.test(login)) {
      throw new HttpError(400, 'O login deve conter apenas letras, números, ponto, hífen ou sublinhado.');
    }
    const nome = texto(corpo && corpo.nome, 'nome', { obrigatorio: true, max: 160 });
    const perfil = normalizarPerfil(corpo && corpo.perfil);
    const senha = validarSenha(corpo && corpo.senha);
    const ativo = corpo && corpo.ativo !== undefined ? (corpo.ativo === false || corpo.ativo === 0 || corpo.ativo === '0' ? 0 : 1) : 1;

    const existente = await buscar(env.DB, 'SELECT id FROM usuarios WHERE lower(login) = ?', [login]);
    if (existente) throw new HttpError(409, `Já existe um usuário com o login "${login}".`);

    const id = novoId('u_');
    const agora = agoraISO();
    const { hash, salt } = await hashSenha(senha);
    await executar(
      env.DB,
      `INSERT INTO usuarios (id, login, nome, senha_hash, senha_salt, perfil, ativo, criado_em, atualizado_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, login, nome, hash, salt, perfil, ativo, agora, agora]
    );
    const linha = await buscar(env.DB, 'SELECT * FROM usuarios WHERE id = ?', [id]);
    return json(usuarioPublico(linha), 201);
  });
}

export function atualizarUsuario(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['PUT', 'DELETE']);
    if (request.method !== 'PUT') return metodoNaoPermitido(['PUT', 'DELETE']);

    const atual = await buscar(env.DB, 'SELECT * FROM usuarios WHERE id = ?', [id]);
    if (!atual) throw new HttpError(404, 'Usuário não encontrado.');

    const corpo = await lerJson(request);
    const usuarioAtual = env.USUARIO_ATUAL;
    const ehProprio = usuarioAtual && usuarioAtual.id === id;

    let nome = atual.nome || '';
    if (corpo.nome !== undefined) nome = texto(corpo.nome, 'nome', { obrigatorio: true, max: 160 });

    let perfil = atual.perfil;
    if (corpo.perfil !== undefined) perfil = normalizarPerfil(corpo.perfil);

    let ativo = Number(atual.ativo) === 1 ? 1 : 0;
    if (corpo.ativo !== undefined) {
      ativo = corpo.ativo === false || corpo.ativo === 0 || corpo.ativo === '0' ? 0 : 1;
    }

    if (ehProprio) {
      if (ativo === 0) throw new HttpError(400, 'Você não pode desativar o próprio usuário.');
      if (perfil !== 'gerente') throw new HttpError(400, 'Você não pode remover o próprio perfil de gerente.');
    }

    const eraGerenteAtivo = atual.perfil === 'gerente' && Number(atual.ativo) === 1;
    const seraGerenteAtivo = perfil === 'gerente' && ativo === 1;
    if (eraGerenteAtivo && !seraGerenteAtivo) {
      const outros = await contarGerentesAtivos(env.DB, id);
      if (outros === 0) throw new HttpError(400, 'Não é possível remover o último gerente ativo.');
    }

    const sets = ['nome = ?', 'perfil = ?', 'ativo = ?', 'atualizado_em = ?'];
    const params = [nome, perfil, ativo, agoraISO()];

    if (corpo.senha !== undefined && corpo.senha !== null && corpo.senha !== '') {
      const senha = validarSenha(corpo.senha);
      const { hash, salt } = await hashSenha(senha);
      sets.push('senha_hash = ?', 'senha_salt = ?');
      params.push(hash, salt);
    }

    params.push(id);
    await executar(env.DB, `UPDATE usuarios SET ${sets.join(', ')} WHERE id = ?`, params);

    // Desativar ou trocar senha encerra sessões existentes (exceto a própria atual).
    if (ativo === 0 || (corpo.senha !== undefined && corpo.senha !== null && corpo.senha !== '')) {
      const tokenAtual = usuarioAtual && usuarioAtual.token;
      if (tokenAtual && ehProprio) {
        await executar(env.DB, 'DELETE FROM sessoes WHERE usuario_id = ? AND token <> ?', [id, tokenAtual]);
      } else {
        await executar(env.DB, 'DELETE FROM sessoes WHERE usuario_id = ?', [id]);
      }
    }

    const linha = await buscar(env.DB, 'SELECT * FROM usuarios WHERE id = ?', [id]);
    return json(usuarioPublico(linha));
  });
}

export function removerUsuario(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['PUT', 'DELETE']);
    if (request.method !== 'DELETE') return metodoNaoPermitido(['PUT', 'DELETE']);

    const atual = await buscar(env.DB, 'SELECT * FROM usuarios WHERE id = ?', [id]);
    if (!atual) throw new HttpError(404, 'Usuário não encontrado.');
    const usuarioAtual = env.USUARIO_ATUAL;
    if (usuarioAtual && usuarioAtual.id === id) {
      throw new HttpError(400, 'Você não pode excluir o próprio usuário.');
    }
    if (atual.perfil === 'gerente' && Number(atual.ativo) === 1) {
      const outros = await contarGerentesAtivos(env.DB, id);
      if (outros === 0) throw new HttpError(400, 'Não é possível excluir o último gerente ativo.');
    }
    await executar(env.DB, 'DELETE FROM usuarios WHERE id = ?', [id]);
    return semConteudo();
  });
}
