/* =====================================================================
 * src/worker.js
 * Cloudflare Worker — API D1 + Static Assets
 * ---------------------------------------------------------------------
 * /api/*      → API JSON (CRUD + bootstrap + importação)
 * resto       → env.ASSETS.fetch(request)  (app estático em ./public)
 *
 * Sem autenticação por padrão (ver README-DEPLOY.md, seção Segurança).
 * Se a variável/segredo API_TOKEN existir, a API passa a exigir
 * "Authorization: Bearer <token>".
 * ===================================================================== */

import { json, respostaErro, tratarErros, HttpError } from './lib/http.js';
import { buscar, lerMeta } from './lib/db.js';
import {
  listarClientes, criarCliente, obterCliente, atualizarCliente, removerCliente,
  listarTarefasDoCliente, criarTarefa, carregarClientes
} from './api/clientes.js';
import { listarTarefas, obterTarefa, atualizarTarefa, removerTarefa } from './api/tarefas.js';
import {
  listarMateriais, criarMaterial, obterMaterial, atualizarMaterial, removerMaterial,
  listarMovimentacoes, criarMovimentacao, movimentacaoImutavel,
  listarCamadas, listarCandidatasReclassificacao, reclassificarContagem, desfazerReclassificacaoContagem,
  listarFornecedores, criarFornecedor, obterFornecedor, atualizarFornecedor, removerFornecedor,
  listarUnidades, criarUnidade, obterUnidade, atualizarUnidade, removerUnidade,
  listarCategorias, criarCategoria, obterCategoria, atualizarCategoria, removerCategoria,
  carregarEstoque
} from './api/estoque.js';
import { importar } from './api/importar.js';
import { criarFoto, listarFotos, servirArquivoFoto, removerFoto, solicitarExclusaoFoto } from './api/fotos.js';
import { previaResetMovimentacoes, resetarMovimentacoes } from './api/reset-estoque.js';
import { login, logout, me, resolverUsuario } from './api/auth.js';
import { listarUsuarios, criarUsuario, atualizarUsuario, removerUsuario } from './api/usuarios.js';
import {
  listarTarefasOperacao, iniciarTarefaOperacao, listarSolicitacoesOperacao, obterExpedienteOperacao
} from './api/operacao.js';
import {
  listarAprovacoes, decidirSolicitacaoInicio, decidirSolicitacaoFoto
} from './api/aprovacoes.js';
import { obterExpedienteHandler } from './api/expediente.js';

const APP_NOME = 'gerenciamento-servicos';

/** Confere o token opcional (só quando API_TOKEN está configurado). */
function autorizado(request, env) {
  const token = env && env.API_TOKEN;
  if (!token) return true;
  const cabecalho = request.headers.get('authorization') || '';
  return cabecalho === `Bearer ${token}`;
}

