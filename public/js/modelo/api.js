/* =====================================================================
 * public/js/modelo/api.js
 * Cliente REST do Cloudflare D1 (pronto para uso futuro)
 * ---------------------------------------------------------------------
 * NÃO é carregado pelo index.html atual e NÃO substitui a persistência em
 * localStorage. É a ponte pronta para quando o app for ligado à API do Worker.
 *
 * Uso típico (console do navegador ou novo bootstrap assíncrono):
 *   const clientes = await ApiD1.carregar();
 *   await ApiD1.salvar(clientes);
 *   const estoque = await ApiD1.estoque.carregar();
 *   await ApiD1.estoque.salvar(estoque);
 *
 * Formato dos dados: idêntico ao localStorage (clientes com tasks/history/
 * observations e o objeto de estoque com materiais/movimentacoes/cotacao...).
 * ===================================================================== */
(function () {
  'use strict';

  const config = window.APP_CONFIG || {};
  const BASE = (config.apiBase || '/api').replace(/\/$/, '');
  const TIMEOUT = Number(config.timeoutMs) || 15000;

  /** Erro de API com status HTTP e mensagem em português vinda do Worker. */
  function ApiError(mensagem, status, detalhes) {
    const erro = new Error(mensagem);
    erro.name = 'ApiError';
    erro.status = status;
    erro.detalhes = detalhes || null;
    return erro;
  }

  /** fetch com timeout, JSON e tratamento de erro padronizado.
   *  `opcoes.timeoutMs` permite um limite diferente (ex.: bootstrap curto). */
  async function requisicao(caminho, opcoes) {
    const opts = opcoes || {};
    const limite = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : TIMEOUT;
    const controlador = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controlador
      ? setTimeout(function () { controlador.abort(); }, limite)
      : null;

    const ehFormData = typeof FormData !== 'undefined' && opts.body instanceof FormData;
    let tokenAuth = config.apiToken || '';
    if (!tokenAuth) {
      try { tokenAuth = window.localStorage.getItem('auth_token_v1') || ''; } catch (_) {}
    }
    const cabecalhos = Object.assign(
      { Accept: 'application/json' },
      opts.body && !ehFormData ? { 'Content-Type': 'application/json' } : {},
      tokenAuth ? { Authorization: 'Bearer ' + tokenAuth } : {},
      opts.headers || {}
    );

    if (config.logRequisicoes && window.console) {
      console.debug('[ApiD1]', (opts.method || 'GET'), BASE + caminho);
    }

    let resposta;
    try {
      resposta = await fetch(BASE + caminho, {
        method: opts.method || 'GET',
        headers: cabecalhos,
        body: opts.body === undefined ? undefined : (ehFormData ? opts.body : JSON.stringify(opts.body)),
        signal: controlador ? controlador.signal : undefined,
        cache: 'no-store'
      });
    } catch (erro) {
      if (erro && erro.name === 'AbortError') {
        throw ApiError('A requisição demorou mais de ' + Math.round(limite / 1000) + 's. Verifique a conexão e tente novamente.', 0);
      }
      throw ApiError('Não foi possível conectar à API. Verifique se o Worker está no ar.', 0);
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (resposta.status === 204) return null;

    const tipo = resposta.headers.get('content-type') || '';
    const corpo = tipo.indexOf('application/json') >= 0 ? await resposta.json() : await resposta.text();

    if (!resposta.ok) {
      const mensagem = corpo && corpo.erro
        ? corpo.erro
        : 'Falha na API (HTTP ' + resposta.status + ').';
      throw ApiError(mensagem, resposta.status, corpo && corpo.detalhes);
    }
    return corpo;
  }

  /** Executa promessas com limite de concorrência (evita 50 PUTs simultâneos). */
  async function emLotes(itens, limite, tarefa) {
    const resultados = [];
    let indice = 0;
    async function trabalhador() {
      while (indice < itens.length) {
        const atual = indice++;
        resultados[atual] = await tarefa(itens[atual], atual);
      }
    }
    const trabalhadores = [];
    for (let i = 0; i < Math.min(limite, itens.length); i++) trabalhadores.push(trabalhador());
    await Promise.all(trabalhadores);
    return resultados;
  }

  const ApiD1 = {
    ApiError: ApiError,

    config: {
      base: BASE,
      timeoutMs: TIMEOUT
    },

    /** Acesso genérico (usado pela camada de sincronização). */
    requisicao: function (caminho, opcoes) {
      return requisicao(caminho, opcoes);
    },

    /** GET /api/health */
    async health() {
      return requisicao('/health');
    },

    /** GET /api/bootstrap completo: { clientes, estoque, meta }.
     *  `opcoes.timeoutMs` permite o timeout curto da abertura do app. */
    async carregarTudo(opcoes) {
      const resposta = await requisicao('/bootstrap', { timeoutMs: opcoes && opcoes.timeoutMs });
      return {
        clientes: (resposta && resposta.clientes) || [],
        estoque: (resposta && resposta.estoque) || null,
        meta: (resposta && resposta.meta) || {}
      };
    },

    /** Lista de clientes no mesmo formato do localStorage. */
    async carregar() {
      const tudo = await this.carregarTudo();
      return tudo.clientes;
    },

    /**
     * Salva a lista completa de clientes (PUT por item; cria os que não existirem).
     * Devolve { ok, salvos, erros } — não interrompe no primeiro erro.
     */
    async salvar(clientes) {
      const lista = Array.isArray(clientes) ? clientes : [];
      const erros = [];
      let salvos = 0;

      await emLotes(lista, 4, async function (cliente) {
        if (!cliente || !cliente.id) {
          erros.push({ id: null, erro: 'Cadastro sem id foi ignorado.' });
          return;
        }
        try {
          await requisicao('/clientes/' + encodeURIComponent(cliente.id), {
            method: 'PUT',
            body: cliente
          });
          salvos += 1;
        } catch (erro) {
          erros.push({ id: cliente.id, erro: erro.message, status: erro.status });
        }
      });

      return { ok: erros.length === 0, salvos: salvos, erros: erros };
    },

    /** Remove um cadastro (e tarefas/históricos em cascata). */
    async remover(clienteId) {
      return requisicao('/clientes/' + encodeURIComponent(clienteId), { method: 'DELETE' });
    },

    /** Envia um backup completo para POST /api/importar. */
    async importar(dados) {
      return requisicao('/importar', { method: 'POST', body: dados });
    },

    /** Fotos de serviços (metadados no D1, arquivos no R2).
     *  Não são guardadas no localStorage nem no JSON de clientes. */
    fotos: {
      /** URL absoluta/relativa do arquivo da foto para uso em <img src>. */
      urlArquivo(foto) {
        const id = foto && typeof foto === 'object' ? foto.id : foto;
        const token = config.apiToken || (function () {
          try { return window.localStorage.getItem('auth_token_v1') || ''; } catch (_) { return ''; }
        })();
        const sufixo = token ? ('?access_token=' + encodeURIComponent(token)) : '';
        return BASE + '/fotos/' + encodeURIComponent(id) + '/arquivo' + sufixo;
      },

      /** Lista fotos do cliente. tarefaId null/'' => fotos gerais (tarefa_id IS NULL).
       *  tarefaId undefined => todas as fotos do cliente. */
      async listar(clienteId, tarefaId) {
        const partes = [];
        if (clienteId) partes.push('clienteId=' + encodeURIComponent(clienteId));
        if (tarefaId !== undefined) {
          const valor = tarefaId === null || tarefaId === '' ? 'null' : String(tarefaId);
          partes.push('tarefaId=' + encodeURIComponent(valor));
        }
        const query = partes.length ? '?' + partes.join('&') : '';
        const resposta = await requisicao('/fotos' + query, { timeoutMs: 30000 });
        return (resposta && resposta.fotos) || [];
      },

      /** Envia uma imagem via multipart/form-data (sem definir Content-Type manualmente).
       *  dados = { clienteId, tarefaId?, descricao?, arquivo } */
      async enviar(dados) {
        const d = dados || {};
        if (!d.arquivo) throw ApiError('Selecione uma imagem para enviar.', 400);
        const form = new FormData();
        form.append('arquivo', d.arquivo, d.arquivo.name || 'foto');
        form.append('clienteId', d.clienteId || '');
        if (d.tarefaId) form.append('tarefaId', d.tarefaId);
        if (d.descricao) form.append('descricao', d.descricao);
        return requisicao('/fotos', { method: 'POST', body: form, timeoutMs: 60000 });
      },

      /** Remove a foto (R2 + D1). */
      async excluir(id) {
        return requisicao('/fotos/' + encodeURIComponent(id), { method: 'DELETE' });
      }
    },

    /** Operações de estoque (mesmo objeto do localStorage). */
    estoque: {
      /** Carrega o objeto de estoque completo. */
      async carregar() {
        const tudo = await ApiD1.carregarTudo();
        return tudo.estoque;
      },

      /**
       * Salva o objeto de estoque inteiro via /api/importar.
       * Idempotente: materiais/fornecedores/movimentações são UPSERT por id.
       */
      async salvar(estoque) {
        return ApiD1.importar({ estoque: estoque });
      },

      async listarMateriais() {
        const resposta = await requisicao('/estoque/materiais');
        return (resposta && resposta.materiais) || [];
      },

      async criarMaterial(material) {
        return requisicao('/estoque/materiais', { method: 'POST', body: material });
      },

      async atualizarMaterial(material) {
        if (!material || !material.id) throw ApiError('Material sem id.', 400);
        return requisicao('/estoque/materiais/' + encodeURIComponent(material.id), {
          method: 'PUT',
          body: material
        });
      },

      async removerMaterial(id) {
        return requisicao('/estoque/materiais/' + encodeURIComponent(id), { method: 'DELETE' });
      },

      /** Movimentações são histórico: só listar e registrar. */
      async listarMovimentacoes(filtros) {
        const f = filtros || {};
        const partes = [];
        if (f.materialId) partes.push('materialId=' + encodeURIComponent(f.materialId));
        if (f.tipo) partes.push('tipo=' + encodeURIComponent(f.tipo));
        if (f.limite) partes.push('limite=' + encodeURIComponent(f.limite));
        const query = partes.length ? '?' + partes.join('&') : '';
        const resposta = await requisicao('/estoque/movimentacoes' + query);
        return (resposta && resposta.movimentacoes) || [];
      },

      async registrarMovimentacao(movimentacao) {
        return requisicao('/estoque/movimentacoes', { method: 'POST', body: movimentacao });
      },

      async listarFornecedores() {
        const resposta = await requisicao('/estoque/fornecedores');
        return (resposta && resposta.fornecedores) || [];
      },

      async criarFornecedor(fornecedor) {
        return requisicao('/estoque/fornecedores', { method: 'POST', body: fornecedor });
      },

      async atualizarFornecedor(fornecedor) {
        if (!fornecedor || !fornecedor.id) throw ApiError('Fornecedor sem id.', 400);
        return requisicao('/estoque/fornecedores/' + encodeURIComponent(fornecedor.id), {
          method: 'PUT',
          body: fornecedor
        });
      },

      async removerFornecedor(id) {
        return requisicao('/estoque/fornecedores/' + encodeURIComponent(id), { method: 'DELETE' });
      },

      async listarCategorias() {
        const resposta = await requisicao('/estoque/categorias');
        return (resposta && resposta.categorias) || [];
      },

      async criarCategoria(nome) {
        return requisicao('/estoque/categorias', { method: 'POST', body: { nome: nome } });
      },

      async atualizarCategoria(nome, novoNome) {
        return requisicao('/estoque/categorias/' + encodeURIComponent(nome), {
          method: 'PUT',
          body: { nome: novoNome }
        });
      },

      async removerCategoria(nome) {
        return requisicao('/estoque/categorias/' + encodeURIComponent(nome), { method: 'DELETE' });
      },

      async listarUnidades() {
        const resposta = await requisicao('/estoque/unidades');
        return (resposta && resposta.unidades) || [];
      },

      async criarUnidade(sigla, nome) {
        return requisicao('/estoque/unidades', { method: 'POST', body: { sigla: sigla, nome: nome } });
      },

      async atualizarUnidade(sigla, novaSigla, nome) {
        return requisicao('/estoque/unidades/' + encodeURIComponent(sigla), {
          method: 'PUT',
          body: { sigla: novaSigla, nome: nome }
        });
      },

      async removerUnidade(sigla) {
        return requisicao('/estoque/unidades/' + encodeURIComponent(sigla), { method: 'DELETE' });
      }
    }
  };

  window.ApiD1 = ApiD1;
})();
