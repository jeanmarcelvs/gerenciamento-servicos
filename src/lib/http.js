/* =====================================================================
 * src/lib/http.js
 * Utilitários HTTP: respostas JSON, erros tipados, leitura e validação
 * ---------------------------------------------------------------------
 * Nenhuma mensagem devolve stack trace ao cliente. Erros inesperados são
 * registrados no console (visíveis em `wrangler tail` / observabilidade).
 * ===================================================================== */

/** Erro controlado: vira resposta JSON com status e mensagem em português. */
export class HttpError extends Error {
  constructor(status, mensagem, detalhes = null) {
    super(mensagem);
    this.name = 'HttpError';
    this.status = status;
    this.detalhes = detalhes;
  }
}

const CABECALHOS_BASE = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff'
};

/** Resposta JSON padronizada. */
export function json(dados, status = 200, cabecalhosExtras = {}) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: { ...CABECALHOS_BASE, ...cabecalhosExtras }
  });
}

/** Resposta 204 sem corpo. */
export function semConteudo() {
  return new Response(null, {
    status: 204,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

/** Resposta de erro: { erro: '...', detalhes?: ... }. */
export function respostaErro(status, mensagem, detalhes = null) {
  const corpo = { erro: mensagem };
  if (detalhes) corpo.detalhes = detalhes;
  return json(corpo, status);
}

/** 405 com o cabeçalho Allow. */
export function metodoNaoPermitido(permitidos) {
  return json(
    { erro: `Método não permitido nesta rota. Use: ${permitidos.join(', ')}.` },
    405,
    { Allow: permitidos.join(', ') }
  );
}

/** Resposta padrão para OPTIONS (preflight simples, mesma origem). */
export function preflight(permitidos) {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: permitidos.join(', '),
      'Access-Control-Allow-Methods': permitidos.join(', '),
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400'
    }
  });
}

const LIMITE_CORPO_BYTES = 8 * 1024 * 1024; // 8 MB (backup do navegador é pequeno)

/**
 * Lê e valida o corpo JSON da requisição.
 * Lança HttpError 400/413 quando o corpo é inválido.
 */
export async function lerJson(request) {
  const tipo = request.headers.get('content-type') || '';
  if (tipo && !tipo.toLowerCase().includes('application/json')) {
    throw new HttpError(400, 'Envie o corpo como application/json.');
  }

  const texto = await request.text();
  if (!texto || !texto.trim()) {
    throw new HttpError(400, 'O corpo da requisição está vazio.');
  }
  if (texto.length > LIMITE_CORPO_BYTES) {
    throw new HttpError(413, 'O corpo da requisição excede o limite de 8 MB.');
  }

  try {
    return JSON.parse(texto);
  } catch (_) {
    throw new HttpError(400, 'JSON inválido no corpo da requisição.');
  }
}

/** Texto obrigatório/opcional com limite de tamanho. */
export function texto(valor, campo, { obrigatorio = false, max = 500, padrao = '' } = {}) {
  if (valor === undefined || valor === null) {
    if (obrigatorio) throw new HttpError(400, `O campo "${campo}" é obrigatório.`);
    return padrao;
  }
  if (typeof valor !== 'string' && typeof valor !== 'number') {
    throw new HttpError(400, `O campo "${campo}" deve ser texto.`);
  }
  const limpo = String(valor).trim();
  if (obrigatorio && !limpo) throw new HttpError(400, `O campo "${campo}" é obrigatório.`);
  if (limpo.length > max) {
    throw new HttpError(400, `O campo "${campo}" deve ter no máximo ${max} caracteres.`);
  }
  return limpo;
}

/** Número finito (aceita string numérica). */
export function numero(valor, campo, { padrao = 0, min = null, max = null } = {}) {
  if (valor === undefined || valor === null || valor === '') return padrao;
  const n = typeof valor === 'number' ? valor : Number(String(valor).replace(',', '.'));
  if (!Number.isFinite(n)) throw new HttpError(400, `O campo "${campo}" deve ser numérico.`);
  if (min !== null && n < min) throw new HttpError(400, `O campo "${campo}" deve ser maior ou igual a ${min}.`);
  if (max !== null && n > max) throw new HttpError(400, `O campo "${campo}" deve ser menor ou igual a ${max}.`);
  return n;
}