/* ---------------- Rotas ---------------- */
async function rotearApi(request, env, url) {
  const metodo = request.method === 'HEAD' ? 'GET' : request.method;
  /* Aceita tanto o binding "DB" (padrão do projeto) quanto o nome gerado
     pelo `wrangler d1 create` ("gerenciamento_servicos"). Normaliza em env.DB
     para que todos os módulos da API usem o mesmo nome. */
  if (!env.DB && env.gerenciamento_servicos) {
    try { env.DB = env.gerenciamento_servicos; } catch (_) {}
  }
  const db = env.DB;
  if (!db) {
    return respostaErro(500, 'Binding do D1 ausente. Configure d1_databases (binding: "DB") no wrangler.jsonc.');
  }
  const segmentos = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  // segmentos[0] === 'api'

  const req = metodo === request.method ? request : new Request(request, { method: metodo });
  const recurso = segmentos[1] || '';
  const id = segmentos[2] || '';
  const sub = segmentos[3] || '';
  const extra = segmentos[4] || '';

  /* ---- /api/health ---- */
  if (recurso === 'health' && !id) {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { Allow: 'GET' } });
    }
    if (req.method !== 'GET') return respostaErro(405, 'Use GET em /api/health.');
    return tratarErros(async () => {
      const linha = await buscar(db, 'SELECT 1 AS ok');
      return json({
        ok: !!linha,
        d1: linha ? 'ok' : 'indisponivel',
        app: APP_NOME,
        ambiente: env.APP_ENV || 'desconhecido',
        horario: new Date().toISOString()
      });
    });
  }

  /* ---- /api/auth (login é público; me/logout exigem sessão) ---- */
  if (recurso === 'auth' && id === 'login' && !sub) {
    return login(req, env);
  }

  const usuarioAtual = await resolverUsuario(req, env);
  if (!usuarioAtual) {
    return respostaErro(401, 'Não autenticado. Faça login para continuar.');
  }
  env.USUARIO_ATUAL = usuarioAtual;
  const ehGerente = usuarioAtual.perfil === 'gerente';

  if (recurso === 'auth' && id === 'me' && !sub) return me(req, env);
  if (recurso === 'auth' && id === 'logout' && !sub) return logout(req, env);

  /* ---- /api/usuarios (somente gerente) ---- */
  if (recurso === 'usuarios') {
    if (!ehGerente) return respostaErro(403, 'Acesso negado: somente o gerente pode gerenciar usuários.');
    if (!id) {
      if (req.method === 'GET') return listarUsuarios(req, env);
      if (req.method === 'POST') return criarUsuario(req, env);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, POST' } });
      return respostaErro(405, 'Métodos aceitos: GET, POST.');
    }
    if (req.method === 'PUT') return atualizarUsuario(req, env, id);
    if (req.method === 'DELETE') return removerUsuario(req, env, id);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'PUT, DELETE' } });
    return respostaErro(405, 'Métodos aceitos: PUT, DELETE.');
  }

  /* ---- /api/aprovacoes (somente gerente) ---- */
  if (recurso === 'aprovacoes') {
    if (!ehGerente) return respostaErro(403, 'Acesso negado: somente o gerente pode aprovar solicitações.');
    if (!id) {
      if (req.method === 'GET') return listarAprovacoes(req, env);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET' } });
      return respostaErro(405, 'Métodos aceitos: GET.');
    }
    if (id === 'inicio' && sub && (extra === 'aprovar' || extra === 'recusar')) {
      return decidirSolicitacaoInicio(req, env, sub, extra);
    }
    if (id === 'foto' && sub && (extra === 'aprovar' || extra === 'recusar')) {
      return decidirSolicitacaoFoto(req, env, sub, extra);
    }
    return respostaErro(404, 'Rota de aprovações não encontrada.');
  }

  /* ---- /api/expediente (somente gerente altera; leitura também) ---- */
  if (recurso === 'expediente') {
    if (!ehGerente) return respostaErro(403, 'Acesso negado: somente o gerente pode configurar o expediente.');
    return obterExpedienteHandler(req, env);
  }

  /* ---- /api/operacao (módulo do eletricista; gerente pode consultar) ---- */
  if (recurso === 'operacao') {
    if (id === 'tarefas' && !sub) {
      if (req.method === 'GET') return listarTarefasOperacao(req, env);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET' } });
      return respostaErro(405, 'Métodos aceitos: GET.');
    }
    if (id === 'tarefas' && sub && extra === 'iniciar') {
      return iniciarTarefaOperacao(req, env, sub);
    }
    if (id === 'solicitacoes' && !sub) {
      if (req.method === 'GET') return listarSolicitacoesOperacao(req, env);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET' } });
      return respostaErro(405, 'Métodos aceitos: GET.');
    }
    if (id === 'expediente' && !sub) {
      return obterExpedienteOperacao(req, env);
    }
    return respostaErro(404, 'Rota de operação não encontrada.');
  }

  /* ---- /api/fotos (gerente e eletricista; regras por perfil no módulo) ---- */
  if (recurso === 'fotos') {
    if (!id) {
      if (req.method === 'GET') return listarFotos(req, env);
      if (req.method === 'POST') return criarFoto(req, env);
      if (req.method === 'OPTIONS') return listarFotos(req, env);
      return respostaErro(405, 'Métodos aceitos: GET, POST.');
    }
    if (id && sub === 'arquivo' && !extra) {
      if (req.method === 'GET' || req.method === 'HEAD') return servirArquivoFoto(req, env, id);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET' } });
      return respostaErro(405, 'Métodos aceitos: GET.');
    }
    if (id && sub === 'solicitar-exclusao' && !extra) {
      if (req.method === 'POST') return solicitarExclusaoFoto(req, env, id);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'POST' } });
      return respostaErro(405, 'Métodos aceitos: POST.');
    }
    if (id && !sub) {
      if (req.method === 'DELETE') return removerFoto(req, env, id);
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'DELETE' } });
      return respostaErro(405, 'Métodos aceitos: DELETE.');
    }
    return respostaErro(404, 'Rota de fotos não encontrada.');
  }

  /* A partir daqui: somente gerente (bootstrap, clientes, tarefas, estoque...). */
  if (!ehGerente) {
    return respostaErro(403, 'Acesso negado: seu perfil (eletricista) não tem permissão para este recurso.');
  }

  /* ---- /api/bootstrap ---- */
  if (recurso === 'bootstrap' && !id) {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { Allow: 'GET' } });
    }
    if (req.method !== 'GET') return respostaErro(405, 'Use GET em /api/bootstrap.');
    return tratarErros(async () => {
      const [clientes, estoque, versaoApp, versaoDados] = await Promise.all([
        carregarClientes(db),
        carregarEstoque(db),
        lerMeta(db, 'app.versao', ''),
        lerMeta(db, 'schema.app', '')
      ]);
      return json({
        clientes,
        estoque,
        meta: {
          app: APP_NOME,
          ambiente: env.APP_ENV || '',
          versaoApp,
          versaoDados: Number(versaoDados) || 0,
          schemaEstoque: estoque.schemaVersion,
          geradoEm: new Date().toISOString()
        }
      });
    });
  }

  /* ---- /api/importar ---- */
  if (recurso === 'importar' && !id) {
    return importar(req, env);
  }

  /* ---- /api/clientes ---- */
  if (recurso === 'clientes') {
    if (!id) {
      if (req.method === 'GET') return listarClientes(req, env);
      if (req.method === 'POST') return criarCliente(req, env);
      if (req.method === 'OPTIONS') return listarClientes(req, env);
      return respostaErro(405, 'Métodos aceitos: GET, POST.');
    }
    if (id && !sub) {
      if (req.method === 'GET') return obterCliente(req, env, id);
      if (req.method === 'PUT') return atualizarCliente(req, env, id);
      if (req.method === 'DELETE') return removerCliente(req, env, id);
      if (req.method === 'OPTIONS') return obterCliente(req, env, id);
      return respostaErro(405, 'Métodos aceitos: GET, PUT, DELETE.');
    }
    if (id && sub === 'tarefas') {
      if (req.method === 'GET') return listarTarefasDoCliente(req, env, id);
      if (req.method === 'POST') return criarTarefa(req, env, id);
      if (req.method === 'OPTIONS') return listarTarefasDoCliente(req, env, id);
      return respostaErro(405, 'Métodos aceitos: GET, POST.');
    }
    return respostaErro(404, 'Rota de clientes não encontrada.');
  }

  /* ---- /api/tarefas ---- */
  if (recurso === 'tarefas') {
    if (!id) return listarTarefas(req, env);
    if (req.method === 'GET') return obterTarefa(req, env, id);
    if (req.method === 'PUT') return atualizarTarefa(req, env, id);
    if (req.method === 'DELETE') return removerTarefa(req, env, id);
    if (req.method === 'OPTIONS') return obterTarefa(req, env, id);
    return respostaErro(405, 'Métodos aceitos: GET, PUT, DELETE.');
  }

  /* ---- /api/estoque/... ---- */
  if (recurso === 'estoque') {
    const area = id;
    const chave = sub;
    const sub2 = segmentos[4] || '';
    const sub3 = segmentos[5] || '';

    if (!area) return respostaErro(404, 'Informe o recurso de estoque: materiais, movimentacoes, fornecedores, unidades ou categorias.');

    if (area === 'materiais') {
      if (!chave) {
        if (req.method === 'GET') return listarMateriais(req, env);
        if (req.method === 'POST') return criarMaterial(req, env);
        if (req.method === 'OPTIONS') return listarMateriais(req, env);
        return respostaErro(405, 'Métodos aceitos: GET, POST.');
      }
      if (req.method === 'GET') return obterMaterial(req, env, chave);
      if (req.method === 'PUT') return atualizarMaterial(req, env, chave);
      if (req.method === 'DELETE') return removerMaterial(req, env, chave);
      if (req.method === 'OPTIONS') return obterMaterial(req, env, chave);
      return respostaErro(405, 'Métodos aceitos: GET, PUT, DELETE.');
    }

    /* Reset seguro das movimentações (senha + frase + justificativa). */
    if (area === 'reset-movimentacoes') {
      if (!chave) {
        if (req.method === 'GET') return previaResetMovimentacoes(req, env);
        if (req.method === 'POST') return resetarMovimentacoes(req, env);
        if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, POST' } });
        return respostaErro(405, 'Métodos aceitos: GET, POST.');
      }
      return respostaErro(404, 'Rota de reset não encontrada.');
    }

    if (area === 'camadas') {
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET' } });
      if (req.method !== 'GET') return respostaErro(405, 'Use GET em /api/estoque/camadas.');
      return listarCamadas(req, env);
    }

    if (area === 'movimentacoes') {
      if (!chave) {
        if (req.method === 'GET') {
          const url = new URL(req.url);
          if ((url.searchParams.get('reclassificar') || '') === 'contagens') {
            return listarCandidatasReclassificacao(req, env);
          }
          return listarMovimentacoes(req, env);
        }
        if (req.method === 'POST') return criarMovimentacao(req, env);
        if (req.method === 'OPTIONS') return listarMovimentacoes(req, env);
        return respostaErro(405, 'Métodos aceitos: GET, POST.');
      }
      /* POST /api/estoque/movimentacoes/:id/reclassificar
         POST /api/estoque/movimentacoes/:id/reclassificar/desfazer */
      if (sub2 === 'reclassificar' && sub3 === 'desfazer') {
        return desfazerReclassificacaoContagem(req, env, chave);
      }
      if (sub2 === 'reclassificar') {
        return reclassificarContagem(req, env, chave);
      }
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { Allow: 'GET, POST' } });
      return movimentacaoImutavel(req, env);
    }

    if (area === 'fornecedores') {
      if (!chave) {
        if (req.method === 'GET') return listarFornecedores(req, env);
        if (req.method === 'POST') return criarFornecedor(req, env);
        if (req.method === 'OPTIONS') return listarFornecedores(req, env);
        return respostaErro(405, 'Métodos aceitos: GET, POST.');
      }
      if (req.method === 'GET') return obterFornecedor(req, env, chave);
      if (req.method === 'PUT') return atualizarFornecedor(req, env, chave);
      if (req.method === 'DELETE') return removerFornecedor(req, env, chave);
      if (req.method === 'OPTIONS') return obterFornecedor(req, env, chave);
      return respostaErro(405, 'Métodos aceitos: GET, PUT, DELETE.');
    }

    if (area === 'unidades') {
      if (!chave) {
        if (req.method === 'GET') return listarUnidades(req, env);
        if (req.method === 'POST') return criarUnidade(req, env);
        if (req.method === 'OPTIONS') return listarUnidades(req, env);
        return respostaErro(405, 'Métodos aceitos: GET, POST.');
      }
      if (req.method === 'GET') return obterUnidade(req, env, chave);
      if (req.method === 'PUT') return atualizarUnidade(req, env, chave);
      if (req.method === 'DELETE') return removerUnidade(req, env, chave);
      if (req.method === 'OPTIONS') return obterUnidade(req, env, chave);
      return respostaErro(405, 'Métodos aceitos: GET, PUT, DELETE.');
    }

    if (area === 'categorias') {
      if (!chave) {
        if (req.method === 'GET') return listarCategorias(req, env);
        if (req.method === 'POST') return criarCategoria(req, env);
        if (req.method === 'OPTIONS') return listarCategorias(req, env);
        return respostaErro(405, 'Métodos aceitos: GET, POST.');
      }
      // Categorias podem ter nome com "/"? Não — o nome vem em um único segmento.
      const nome = sub2 ? `${chave}/${sub2}` : chave;
      if (req.method === 'GET') return obterCategoria(req, env, nome);
      if (req.method === 'PUT') return atualizarCategoria(req, env, nome);
      if (req.method === 'DELETE') return removerCategoria(req, env, nome);
      if (req.method === 'OPTIONS') return obterCategoria(req, env, nome);
      return respostaErro(405, 'Métodos aceitos: GET, PUT, DELETE.');
    }

    return respostaErro(404, 'Recurso de estoque não encontrado.');
  }

  return respostaErro(404, 'Rota de API não encontrada.');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await rotearApi(request, env, url);
      } catch (erro) {
        if (erro instanceof HttpError) {
          return respostaErro(erro.status, erro.message, erro.detalhes);
        }
        console.error('Falha não tratada na API:', erro && (erro.stack || erro.message || erro));
        return respostaErro(500, 'Erro interno no servidor.');
      }
    }

    // Todo o resto é o app estático (index.html, /estoque/, /js/, /css/...).
    return env.ASSETS.fetch(request);
  }
};
