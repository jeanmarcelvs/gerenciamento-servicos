-- =====================================================================
-- 0004 — Reset seguro das movimentações de estoque (D1)
-- ---------------------------------------------------------------------
-- Cria a auditoria do reset e guarda a credencial de autorização.
--
-- A autorização é feita no Worker: a senha precisa ser exatamente 18192320.
-- Este arquivo cria apenas a tabela de auditoria do reset.
-- =====================================================================

CREATE TABLE IF NOT EXISTS estoque_reset_auditoria (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  em TEXT NOT NULL DEFAULT (datetime('now')),
  justificativa TEXT NOT NULL DEFAULT '',
  movimentacoes_removidas INTEGER NOT NULL DEFAULT 0,
  camadas_removidas INTEGER NOT NULL DEFAULT 0,
  materiais_zerados INTEGER NOT NULL DEFAULT 0,
  origem TEXT NOT NULL DEFAULT 'api',
  detalhes_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_reset_auditoria_em ON estoque_reset_auditoria (em);

-- A senha de autorização do reset é fixa no Worker (18192320) e não é
-- gravada no banco. Este arquivo cria apenas a trilha de auditoria.
INSERT INTO meta (chave, valor) VALUES ('schema.estoque', '1.8.0')
  ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor;
