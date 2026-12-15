-- =====================================================================
-- 0006_usuarios.sql — Usuários, sessões, operação do eletricista,
--                    aprovações e expediente
-- ---------------------------------------------------------------------
-- * usuarios/sessoes: autenticação por login + sessão Bearer (7 dias).
--   Senha em PBKDF2-SHA256 (100.000 iterações, salt aleatório 16 bytes).
-- * Seed do gerente padrão: login "jeanmarcelvs", senha "18192320"
--   (hash pré-calculado compatível com WebCrypto do Worker; troque a senha
--   após o primeiro acesso).
-- * cliente_tarefas: colunas de início de operação registradas pelo servidor.
-- * fotos: coluna usuario_id (autor do upload).
-- * solicitacoes_inicio / solicitacoes_exclusao_foto: fluxo de aprovação.
-- * Expediente: chave "expediente.config" em meta (JSON).
-- =====================================================================

CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY,
  login TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL DEFAULT '',
  senha_hash TEXT NOT NULL,
  senha_salt TEXT NOT NULL,
  perfil TEXT NOT NULL DEFAULT 'eletricista',
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_usuarios_login ON usuarios (login);
CREATE INDEX IF NOT EXISTS idx_usuarios_perfil ON usuarios (perfil);

CREATE TABLE IF NOT EXISTS sessoes (
  token TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE ON UPDATE CASCADE,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  expira_em TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessoes_usuario ON sessoes (usuario_id);
CREATE INDEX IF NOT EXISTS idx_sessoes_expira ON sessoes (expira_em);

-- Início de operação registrado pelo servidor (eletricista).
ALTER TABLE cliente_tarefas ADD COLUMN inicio_operacao_em TEXT NOT NULL DEFAULT '';
ALTER TABLE cliente_tarefas ADD COLUMN inicio_operacao_por TEXT NOT NULL DEFAULT '';

-- Autor do upload da foto (NULL/vazio = foto anterior à autenticação).
ALTER TABLE fotos ADD COLUMN usuario_id TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS solicitacoes_inicio (
  id TEXT PRIMARY KEY,
  tarefa_id TEXT NOT NULL REFERENCES cliente_tarefas (id) ON DELETE CASCADE ON UPDATE CASCADE,
  cliente_id TEXT NOT NULL,
  usuario_id TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE ON UPDATE CASCADE,
  solicitado_em TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente',
  decidido_por TEXT NOT NULL DEFAULT '',
  decidido_em TEXT NOT NULL DEFAULT '',
  motivo TEXT NOT NULL DEFAULT '',
  observacao TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_solic_inicio_status ON solicitacoes_inicio (status);
CREATE INDEX IF NOT EXISTS idx_solic_inicio_tarefa ON solicitacoes_inicio (tarefa_id);
CREATE INDEX IF NOT EXISTS idx_solic_inicio_usuario ON solicitacoes_inicio (usuario_id);

CREATE TABLE IF NOT EXISTS solicitacoes_exclusao_foto (
  id TEXT PRIMARY KEY,
  foto_id TEXT NOT NULL,
  usuario_id TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE ON UPDATE CASCADE,
  solicitado_em TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendente',
  decidido_por TEXT NOT NULL DEFAULT '',
  decidido_em TEXT NOT NULL DEFAULT '',
  motivo TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_solic_foto_status ON solicitacoes_exclusao_foto (status);
CREATE INDEX IF NOT EXISTS idx_solic_foto_foto ON solicitacoes_exclusao_foto (foto_id);

-- Gerente padrão (senha 18192320; PBKDF2-SHA256, 100000 iterações, 32 bytes).
INSERT OR IGNORE INTO usuarios (id, login, nome, senha_hash, senha_salt, perfil, ativo, criado_em, atualizado_em)
VALUES (
  'u_gerente_padrao',
  'jeanmarcelvs',
  'Jean Marcel',
  '94bf023ed1b76c4a9c35dcc5430d07854067da61431130c8adeb4830e84b549a',
  '09381282f4198223c7f23d538f0520e7',
  'gerente',
  1,
  '2026-12-15T00:00:00.000Z',
  '2026-12-15T00:00:00.000Z'
);

-- Expediente padrão: seg–sex 08:00–18:00 (America/Fortaleza, UTC-03:00),
-- sábado/domingo desativados; aprovação de início vale 120 minutos.
INSERT OR IGNORE INTO meta (chave, valor) VALUES ('expediente.config',
  '{"timezone":"America/Fortaleza","inicio":"08:00","fim":"18:00","diasSemana":{"0":false,"1":true,"2":true,"3":true,"4":true,"5":true,"6":false},"validadeAprovacaoMinutos":120}')
  ON CONFLICT (chave) DO NOTHING;

INSERT INTO meta (chave, valor) VALUES ('schema.usuarios', '1')
  ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor;
