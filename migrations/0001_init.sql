-- =====================================================================
-- 0001_init.sql — Esquema inicial do Cloudflare D1
-- ---------------------------------------------------------------------
-- Espelha o modelo hoje guardado no localStorage:
--   * simple_electric_tasks_v3        → clientes / cliente_tarefas / históricos
--   * estoque_materiais_wallbox_db    → tabelas estoque_*
--
-- Convenções:
--   * Registros criados pelo app usam id TEXT (ex.: c_..., t_..., evt_..., pn_..., obs_...).
--   * Materiais do estoque usam id INTEGER (o app já trabalha assim).
--   * Datas de trabalho (data/hora separadas) são TEXT no formato ISO "YYYY-MM-DD" / "HH:MM".
--   * created_at/updated_at são TEXT em ISO 8601 (UTC).
--   * Campos que o app não consulta (listas abertas, estruturas variáveis) ficam em extra_json.
--   * Não há CHECK de enum: dados legados podem ter valores fora da lista e a
--     normalização é feita na aplicação (Modelo.normalizarCliente / etc.).
-- =====================================================================

-- ---------------------------------------------------------------------
-- meta — versões de esquema e cabeçalho do rascunho de cotação
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS meta (
  chave TEXT PRIMARY KEY,
  valor TEXT NOT NULL DEFAULT ''
);

