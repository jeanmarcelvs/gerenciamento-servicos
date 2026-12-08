/* =====================================================================
 * src/lib/db.js
 * Acesso ao Cloudflare D1 (SQLite)
 * ---------------------------------------------------------------------
 * Camada fina sobre db.prepare().bind().all()/first()/run() e db.batch().
 * Não contém regra de negócio: apenas execução, paginação de statements e
 * pequenas conversões.
 * ===================================================================== */

/** Agora em ISO 8601 (UTC), usado em created_at/updated_at. */
export function agoraISO() {
  return new Date().toISOString();
}

/** Lista de linhas de uma consulta. */
export async function todos(db, sql, parametros = []) {
  const resultado = await db.prepare(sql).bind(...parametros).all();
  return (resultado && resultado.results) || [];
}

/** Primeira linha da consulta (ou null). */
export async function buscar(db, sql, parametros = []) {
  const resultado = await db.prepare(sql).bind(...parametros).first();
  return resultado || null;
}

/** Executa uma instrução de escrita. */
export async function executar(db, sql, parametros = []) {
  return db.prepare(sql).bind(...parametros).run();
}

/**
 * Executa listas de statements em lotes (D1 aceita um número limitado de
 * statements por batch). Cada lote é atômico; o conjunto não é.
 * Retorna quantos statements rodaram.
 */
export async function lote(db, statements, tamanhoDoLote = 40) {
  let executados = 0;
  for (let i = 0; i < statements.length; i += tamanhoDoLote) {
    const chunk = statements.slice(i, i + tamanhoDoLote);
    if (chunk.length === 0) continue;
    await db.batch(chunk);
    executados += chunk.length;
  }
  return executados;
}

/** True quando a tabela já possui ao menos uma linha. */
export async function temRegistros(db, tabela) {
  const linha = await buscar(db, `SELECT 1 AS existe FROM ${tabela} LIMIT 1`);
  return !!linha;
}

/** Lê um valor de meta. */
export async function lerMeta(db, chave, padrao = '') {
  const linha = await buscar(db, 'SELECT valor FROM meta WHERE chave = ?', [chave]);
  return linha ? linha.valor : padrao;
}

/** Grava (upsert) um valor de meta. */
export function stmtMeta(db, chave, valor) {
  return db
    .prepare('INSERT INTO meta (chave, valor) VALUES (?, ?) ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor')
    .bind(chave, String(valor == null ? '' : valor));
}

/** Converte 0/1 do SQLite em booleano. */
export function bool(valor) {
  return valor === 1 || valor === true || valor === '1';
}

/**
 * Gera um id estável no mesmo padrão do app (prefixo + timestamp base36 + sufixo).
 * Usado apenas quando o cliente não envia id.
 */
export function novoId(prefixo) {
  return prefixo + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** Normaliza um id recebido (string não vazia) ou gera um novo. */
export function idOuNovo(valor, prefixo) {
  const id = valor === undefined || valor === null ? '' : String(valor).trim();
  return id || novoId(prefixo);
}

/** Garante que o corpo é uma lista antes dos laços de importação. */
export function comoLista(valor) {
  return Array.isArray(valor) ? valor : [];
}

/**
 * Monta um statement de UPSERT genérico a partir de um objeto coluna → valor.
 * `colunasChave` define o conflito; a atualização reaproveita todas as
 * colunas enviadas, exceto as da chave.
 */
export function stmtUpsert(db, tabela, linha, colunasChave = ['id']) {
  const colunas = Object.keys(linha);
  const marcadores = colunas.map(() => '?').join(', ');
  const valores = colunas.map((c) => linha[c]);
  const atualizaveis = colunas.filter((c) => !colunasChave.includes(c));
  const sets = atualizaveis.map((c) => `${c} = excluded.${c}`).join(', ');
  const sql =
    `INSERT INTO ${tabela} (${colunas.join(', ')}) VALUES (${marcadores}) ` +
    `ON CONFLICT (${colunasChave.join(', ')}) DO UPDATE SET ${sets}`;
  return db.prepare(sql).bind(...valores);
}

/**
 * Monta um statement de INSERT simples (sem conflito).
 */
export function stmtInsert(db, tabela, linha) {
  const colunas = Object.keys(linha);
  const marcadores = colunas.map(() => '?').join(', ');
  const valores = colunas.map((c) => linha[c]);
  return db.prepare(`INSERT INTO ${tabela} (${colunas.join(', ')}) VALUES (${marcadores})`).bind(...valores);
}
