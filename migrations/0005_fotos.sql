-- =====================================================================
-- 0005_fotos.sql — Metadados das fotos de serviços (arquivos no R2)
-- ---------------------------------------------------------------------
-- As imagens em si ficam no bucket R2 "gerenciamento-servicos-fotos"
-- (binding FOTOS). Esta tabela guarda apenas os metadados e a chave do
-- objeto no R2 (`chave`).
--
--   * id           TEXT (prefixo f_..., mesmo padrão dos demais ids do app)
--   * cliente_id   TEXT NOT NULL → clientes.id (obrigatório)
--   * tarefa_id    TEXT NULL     → cliente_tarefas.id (NULL = foto geral do
--                                  cliente/serviço, sem tarefa)
--   * chave        TEXT UNIQUE   → caminho do objeto no R2
--   * criado_em    TEXT          → ISO 8601 (UTC)
--
-- ON DELETE CASCADE remove apenas os metadados; o objeto no R2 deve ser
-- removido pela API (DELETE /api/fotos/:id). Exclusões em cascata de
-- cliente/tarefa feitas por outras rotas podem deixar objetos órfãos no R2
-- (ver INSTRUCOES-FOTOS.md, seção Limitações).
-- =====================================================================

CREATE TABLE IF NOT EXISTS fotos (
  id TEXT PRIMARY KEY,
  cliente_id TEXT NOT NULL REFERENCES clientes (id) ON DELETE CASCADE ON UPDATE CASCADE,
  tarefa_id TEXT REFERENCES cliente_tarefas (id) ON DELETE CASCADE ON UPDATE CASCADE,
  chave TEXT NOT NULL UNIQUE,
  nome_arquivo TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT '',
  tamanho INTEGER NOT NULL DEFAULT 0,
  descricao TEXT NOT NULL DEFAULT '',
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_fotos_cliente ON fotos (cliente_id);
CREATE INDEX IF NOT EXISTS idx_fotos_tarefa ON fotos (tarefa_id);

INSERT INTO meta (chave, valor) VALUES ('schema.fotos', '1')
  ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor;
