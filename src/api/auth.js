/* =====================================================================
 * src/api/auth.js
 * Autenticação por usuário (D1) — PBKDF2-SHA256 + sessões Bearer
 * ---------------------------------------------------------------------
 * Senhas nunca são guardadas em texto puro: PBKDF2-SHA256, 100.000
 * iterações, salt aleatório de 16 bytes (hex). Sessão = token aleatório
 * (UUID + entropia) válido por 7 dias, enviado em Authorization: Bearer.
 * ===================================================================== */

import { HttpError, json, semConteudo, metodoNaoPermitido, preflight, lerJson, tratarErros, texto } from '../lib/http.js';
import { buscar, executar, agoraISO, novoId } from '../lib/db.js';

export const PBKDF2_ITERACOES = 100000;
export const SESSAO_DIAS = 7;

const encoder = new TextEncoder();

function hexParaBytes(hex) {
  const limpo = String(hex || '').trim();
  if (!limpo || limpo.length % 2 !== 0) return new Uint8Array(0);
  const bytes = new Uint8Array(limpo.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(limpo.substr(i * 2, 2), 16);
  }
  return bytes;
}

function bytesParaHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export function gerarSaltHex(bytes = 16) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return bytesParaHex(arr.buffer);
}

/** Deriva o hash PBKDF2-SHA256 em hex (mesmo algoritmo do seed da migração). */
export async function derivarHashHex(senha, saltHex, iteracoes = PBKDF2_ITERACOES) {
  const chave = await crypto.subtle.importKey(
    'raw', encoder.encode(String(senha || '')), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: hexParaBytes(saltHex), iterations: iteracoes },
    chave,
    256
  );
  return bytesParaHex(bits);
}

export async function hashSenha(senha) {
  const salt = gerarSaltHex(16);
  const hash = await derivarHashHex(senha, salt);
  return { hash, salt };
}

/** Comparação em tempo constante (hex). */
function iguaisTempoConstante(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

export async function verificarSenha(senha, hashHex, saltHex) {
  if (!hashHex || !saltHex) return false;
  const calculado = await derivarHashHex(senha, saltHex);
  return iguaisTempoConstante(calculado, hashHex);
}

export function usuarioPublico(linha) {
  if (!linha) return null;
  return {
    id: linha.id,
    login: linha.login,
    nome: linha.nome || '',
    perfil: linha.perfil === 'gerente' ? 'gerente' : 'eletricista',
    ativo: Number(linha.ativo) === 1 || linha.ativo === true,
    criadoEm: linha.criado_em || '',
    atualizadoEm: linha.atualizado_em || ''
  };
}

function tokenAleatorio() {
  const uuid = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : novoId('s_');
  const extra = new Uint8Array(16);
  crypto.getRandomValues(extra);
  return `${uuid}.${bytesParaHex(extra.buffer)}`;
}

export async function criarSessao(db, usuarioId) {
  const token = tokenAleatorio();
  const agora = new Date();
  const expira = new Date(agora.getTime() + SESSAO_DIAS * 24 * 60 * 60 * 1000);
  await executar(
    db,
    'INSERT INTO sessoes (token, usuario_id, criado_em, expira_em) VALUES (?, ?, ?, ?)',
    [token, usuarioId, agora.toISOString(), expira.toISOString()]
  );
  // Limpeza oportunista de sessões expiradas.
  try { await executar(db, 'DELETE FROM sessoes WHERE expira_em <= ?', [agora.toISOString()]); } catch (_) {}
  return { token, expiraEm: expira.toISOString() };
}

/** Extrai o token Bearer do cabeçalho Authorization. */
export function tokenDaRequisicao(request) {
  const cabecalho = request.headers.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(cabecalho.trim());
  return m ? m[1].trim() : '';
}

/**
 * Resolve o usuário autenticado da requisição.
 * - Sessão válida em `sessoes` (não expirada, usuário ativo);
 * - ou API_TOKEN legado (quando configurado) => acesso total como gerente.
 * Retorna null quando não autenticado.
 */
export async function resolverUsuario(request, env) {
  let token = tokenDaRequisicao(request);
  if (!token) {
    /* Fallback para <img src> (que não envia cabeçalhos): ?access_token=... */
    try {
      const url = new URL(request.url);
      token = (url.searchParams.get('access_token') || url.searchParams.get('token') || '').trim();
    } catch (_) {}
  }
  if (!token) return null;
  const db = env.DB;

  if (env.API_TOKEN && token === env.API_TOKEN) {
    return { id: 'api_token', login: 'api_token', nome: 'API Token', perfil: 'gerente', ativo: true, viaToken: true };
  }
  if (!db) return null;

  const sessao = await buscar(
    db,
    `SELECT s.token, s.expira_em, u.* FROM sessoes s
       JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.token = ?`,
    [token]
  );
  if (!sessao) return null;
  if (sessao.expira_em && new Date(sessao.expira_em).getTime() <= Date.now()) {
    try { await executar(db, 'DELETE FROM sessoes WHERE token = ?', [token]); } catch (_) {}
    return null;
  }
  if (Number(sessao.ativo) !== 1) return null;
  const usuario = usuarioPublico(sessao);
  usuario.token = token;
  return usuario;
}

/** POST /api/auth/login — público. */
export function login(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['POST']);

    const corpo = await lerJson(request);
    const loginTexto = texto(corpo && corpo.login, 'login', { obrigatorio: true, max: 80 }).toLowerCase();
    const senha = corpo && corpo.senha !== undefined && corpo.senha !== null ? String(corpo.senha) : '';
    if (!senha) throw new HttpError(400, 'Informe a senha.');

    const linha = await buscar(env.DB, 'SELECT * FROM usuarios WHERE lower(login) = ?', [loginTexto]);
    if (!linha) throw new HttpError(401, 'Usuário ou senha inválidos.');
    if (Number(linha.ativo) !== 1) throw new HttpError(403, 'Usuário inativo. Procure o gerente.');

    const ok = await verificarSenha(senha, linha.senha_hash, linha.senha_salt);
    if (!ok) throw new HttpError(401, 'Usuário ou senha inválidos.');

    const sessao = await criarSessao(env.DB, linha.id);
    return json({ token: sessao.token, expiraEm: sessao.expiraEm, usuario: usuarioPublico(linha) });
  });
}

/** POST /api/auth/logout — autenticado. */
export function logout(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['POST']);
    const usuario = env.USUARIO_ATUAL;
    const token = tokenDaRequisicao(request);
    if (usuario && !usuario.viaToken && token) {
      await executar(env.DB, 'DELETE FROM sessoes WHERE token = ?', [token]);
    }
    return semConteudo();
  });
}

/** GET /api/auth/me — autenticado. */
export function me(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET']);
    const u = env.USUARIO_ATUAL;
    return json({
      usuario: {
        id: u.id, login: u.login, nome: u.nome, perfil: u.perfil, ativo: u.ativo
      }
    });
  });
}