/** Inteiro (aceita string). */
export function inteiro(valor, campo, { padrao = 0, min = null } = {}) {
  if (valor === undefined || valor === null || valor === '') return padrao;
  const n = Number(valor);
  if (!Number.isInteger(n)) throw new HttpError(400, `O campo "${campo}" deve ser um número inteiro.`);
  if (min !== null && n < min) throw new HttpError(400, `O campo "${campo}" deve ser maior ou igual a ${min}.`);
  return n;
}

/** Booleano tolerante (true/false, 1/0, "true"/"false"). */
export function booleano(valor) {
  if (valor === true || valor === 1 || valor === '1') return 1;
  if (valor === false || valor === 0 || valor === '0' || valor === '' || valor == null) return 0;
  if (typeof valor === 'string') return valor.toLowerCase() === 'true' ? 1 : 0;
  return valor ? 1 : 0;
}

const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_HORA = /^\d{2}:\d{2}$/;

/** Data ISO "YYYY-MM-DD" (vazio permitido). */
export function data(valor, campo) {
  const v = texto(valor, campo, { max: 10 });
  if (v && !RE_DATA.test(v)) throw new HttpError(400, `O campo "${campo}" deve estar no formato AAAA-MM-DD.`);
  return v;
}

/** Hora "HH:MM" (vazio permitido). */
export function hora(valor, campo) {
  const v = texto(valor, campo, { max: 5 });
  if (v && !RE_HORA.test(v)) throw new HttpError(400, `O campo "${campo}" deve estar no formato HH:MM.`);
  return v;
}

/** Valor dentro de uma lista fechada. */
export function opcao(valor, campo, permitidos, padrao = null) {
  if (valor === undefined || valor === null || valor === '') {
    if (padrao !== null) return padrao;
    throw new HttpError(400, `O campo "${campo}" é obrigatório.`);
  }
  const v = String(valor).trim().toLowerCase();
  const canonico = permitidos.find((item) => String(item).toLowerCase() === v);
  if (canonico === undefined) {
    throw new HttpError(400, `O campo "${campo}" deve ser um destes valores: ${permitidos.join(', ')}.`);
  }
  return canonico;
}

/** Objeto simples (não array, não null). */
export function objeto(valor, campo, padrao = {}) {
  if (valor === undefined || valor === null) return padrao;
  if (typeof valor !== 'object' || Array.isArray(valor)) {
    throw new HttpError(400, `O campo "${campo}" deve ser um objeto.`);
  }
  return valor;
}

/** Lista (array). */
export function lista(valor, campo, padrao = []) {
  if (valor === undefined || valor === null) return padrao;
  if (!Array.isArray(valor)) throw new HttpError(400, `O campo "${campo}" deve ser uma lista.`);
  return valor;
}

/** JSON seguro para coluna TEXT. */
export function jsonTexto(valor, padrao = '{}') {
  try {
    return JSON.stringify(valor === undefined ? JSON.parse(padrao) : valor);
  } catch (_) {
    return padrao;
  }
}

/** Lê uma coluna TEXT que guarda JSON, com fallback. */
export function lerJsonTexto(valor, padrao) {
  if (valor === null || valor === undefined || valor === '') return padrao;
  try {
    return JSON.parse(valor);
  } catch (_) {
    return padrao;
  }
}

/** Envolve um handler async, convertendo HttpError em resposta e o resto em 500. */
export async function tratarErros(fn) {
  try {
    return await fn();
  } catch (erro) {
    if (erro instanceof HttpError) {
      return respostaErro(erro.status, erro.message, erro.detalhes);
    }
    console.error('Erro inesperado na API:', erro && (erro.stack || erro.message || erro));
    return respostaErro(500, 'Erro interno no servidor. Tente novamente.');
  }
}
