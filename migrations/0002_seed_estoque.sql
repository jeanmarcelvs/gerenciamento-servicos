-- =====================================================================
-- 0002_seed_estoque.sql — Catálogo inicial de estoque (OPCIONAL)
-- ---------------------------------------------------------------------
-- Gerado a partir de public/estoque/data/estoque_inicial.json
-- (schemaVersion 1.2.0, 35 materiais, 8 categorias, 6 unidades).
--
-- Use apenas se quiser que o banco já suba com o catálogo inicial.
-- É IDEMPOTENTE (INSERT OR IGNORE): rodar de novo não duplica nem
-- sobrescreve alterações feitas no banco.
-- =====================================================================

-- Categorias
INSERT OR IGNORE INTO estoque_categorias (nome) VALUES ('Infraestrutura');
INSERT OR IGNORE INTO estoque_categorias (nome) VALUES ('Cabos');
INSERT OR IGNORE INTO estoque_categorias (nome) VALUES ('Proteção');
INSERT OR IGNORE INTO estoque_categorias (nome) VALUES ('Fixação');
INSERT OR IGNORE INTO estoque_categorias (nome) VALUES ('Ferramental');
INSERT OR IGNORE INTO estoque_categorias (nome) VALUES ('Aterramento');
INSERT OR IGNORE INTO estoque_categorias (nome) VALUES ('Consumíveis');
INSERT OR IGNORE INTO estoque_categorias (nome) VALUES ('Outros');

-- Unidades
INSERT OR IGNORE INTO estoque_unidades (sigla, nome) VALUES ('UN', 'Unidade');
INSERT OR IGNORE INTO estoque_unidades (sigla, nome) VALUES ('MT', 'Metro');
INSERT OR IGNORE INTO estoque_unidades (sigla, nome) VALUES ('PC', 'Peça');
INSERT OR IGNORE INTO estoque_unidades (sigla, nome) VALUES ('PCT', 'Pacote');
INSERT OR IGNORE INTO estoque_unidades (sigla, nome) VALUES ('CX', 'Caixa');
INSERT OR IGNORE INTO estoque_unidades (sigla, nome) VALUES ('RL', 'Rolo');