-- ---------------------------------------------------------------------
-- Núcleo: clientes (obras / serviços internos) e tarefas
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS clientes (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  building TEXT NOT NULL DEFAULT '',
  cpf TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL DEFAULT '',
  reference TEXT NOT NULL DEFAULT '',
  record_type TEXT NOT NULL DEFAULT 'obra',
  installation_status TEXT NOT NULL DEFAULT 'ociosa',
  is_urgent INTEGER NOT NULL DEFAULT 0,
  priority_rank INTEGER NOT NULL DEFAULT 0,
  registration_date TEXT NOT NULL DEFAULT '',
  registration_time TEXT NOT NULL DEFAULT '',
  scheduled_date TEXT NOT NULL DEFAULT '',
  scheduled_time TEXT NOT NULL DEFAULT '',
  scheduled_at_date TEXT NOT NULL DEFAULT '',
  scheduled_at_time TEXT NOT NULL DEFAULT '',
  deadline_date TEXT NOT NULL DEFAULT '',
  deadline_time TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  start_time TEXT NOT NULL DEFAULT '',
  completion_date TEXT NOT NULL DEFAULT '',
  completion_time TEXT NOT NULL DEFAULT '',
  completion_date_original TEXT NOT NULL DEFAULT '',
  completion_time_original TEXT NOT NULL DEFAULT '',
  cancellation_date TEXT NOT NULL DEFAULT '',
  cancellation_time TEXT NOT NULL DEFAULT '',
  visited_statuses_json TEXT NOT NULL DEFAULT '[]',
  extra_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_clientes_status ON clientes (installation_status);
CREATE INDEX IF NOT EXISTS idx_clientes_completion ON clientes (completion_date);
CREATE INDEX IF NOT EXISTS idx_clientes_registration ON clientes (registration_date);

CREATE TABLE IF NOT EXISTS cliente_tarefas (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES clientes (id) ON DELETE CASCADE ON UPDATE CASCADE,
  code TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL DEFAULT 'geral',
  status TEXT NOT NULL DEFAULT 'pending',
  kanban_status TEXT NOT NULL DEFAULT 'ociosa',
  note TEXT NOT NULL DEFAULT '',
  is_urgent INTEGER NOT NULL DEFAULT 0,
  priority_rank INTEGER NOT NULL DEFAULT 0,
  registration_date TEXT NOT NULL DEFAULT '',
  registration_time TEXT NOT NULL DEFAULT '',
  scheduled_date TEXT NOT NULL DEFAULT '',
  scheduled_time TEXT NOT NULL DEFAULT '',
  scheduled_at_date TEXT NOT NULL DEFAULT '',
  scheduled_at_time TEXT NOT NULL DEFAULT '',
  deadline_date TEXT NOT NULL DEFAULT '',
  deadline_time TEXT NOT NULL DEFAULT '',
  in_progress_date TEXT NOT NULL DEFAULT '',
  in_progress_time TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL DEFAULT '',
  start_time TEXT NOT NULL DEFAULT '',
  completion_date TEXT NOT NULL DEFAULT '',
  completion_time TEXT NOT NULL DEFAULT '',
  visited_statuses_json TEXT NOT NULL DEFAULT '[]',
  extra_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tarefas_cliente ON cliente_tarefas (cliente_id);
CREATE INDEX IF NOT EXISTS idx_tarefas_status ON cliente_tarefas (kanban_status);
CREATE INDEX IF NOT EXISTS idx_tarefas_completion ON cliente_tarefas (completion_date);
CREATE INDEX IF NOT EXISTS idx_tarefas_prazo ON cliente_tarefas (scheduled_date);

-- Histórico de movimentações da tarefa (Kanban/Gantt)
CREATE TABLE IF NOT EXISTS tarefa_historico (
  id TEXT PRIMARY KEY,
  tarefa_id TEXT NOT NULL REFERENCES cliente_tarefas (id) ON DELETE CASCADE ON UPDATE CASCADE,
  from_status TEXT,
  to_status TEXT,
  type TEXT NOT NULL DEFAULT 'transition',
  reason TEXT NOT NULL DEFAULT '',
  user_note TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL DEFAULT '',
  timestamp TEXT NOT NULL DEFAULT '',
  already_visited_target INTEGER NOT NULL DEFAULT 0,
  superseded_by_correction INTEGER NOT NULL DEFAULT 0,
  extra_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_hist_tarefa ON tarefa_historico (tarefa_id);
CREATE INDEX IF NOT EXISTS idx_hist_tarefa_data ON tarefa_historico (date);

-- Observações por fase da tarefa
CREATE TABLE IF NOT EXISTS tarefa_fases_notas (
  id TEXT PRIMARY KEY,
  tarefa_id TEXT NOT NULL REFERENCES cliente_tarefas (id) ON DELETE CASCADE ON UPDATE CASCADE,
  status TEXT NOT NULL DEFAULT 'ociosa',
  text TEXT NOT NULL DEFAULT '',
  created_date TEXT NOT NULL DEFAULT '',
  created_time TEXT NOT NULL DEFAULT '',
  updated_date TEXT NOT NULL DEFAULT '',
  updated_time TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_notas_tarefa ON tarefa_fases_notas (tarefa_id);

-- Histórico do cadastro (cliente/obra)
CREATE TABLE IF NOT EXISTS cliente_historico (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES clientes (id) ON DELETE CASCADE ON UPDATE CASCADE,
  from_status TEXT,
  to_status TEXT,
  type TEXT NOT NULL DEFAULT 'transition',
  reason TEXT NOT NULL DEFAULT '',
  user_note TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL DEFAULT '',
  timestamp TEXT NOT NULL DEFAULT '',
  already_visited_target INTEGER NOT NULL DEFAULT 0,
  superseded_by_correction INTEGER NOT NULL DEFAULT 0,
  extra_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_hist_cliente ON cliente_historico (cliente_id);
CREATE INDEX IF NOT EXISTS idx_hist_cliente_data ON cliente_historico (date);

-- Observações gerais do cadastro
CREATE TABLE IF NOT EXISTS cliente_observacoes (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES clientes (id) ON DELETE CASCADE ON UPDATE CASCADE,
  date TEXT NOT NULL DEFAULT '',
  text TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_obs_cliente ON cliente_observacoes (cliente_id);

-- ---------------------------------------------------------------------
-- Estoque: catálogos
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS estoque_categorias (
  nome TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS estoque_unidades (
  sigla TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS estoque_fornecedores (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL DEFAULT '',
  documento TEXT NOT NULL DEFAULT '',
  nome_fantasia TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  telefone TEXT NOT NULL DEFAULT '',
  municipio TEXT NOT NULL DEFAULT '',
  uf TEXT NOT NULL DEFAULT '',
  extra_json TEXT NOT NULL DEFAULT '{}',
  criado_em TEXT NOT NULL DEFAULT '',
  atualizado_em TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_fornecedores_nome ON estoque_fornecedores (nome);

-- Materiais: id numérico (o app usa 1..N e reaproveita o maior)
CREATE TABLE IF NOT EXISTS estoque_materiais (
  id INTEGER PRIMARY KEY,
  desc TEXT NOT NULL DEFAULT '',
  categoria TEXT NOT NULL DEFAULT 'Outros'
    REFERENCES estoque_categorias (nome) ON UPDATE CASCADE ON DELETE RESTRICT,
  un TEXT NOT NULL DEFAULT 'UN'
    REFERENCES estoque_unidades (sigla) ON UPDATE CASCADE ON DELETE RESTRICT,
  preco_unitario REAL NOT NULL DEFAULT 0,
  qtd_estoque REAL NOT NULL DEFAULT 0,
  qtd_minima REAL NOT NULL DEFAULT 0,
  descricao_original TEXT NOT NULL DEFAULT '',
  descricoes_originais_json TEXT NOT NULL DEFAULT '[]',
  conversoes_json TEXT NOT NULL DEFAULT '[]',
  extra_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_materiais_categoria ON estoque_materiais (categoria);

-- Movimentações: histórico imutável (sem PUT/DELETE na API).
-- material_id fica NULL se o material for removido, para não perder a auditoria;
-- `desc` guarda o nome do material no momento do lançamento.
CREATE TABLE IF NOT EXISTS estoque_movimentacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  data TEXT NOT NULL DEFAULT '',
  material_id INTEGER REFERENCES estoque_materiais (id) ON DELETE SET NULL ON UPDATE CASCADE,
  desc TEXT NOT NULL DEFAULT '',
  tipo TEXT NOT NULL DEFAULT 'AJUSTE',
  qtd REAL NOT NULL DEFAULT 0,
  saldo_anterior REAL NOT NULL DEFAULT 0,
  saldo_novo REAL NOT NULL DEFAULT 0,
  un TEXT NOT NULL DEFAULT '',
  valor_unitario REAL NOT NULL DEFAULT 0,
  grupo_id TEXT NOT NULL DEFAULT '',
  origem_json TEXT NOT NULL DEFAULT 'null',
  obs TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_mov_material ON estoque_movimentacoes (material_id);
CREATE INDEX IF NOT EXISTS idx_mov_data ON estoque_movimentacoes (data);

-- Histórico de preços praticados por fornecedor + material
CREATE TABLE IF NOT EXISTS estoque_precos_fornecedor (
  id TEXT PRIMARY KEY,
  fornecedor_id TEXT NOT NULL REFERENCES estoque_fornecedores (id) ON DELETE CASCADE ON UPDATE CASCADE,
  material_id INTEGER NOT NULL REFERENCES estoque_materiais (id) ON DELETE CASCADE ON UPDATE CASCADE,
  fornecedor_nome TEXT NOT NULL DEFAULT '',
  codigo TEXT NOT NULL DEFAULT '',
  descricao_fornecedor TEXT NOT NULL DEFAULT '',
  un_fornecedor TEXT NOT NULL DEFAULT '',
  preco REAL NOT NULL DEFAULT 0,
  data TEXT NOT NULL DEFAULT '',
  documento_id TEXT NOT NULL DEFAULT '',
  documento_numero TEXT NOT NULL DEFAULT '',
  origem TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL DEFAULT '',
  extra_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_precos_fornecedor ON estoque_precos_fornecedor (fornecedor_id);
CREATE INDEX IF NOT EXISTS idx_precos_material ON estoque_precos_fornecedor (material_id);

-- Códigos de produto do fornecedor (mapeamento fornecedor + código → material)
CREATE TABLE IF NOT EXISTS estoque_codigos_fornecedor (
  id TEXT PRIMARY KEY,
  fornecedor_id TEXT NOT NULL REFERENCES estoque_fornecedores (id) ON DELETE CASCADE ON UPDATE CASCADE,
  material_id INTEGER NOT NULL REFERENCES estoque_materiais (id) ON DELETE CASCADE ON UPDATE CASCADE,
  codigo TEXT NOT NULL,
  descricao_fornecedor TEXT NOT NULL DEFAULT '',
  un_fornecedor TEXT NOT NULL DEFAULT '',
  ultimo_preco REAL NOT NULL DEFAULT 0,
  atualizado_em TEXT NOT NULL DEFAULT '',
  UNIQUE (fornecedor_id, codigo)
);

CREATE INDEX IF NOT EXISTS idx_codigos_material ON estoque_codigos_fornecedor (material_id);

-- ---------------------------------------------------------------------
-- Cotação: rascunho persistente (itens + alocação item → fornecedor)
-- O cabeçalho (numero, fornecedor, contato, necessidade, obs, contador)
-- fica em meta, com chaves "cotacao.*".
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS estoque_cotacao_itens (
  chave TEXT PRIMARY KEY,
  material_id INTEGER REFERENCES estoque_materiais (id) ON DELETE SET NULL ON UPDATE CASCADE,
  desc TEXT NOT NULL DEFAULT '',
  desc_original TEXT NOT NULL DEFAULT '',
  categoria TEXT NOT NULL DEFAULT '',
  un TEXT NOT NULL DEFAULT 'UN',
  qtd REAL NOT NULL DEFAULT 0,
  extra_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS estoque_cotacao_alocacoes (
  material_id INTEGER NOT NULL REFERENCES estoque_materiais (id) ON DELETE CASCADE ON UPDATE CASCADE,
  fornecedor_id TEXT NOT NULL REFERENCES estoque_fornecedores (id) ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY (material_id, fornecedor_id)
);

-- ---------------------------------------------------------------------
-- Versão do esquema (documental; não é usada para controle automático)
-- ---------------------------------------------------------------------
INSERT INTO meta (chave, valor) VALUES ('schema.app', '6') ON CONFLICT (chave) DO NOTHING;
INSERT INTO meta (chave, valor) VALUES ('schema.estoque', '1.6.0') ON CONFLICT (chave) DO NOTHING;
INSERT INTO meta (chave, valor) VALUES ('app.versao', '3.13.0') ON CONFLICT (chave) DO NOTHING;
