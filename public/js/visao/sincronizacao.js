/* =====================================================================
 * public/js/visao/sincronizacao.js
 * Visão — selo de sincronização e tela de conferência de divergências
 * ---------------------------------------------------------------------
 * Não contém regra de negócio: apenas lê Sincronizacao.estado()/conferir()
 * e chama as ações explícitas (enviar diferenças / baixar D1 / recarregar).
 * Nenhuma ação apaga dados sem confirmação do usuário.
 * ===================================================================== */
(function () {
  'use strict';

  let modal = null;
  let ultimoResultado = null;
  let mensagemAcaoAtual = '';
  let carregando = false;
  const SCRIPT_SRC = (typeof document !== 'undefined' && document.currentScript) ? document.currentScript.src : '';

  /** O módulo de estoque abre sozinho e não carrega o CSS do Quadro. */
  function garantirEstilos() {
    if (document.getElementById('sync-estilos')) return;
    const link = document.createElement('link');
    link.id = 'sync-estilos';
    link.rel = 'stylesheet';
    try {
      link.href = new URL('../../css/sincronizacao.css', SCRIPT_SRC || window.location.href).href;
    } catch (_) {
      link.href = '../../css/sincronizacao.css';
    }
    document.head.appendChild(link);
  }

  function escapar(valor) {
    return String(valor === undefined || valor === null ? '' : valor)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function formatarDataHora(iso) {
    if (!iso) return 'nunca';
    const data = new Date(iso);
    if (isNaN(data.getTime())) return String(iso);
    try {
      return data.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    } catch (_) {
      return data.toISOString();
    }
  }

  function rotuloModo(modo) {
    const mapa = {
      d1: 'D1 (fonte da verdade)',
      cache: 'Cache local (D1 indisponível)',
      offline: 'Offline — cópia local',
      nao_autorizado: 'D1 — não autorizado',
      localstorage: 'localStorage (D1 desligado)'
    };
    return mapa[modo] || modo || '—';
  }

  function classeStatus(estado) {
    if (!estado) return 'sync-neutro';
    if (estado.modo === 'nao_autorizado') return 'sync-erro';
    if (estado.sincronizando) return 'sync-ativo';
    if (estado.modo === 'offline') return 'sync-erro';
    if (estado.pendentes > 0) return 'sync-pendente';
    if (estado.modo === 'd1') return 'sync-ok';
    return 'sync-neutro';
  }

  function textoStatus(estado) {
    if (!estado) return 'D1';
    if (estado.rotulo) return estado.rotulo;
    if (estado.sincronizando) return 'Sincronizando…';
    if (estado.modo === 'd1') return 'D1 sincronizado';
    if (estado.modo === 'localstorage') return 'Local (sem D1)';
    return 'Offline';
  }

  function garantirBadge() {
    let badge = document.getElementById('sync-badge');
    if (badge) return badge;

    // Módulo de estoque (iframe) não tem o botão no HTML: cria um flutuante.
    badge = document.createElement('button');
    badge.id = 'sync-badge';
    badge.type = 'button';
    badge.className = 'sync-badge sync-flutuante';
    badge.innerHTML = '<span class="sync-dot"></span><span class="sync-badge-label">D1</span>';
    badge.addEventListener('click', abrirConferenciaSincronizacao);
    document.body.appendChild(badge);
    return badge;
  }

  function atualizarSelo(estado) {
    const badge = garantirBadge();
    if (!badge) return;
    const st = estado || (window.Sincronizacao ? window.Sincronizacao.estado() : null);
    if (!st) return;

    const flutuante = badge.className.indexOf('sync-flutuante') >= 0 || badge.dataset.flutuante === '1';
    badge.className = 'sync-badge ' + classeStatus(st) + (flutuante ? ' sync-flutuante' : '');
    if (flutuante) badge.dataset.flutuante = '1';

    const rotulo = badge.querySelector('.sync-badge-label');
    if (rotulo) rotulo.textContent = textoStatus(st);
    const titulo = 'Sincronização D1 — ' + textoStatus(st) +
      '\nÚltima sincronização: ' + formatarDataHora(st.ultimaSync) +
      (st.pendentes ? '\nPendências na fila: ' + st.pendentes : '') +
      (st.erro ? '\nÚltimo erro: ' + st.erro : '') +
      '\nClique para abrir a conferência de divergências.';
    badge.title = titulo;
    badge.setAttribute('aria-label', titulo);
  }

  /* ------------------------------------------------------------------ */
  /* Modal                                                               */
  /* ------------------------------------------------------------------ */
  function criarModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'sync-modal';
    modal.className = 'sync-modal-overlay hidden';
    modal.innerHTML =
      '<div class="sync-modal" role="dialog" aria-modal="true" aria-labelledby="sync-modal-titulo">' +
        '<div class="sync-modal-header">' +
          '<div>' +
            '<h3 id="sync-modal-titulo"><i class="fa-solid fa-cloud-arrow-up"></i> Conferência de sincronização (D1)</h3>' +
            '<p class="sync-modal-sub">Compara a cópia local (cache) com o banco D1. Nada é apagado sem confirmação.</p>' +
          '</div>' +
          '<button type="button" class="sync-modal-close" onclick="fecharConferenciaSincronizacao()" aria-label="Fechar">&times;</button>' +
        '</div>' +
        '<div class="sync-modal-body" id="sync-modal-corpo">' +
          '<div class="sync-carregando">Carregando conferência…</div>' +
        '</div>' +
        '<div class="sync-modal-footer">' +
          '<button type="button" class="sync-btn" id="sync-btn-recarregar" onclick="recarregarConferenciaSincronizacao()">' +
            '<i class="fa-solid fa-rotate"></i> Recarregar conferência</button>' +
          '<div class="sync-modal-acoes">' +
            '<button type="button" class="sync-btn" onclick="fecharConferenciaSincronizacao();abrirConferenciaEstoque()">' +
              '<i class="fa-solid fa-scale-balanced"></i> Conferência de estoque por material</button>' +
            '<button type="button" class="sync-btn sync-btn-primario" id="sync-btn-enviar" onclick="enviarDiferencasSincronizacao()">' +
              '<i class="fa-solid fa-arrow-up-from-bracket"></i> Enviar diferenças locais para o D1</button>' +
            '<button type="button" class="sync-btn sync-btn-perigo" id="sync-btn-baixar" onclick="baixarD1Sincronizacao()">' +
              '<i class="fa-solid fa-arrow-down"></i> Baixar D1 para o cache</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(modal);
    modal.addEventListener('mousedown', function (evento) {
      if (evento.target === modal) fecharConferenciaSincronizacao();
    });
    document.addEventListener('keydown', function (evento) {
      if (evento.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
        fecharConferenciaSincronizacao();
      }
    });
    return modal;
  }

  function listaIds(ids) {
    if (!ids || !ids.length) return '<span class="sync-vazio">—</span>';
    const limite = 18;
    const visiveis = ids.slice(0, limite).map(function (id) {
      return '<code>' + escapar(id) + '</code>';
    }).join(' ');
    const resto = ids.length > limite
      ? ' <span class="sync-mais">+' + (ids.length - limite) + '</span>'
      : '';
    return visiveis + resto;
  }

  function linhaColecao(colecao) {
    const destaque = (colecao.soLocal.length || colecao.soD1.length || colecao.diferentes.length)
      ? ' sync-linha-divergente' : '';
    return '<tr class="' + destaque.trim() + '">' +
      '<td class="sync-col-nome">' + escapar(colecao.rotulo) + '</td>' +
      '<td class="sync-col-num">' + colecao.local + '</td>' +
      '<td class="sync-col-num">' + colecao.d1 + '</td>' +
      '<td>' + listaIds(colecao.soLocal) + '</td>' +
      '<td>' + listaIds(colecao.soD1) + '</td>' +
      '<td>' + listaIds(colecao.diferentes) + '</td>' +
    '</tr>';
  }

  function blocoMensagem(tipo, texto) {
    if (!texto) return '';
    return '<div class="sync-aviso sync-aviso-' + tipo + '">' + texto + '</div>';
  }

  function renderizarConferencia(resultado) {
    ultimoResultado = resultado;
    const corpo = document.getElementById('sync-modal-corpo');
    if (!corpo) return;

    const estado = window.Sincronizacao ? window.Sincronizacao.estado() : {};
    const pendentes = resultado.pendentes || 0;
    let html = '';

    html += '<div class="sync-resumo">' +
      '<div class="sync-resumo-item"><span class="sync-resumo-rotulo">Modo</span>' +
        '<strong>' + escapar(rotuloModo(resultado.modo || estado.modo)) + '</strong></div>' +
      '<div class="sync-resumo-item"><span class="sync-resumo-rotulo">Última sincronização</span>' +
        '<strong>' + escapar(formatarDataHora(resultado.ultimaSync || estado.ultimaSync)) + '</strong></div>' +
      '<div class="sync-resumo-item"><span class="sync-resumo-rotulo">Pendências</span>' +
        '<strong class="' + (pendentes ? 'sync-txt-pendente' : '') + '">' + pendentes + '</strong></div>' +
      '<div class="sync-resumo-item"><span class="sync-resumo-rotulo">Divergências</span>' +
        '<strong class="' + (resultado.divergencias ? 'sync-txt-pendente' : '') + '">' +
        (resultado.ok ? (resultado.divergencias || 0) : '—') + '</strong></div>' +
    '</div>';

    if (pendentes) {
      html += blocoMensagem('pendente', '<i class="fa-solid fa-triangle-exclamation"></i> Há ' + pendentes +
        ' operação(ões) na fila aguardando envio. O D1 ainda não recebeu essas alterações.');
    }
    if (resultado.erro) {
      html += blocoMensagem('erro', '<i class="fa-solid fa-plug-circle-xmark"></i> ' + escapar(resultado.erro) +
        (resultado.status === 401 ? ' — ative o token no Worker apenas se souber como enviá-lo; o app preservou os dados locais.' : ''));
    } else if (resultado.aviso) {
      html += blocoMensagem('info', escapar(resultado.aviso));
    }

    if (resultado.colecoes && resultado.colecoes.length) {
      html += '<div class="sync-tabela-wrap">' +
        '<table class="sync-tabela">' +
          '<thead><tr>' +
            '<th>Coleção</th><th>Local</th><th>D1</th>' +
            '<th>Só no local</th><th>Só no D1</th><th>Conteúdo diferente</th>' +
          '</tr></thead><tbody>' +
          resultado.colecoes.map(linhaColecao).join('') +
        '</tbody></table></div>';
      html += '<p class="sync-legenda">“Conteúdo diferente” compara o hash de cada registro (id). ' +
        'As tarefas são comparadas dentro dos cadastros; ao enviar um cadastro, tarefas e histórico vão junto.</p>';
    }

    if (resultado.ok && resultado.geradoEm) {
      html += '<p class="sync-gerado">Leitura do D1 em ' + escapar(formatarDataHora(resultado.geradoEm)) + '.</p>';
    }

    if (mensagemAcaoAtual) {
      html += blocoMensagem(mensagemAcaoAtual.ok ? 'ok' : 'erro', escapar(mensagemAcaoAtual.mensagem));
    }

    corpo.innerHTML = html;
    const botaoEnviar = document.getElementById('sync-btn-enviar');
    const botaoBaixar = document.getElementById('sync-btn-baixar');
    const botaoRecarregar = document.getElementById('sync-btn-recarregar');
    const desabilitar = carregando || !resultado.ok;
    if (botaoEnviar) botaoEnviar.disabled = desabilitar;
    if (botaoRecarregar) botaoRecarregar.disabled = carregando;
    // Baixar continua possível mesmo com erro de leitura? Não: sem leitura fresca, não baixa.
    if (botaoBaixar) botaoBaixar.disabled = desabilitar;
  }

  function mostrarCarregando() {
    const corpo = document.getElementById('sync-modal-corpo');
    if (corpo) corpo.innerHTML = '<div class="sync-carregando"><i class="fa-solid fa-circle-notch fa-spin"></i> Comparando cache local com o D1…</div>';
    ['sync-btn-enviar', 'sync-btn-baixar', 'sync-btn-recarregar'].forEach(function (id) {
      const botao = document.getElementById(id);
      if (botao) botao.disabled = true;
    });
  }

  async function carregarConferencia() {
    if (!window.Sincronizacao) return;
    carregando = true;
    mostrarCarregando();
    try {
      const resultado = await window.Sincronizacao.conferir();
      renderizarConferencia(resultado);
    } catch (erro) {
      renderizarConferencia({
        ok: false, erro: erro.message, colecoes: [], modo: 'cache',
        pendentes: window.Sincronizacao.estado().pendentes
      });
    } finally {
      carregando = false;
      const botao = document.getElementById('sync-btn-recarregar');
      if (botao) botao.disabled = false;
    }
  }

  function abrirConferenciaSincronizacao() {
    criarModal();
    modal.classList.remove('hidden');
    document.body.classList.add('sync-modal-aberto');
    carregarConferencia();
  }

  function fecharConferenciaSincronizacao() {
    if (!modal) return;
    modal.classList.add('hidden');
    document.body.classList.remove('sync-modal-aberto');
  }

  function recarregarConferenciaSincronizacao() {
    ultimoResultado = null;
    mensagemAcaoAtual = '';
    carregarConferencia();
  }

  function mensagemAcao(resultado, textoOk) {
    if (resultado && resultado.ok) return textoOk;
    return 'Falha: ' + ((resultado && resultado.erro) || 'não foi possível concluir a ação.');
  }

  async function enviarDiferencasSincronizacao() {
    if (!window.Sincronizacao) return;
    const resultadoAtual = ultimoResultado || {};
    const total = resultadoAtual.divergencias || 0;
    if (!confirm(
      'Enviar as diferenças do cache local para o D1?\n\n' +
      '• Serão enviados apenas os registros que existem/estão diferentes no cache (estimativa: ' + total + ').\n' +
      '• Nenhum registro será apagado no D1 por esta ação.\n' +
      '• Registros que só existem no D1 permanecem como estão.\n\nContinuar?'
    )) return;

    carregando = true;
    mostrarCarregando();
    const resultado = await window.Sincronizacao.enviarDiferencasLocais();
    carregando = false;
    mensagemAcaoAtual = {
      ok: !!resultado.ok,
      mensagem: resultado.ok
        ? 'Diferenças enviadas: ' + (resultado.enviadas || 0) + ' operação(ões) processada(s).'
        : mensagemAcao(resultado, 'Diferenças enviadas.')
    };
    await carregarConferencia();
    atualizarSelo(window.Sincronizacao.estado());
    if (resultado.ok) {
      try {
        document.dispatchEvent(new CustomEvent('sync-status', { detail: window.Sincronizacao.estado() }));
      } catch (_) {}
    }
  }

  async function baixarD1Sincronizacao() {
    if (!window.Sincronizacao) return;
    if (!confirm(
      'Substituir o cache local pelo conteúdo atual do D1?\n\n' +
      '• O cache local será trocado pelos dados do D1.\n' +
      '• Uma cópia do cache atual é guardada em simple_electric_tasks_v3_safety e estoque_materiais_wallbox_db_seguranca.\n' +
      '• Alterações locais ainda não enviadas serão descartadas da tela (a cópia de segurança permite recuperá-las manualmente).\n\nContinuar?'
    )) return;

    carregando = true;
    mostrarCarregando();
    const resultado = await window.Sincronizacao.baixarD1ParaCache();
    carregando = false;
    if (!resultado.ok) {
      mensagemAcaoAtual = { ok: false, mensagem: mensagemAcao(resultado, '') };
      await carregarConferencia();
      return;
    }
    mensagemAcaoAtual = { ok: true, mensagem: 'Cache substituído por ' + resultado.clientes + ' cadastro(s) do D1. Recarregando a página…' };
    const corpo = document.getElementById('sync-modal-corpo');
    if (corpo) {
      corpo.innerHTML = blocoMensagem('ok', '<i class="fa-solid fa-check"></i> Cache substituído pelos dados do D1. Recarregando…');
    }
    setTimeout(function () { window.location.reload(); }, 700);
  }

  /* ------------------------------------------------------------------ */
  /* Faixa de diagnóstico (fonte de dados da abertura)                   */
  /* ------------------------------------------------------------------ */
  function garantirAviso() {
    let aviso = document.getElementById('sync-aviso');
    if (aviso) return aviso;
    aviso = document.createElement('div');
    aviso.id = 'sync-aviso';
    aviso.className = 'sync-aviso';
    aviso.setAttribute('role', 'status');
    aviso.setAttribute('aria-live', 'polite');
    const topo = document.querySelector('.app-topbar') || document.querySelector('header');
    if (topo && topo.parentNode) topo.parentNode.insertBefore(aviso, topo.nextSibling);
    else document.body.insertBefore(aviso, document.body.firstChild);
    return aviso;
  }

  /** Mostra (ou limpa, com mensagem vazia) a faixa de diagnóstico da fonte
   *  de dados. tipos: 'info' | 'aviso' | 'erro'. */
  function avisarFonteDeDados(mensagem, tipo) {
    const aviso = garantirAviso();
    if (!aviso) return;
    const texto = String(mensagem === undefined || mensagem === null ? '' : mensagem).trim();
    if (!texto) {
      aviso.className = 'sync-aviso hidden';
      aviso.innerHTML = '';
      return;
    }
    const classe = tipo === 'erro' ? 'sync-aviso-erro' : (tipo === 'aviso' ? 'sync-aviso-alerta' : 'sync-aviso-info');
    aviso.className = 'sync-aviso ' + classe;
    const icone = tipo === 'erro' ? 'fa-triangle-exclamation' : (tipo === 'aviso' ? 'fa-cloud' : 'fa-circle-info');
    aviso.innerHTML =
      '<i class="fa-solid ' + icone + '"></i>' +
      '<span class="sync-aviso-texto">' + escapar(texto) + '</span>' +
      '<button type="button" class="sync-aviso-acao" onclick="window.location.reload()">Tentar novamente</button>';
  }

  /* ------------------------------------------------------------------ */
  /* Integração com o cabeçalho                                          */
  /* ------------------------------------------------------------------ */
  function iniciar() {
    garantirEstilos();
    const badge = garantirBadge();
    if (badge && !badge.dataset.instalado) {
      badge.dataset.instalado = '1';
      if (!badge.classList.contains('sync-flutuante')) {
        badge.addEventListener('click', abrirConferenciaSincronizacao);
      }
    }
    atualizarSelo(window.Sincronizacao ? window.Sincronizacao.estado() : null);
    document.addEventListener('sync-status', function (evento) {
      atualizarSelo(evento.detail);
    });
    // O badge também reflete a fila ao voltar para a aba.
    window.addEventListener('focus', function () {
      atualizarSelo(window.Sincronizacao ? window.Sincronizacao.estado() : null);
    });
  }

  window.SincronizacaoVisao = { atualizarSelo: atualizarSelo, abrir: abrirConferenciaSincronizacao };
  window.avisarFonteDeDados = avisarFonteDeDados;
  window.abrirConferenciaSincronizacao = abrirConferenciaSincronizacao;
  window.fecharConferenciaSincronizacao = fecharConferenciaSincronizacao;
  window.recarregarConferenciaSincronizacao = recarregarConferenciaSincronizacao;
  window.enviarDiferencasSincronizacao = enviarDiferencasSincronizacao;
  window.baixarD1Sincronizacao = baixarD1Sincronizacao;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
