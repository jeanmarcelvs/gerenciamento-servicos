/* =====================================================================
 * js/controlador/aplicacao.js
 * Controlador — inicialização
 * ---------------------------------------------------------------------
 * Última camada a carregar. Faz quatro coisas:
 *
 *  1. monta os templates de markup (modais e tela de gerenciamento);
 *  2. resolve a fonte de dados da abertura (D1 → cache local), SEM depender
 *     de a gravação no localStorage funcionar;
 *  3. faz o primeiro render com o que foi obtido (nunca deixa a tela vazia
 *     em silêncio);
 *  4. expõe em window as funções chamadas pelos handlers inline do HTML.
 *
 * Regra de ouro desta camada: os dados do /api/bootstrap são renderizados
 * DIRETAMENTE. O localStorage é cache/emergência, não pré-requisito.
 * ===================================================================== */
(() => {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* Dependências resolvidas de forma tolerante                          */
  /* ------------------------------------------------------------------ */
  /* Se um arquivo novo falhar ao carregar, a aplicação ainda inicializa e
     mostra o motivo na tela — em vez de morrer num ReferenceError silencioso
     (que era o comportamento antigo: `const { ... } = Armazenamento` no topo). */
  const M = {};
  try { M.Constantes = Constantes; } catch (_) {}
  try { M.Estado = Estado; } catch (_) {}
  try { M.Util = Util; } catch (_) {}
  try { M.Modelo = Modelo; } catch (_) {}
  try { M.Armazenamento = Armazenamento; } catch (_) {}
  try { M.EstoqueIntegracao = EstoqueIntegracao; } catch (_) {}
  try { M.Visao = Visao; } catch (_) {}
  try { M.Controlador = Controlador; } catch (_) {}

  const MODULOS_ESPERADOS = [
    ['Constantes', M.Constantes], ['Estado', M.Estado], ['Util', M.Util],
    ['Modelo', M.Modelo], ['Armazenamento', M.Armazenamento],
    ['EstoqueIntegracao', M.EstoqueIntegracao], ['Visao', M.Visao],
    ['Controlador', M.Controlador]
  ];

  /* ------------------------------------------------------------------ */
  /* Aviso visível (faixa no topo) — nunca tela vazia em silêncio        */
  /* ------------------------------------------------------------------ */
  const ID_AVISO = 'sync-aviso';

  function elementoAviso() {
    let aviso = document.getElementById(ID_AVISO);
    if (aviso) return aviso;
    aviso = document.createElement('div');
    aviso.id = ID_AVISO;
    aviso.className = 'sync-aviso';
    aviso.setAttribute('role', 'status');
    aviso.setAttribute('aria-live', 'polite');
    const cabecalho = document.querySelector('.app-topbar') || document.querySelector('header') || document.body;
    if (cabecalho && cabecalho.parentNode) cabecalho.parentNode.insertBefore(aviso, cabecalho.nextSibling);
    else document.body.insertBefore(aviso, document.body.firstChild);
    return aviso;
  }

  /** tipo: 'info' | 'aviso' | 'erro' */
  function avisar(mensagem, tipo) {
    // A visão de sincronização tem a versão "oficial" (com botão de recarregar).
    if (typeof window.avisarFonteDeDados === 'function') {
      try { window.avisarFonteDeDados(mensagem, tipo); return; } catch (_) {}
    }
    try {
      const aviso = elementoAviso();
      if (!mensagem) { aviso.classList.add('hidden'); aviso.textContent = ''; return; }
      aviso.className = 'sync-aviso sync-aviso-' + (tipo || 'info');
      aviso.textContent = mensagem;
    } catch (_) {}
  }

  /* ------------------------------------------------------------------ */
  /* Templates de markup                                                */
  /* ------------------------------------------------------------------ */
  let templatesMontados = false;

  function montarTemplates() {
    if (templatesMontados) return;
    const templates = M.Visao && Array.isArray(M.Visao.templates) ? M.Visao.templates : [];
    if (!templates.length) {
      console.error('[templates] Visao.templates indisponível: a camada de visão não carregou.');
      return;
    }
    templates.forEach(template => {
      const alvo = document.querySelector(template.alvo);
      if (!alvo) {
        console.error(`[templates] Alvo "${template.alvo}" do template "${template.id}" não existe no index.html.`);
        return;
      }
      if (template.modo === 'innerHTML') alvo.innerHTML = template.html;
      else alvo.insertAdjacentHTML('beforeend', template.html);
    });
    templatesMontados = true;
  }

  /* ------------------------------------------------------------------ */
  /* Fonte de dados da abertura                                         */
  /* ------------------------------------------------------------------ */
  /** GET /api/bootstrap direto no Worker: não depende de window.Sincronizacao. */
  async function buscarBootstrapDireto(cfg) {
    const base = String((cfg && cfg.apiBase) || '/api').replace(/\/$/, '');
    const limite = Math.max(10000, Number(cfg && cfg.timeoutMs) || 15000);
    const controlador = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controlador ? setTimeout(() => controlador.abort(), limite) : null;
    try {
      const tokenAuth = (cfg && cfg.apiToken) || (function () {
        try { return window.localStorage.getItem('auth_token_v1') || ''; } catch (_) { return ''; }
      })();
      const resposta = await fetch(base + '/bootstrap', {
        headers: Object.assign({ Accept: 'application/json' }, tokenAuth ? { Authorization: 'Bearer ' + tokenAuth } : {}),
        cache: 'no-store',
        signal: controlador ? controlador.signal : undefined
      });
      if (!resposta.ok) {
        const erro = new Error('HTTP ' + resposta.status);
        erro.status = resposta.status;
        throw erro;
      }
      const dados = await resposta.json();
      return {
        modo: 'd1', ok: true, direto: true,
        clientes: Array.isArray(dados && dados.clientes) ? dados.clientes : [],
        estoque: (dados && dados.estoque) || null,
        meta: (dados && dados.meta) || {}
      };
    } catch (erro) {
      const expirou = erro && erro.name === 'AbortError';
      return {
        modo: 'cache', ok: false, direto: true,
        erro: expirou ? `tempo esgotado (${Math.round(limite / 1000)}s)` : (erro && erro.message) || String(erro),
        status: (erro && erro.status) || 0
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function normalizarLista(lista) {
    const sane = M.Modelo && typeof M.Modelo.sanearListaRegistros === 'function'
      ? M.Modelo.sanearListaRegistros
      : (l) => (Array.isArray(l) ? l : []);
    try { return sane(Array.isArray(lista) ? lista : []); } catch (erro) {
      console.error('[boot] Falha ao sanear a lista de cadastros:', erro);
      return Array.isArray(lista) ? lista : [];
    }
  }

  function lerCache() {
    if (!M.Armazenamento || typeof M.Armazenamento.carregarDadosArmazenados !== 'function') {
      return { lista: [], origem: 'indisponivel' };
    }
    try {
      const cache = M.Armazenamento.carregarDadosArmazenados();
      return { lista: Array.isArray(cache.lista) ? cache.lista : [], origem: cache.origem || 'vazio' };
    } catch (erro) {
      console.warn('[boot] Cache local ilegível:', erro);
      return { lista: [], origem: 'erro' };
    }
  }

  /** Escolhe o que vai para a tela: D1 > cache local > vazio. */
  function escolherFonte(bootstrap, cache) {
    const doD1 = bootstrap && bootstrap.ok && Array.isArray(bootstrap.clientes) ? bootstrap.clientes : null;
    if (doD1 && doD1.length) return { lista: doD1, origem: 'd1' };
    if (cache.lista.length) return { lista: cache.lista, origem: 'cache', d1Vazio: !!(doD1 && !doD1.length) };
    return { lista: [], origem: doD1 ? 'd1-vazio' : 'vazio' };
  }

  /* ------------------------------------------------------------------ */
  /* Inicialização                                                      */
  /* ------------------------------------------------------------------ */
  let aplicado = false;

  function aplicarDados(lista, opcoes) {
    const opts = opcoes || {};
    M.Estado.dadosClientes = normalizarLista(lista);
    if (M.Modelo && typeof M.Modelo.atribuirCodigosMinimalistas === 'function') {
      try { M.Modelo.atribuirCodigosMinimalistas(); } catch (_) {}
    }

    /* Persiste somente quando há dados: gravar [] na abertura apagaria a
       cópia local (foi o que transformava "D1 fora do ar" em tela vazia
       permanente). */
    if (M.Armazenamento && typeof M.Armazenamento.salvarEstado === 'function' && M.Estado.dadosClientes.length) {
      try { M.Armazenamento.salvarEstado({ origem: 'inicializacao' }); }
      catch (erro) { console.warn('[boot] Falha ao gravar o cache local:', erro); }
    }

    // Snapshot: com D1 OK, reflete exatamente o que está na tela (mesmo que a
    // gravação do cache tenha falhado). Sem D1, mantém o snapshot existente.
    if (window.Sincronizacao && typeof window.Sincronizacao.marcarBaseSincronizada === 'function' && opts.marcarBase) {
      try {
        if (opts.doD1) window.Sincronizacao.marcarBaseSincronizada(M.Estado.dadosClientes, opts.estoque || null);
        else window.Sincronizacao.marcarBaseSincronizada();
      } catch (erro) { console.warn('[boot] Falha ao marcar a base sincronizada:', erro); }
    }

    if (M.Visao && typeof M.Visao.renderizarTudo === 'function') {
      M.Visao.renderizarTudo();
    } else {
      avisar('A camada de visão não carregou: a tela não pode ser desenhada. Recarregue com Ctrl+F5.', 'erro');
      return false;
    }

    if (M.Visao && typeof M.Visao.limparAutofillBuscaKanban === 'function') {
      try { M.Visao.limparAutofillBuscaKanban(); } catch (_) {}
    }
    aplicado = true;
    return true;
  }

  async function inicializarAplicacao() {
    console.log('[dbg] inicializarAplicacao entrou');
    const cfg = window.APP_CONFIG || {};
    const backendD1 = cfg.backend === 'd1';
    const sinc = (window.Sincronizacao && typeof window.Sincronizacao.bootstrap === 'function')
      ? window.Sincronizacao : null;

    /* Falha de módulo é visível, não silenciosa. */
    const ausentes = MODULOS_ESPERADOS.filter(([, valor]) => !valor).map(([nome]) => nome);
    if (ausentes.length) {
      console.error('[boot] Módulos ausentes: ' + ausentes.join(', '));
      avisar('Falha ao carregar módulos internos (' + ausentes.join(', ') +
        '). A tela pode ficar incompleta — recarregue com Ctrl+F5 e, se persistir, avise o suporte.', 'erro');
    }

    let bootstrap = null;
    if (backendD1) {
      if (sinc) {
        try { sinc.iniciarSessao(); } catch (_) {}
        try {
          bootstrap = await sinc.bootstrap({ tentativas: 2 });
        } catch (erro) {
          console.warn('[boot] Bootstrap pela camada de sincronização falhou:', erro);
        }
      }
      /* Fallback obrigatório: sem window.Sincronizacao (ou com ela quebrada)
         ainda é possível ler o D1. */
      if (!bootstrap || !bootstrap.ok) {
        const direto = await buscarBootstrapDireto(cfg);
        if (direto.ok) {
          if (bootstrap && bootstrap.erro) {
            console.warn('[boot] Camada de sync falhou (' + bootstrap.erro + '); bootstrap direto funcionou.');
          }
          bootstrap = direto;
        } else if (!bootstrap) {
          bootstrap = direto;
        }
      }
    }

    console.log('[dbg] bootstrap=', JSON.stringify({ok:bootstrap&&bootstrap.ok, n:(bootstrap&&bootstrap.clientes||[]).length, erro:bootstrap&&bootstrap.erro, cg:bootstrap&&bootstrap.cacheGravado}));
    const cache = lerCache();
    const fonte = escolherFonte(bootstrap, cache);
    console.log('[dbg] cache=', cache.lista.length, cache.origem, 'fonte=', fonte.origem, fonte.lista.length);
    const doD1 = !!(bootstrap && bootstrap.ok);

    /* Migração de esquema: cópia de segurança antes de regravar. */
    try {
      const versaoSalva = Number(
        M.Armazenamento.gerenciadorArmazenamento.obterItem(M.Constantes.CHAVE_DA_VERSAO)
      ) || 0;
      if (fonte.origem === 'cache' && versaoSalva < M.Constantes.VERSAO_DOS_DADOS && fonte.lista.length > 0) {
        M.Armazenamento.gerenciadorArmazenamento.salvarItem(
          M.Constantes.CHAVE_DE_SEGURANCA, JSON.stringify(fonte.lista)
        );
      }
    } catch (_) {}

    let renderizou = false;
    try {
      console.log('[dbg] vai aplicar', fonte.lista.length);
      renderizou = aplicarDados(fonte.lista, {
        doD1,
        estoque: bootstrap && bootstrap.estoque,
        marcarBase: doD1 || fonte.origem === 'cache'
      });

      if (M.Visao && typeof M.Visao.preencherOpcoesFiltroTarefasPendentes === 'function') {
        try { M.Visao.preencherOpcoesFiltroTarefasPendentes(); } catch (_) {}
      }
      setTimeout(() => {
        if (M.Visao && typeof M.Visao.limparAutofillBuscaKanban === 'function') {
          try { M.Visao.limparAutofillBuscaKanban(); } catch (_) {}
        }
      }, 250);
    } finally {
      if (sinc) { try { sinc.finalizarSessao(); } catch (_) {} }
    }

    console.log('[dbg] fim init, renderizou=', renderizou, 'estado=', M.Estado && M.Estado.dadosClientes.length);
    /* ---------------------------------------------------------------- */
    /* Diagnóstico visível: por que a tela está como está               */
    /* ---------------------------------------------------------------- */
    if (backendD1) {
      if (!doD1) {
        const motivo = (bootstrap && bootstrap.erro) || 'sem resposta do servidor';
        if (M.Estado.dadosClientes.length) {
          avisar('Falha ao ler o D1: ' + motivo + '. Exibindo a cópia local deste navegador (' +
            M.Estado.dadosClientes.length + ' cadastro(s)) — nenhum dado foi perdido.', 'aviso');
          if (window.exibirAviso) window.exibirAviso('Sem conexão com o D1 — usando a cópia local.');
        } else {
          avisar('Falha ao ler o D1: ' + motivo + ' e não há cópia local neste navegador. ' +
            'Nada foi apagado no banco — use "Tentar novamente".', 'erro');
        }
      } else if (!M.Estado.dadosClientes.length) {
        avisar('O D1 respondeu com 0 cadastros. Se você esperava dados, verifique o ambiente do Worker ' +
          '(banco/binding) e clique em "Tentar novamente".', 'erro');
      } else if (bootstrap.cacheGravado === false) {
        avisar('D1 carregado (' + M.Estado.dadosClientes.length + ' cadastro(s)), mas este navegador não ' +
          'conseguiu gravar a cópia local (armazenamento cheio ou bloqueado). Os dados estão na tela; ' +
          'exporte um backup antes de fechar.', 'aviso');
      } else {
        avisar('', 'info'); // limpa avisos de abertura
      }
    }

    /* Rede lenta: o bootstrap pode estourar o timeout da abertura e chegar
       depois. Nesse caso reaplica em segundo plano, sem o usuário recarregar. */
    if (backendD1 && !doD1 && !M.Estado.dadosClientes.length && !aplicado) {
      agendarNovaTentativa(cfg);
    } else if (backendD1 && !doD1) {
      agendarNovaTentativa(cfg);
    }
  }

  /* Uma única nova tentativa, 20 s depois, quando a abertura ficou sem D1. */
  let tentativaAgendada = false;

  function agendarNovaTentativa(cfg) {
    if (tentativaAgendada) return;
    tentativaAgendada = true;
    setTimeout(async () => {
      try {
        const direto = await buscarBootstrapDireto(cfg);
        if (!direto.ok || !direto.clientes.length) return;
        // Não sobrescreve trabalho local feito nesse meio-tempo.
        if (M.Estado.dadosClientes.length) return;
        aplicarDados(direto.clientes, { doD1: true, estoque: direto.estoque, marcarBase: true });
        if (window.Sincronizacao && typeof window.Sincronizacao.finalizarSessao === 'function') { /* no-op */ }
        avisar('Conexão com o D1 restabelecida: ' + M.Estado.dadosClientes.length +
          ' cadastro(s) carregado(s).', 'info');
      } catch (erro) {
        console.warn('[boot] Nova tentativa de bootstrap falhou:', erro);
      }
    }, 20000);
  }

  /* ------------------------------------------------------------------ */
  /* Ponte: handlers inline do HTML                                     */
  /* ------------------------------------------------------------------ */
  const RESERVADOS = new Set([
    'name', 'status', 'length', 'top', 'self', 'parent', 'frames', 'origin', 'closed', 'opener',
    'close', 'open', 'print', 'focus', 'blur', 'stop', 'find', 'scroll', 'scrollTo', 'alert',
    'confirm', 'prompt', 'location', 'history', 'document', 'window', 'event', 'navigator',
    'menubar', 'toolbar', 'locationbar', 'personalbar', 'statusbar'
  ]);

  function publicarNoNavegador() {
    MODULOS_ESPERADOS.forEach(([, grupo]) => {
      if (!grupo || typeof grupo !== 'object') return;
      Object.keys(grupo).forEach(nome => {
        let valor;
        try { valor = grupo[nome]; } catch (_) { return; }
        if (typeof valor !== 'function' || RESERVADOS.has(nome)) return;
        window[nome] = valor;
      });
    });
  }

  publicarNoNavegador();

  // Identificação da build: confirma no console qual versão está carregada.
  if (M.Constantes && M.Modelo && M.Visao && M.Controlador) {
    console.info(
      `[Quadro de Obras + Estoque] versão ${M.Constantes.VERSAO_DA_APP} — MVC ` +
      `(${Object.keys(M.Modelo).length} funções de modelo, ${Object.keys(M.Visao).length} de visão, ` +
      `${Object.keys(M.Controlador).length} ações)`
    );
  }

  // Ao voltar pelo histórico do navegador, o campo pode ser restaurado com valor antigo.
  window.addEventListener('pageshow', () => {
    if (M.Visao && typeof M.Visao.limparAutofillBuscaKanban === 'function') {
      try { M.Visao.limparAutofillBuscaKanban(); } catch (_) {}
    }
  });

  // Sincronização entre abas: reidrata o estado em vez de sobrescrever às cegas.
  window.addEventListener('storage', evento => {
    if (!M.Constantes || !M.Modelo || !M.Visao) return;
    if (evento.key !== M.Constantes.CHAVE_PRINCIPAL || !evento.newValue) return;
    try {
      M.Estado.dadosClientes = normalizarLista(
        M.Modelo.extrairListaDoBackup(JSON.parse(evento.newValue))
      );
      if (typeof M.Modelo.atribuirCodigosMinimalistas === 'function') M.Modelo.atribuirCodigosMinimalistas();
      if (typeof M.Visao.preencherOpcoesFiltroTarefasPendentes === 'function') M.Visao.preencherOpcoesFiltroTarefasPendentes();
      M.Visao.renderizarTudo();
      if (typeof M.Visao.exibirAviso === 'function') {
        M.Visao.exibirAviso('Dados atualizados por outra aba deste navegador.');
      }
    } catch (erro) {
      console.warn('Falha ao sincronizar dados de outra aba:', erro);
    }
  });

  /* Estoque alterado em outra aba (inclusive pelo reset): atualiza os
     contadores dos cartões do Kanban e o relatório sem precisar recarregar. */
  window.addEventListener('storage', evento => {
    if (!M.Visao) return;
    if (evento.key !== 'estoque_materiais_wallbox_db' || !evento.newValue) return;
    try {
      if (M.EstoqueIntegracao && typeof M.EstoqueIntegracao.limparCache === 'function') {
        M.EstoqueIntegracao.limparCache();
      }
      M.Visao.renderizarTudo();
      if (typeof M.Visao.renderizarRelatorioEstoque === 'function') M.Visao.renderizarRelatorioEstoque(false);
    } catch (erro) {
      console.warn('Falha ao atualizar o estoque a partir de outra aba:', erro);
    }
  });

  /* O módulo de Estoque (iframe) avisa quando exclui um lançamento. */
  window.addEventListener('message', evento => {
    const dados = evento && evento.data;
    if (!dados || evento.source === window) return;
    /* O módulo de Estoque pede o modal seguro de reset da janela principal. */
    if (dados.tipo === 'abrir-reset-estoque') {
      if (M.Controlador && typeof M.Controlador.abrirModalResetEstoque === 'function') {
        M.Controlador.abrirModalResetEstoque();
      }
      return;
    }
    if (dados.tipo !== 'estoque-atualizado') return;
    try {
      if (M.EstoqueIntegracao) M.EstoqueIntegracao.limparCache();
      if (M.Visao) M.Visao.renderizarTudo();
      const clienteAtivo = M.Estado ? M.Estado.dadosClientes.find(c => c.id === M.Estado.idClienteAtivo) : null;
      if (clienteAtivo && M.Visao && typeof M.Visao.renderizarHistoricoEstoqueGerenciamento === 'function') {
        M.Visao.renderizarHistoricoEstoqueGerenciamento(clienteAtivo);
      }
      const relatorio = document.getElementById('tab-content-stockmov');
      if (relatorio && !relatorio.classList.contains('hidden') && M.Visao &&
          typeof M.Visao.renderizarRelatorioEstoque === 'function') {
        M.Visao.renderizarRelatorioEstoque(false);
      }
    } catch (erro) {
      console.warn('Falha ao sincronizar a exclusão de estoque com o Quadro:', erro);
    }
  });

  // Inicialização após autenticação: monta a interface conforme o perfil.
  window.__iniciarAppAutenticada = function (usuario) {
    if (!usuario || !usuario.perfil) return;
    document.body.classList.remove('auth-pendente');
    if (usuario.perfil === 'eletricista') {
      if (window.Operacao && typeof window.Operacao.montarInterfaceEletricista === 'function') {
        window.Operacao.montarInterfaceEletricista(usuario);
      }
      return;
    }
    if (window.Auth && typeof window.Auth.montarInterfaceGerente === 'function') {
      window.Auth.montarInterfaceGerente(usuario);
    }
    montarTemplates();
    inicializarAplicacao().catch(erro => {
      console.error('[boot] Falha na inicialização:', erro);
      avisar('Falha ao inicializar a aplicação: ' + ((erro && erro.message) || erro) +
        '. Recarregue com Ctrl+F5; seus dados no D1 não foram alterados.', 'erro');
    });
  };

  // Inicialização idiomática: espera o DOM, exige login e então monta a tela.
  async function iniciar() {
    console.log('[dbg] iniciar() chamado');
    if (window.Auth && typeof window.Auth.exigirLogin === 'function') {
      let usuario = null;
      try { usuario = await window.Auth.exigirLogin(); }
      catch (erro) { console.error('[auth] falha ao verificar login:', erro); }
      if (!usuario) return; // tela de login exibida
      window.__iniciarAppAutenticada(usuario);
      return;
    }
    montarTemplates();
    inicializarAplicacao().catch(erro => {
      console.error('[boot] Falha na inicialização:', erro);
      avisar('Falha ao inicializar a aplicação: ' + ((erro && erro.message) || erro) +
        '. Recarregue com Ctrl+F5; seus dados no D1 não foram alterados.', 'erro');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
