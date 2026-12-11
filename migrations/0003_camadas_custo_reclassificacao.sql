-- =====================================================================
-- 0003 — Custo médio por camadas + reclassificação auditável de contagens
-- ---------------------------------------------------------------------
-- Este arquivo é aplicado UMA vez por banco pelo ledger de migrations do
-- Wrangler. Para reaplicar em um banco que já recebeu estas colunas, use
-- `node scripts/migrar-v7.mjs` (ele verifica PRAGMA table_info e só executa
-- o que falta, de forma idempotente).
--
-- Nada aqui altera quantidade, saldo ou valor de movimentações existentes.
-- =====================================================================

-- A) Camadas de custo: uma linha por entrada (nota fiscal / compra).
--    `quantidade_restante` é reduzida pelas saídas (FIFO). Camada com
--    restante 0 tem peso zero no custo médio. `ciclo` isola o ciclo atual:
--    quando o saldo zera, o ciclo fecha e as camadas antigas deixam de pesar.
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
);

CREATE INDEX IF NOT EXISTS idx_camadas_material ON estoque_camadas_custo (material_id, ciclo);
CREATE INDEX IF NOT EXISTS idx_camadas_data ON estoque_camadas_custo (data);

-- B) Ciclo de custo no cadastro do material.
ALTER TABLE estoque_materiais ADD COLUMN ciclo_custo INTEGER NOT NULL DEFAULT 1;
ALTER TABLE estoque_materiais ADD COLUMN ciclo_fechado_em TEXT NOT NULL DEFAULT '';
ALTER TABLE estoque_materiais ADD COLUMN preco_anterior REAL NOT NULL DEFAULT 0;
ALTER TABLE estoque_materiais ADD COLUMN custo_medio_em TEXT NOT NULL DEFAULT '';

-- C) Reclassificação de ENTRADA sem vínculo (contagem) para AJUSTE.
--    `tipo` continua sendo o tipo efetivo; as colunas preservam a auditoria
--    e permitem desfazer sem apagar o lançamento.
ALTER TABLE estoque_movimentacoes ADD COLUMN tipo_original TEXT NOT NULL DEFAULT '';
ALTER TABLE estoque_movimentacoes ADD COLUMN reclassificado_em TEXT NOT NULL DEFAULT '';
ALTER TABLE estoque_movimentacoes ADD COLUMN reclassificado_motivo TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_mov_tipo_original ON estoque_movimentacoes (tipo_original);

-- D) Quantidade comprada no histórico de preços por fornecedor.
--    Registros antigos ficam com 0 e não entram na média até nova entrada.
ALTER TABLE estoque_precos_fornecedor ADD COLUMN quantidade REAL NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_precos_material_data ON estoque_precos_fornecedor (material_id, data);

INSERT INTO meta (chave, valor) VALUES ('schema.estoque', '1.7.0')
  ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor;
INSERT INTO meta (chave, valor) VALUES ('schema.camadasCusto', '1')
  ON CONFLICT (chave) DO NOTHING;
