/* =====================================================================
 * js/controlador/aplicacao.js
 * Controlador — inicialização
 * ---------------------------------------------------------------------
 * Última camada a carregar. Faz três coisas e nada mais:
 *
 *  1. monta os templates de markup (modais e tela de gerenciamento);
 *  2. carrega os dados do localStorage e faz o primeiro render;
 *  3. expõe em window as funções chamadas pelos handlers inline do HTML
 *     (`onclick="..."`), que são avaliados no escopo global.
 *
 * A ponte (item 3) é necessária porque o markup usa atributos inline. Toda a
 * lógica mora nas camadas Modelo/Visão/Controlador — aqui não há regra alguma.
 * ===================================================================== */
(() => {
  'use strict';

  const { gerenciadorArmazenamento, carregarDadosArmazenados, salvarEstado } = Armazenamento;
  const { extrairListaDoBackup, sanearListaRegistros, atribuirCodigosMinimalistas } = Modelo;
  const { exibirAviso, limparAutofillBuscaKanban, preencherOpcoesFiltroTarefasPendentes, renderizarTudo } = Visao;

  /* ------------------------------------------------------------------ */
  /* Templates de markup                                                */
  /* ------------------------------------------------------------------ */
  let templatesMontados = false;

  function montarTemplates() {
    if (templatesMontados) return;
    Visao.templates.forEach(template => {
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
  /* Inicialização                                                      */
  /* ------------------------------------------------------------------ */
  async function inicializarAplicacao() {
    /* Virada para o D1: aguarda o bootstrap (timeout curto) antes do primeiro
       render. Todo o resto continua lendo o localStorage de forma síncrona. */
    const sincronizacaoAtiva = !!(window.Sincronizacao && window.Sincronizacao.ativo());
    let resultadoBootstrap = null;
    if (sincronizacaoAtiva) {
      window.Sincronizacao.iniciarSessao();
      try {
        resultadoBootstrap = await window.Sincronizacao.bootstrap();
      } catch (erro) {
        console.warn('Falha no bootstrap do D1; seguindo com o cache local:', erro);
      }
    }

    try {
      const { lista, origem } = carregarDadosArmazenados();
      let versaoSalva = 0;
      try {
        versaoSalva = Number(gerenciadorArmazenamento.obterItem(Constantes.CHAVE_DA_VERSAO)) || 0;
      } catch (_) {}

      // Guarda cópia de segurança antes de migrar dados de uma versão anterior do esquema
      if (origem === 'principal' && versaoSalva < Constantes.VERSAO_DOS_DADOS && lista.length > 0) {
        gerenciadorArmazenamento.salvarItem(Constantes.CHAVE_DE_SEGURANCA, JSON.stringify(lista));
      }

      Estado.dadosClientes = sanearListaRegistros(lista);
      atribuirCodigosMinimalistas();
      salvarEstado();
      if (sincronizacaoAtiva) window.Sincronizacao.marcarBaseSincronizada();
      preencherOpcoesFiltroTarefasPendentes();
      renderizarTudo();
      limparAutofillBuscaKanban();
      // Alguns gerenciadores de senha preenchem depois do load; reforça a limpeza.
      setTimeout(limparAutofillBuscaKanban, 250);
    } finally {
      if (sincronizacaoAtiva) window.Sincronizacao.finalizarSessao();
    }

    // Estado "offline" no selo e um aviso discreto (nunca alert em falha de rede).
    if (resultadoBootstrap && resultadoBootstrap.modo === 'cache') {
      if (resultadoBootstrap.status === 401) {
        exibirAviso('D1 não autorizado. O app segue com a cópia local; nenhum dado foi perdido.');
      } else {
        exibirAviso('Sem conexão com o D1 — usando a cópia local. As alterações serão enviadas quando a conexão voltar.');
      }
    }
  }

  // Ao voltar pelo histórico do navegador, o campo pode ser restaurado com valor antigo.
  window.addEventListener('pageshow', () => limparAutofillBuscaKanban());

  // Sincronização entre abas: reidrata o estado em vez de sobrescrever às cegas.
  window.addEventListener('storage', evento => {
    if (evento.key !== Constantes.CHAVE_PRINCIPAL || !evento.newValue) return;
    try {
      Estado.dadosClientes = sanearListaRegistros(extrairListaDoBackup(JSON.parse(evento.newValue)));
      atribuirCodigosMinimalistas();
      preencherOpcoesFiltroTarefasPendentes();
      renderizarTudo();
      exibirAviso('Dados atualizados por outra aba deste navegador.');
    } catch (erro) {
      console.warn('Falha ao sincronizar dados de outra aba:', erro);
    }
  });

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
    [Constantes, Estado, Util, Modelo, Armazenamento, EstoqueIntegracao, Visao, Controlador].forEach(grupo => {
      Object.keys(grupo).forEach(nome => {
        const valor = grupo[nome];
        if (typeof valor !== 'function' || RESERVADOS.has(nome)) return;
        window[nome] = valor;
      });
    });
  }

  publicarNoNavegador();

  // Identificação da build: confirma no console qual versão está carregada.
  console.info(
    `[Quadro de Obras + Estoque] versão ${Constantes.VERSAO_DA_APP} — MVC ` +
    `(${Object.keys(Modelo).length} funções de modelo, ${Object.keys(Visao).length} de visão, ` +
    `${Object.keys(Controlador).length} ações)`
  );

  /* O módulo de Estoque (iframe) avisa quando exclui um lançamento. A ponte
     invalida o cache e atualiza contadores/relatório sem recarregar a página. */
  window.addEventListener('message', evento => {
    const dados = evento && evento.data;
    if (!dados || dados.tipo !== 'estoque-atualizado' || evento.source === window) return;
    try {
      EstoqueIntegracao.limparCache();
      renderizarTudo();
      const clienteAtivo = Estado.dadosClientes.find(c => c.id === Estado.idClienteAtivo);
      if (clienteAtivo && typeof Visao.renderizarHistoricoEstoqueGerenciamento === 'function') {
        Visao.renderizarHistoricoEstoqueGerenciamento(clienteAtivo);
      }
      const relatorio = document.getElementById('tab-content-stockmov');
      if (relatorio && !relatorio.classList.contains('hidden') && typeof Visao.renderizarRelatorioEstoque === 'function') {
        Visao.renderizarRelatorioEstoque(false);
      }
    } catch (erro) {
      console.warn('Falha ao sincronizar a exclusão de estoque com o Quadro:', erro);
    }
  });

  // Inicialização idiomática: espera o DOM e monta os templates antes de renderizar.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      montarTemplates();
      inicializarAplicacao();
    });
  } else {
    montarTemplates();
    inicializarAplicacao();
  }
})();