-- Materiais
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (1, 'Caixa Múltipla L Cinza Escura (Tramontina)', 'Infraestrutura', 'UN', 8.92, 2.0, 5.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (2, 'Conector Saída 1" Cinza Escuro (Tramontina)', 'Infraestrutura', 'UN', 2.69, 4.0, 10.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (3, 'Conector Saída 3/4" Cinza Escuro (Tramontina)', 'Infraestrutura', 'UN', 1.99, 9.0, 10.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (4, 'Luva Eletroduto Soldável 32mm Classe P (Tigre)', 'Infraestrutura', 'UN', 1.29, 12.0, 15.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (5, 'Luva Soldável Eletroduto 32mm (Amanco)', 'Infraestrutura', 'UN', 0.84, 3.0, 10.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (6, 'Luva Lisa 3/4" Condulete Top (Tigre)', 'Infraestrutura', 'UN', 10.63, 6.0, 10.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (7, 'Abraçadeira Chaveta 1" (Tramontina)', 'Fixação', 'UN', 5.2, 30.0, 20.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (8, 'Quadro de Distribuição Embutir/Sobrepor 6/8 Disjuntores Branco (Fame)', 'Proteção', 'UN', 107.79, 2.0, 2.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (9, 'Colher de Pedreiro 8" (Tramontina)', 'Ferramental', 'UN', 37.11, 1.0, 1.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (10, 'Desempenadeira Lisa 35x12cm (Fame)', 'Ferramental', 'UN', 57.57, 1.0, 1.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (11, 'Passa Fio c/ Alma de Aço 30 Metros (Foxlux)', 'Ferramental', 'UN', 31.53, 1.0, 1.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (12, 'Serra Copo Diamantada c/ Prolongador 35mm (Stamaco)', 'Ferramental', 'UN', 137.55, 1.0, 1.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (13, 'Serra Copo Diamantada c/ Prolongador 25mm (Stamaco)', 'Ferramental', 'UN', 72.45, 1.0, 1.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (14, 'Broca Escalonada para Metal 4 a 32mm (Stamaco)', 'Ferramental', 'UN', 61.57, 1.0, 1.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (15, 'Estilete 18mm ES180 (Vonder)', 'Ferramental', 'UN', 26.34, 1.0, 2.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (16, 'Lanterna LED Holofote TLL 15 Recarregável (Taschibra)', 'Ferramental', 'UN', 132.6, 1.0, 1.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (17, 'Disjuntor Trifásico 20A Curva C EZ9F33320 (Schneider)', 'Proteção', 'UN', 63.37, 1.0, 2.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (18, 'Disjuntor Monofásico 16A Curva C EZ9F33116 (Schneider)', 'Proteção', 'UN', 13.74, 1.0, 3.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (19, 'Disjuntor Monofásico 16A Curva C (Tramontina)', 'Proteção', 'UN', 9.49, 1.0, 3.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (20, 'Conector de Emenda 2 Polos 221-612 (WAGO)', 'Cabos', 'PC', 17.17, 1.0, 5.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (21, 'Conector de Emenda 5 Polos 221-415 (WAGO)', 'Cabos', 'PCT', 35.9, 2.0, 3.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (22, 'Fita Isolante 19mm x 20m UG FA ME (3M)', 'Consumíveis', 'UN', 10.29, 1.0, 5.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (23, 'Fita Dupla Face 25mm x 2m Fixa Forte Extrema (3M)', 'Consumíveis', 'UN', 43.9, 2.0, 2.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (24, 'Cabo Flexível 2,5mm² Azul 750V (SIL - Rolo 100m)', 'Cabos', 'RL', 259.9, 1.0, 1.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (25, 'Cabo Flexível 2,5mm² Preto 750V (SIL - Rolo 100m)', 'Cabos', 'RL', 259.9, 1.0, 1.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (26, 'Abraçadeira de Nylon Preta 2,5x200mm (Alumbra)', 'Fixação', 'PCT', 15.59, 1.0, 2.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (27, 'Abraçadeira de Nylon Preta 4,8x300mm (Alumbra)', 'Fixação', 'PCT', 47.9, 1.0, 2.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (28, 'Haste de Aterramento Aço Cobreado 1/2" x 1,50m', 'Aterramento', 'UN', 24.9, 5.0, 2.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (29, 'Caixa de Inspeção de Aterramento em PVC Cônica 30cm', 'Aterramento', 'UN', 4.97, 3.0, 2.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (30, 'Prensa-Cabo Nylon Rosca BSP 3/4" Preto IP68', 'Infraestrutura', 'UN', 4.25, 12.0, 10.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (31, 'Conector Reto para Eletroduto Rígido 3/4" (25mm) Preto', 'Infraestrutura', 'UN', 4.2, 15.0, 10.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (32, 'Terminal Tubular Pino 10,0mm² Isolado Longo', 'Cabos', 'UN', 0.4, 50.0, 20.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (33, 'Eletroduto Rígido PVC 3/4" (25mm) - Barra 3m', 'Infraestrutura', 'UN', 13.17, 25.0, 15.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (34, 'Abraçadeira Tipo D c/ Cunha p/ Eletroduto 3/4" Preto', 'Fixação', 'PC', 1.01, 100.0, 40.0);
INSERT OR IGNORE INTO estoque_materiais (id, desc, categoria, un, preco_unitario, qtd_estoque, qtd_minima) VALUES (35, 'Curva 90° PVC Rígido p/ Eletroduto 3/4" (25mm)', 'Infraestrutura', 'UN', 2.64, 20.0, 10.0);

-- Movimentações iniciais (normalmente vazio)

INSERT INTO meta (chave, valor) VALUES ('seed.estoque', '0002_seed_estoque.sql')
  ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor;
