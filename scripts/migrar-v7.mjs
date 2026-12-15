#!/usr/bin/env node
/* =====================================================================
 * scripts/migrar-v7.mjs
 * Aplica a migration 0003 de forma IDEMPOTENTE em um banco D1.
 * ---------------------------------------------------------------------
 * O ledger do Wrangler (`wrangler d1 migrations apply`) já garante uma
 * execução por banco. Este script existe para o caso de um banco que
 * recebeu parte das colunas por outro caminho: ele consulta
 * PRAGMA table_info antes de cada ALTER TABLE e só executa o que falta.
 *
 * Uso:
 *   node scripts/migrar-v7.mjs --remote --dry-run
 *   node scripts/migrar-v7.mjs --remote
 *   node scripts/migrar-v7.mjs --local
 *
 * Requer `wrangler` autenticado no ambiente (npx wrangler whoami).
 * ===================================================================== */
import { execFileSync } from 'node:child_process';

const BANCO = 'gerenciamento-servicos';
const args = new Set(process.argv.slice(2));
const remoto = args.has('--remote');
const dryRun = args.has('--dry-run');
const alvo = remoto ? '--remote' : '--local';

function wrangler(comandoArgs, { json = false } = {}) {
  const base = ['wrangler', 'd1', 'execute', BANCO, alvo, ...comandoArgs];
  if (json) base.push('--json');
  const saida = execFileSync('npx', base, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  if (!json) return saida;
  try {
    const bruto = saida.trim();
    const inicio = bruto.indexOf('[');
    return JSON.parse(bruto.slice(inicio));
  } catch (erro) {
    throw new Error('Não foi possível interpretar a resposta JSON do Wrangler: ' + erro.message);
  }
}

function colunas(tabela) {
  const resposta = wrangler(['--command', `PRAGMA table_info(${tabela});`], { json: true });
  const linhas = Array.isArray(resposta) && resposta[0] && Array.isArray(resposta[0].results)
    ? resposta[0].results
    : [];
  return new Set(linhas.map(l => String(l.name)));
}

function tabelaExiste(tabela) {
  const resposta = wrangler(['--command', `SELECT name FROM sqlite_master WHERE type='table' AND name='${tabela}';`], { json: true });
  const linhas = Array.isArray(resposta) && resposta[0] && Array.isArray(resposta[0].results)
    ? resposta[0].results
    : [];
  return linhas.length > 0;
}

const passos = [];

function garantirTabela(nome, sql) {
  passos.push({
    nome: `tabela ${nome}`,
    existe: () => tabelaExiste(nome),
    sql
  });
}

function garantirColuna(tabela, coluna, definicao) {
  passos.push({
    nome: `${tabela}.${coluna}`,
    existe: () => colunas(tabela).has(coluna),
    sql: `ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao};`
  });
}

garantirTabela('estoque_camadas_custo', `
CREATE TABLE IF NOT EXISTS estoque_camadas_custo (
  id TEXT PRIMARY KEY,
  material_id INTEGER NOT NULL REFERENCES estoque_materiais (id) ON DELETE CASCADE ON UPDATE CASCADE,
  ciclo INTEGER NOT NULL DEFAULT 1,
  fornecedor_id TEXT NOT NULL DEFAULT '',
  fornecedor_nome TEXT NOT NULL DEFAULT '',
  quantidade REAL NOT NULL DEFAULT 0,
  quantidade_restante REAL NOT NULL DEFAULT 0,
  preco_unitario REAL NOT NULL DEFAULT 0,
  data TEXT NOT NULL DEFAULT '',
  documento TEXT NOT NULL DEFAULT '',
  descricao_original TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL DEFAULT '',
  encerrada_em TEXT NOT NULL DEFAULT ''
);`);

garantirColuna('estoque_materiais', 'ciclo_custo', 'INTEGER NOT NULL DEFAULT 1');
garantirColuna('estoque_materiais', 'ciclo_fechado_em', "TEXT NOT NULL DEFAULT ''");
garantirColuna('estoque_materiais', 'preco_anterior', 'REAL NOT NULL DEFAULT 0');
garantirColuna('estoque_materiais', 'custo_medio_em', "TEXT NOT NULL DEFAULT ''");
garantirColuna('estoque_movimentacoes', 'tipo_original', "TEXT NOT NULL DEFAULT ''");
garantirColuna('estoque_movimentacoes', 'reclassificado_em', "TEXT NOT NULL DEFAULT ''");
garantirColuna('estoque_movimentacoes', 'reclassificado_motivo', "TEXT NOT NULL DEFAULT ''");
garantirColuna('estoque_precos_fornecedor', 'quantidade', 'REAL NOT NULL DEFAULT 0');

/* Reset seguro de movimentações (migration 0004). */
garantirTabela('estoque_reset_auditoria', `
CREATE TABLE IF NOT EXISTS estoque_reset_auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  em TEXT NOT NULL DEFAULT (datetime('now')),
  justificativa TEXT NOT NULL DEFAULT '',
  movimentacoes_removidas INTEGER NOT NULL DEFAULT 0,
  camadas_removidas INTEGER NOT NULL DEFAULT 0,
  materiais_zerados INTEGER NOT NULL DEFAULT 0,
  origem TEXT NOT NULL DEFAULT 'api',
  detalhes_json TEXT NOT NULL DEFAULT '{}'
);`);

const indices = [
  'CREATE INDEX IF NOT EXISTS idx_camadas_material ON estoque_camadas_custo (material_id, ciclo);',
  'CREATE INDEX IF NOT EXISTS idx_camadas_data ON estoque_camadas_custo (data);',
  'CREATE INDEX IF NOT EXISTS idx_mov_tipo_original ON estoque_movimentacoes (tipo_original);',
  'CREATE INDEX IF NOT EXISTS idx_precos_material_data ON estoque_precos_fornecedor (material_id, data);'
];

console.log(`Banco: ${BANCO} (${remoto ? 'REMOTO' : 'LOCAL'})${dryRun ? ' — DRY-RUN (nada será escrito)' : ''}`);
let aplicados = 0;
for (const passo of passos) {
  if (passo.existe()) {
    console.log(`= já existe: ${passo.nome}`);
    continue;
  }
  console.log(`${dryRun ? '· aplicaria' : '> aplicando'}: ${passo.nome}`);
  if (!dryRun) {
    wrangler(['--command', passo.sql]);
    aplicados += 1;
  }
}

for (const sql of indices) {
  console.log(`${dryRun ? '· aplicaria' : '> aplicando'}: ${sql.slice(0, 70)}...`);
  if (!dryRun) wrangler(['--command', sql]);
}

if (!dryRun) {
  wrangler(['--command', "INSERT INTO meta (chave, valor) VALUES ('schema.estoque','1.8.0') ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor; INSERT INTO meta (chave, valor) VALUES ('schema.camadasCusto','1') ON CONFLICT (chave) DO NOTHING; "]);
}
console.log(dryRun
  ? 'Dry-run concluído. Nenhuma alteração foi feita.'
  : `Concluído. ${aplicados} alteração(ões) de coluna/tabela aplicada(s).`);
