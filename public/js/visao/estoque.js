/* =====================================================================
 * js/visao/estoque.js
 * Visão — estoque dentro do Quadro de Obras
 * ---------------------------------------------------------------------
 * Modal de movimentação a partir do cartão, histórico por atividade/
 * instalação na tela de gerenciamento e relatório completo de movimentações.
 * Não grava dados: apenas lê o Estado e desenha.
 * ===================================================================== */
Object.assign(Visao, (() => {
  'use strict';
  const {
    escaparAtributo, formatarMoeda, formatarNumero, formatarParaDDMMAAAA
  } = Util;
  const {
    ROTULOS_TIPO, CLASSES_TIPO, listarCategorias, listarMateriais, movimentosDoContexto,
    movimentosDoRegistroCompleto, obterBase, obterMaterial, resumirMovimentos, rotuloOrigem,
    valorDoMovimento, variacaoDoMovimento, ehEntradaSemVinculo
  } = EstoqueIntegracao;
  const abrirTelaGerenciamento = (...args) => Visao.abrirTelaGerenciamento(...args);
  const estado = Estado;

  const CLASSES_ORIGEM = {
    interno: 'bg-slate-50 text-slate-800 border-slate-200',
    externo: 'bg-amber-50 text-amber-900 border-amber-200',
    semVinculo: 'bg-zinc-100 text-zinc-600 border-zinc-300',
    nota: 'bg-zinc-100 text-zinc-700 border-zinc-300'
  };
  const ROTULOS_ORIGEM = { interno: 'Serviço interno', externo: 'Obra externa', semVinculo: 'Sem vínculo', nota: 'Nota fiscal' };

  function chipTipo(tipo) {
    return `<span class="kb-chip border ${CLASSES_TIPO[tipo] || CLASSES_TIPO.AJUSTE}">${ROTULOS_TIPO[tipo] || tipo}</span>`;
  }

  function chipOrigem(classe) {
    return `<span class="kb-chip border ${CLASSES_ORIGEM[classe]}">${ROTULOS_ORIGEM[classe]}</span>`;
  }

  function chipContagem() {
    return '<span class="kb-chip stock-chip-contagem"><i class="fa-solid fa-calculator"></i> Contagem (sem vínculo)</span>';
  }

  function contextoDoEstoque() {
    if (!estado.estoqueContexto) return null;
    const cliente = estado.dadosClientes.find(c => c.id === estado.estoqueContexto.clienteId);
    if (!cliente) return null;
    let tarefa = null;
    if (estado.estoqueContexto.tarefaId) {
      tarefa = (cliente.tasks || []).find(t => t.id === estado.estoqueContexto.tarefaId) || null;
    }
    return { cliente, tarefa };
  }

  function resumoEmLinha(resumo) {
    return `
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div class="p-3 rounded-lg border border-zinc-200 bg-white">
          <span class="block text-[10px] font-bold uppercase text-zinc-500">Lançamentos</span>
          <strong class="text-lg text-zinc-900 font-mono">${resumo.lancamentos}</strong>
        </div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white">
          <span class="block text-[10px] font-bold uppercase text-zinc-500">Itens distintos</span>
          <strong class="text-lg text-zinc-900 font-mono">${resumo.itens}</strong>
        </div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white">
          <span class="block text-[10px] font-bold uppercase text-zinc-500">Quantidade</span>
          <strong class="text-lg text-zinc-900 font-mono">${formatarNumero(resumo.quantidade)}</strong>
        </div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white">
          <span class="block text-[10px] font-bold uppercase text-zinc-500">Valor movimentado</span>
          <strong class="text-lg text-zinc-900 font-mono">${formatarMoeda(resumo.valor)}</strong>
        </div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-slate-400">
          <span class="block text-[10px] font-bold uppercase text-zinc-500">Saídas internas</span>
          <strong class="text-lg text-zinc-900 font-mono">${formatarMoeda(resumo.interno.valor)}</strong>
          <span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.interno.qtd)} un. · total mov. ${formatarMoeda(resumo.internoTotal.valor)}</span>
        </div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-slate-400">
          <span class="block text-[10px] font-bold uppercase text-zinc-500">Saídas externas</span>
          <strong class="text-lg text-zinc-900 font-mono">${formatarMoeda(resumo.externo.valor)}</strong>
          <span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.externo.qtd)} un. · total mov. ${formatarMoeda(resumo.externoTotal.valor)}</span>
        </div>
      </div>`;
  }

  /* ===================================================================
   * Modal: movimentar estoque a partir de um cartão
   * =================================================================== */
  function abrirModalMovimentacaoEstoque(clienteId, tarefaId) {
    estado.estoqueContexto = { clienteId, tarefaId: tarefaId || '' };
    estado.estoqueLinhas = [];
    estado.estoqueMaterialId = '';
    estado.estoqueResultadoIndex = 0;
    estado.estoqueResultadosAbertos = false;
    estado.estoqueUltimoTermo = null;
    const contexto = contextoDoEstoque();
    if (!contexto) return;

    const modal = document.getElementById('modal-stock-move');
    if (!modal) return;

    const titulo = document.getElementById('stock-move-title');
    if (titulo) titulo.textContent = 'Movimentar estoque';
    const subtitulo = document.getElementById('stock-move-subtitle');
    if (subtitulo) {
      const codigo = contexto.tarefa ? contexto.tarefa.code : contexto.cliente.code;
      const nome = contexto.tarefa ? contexto.tarefa.text : contexto.cliente.name;
      const tipo = contexto.tarefa ? 'Atividade' : (contexto.cliente.recordType === 'interno' ? 'Serviço interno' : 'Instalação');
      subtitulo.innerHTML = `<span class="sm-context-code">${escaparAtributo(codigo || '')}</span><span class="sm-context-name">${escaparAtributo(nome || '')}</span><span class="sm-context-kind">${tipo}</span>`;
    }

    const campoObs = document.getElementById('stock-move-obs');
    if (campoObs) campoObs.value = '';
    const campoBusca = document.getElementById('stock-move-search');
    if (campoBusca) campoBusca.value = '';
    const campoQtd = document.getElementById('stock-move-qty');
    if (campoQtd) campoQtd.value = '';
    const detalhesObs = document.getElementById('stock-move-obs-details');
    if (detalhesObs) detalhesObs.open = false;

    definirTipoMovimentacaoEstoque('SAIDA', true);
    preencherMateriaisDoModal();
    renderizarLinhasDoModal();
    renderizarHistoricoDoModal();
    atualizarPreviewDoModal();

    modal.classList.remove('hidden');
    document.body.classList.add('modal-estoque-aberto');
    instalarAtalhosModalEstoque();
    if (campoBusca) setTimeout(() => campoBusca.focus(), 80);
  }

  function fecharModalMovimentacaoEstoque() {
    const modal = document.getElementById('modal-stock-move');
    if (modal) modal.classList.add('hidden');
    document.body.classList.remove('modal-estoque-aberto');
    estado.estoqueContexto = null;
    estado.estoqueLinhas = [];
    estado.estoqueMaterialId = '';
    estado.estoqueResultadosAbertos = false;
  }

  /* Fechar pelo X/Esc/Cancelar: só descarta itens com confirmação explícita. */
  function solicitarFechamentoMovimentacaoEstoque() {
    if (estado.estoqueLinhas.length) {
      const confirmar = window.confirm(
        `Descartar os ${estado.estoqueLinhas.length} item(ns) adicionados e fechar a movimentação?`
      );
      if (!confirmar) return;
    }
    fecharModalMovimentacaoEstoque();
  }

  /* -------------------------------------------------------------------
   * Combobox de material: busca, ordenação por uso e navegação por teclado
   * ----------------------------------------------------------------- */
  function usoDosMateriais() {
    const contexto = contextoDoEstoque();
    const usadosNoContexto = new Set();
    const frequencia = new Map();
    try {
      if (contexto) {
        const movs = contexto.tarefa
          ? movimentosDoContexto(contexto.cliente.id, contexto.tarefa.id)
          : movimentosDoContexto(contexto.cliente.id, '');
        movs.forEach(mov => usadosNoContexto.add(Number(mov.materialId)));
      }
      const base = obterBase();
      (base.movimentacoes || []).forEach(mov => {
        const id = Number(mov.materialId);
        frequencia.set(id, (frequencia.get(id) || 0) + 1);
      });
    } catch (_) {}
    return { usadosNoContexto, frequencia };
  }

  function materiaisDoModal() {
    const campo = document.getElementById('stock-move-search');
    const termo = Util.normalizarTexto(campo ? campo.value : '');
    const { usadosNoContexto, frequencia } = usoDosMateriais();
    return listarMateriais()
      .filter(m => {
        if (!termo) return true;
        return Util.normalizarTexto(`${m.desc} ${m.categoria} ${m.id} ${m.un}`).includes(termo);
      })
      .sort((a, b) => {
        const contextoA = usadosNoContexto.has(Number(a.id)) ? 0 : 1;
        const contextoB = usadosNoContexto.has(Number(b.id)) ? 0 : 1;
        if (contextoA !== contextoB) return contextoA - contextoB;
        const usosA = frequencia.get(Number(a.id)) || 0;
        const usosB = frequencia.get(Number(b.id)) || 0;
        if (usosA !== usosB) return usosB - usosA;
        return a.desc.localeCompare(b.desc, 'pt-BR');
      });
  }

  function materiaisFiltradosDoModal() {
    return materiaisDoModal();
  }

  function preencherMateriaisDoModal() {
    const seletor = document.getElementById('stock-move-material');
    if (!seletor) return;
    const lista = materiaisFiltradosDoModal();
    const atual = estado.estoqueMaterialId ? String(estado.estoqueMaterialId) : '';
    seletor.innerHTML = '<option value="">Selecione um material...</option>' + lista
      .map(m => `<option value="${m.id}">#${m.id} · ${escaparAtributo(m.desc)} — ${formatarNumero(m.qtdEstoque)} ${escaparAtributo(m.un)} · ${formatarMoeda(m.precoUnitario)}</option>`)
      .join('');
    if (atual && lista.some(m => String(m.id) === atual)) seletor.value = atual;
    else seletor.value = '';
    /* Digitar sempre abre a lista; foco programático (após adicionar) não. */
    if ((document.getElementById('stock-move-search')?.value || '').trim()) {
      estado.estoqueResultadosAbertos = true;
    }
    renderizarResultadosMateriais();
  }

  function renderizarResultadosMateriais() {
    const container = document.getElementById('stock-move-results');
    const campo = document.getElementById('stock-move-search');
    if (!container) return;
    const termo = (campo ? campo.value : '').trim();
    if (estado.estoqueUltimoTermo !== termo) {
      estado.estoqueUltimoTermo = termo;
      estado.estoqueResultadoIndex = 0;
    }
    const { usadosNoContexto, frequencia } = usoDosMateriais();
    const lista = materiaisDoModal();
    const limite = termo ? 40 : 8;
    const exibidos = lista.slice(0, limite);
    estado.estoqueResultados = exibidos;

    const aberto = !!estado.estoqueResultadosAbertos;
    container.classList.toggle('aberto', aberto);
    if (campo) campo.setAttribute('aria-expanded', String(aberto));

    if (!exibidos.length) {
      container.innerHTML = `<div class="sm-result-vazio"><i class="fa-solid fa-magnifying-glass"></i> Nenhum material encontrado para “${escaparAtributo(termo)}”.</div>`;
      return;
    }

    if (estado.estoqueResultadoIndex >= exibidos.length) estado.estoqueResultadoIndex = 0;
    container.innerHTML = `
      <div class="sm-results-head">${termo ? `${exibidos.length} resultado(s)` : 'Sugestões por uso e catálogo'}</div>
      ${exibidos.map((m, indice) => {
        const usadoAqui = usadosNoContexto.has(Number(m.id));
        const usos = frequencia.get(Number(m.id)) || 0;
        const ativo = indice === estado.estoqueResultadoIndex;
        const semSaldo = Number(m.qtdEstoque) <= 0;
        const selecionado = String(estado.estoqueMaterialId) === String(m.id);
        return `<button type="button" role="option" id="stock-move-opt-${m.id}" aria-selected="${ativo}"
          class="sm-result ${ativo ? 'sm-result-ativo' : ''} ${semSaldo ? 'sm-result-sem-saldo' : ''} ${selecionado ? 'sm-result-escolhido' : ''}"
          onclick="selecionarMaterialEstoque(${m.id})">
          <span class="sm-result-main">
            <span class="sm-result-title">${escaparAtributo(m.desc)}</span>
            <span class="sm-result-meta"><span class="sm-result-code">#${m.id}</span>${escaparAtributo(m.categoria || 'Sem categoria')} · ${escaparAtributo(m.un)}</span>
          </span>
          <span class="sm-result-side">
            <span class="sm-result-saldo ${semSaldo ? 'sm-saldo-zerado' : ''}">${formatarNumero(m.qtdEstoque)} ${escaparAtributo(m.un)}</span>
            <span class="sm-result-preco">${formatarMoeda(m.precoUnitario)}</span>
            ${usadoAqui ? '<span class="sm-result-badge">Usado aqui</span>' : usos ? '<span class="sm-result-badge sm-result-badge-freq">Frequente</span>' : ''}
          </span>
        </button>`;
      }).join('')}`;
  }

  function abrirResultadosMateriaisEstoque() {
    if (estado.estoqueSuprimirAberturaBusca) {
      estado.estoqueSuprimirAberturaBusca = false;
      estado.estoqueResultadosAbertos = false;
      renderizarResultadosMateriais();
      return;
    }
    estado.estoqueResultadosAbertos = true;
    renderizarResultadosMateriais();
  }

  function fecharResultadosMateriaisEstoque() {
    estado.estoqueResultadosAbertos = false;
    const container = document.getElementById('stock-move-results');
    if (container) container.classList.remove('aberto');
    const campo = document.getElementById('stock-move-search');
    if (campo) campo.setAttribute('aria-expanded', 'false');
  }

  function limparBuscaMaterialEstoque() {
    const campo = document.getElementById('stock-move-search');
    if (campo) campo.value = '';
    limparSelecaoMaterialEstoque(true);
    estado.estoqueResultadosAbertos = true;
    preencherMateriaisDoModal();
    if (campo) campo.focus();
  }

  function destacarResultadoMateriais() {
    const container = document.getElementById('stock-move-results');
    if (!container) return;
    container.querySelectorAll('.sm-result').forEach(el => {
      const ativo = Number(el.id.replace('stock-move-opt-', '')) === Number((estado.estoqueResultados || [])[estado.estoqueResultadoIndex]?.id);
      el.classList.toggle('sm-result-ativo', ativo);
      el.setAttribute('aria-selected', String(ativo));
      if (ativo && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function teclaBuscaMaterialEstoque(evento) {
    const total = (estado.estoqueResultados || []).length;
    if (evento.key === 'ArrowDown') {
      evento.preventDefault();
      if (!estado.estoqueResultadosAbertos) { abrirResultadosMateriaisEstoque(); return; }
      estado.estoqueResultadoIndex = total ? (estado.estoqueResultadoIndex + 1) % total : 0;
      destacarResultadoMateriais();
      return;
    }
    if (evento.key === 'ArrowUp') {
      evento.preventDefault();
      estado.estoqueResultadoIndex = total ? (estado.estoqueResultadoIndex - 1 + total) % total : 0;
      destacarResultadoMateriais();
      return;
    }
    if (evento.key === 'Enter') {
      evento.preventDefault();
      const material = (estado.estoqueResultados || [])[estado.estoqueResultadoIndex];
      if (material) selecionarMaterialEstoque(material.id);
      return;
    }
    if (evento.key === 'Escape') {
      evento.preventDefault();
      evento.stopPropagation();
      if (estado.estoqueResultadosAbertos) fecharResultadosMateriaisEstoque();
    }
  }

  function selecionarMaterialEstoque(id) {
    const material = obterMaterial(id);
    if (!material) return;
    estado.estoqueMaterialId = material.id;
    const seletor = document.getElementById('stock-move-material');
    if (seletor) seletor.value = String(material.id);
    const campo = document.getElementById('stock-move-search');
    if (campo) campo.value = material.desc;
    const alvo = document.getElementById('stock-move-selected');
    if (alvo) {
      alvo.innerHTML = `<div class="sm-selected-main">
          <span class="sm-selected-code">#${material.id}</span>
          <strong>${escaparAtributo(material.desc)}</strong>
          <span class="sm-selected-meta">${escaparAtributo(material.categoria || 'Sem categoria')} · ${escaparAtributo(material.un)}</span>
        </div>
        <div class="sm-selected-side">
          <span class="sm-selected-label">Saldo disponível</span>
          <strong class="${Number(material.qtdEstoque) <= 0 ? 'sm-saldo-zerado' : ''}">${formatarNumero(material.qtdEstoque)} ${escaparAtributo(material.un)}</strong>
          <span class="sm-selected-price">${formatarMoeda(material.precoUnitario)} / ${escaparAtributo(material.un)}</span>
        </div>`;
    }
    fecharResultadosMateriaisEstoque();
    atualizarPreviewDoModal();
    const qtd = document.getElementById('stock-move-qty');
    if (qtd) setTimeout(() => { qtd.focus(); qtd.select(); }, 40);
  }

  function limparSelecaoMaterialEstoque(manterBusca) {
    estado.estoqueMaterialId = '';
    const seletor = document.getElementById('stock-move-material');
    if (seletor) seletor.value = '';
    const alvo = document.getElementById('stock-move-selected');
    if (alvo) alvo.innerHTML = '';
    const campo = document.getElementById('stock-move-search');
    if (campo && !manterBusca) campo.value = '';
    const qtd = document.getElementById('stock-move-qty');
    if (qtd) qtd.value = '';
    atualizarPreviewDoModal();
  }

  function definirTipoMovimentacaoEstoque(tipo, silencioso) {
    const permitidos = ['SAIDA', 'ENTRADA', 'AJUSTE'];
    const escolhido = permitidos.includes(tipo) ? tipo : 'SAIDA';
    const oculto = document.getElementById('stock-move-type');
    if (oculto) oculto.value = escolhido;
    document.querySelectorAll('#modal-stock-move .sm-op').forEach(botao => {
      const ativo = botao.getAttribute('data-tipo') === escolhido;
      botao.classList.toggle('sm-op-ativa', ativo);
      botao.setAttribute('aria-pressed', String(ativo));
    });
    if (!silencioso) atualizarPreviewDoModal();
  }

  function passoQuantidadeMovimentacaoEstoque(delta, evento) {
    const campo = document.getElementById('stock-move-qty');
    if (!campo) return;
    const passo = evento && evento.shiftKey ? 10 : 1;
    const atual = Number(campo.value) || 0;
    const novo = Math.max(0, atual + (Number(delta) < 0 ? -passo : passo));
    campo.value = String(Number(novo.toFixed(3)));
    atualizarPreviewDoModal();
    campo.focus();
  }

  function definirQuantidadeMovimentacaoEstoque(valor) {
    const campo = document.getElementById('stock-move-qty');
    if (!campo) return;
    if (valor === 'saldo') {
      const material = obterMaterial(estado.estoqueMaterialId);
      if (!material) {
        Visao.exibirAviso('Selecione um material para usar o saldo total.');
        const busca = document.getElementById('stock-move-search');
        if (busca) busca.focus();
        return;
      }
      campo.value = String(Number(material.qtdEstoque) || 0);
    } else {
      campo.value = String(Number(valor) || 0);
    }
    atualizarPreviewDoModal();
    campo.focus();
    campo.select();
  }

  function teclaQuantidadeEstoque(evento) {
    if (evento.key === 'Enter') {
      evento.preventDefault();
      adicionarItemMovimentacaoEstoque();
    }
  }

  function aplicarObservacaoRapidaEstoque(texto) {
    const campo = document.getElementById('stock-move-obs');
    if (!campo) return;
    campo.value = texto;
    const detalhes = document.getElementById('stock-move-obs-details');
    if (detalhes) detalhes.open = true;
    campo.focus();
  }

  function renderizarLinhasDoModal() {
    const corpo = document.getElementById('stock-move-lines');
    if (!corpo) return;
    if (!estado.estoqueLinhas.length) {
      corpo.innerHTML = '<div class="sm-empty"><i class="fa-solid fa-box-open"></i><span>Nenhum item adicionado. Busque o material, informe a quantidade e toque em Adicionar.</span></div>';
      return;
    }
    corpo.innerHTML = estado.estoqueLinhas.map((linha, indice) => {
      const material = obterMaterial(linha.materialId);
      const un = material ? material.un : '';
      const preco = material ? material.precoUnitario : 0;
      return `
        <div class="sm-line" data-indice="${indice}">
          <div class="sm-line-main">
            <span class="sm-line-code">#${linha.materialId}</span>
            <strong class="sm-line-desc">${escaparAtributo(linha.desc)}</strong>
            <span class="sm-line-unit">${formatarMoeda(preco)} / ${escaparAtributo(un)}</span>
          </div>
          <div class="sm-line-qty">
            <button type="button" onclick="alterarQuantidadeItemMovimentacaoEstoque(${indice},-1)" aria-label="Diminuir ${escaparAtributo(linha.desc)}">−</button>
            <input type="number" id="stock-line-qty-${indice}" min="0" step="any" value="${linha.qtd}"
                   onchange="definirQuantidadeItemMovimentacaoEstoque(${indice},this.value)"
                   onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}"
                   aria-label="Quantidade de ${escaparAtributo(linha.desc)}">
            <button type="button" onclick="alterarQuantidadeItemMovimentacaoEstoque(${indice},1)" aria-label="Aumentar ${escaparAtributo(linha.desc)}">+</button>
          </div>
          <div class="sm-line-sub" id="stock-line-sub-${indice}">${formatarMoeda(preco * linha.qtd)}<span>${formatarNumero(linha.qtd)} ${escaparAtributo(un)}</span></div>
          <button type="button" class="sm-line-remove" onclick="removerItemMovimentacaoEstoque(${indice})" aria-label="Remover ${escaparAtributo(linha.desc)}"><i class="fa-solid fa-xmark"></i></button>
        </div>`;
    }).join('');
  }

  function atualizarPreviewDoModal() {
    const oculto = document.getElementById('stock-move-type');
    const tipo = oculto && oculto.value ? oculto.value : 'SAIDA';
    const rotuloQtd = document.getElementById('stock-move-qty-label');
    if (rotuloQtd) rotuloQtd.textContent = tipo === 'AJUSTE' ? 'Novo saldo exato' : 'Quantidade';

    const material = obterMaterial(estado.estoqueMaterialId);
    const campoQtd = document.getElementById('stock-move-qty');
    const qtd = campoQtd ? Number(campoQtd.value) : 0;
    const previa = document.getElementById('stock-move-preview');
    const botaoSaldo = document.getElementById('stock-move-qty-total');
    if (botaoSaldo) botaoSaldo.disabled = !material;

    if (previa) {
      if (!material) {
        previa.className = 'sm-preview';
        previa.innerHTML = 'Selecione um material para ver o saldo disponível e o saldo após a movimentação.';
      } else {
        const saldoAtual = Number(material.qtdEstoque) || 0;
        const valida = Number.isFinite(qtd) && qtd >= 0;
        const saldoFinal = tipo === 'SAIDA' ? saldoAtual - qtd : tipo === 'ENTRADA' ? saldoAtual + qtd : qtd;
        const excede = tipo === 'SAIDA' && qtd > saldoAtual + 1e-9;
        const subtotal = (Number(material.precoUnitario) || 0) * (valida ? qtd : 0);
        previa.className = 'sm-preview' + (excede ? ' sm-preview-erro' : '') + (!valida ? ' sm-preview-erro' : '');
        if (excede) {
          previa.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> <strong>Saldo insuficiente:</strong> disponível ${formatarNumero(saldoAtual)} ${escaparAtributo(material.un)}. Reduza a quantidade para continuar.`;
        } else if (!valida) {
          previa.innerHTML = '<i class="fa-solid fa-circle-exclamation"></i> Informe uma quantidade válida (zero ou maior).';
        } else {
          previa.innerHTML = `<span><strong>Saldo após:</strong> ${formatarNumero(Math.max(0, saldoFinal))} ${escaparAtributo(material.un)}</span><span class="sm-preview-sep">·</span><span><strong>Subtotal:</strong> ${formatarMoeda(subtotal)}</span>`;
        }
      }
    }

    const total = estado.estoqueLinhas.reduce((soma, linha) => {
      const item = obterMaterial(linha.materialId);
      return soma + (item ? item.precoUnitario * linha.qtd : 0);
    }, 0);
    const alvo = document.getElementById('stock-move-total');
    if (alvo) alvo.textContent = formatarMoeda(total);
    const contador = document.getElementById('stock-move-count');
    if (contador) contador.textContent = String(estado.estoqueLinhas.length);
    const contadorFoot = document.getElementById('stock-move-count-foot');
    if (contadorFoot) contadorFoot.textContent = String(estado.estoqueLinhas.length);
    const confirmar = document.getElementById('stock-move-confirm');
    if (confirmar) confirmar.disabled = estado.estoqueLinhas.length === 0;
  }

  function renderizarHistoricoDoModal() {
    const container = document.getElementById('stock-move-history');
    if (!container) return;
    const contexto = contextoDoEstoque();
    if (!contexto) { container.innerHTML = ''; return; }
    const movimentos = contexto.tarefa
      ? movimentosDoContexto(contexto.cliente.id, contexto.tarefa.id)
      : movimentosDoContexto(contexto.cliente.id, '');
    const resumo = resumirMovimentos(movimentos);

    if (!movimentos.length) {
      container.innerHTML = `<details class="sm-history"><summary><span><i class="fa-solid fa-clock-rotate-left"></i> Histórico deste contexto <b>(0)</b></span><i class="fa-solid fa-chevron-down"></i></summary><div class="sm-history-list"><p class="sm-history-empty">Nenhuma movimentação de estoque registrada neste contexto ainda.</p></div></details>`;
      return;
    }

    container.innerHTML = `
      <details class="sm-history">
        <summary>
          <span><i class="fa-solid fa-clock-rotate-left"></i> Histórico deste contexto <b>(${resumo.lancamentos})</b></span>
          <i class="fa-solid fa-chevron-down"></i>
        </summary>
        <div class="sm-history-list">
          ${movimentos.slice(0, 12).map(mov => `
            <div class="sm-history-row">
              <span class="sm-history-date">${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))}</span>
              <span class="sm-history-desc">${escaparAtributo(mov.desc)}</span>
              <span class="sm-history-tipo">${chipTipo(mov.tipo)}</span>
              <span class="sm-history-qtd">${formatarNumero(Math.abs(variacaoDoMovimento(mov)))}</span>
              <span class="sm-history-valor">${formatarMoeda(valorDoMovimento(mov, new Map([[mov.materialId, obterMaterial(mov.materialId)]])))}</span>
            </div>`).join('')}
          ${movimentos.length > 12 ? `<p class="sm-history-more">+${movimentos.length - 12} lançamento(s) no histórico completo do relatório.</p>` : ''}
        </div>
      </details>`;
  }

  /* -------------------------------------------------------------------
   * Teclado, foco preso e atalhos globais do modal
   * ----------------------------------------------------------------- */
  function elementoDigitavel(alvo) {
    if (!alvo) return false;
    const tag = (alvo.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || alvo.isContentEditable;
  }

  function atalhosModalEstoque(evento) {
    const modal = document.getElementById('modal-stock-move');
    if (!modal || modal.classList.contains('hidden')) return;

    if (evento.key === 'Escape') {
      if (estado.estoqueResultadosAbertos) {
        evento.preventDefault();
        fecharResultadosMateriaisEstoque();
        return;
      }
      evento.preventDefault();
      solicitarFechamentoMovimentacaoEstoque();
      return;
    }

    if ((evento.ctrlKey || evento.metaKey) && evento.key === 'Enter') {
      evento.preventDefault();
      confirmarMovimentacaoEstoque();
      return;
    }

    if (evento.key === '/' && !elementoDigitavel(evento.target)) {
      evento.preventDefault();
      const busca = document.getElementById('stock-move-search');
      if (busca) { busca.focus(); abrirResultadosMateriaisEstoque(); }
      return;
    }

    if (evento.key === 'Tab') {
      const focaveis = [...modal.querySelectorAll('button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
        .filter(el => el.offsetParent !== null || el === document.activeElement);
      if (!focaveis.length) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (evento.shiftKey && document.activeElement === primeiro) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && document.activeElement === ultimo) {
        evento.preventDefault();
        primeiro.focus();
      }
    }
  }

  function instalarAtalhosModalEstoque() {
    if (estado.estoqueAtalhosInstalados) return;
    estado.estoqueAtalhosInstalados = true;
    document.addEventListener('keydown', atalhosModalEstoque);
  }

  /* ===================================================================
   * Tela de gerenciamento: seção de estoque do registro
   * =================================================================== */
  function renderizarHistoricoEstoqueGerenciamento(cliente) {
    const container = document.getElementById('management-stock-area');
    if (!container || !cliente) return;
    const movimentos = movimentosDoRegistroCompleto(cliente);
    const resumo = resumirMovimentos(movimentos);
    const temAtividades = (cliente.tasks || []).length > 0;

    const resumoHtml = resumoEmLinha(resumo);
    const linhas = movimentos.map(mov => {
      const classe = EstoqueIntegracao.classificacaoDoMovimento(mov);
      return `
        <tr class="border-b border-zinc-100 align-top">
          <td class="p-2.5 text-[11px] font-mono whitespace-nowrap">${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))}<br><span class="text-zinc-400">${new Date(mov.data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span></td>
          <td class="p-2.5 text-xs">${escaparAtributo(rotuloOrigem(mov))}<br>${chipOrigem(classe)}</td>
          <td class="p-2.5 text-xs"><span class="font-mono text-[10px] text-zinc-500 mr-1">#${mov.materialId}</span>${escaparAtributo(mov.desc)}</td>
          <td class="p-2.5 text-center">${chipTipo(mov.tipo)}</td>
          <td class="p-2.5 text-right text-xs font-mono">${formatarNumero(Math.abs(variacaoDoMovimento(mov)))}</td>
          <td class="p-2.5 text-right text-xs font-mono">${formatarMoeda(valorDoMovimento(mov, new Map([[mov.materialId, obterMaterial(mov.materialId)]])))}</td>
          <td class="p-2.5 text-[11px] text-zinc-500">${escaparAtributo(mov.obs || '—')}</td>
        </tr>`;
    }).join('');

    container.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-xs font-bold text-zinc-500 uppercase tracking-wider flex items-center">
              <i class="fa-solid fa-boxes-stacked mr-1.5 text-zinc-400"></i> Estoque e Materiais do Registro
            </h3>
            <p class="text-[11px] text-zinc-500 mt-0.5">Inclui a instalação e todas as atividades vinculadas. Cada saída fica registrada com a origem.</p>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">
            <button type="button" onclick="abrirModalMovimentacaoEstoque('${cliente.id}','')" class="bg-zinc-900 hover:bg-zinc-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-all flex items-center shadow-2xs">
              <i class="fa-solid fa-boxes-stacked mr-1.5"></i> Movimentar (instalação)
            </button>
            ${temAtividades ? `<span class="text-[11px] text-zinc-400">ou use o botão de estoque em cada atividade</span>` : ''}
          </div>
        </div>
        ${resumoHtml}
        ${movimentos.length ? `
          <div class="overflow-x-auto rounded-lg border border-zinc-200">
            <table class="w-full text-left">
              <thead class="bg-zinc-50 text-[10px] uppercase text-zinc-500">
                <tr><th class="p-2.5">Data</th><th class="p-2.5">Origem</th><th class="p-2.5">Material</th><th class="p-2.5 text-center">Tipo</th><th class="p-2.5 text-right">Qtd.</th><th class="p-2.5 text-right">Valor</th><th class="p-2.5">Obs.</th></tr>
              </thead>
              <tbody>${linhas}</tbody>
            </table>
          </div>` : '<p class="text-xs text-zinc-400 italic p-2">Nenhum material movimentado neste registro ainda. Use “Movimentar (instalação)” ou o botão de estoque de uma atividade.</p>'}
      </div>`;
  }

  /* ===================================================================
   * Relatório completo de movimentações de estoque
   * =================================================================== */
  function preencherFiltrosRelatorioEstoque() {
    const filtros = estado.estoqueFiltrosRelatorio;
    const categorias = listarCategorias();
    const seletorCategoria = document.getElementById('stock-report-category');
    if (seletorCategoria) {
      seletorCategoria.innerHTML = '<option value="">Todas as categorias</option>' +
        categorias.map(c => `<option value="${escaparAtributo(c)}">${escaparAtributo(c)}</option>`).join('');
      seletorCategoria.value = filtros.categoria || '';
    }
    const seletorMaterial = document.getElementById('stock-report-material');
    if (seletorMaterial) {
      seletorMaterial.innerHTML = '<option value="">Todos os materiais</option>' +
        listarMateriais().map(m => `<option value="${m.id}">#${m.id} · ${escaparAtributo(m.desc)}</option>`).join('');
      seletorMaterial.value = filtros.materialId || '';
    }
    const campos = {
      'stock-report-from': filtros.de || '',
      'stock-report-to': filtros.ate || '',
      'stock-report-type': filtros.tipo || '',
      'stock-report-origin': filtros.origem || '',
      'stock-report-search': filtros.termo || ''
    };
    Object.entries(campos).forEach(([id, valor]) => {
      const campo = document.getElementById(id);
      if (campo) campo.value = valor;
    });
    const incluir = document.getElementById('stock-report-include-counts');
    if (incluir) incluir.checked = !!filtros.incluirContagens;
  }

  function lerFiltrosRelatorioEstoque() {
    const valor = id => {
      const campo = document.getElementById(id);
      return campo ? campo.value : '';
    };
    const anterior = estado.estoqueFiltrosRelatorio || {};
    estado.estoqueFiltrosRelatorio = {
      de: valor('stock-report-from'),
      ate: valor('stock-report-to'),
      tipo: valor('stock-report-type'),
      origem: valor('stock-report-origin'),
      categoria: valor('stock-report-category'),
      materialId: valor('stock-report-material'),
      termo: valor('stock-report-search').trim(),
      incluirContagens: !!(document.getElementById('stock-report-include-counts') || {}).checked,
      apenasContagens: !!anterior.apenasContagens
    };
    return estado.estoqueFiltrosRelatorio;
  }

  function alternarIncluirContagensRelatorioEstoque(ativo) {
    estado.estoqueFiltrosRelatorio.incluirContagens = !!ativo;
    estado.estoqueFiltrosRelatorio.apenasContagens = false;
    renderizarRelatorioEstoque(false);
  }

  function alternarVerContagensRelatorioEstoque() {
    estado.estoqueFiltrosRelatorio.apenasContagens = !estado.estoqueFiltrosRelatorio.apenasContagens;
    renderizarRelatorioEstoque(false);
  }

  function renderizarRelatorioEstoque(forcarFiltros) {
    const container = document.getElementById('stock-report-body');
    if (!container) return;
    if (forcarFiltros !== false) preencherFiltrosRelatorioEstoque();

    const relatorio = EstoqueIntegracao.gerarRelatorio(estado.estoqueFiltrosRelatorio);
    const { listaDetalhe, resumo, contagens, contagensResumo, estoqueAtual, incluirContagens, apenasContagens, porAtividade, porMaterial, porId } = relatorio;

    const filtrosAtivos = Object.entries(estado.estoqueFiltrosRelatorio)
      .filter(([k, v]) => v !== '' && k !== 'apenasContagens' && k !== 'incluirContagens')
      .map(([k, v]) => `${k}=${v}`).join(' · ');

    const htmlResumo = `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div class="p-3 rounded-lg border border-zinc-200 bg-white"><span class="block text-[10px] font-bold uppercase text-zinc-500">Lançamentos</span><strong class="text-lg font-mono">${resumo.lancamentos}</strong></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white"><span class="block text-[10px] font-bold uppercase text-zinc-500">Itens</span><strong class="text-lg font-mono">${resumo.itens}</strong></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white"><span class="block text-[10px] font-bold uppercase text-zinc-500">Quantidade</span><strong class="text-lg font-mono">${formatarNumero(resumo.quantidade)}</strong></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white stock-value-card">
          <span class="block text-[10px] font-bold uppercase text-zinc-500">Valor total movimentado</span>
          <strong class="text-lg font-mono">${formatarMoeda(resumo.valor)}</strong>
          <span class="stock-stock-ref"><i class="fa-solid fa-warehouse"></i> Em estoque: <b>${formatarMoeda(estoqueAtual.valor)}</b> · ${formatarNumero(estoqueAtual.quantidade)} un.</span>
        </div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-emerald-500"><span class="block text-[10px] font-bold uppercase text-zinc-500">Entradas</span><strong class="text-lg font-mono text-zinc-900">${formatarMoeda(resumo.entradas.valor)}</strong><span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.entradas.qtd)} un.</span></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-rose-500"><span class="block text-[10px] font-bold uppercase text-zinc-500">Saídas</span><strong class="text-lg font-mono text-zinc-900">${formatarMoeda(resumo.saidas.valor)}</strong><span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.saidas.qtd)} un.</span></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-slate-400"><span class="block text-[10px] font-bold uppercase text-zinc-500">Interno (saídas)</span><strong class="text-lg font-mono text-zinc-900">${formatarMoeda(resumo.interno.valor)}</strong><span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.interno.qtd)} un. · total mov. ${formatarMoeda(resumo.internoTotal.valor)}</span></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-amber-500"><span class="block text-[10px] font-bold uppercase text-zinc-500">Externo (saídas)</span><strong class="text-lg font-mono text-zinc-900">${formatarMoeda(resumo.externo.valor)}</strong><span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.externo.qtd)} un. · total mov. ${formatarMoeda(resumo.externoTotal.valor)}</span></div>
      </div>
      <div class="stock-count-note ${incluirContagens ? 'stock-count-included' : ''}">
        <div class="stock-count-note-main">
          <i class="fa-solid fa-calculator"></i>
          <div>
            <strong>Contagens sem vínculo ${incluirContagens ? '(incluídas nos totais)' : '(excluídas dos totais)'}</strong>
            <span>${contagens.length} lançamento(s) · ${formatarNumero(contagensResumo.quantidade)} un. · ${formatarMoeda(contagensResumo.valor)}</span>
            <small>Entradas antigas de contagem, lançadas como ENTRADA sem nota/instalação/atividade. Devem ser tratadas como AJUSTE.</small>
          </div>
        </div>
        <button type="button" class="stock-count-link" onclick="alternarVerContagensRelatorioEstoque()">
          <i class="fa-solid ${apenasContagens ? 'fa-arrow-left' : 'fa-list'}"></i> ${apenasContagens ? 'Voltar ao relatório' : 'Ver quais'}
        </button>
      </div>`;

    const linhasAtividade = porAtividade.slice(0, 12).map(item => `
      <tr class="border-b border-zinc-100">
        <td class="p-2 text-xs">${escaparAtributo(item.rotulo)}<br><span class="text-[10px] text-zinc-400">${escaparAtributo(item.detalhe || '')}</span></td>
        <td class="p-2 text-center">${chipOrigem(item.classe || 'semVinculo')}</td>
        <td class="p-2 text-center text-xs font-mono">${item.lancamentos}</td>
        <td class="p-2 text-right text-xs font-mono">${formatarNumero(item.qtd)}</td>
        <td class="p-2 text-right text-xs font-mono font-bold">${formatarMoeda(item.valor)}</td>
      </tr>`).join('') || '<tr><td colspan="5" class="p-3 text-xs text-zinc-400 italic">Sem movimentações no período.</td></tr>';

    const linhasMaterial = porMaterial.slice(0, 12).map(item => `
      <tr class="border-b border-zinc-100">
        <td class="p-2 text-xs">${escaparAtributo(item.rotulo)}<br><span class="text-[10px] text-zinc-400">${escaparAtributo(item.detalhe || '')}</span></td>
        <td class="p-2 text-center text-xs font-mono">${item.lancamentos}</td>
        <td class="p-2 text-right text-xs font-mono">${formatarNumero(item.qtd)}</td>
        <td class="p-2 text-right text-xs font-mono font-bold">${formatarMoeda(item.valor)}</td>
      </tr>`).join('') || '<tr><td colspan="4" class="p-3 text-xs text-zinc-400 italic">Sem movimentações no período.</td></tr>';

    const linhasTabela = listaDetalhe.map(mov => {
      const classe = EstoqueIntegracao.classificacaoDoMovimento(mov);
      const material = porId.get(mov.materialId);
      const ehContagem = ehEntradaSemVinculo(mov);
      return `
        <tr class="border-b border-zinc-100 hover:bg-zinc-50/70 ${ehContagem ? 'stock-row-contagem' : ''}">
          <td class="p-2.5 text-[11px] font-mono whitespace-nowrap">${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))} ${new Date(mov.data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</td>
          <td class="p-2.5 text-[11px] text-zinc-600">${escaparAtributo(mov.desc)}<br><span class="text-[10px] text-zinc-400">${material ? escaparAtributo(material.categoria) + ' · ' + escaparAtributo(material.un) : ''}${mov.grupoId ? ' · grupo ' + escaparAtributo(mov.grupoId.slice(-6)) : ''}</span></td>
          <td class="p-2.5 text-xs">${ehContagem ? chipContagem() : escaparAttOrigem(mov) + chipOrigem(classe)}</td>
          <td class="p-2.5 text-center">${chipTipo(mov.tipo)}</td>
          <td class="p-2.5 text-right text-xs font-mono">${formatarNumero(Math.abs(variacaoDoMovimento(mov)))}</td>
          <td class="p-2.5 text-right text-xs font-mono">${formatarMoeda(EstoqueIntegracao.valorDoMovimento(mov, porId))}</td>
          <td class="p-2.5 text-center text-[11px] font-mono">${formatarNumero(mov.saldoAnterior)} → ${formatarNumero(mov.saldoNovo)}</td>
          <td class="p-2.5 text-[11px] text-zinc-500">${escaparAtributo(mov.obs || '—')}</td>
          <td class="p-2.5 text-center">
            ${(mov.tipo === 'AJUSTE' || mov.tipo === 'CADASTRO')
              ? `<button type="button" onclick="abrirModalExclusaoAjusteEstoque(${mov.id})" class="text-[11px] font-semibold text-rose-700 hover:text-rose-900 hover:underline" title="Excluir este ajuste/cadastro do histórico (com senha)">Excluir</button>`
              : '<span class="text-[11px] text-zinc-300" title="Entradas e saídas reais não podem ser excluídas">—</span>'}
          </td>
        </tr>`;
    }).join('') || `<tr><td colspan="9" class="p-6 text-center text-sm text-zinc-400 italic">Nenhuma movimentação encontrada com os filtros atuais.</td></tr>`;

    container.innerHTML = `
      ${htmlResumo}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
        <div class="bg-white rounded-xl border border-zinc-200 overflow-hidden">
          <h3 class="text-xs font-bold uppercase text-zinc-600 p-3 border-b border-zinc-100"><i class="fa-solid fa-diagram-project mr-1.5 text-zinc-400"></i> Totais por atividade / instalação</h3>
          <table class="w-full text-left"><thead class="bg-zinc-50 text-[10px] uppercase text-zinc-500"><tr><th class="p-2">Atividade</th><th class="p-2 text-center">Origem</th><th class="p-2 text-center">Lanç.</th><th class="p-2 text-right">Qtd.</th><th class="p-2 text-right">Valor</th></tr></thead><tbody>${linhasAtividade}</tbody></table>
        </div>
        <div class="bg-white rounded-xl border border-zinc-200 overflow-hidden">
          <h3 class="text-xs font-bold uppercase text-zinc-600 p-3 border-b border-zinc-100"><i class="fa-solid fa-cubes mr-1.5 text-zinc-400"></i> Totais por material</h3>
          <table class="w-full text-left"><thead class="bg-zinc-50 text-[10px] uppercase text-zinc-500"><tr><th class="p-2">Material</th><th class="p-2 text-center">Lanç.</th><th class="p-2 text-right">Qtd.</th><th class="p-2 text-right">Valor</th></tr></thead><tbody>${linhasMaterial}</tbody></table>
        </div>
      </div>
      <div class="bg-white rounded-xl border border-zinc-200 overflow-hidden">
        <div class="flex flex-wrap items-center justify-between gap-2 p-3 border-b border-zinc-100">
          <h3 class="text-xs font-bold uppercase text-zinc-600"><i class="fa-solid fa-list mr-1.5 text-zinc-400"></i> Movimentações detalhadas (${listaDetalhe.length})${apenasContagens ? ' — contagens sem vínculo' : ''}</h3>
          <span class="text-[10px] text-zinc-400">${filtrosAtivos ? 'Filtros: ' + escaparAtributo(filtrosAtivos) : 'Sem filtros'} · Contagens: ${incluirContagens ? 'incluídas' : 'excluídas'}</span>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead class="bg-zinc-50 text-[10px] uppercase text-zinc-500">
              <tr><th class="p-2.5">Data</th><th class="p-2.5">Material</th><th class="p-2.5">Origem / Serviço</th><th class="p-2.5 text-center">Tipo</th><th class="p-2.5 text-right">Qtd.</th><th class="p-2.5 text-right">Valor</th><th class="p-2.5 text-center">Saldo</th><th class="p-2.5">Obs.</th><th class="p-2.5 text-center">Ações</th></tr>
            </thead>
            <tbody>${linhasTabela}</tbody>
          </table>
        </div>
      </div>`;
  }

  function escaparAttOrigem(mov) {
    if (!mov.origem) return '<span class="text-zinc-400 italic">Sem vínculo</span>';
    const partes = [rotuloOrigem(mov)];
    if (mov.origem.tipo === 'atividade' && mov.origem.clienteNome) partes.push(mov.origem.clienteNome);
    return `${escaparAtributo(partes.join(' · '))}<br>`;
  }

  /* ===================================================================
   * Templates
   * =================================================================== */
  Visao.templates.push({
    alvo: '#modals-root',
    modo: 'beforeend',
    id: 'modal-estoque-movimento',
    html: `
    <div id="modal-stock-move" class="sm-overlay fixed inset-0 z-50 hidden no-print" role="presentation">
      <div class="sm-sheet" role="dialog" aria-modal="true" aria-labelledby="stock-move-title" aria-describedby="stock-move-subtitle">
        <div class="sm-grab" aria-hidden="true"><span></span></div>

        <!-- Cabeçalho fixo com o contexto do cartão -->
        <header class="sm-head">
          <div class="sm-head-text">
            <span class="sm-eyebrow">Movimentar estoque</span>
            <h3 id="stock-move-title" class="sm-title">Movimentar estoque</h3>
            <p id="stock-move-subtitle" class="sm-subtitle">—</p>
          </div>
          <button type="button" onclick="solicitarFechamentoMovimentacaoEstoque()" class="sm-close" aria-label="Fechar movimentação de estoque">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </header>

        <div class="sm-body">
          <!-- Operação: segmented control de 1 toque (o hidden mantém o contrato do controlador) -->
          <div class="sm-block">
            <div class="sm-label-row"><span class="sm-label">Operação</span><span class="sm-hint">Escolha o efeito no saldo</span></div>
            <div class="sm-ops" role="group" aria-label="Tipo de movimentação">
              <button type="button" class="sm-op sm-op-saida sm-op-ativa" data-tipo="SAIDA" onclick="definirTipoMovimentacaoEstoque('SAIDA')" aria-pressed="true">
                <i class="fa-solid fa-arrow-up-from-bracket"></i><span>Saída</span>
              </button>
              <button type="button" class="sm-op sm-op-entrada" data-tipo="ENTRADA" onclick="definirTipoMovimentacaoEstoque('ENTRADA')" aria-pressed="false">
                <i class="fa-solid fa-arrow-down-to-bracket"></i><span>Entrada</span>
              </button>
              <button type="button" class="sm-op sm-op-ajuste" data-tipo="AJUSTE" onclick="definirTipoMovimentacaoEstoque('AJUSTE')" aria-pressed="false">
                <i class="fa-solid fa-sliders"></i><span>Ajuste</span>
              </button>
            </div>
            <input type="hidden" id="stock-move-type" value="SAIDA">
          </div>

          <!-- Combobox de material com busca em tempo real -->
          <div class="sm-block">
            <div class="sm-label-row">
              <label class="sm-label" for="stock-move-search">Material</label>
              <span class="sm-hint"><kbd>/</kbd> buscar · <kbd>↑</kbd><kbd>↓</kbd> navegar · <kbd>Enter</kbd> escolher</span>
            </div>
            <div class="sm-combobox">
              <div class="sm-search">
                <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
                <input type="search" id="stock-move-search" role="combobox" aria-autocomplete="list"
                       aria-controls="stock-move-results" aria-expanded="false" autocomplete="off"
                       placeholder="Buscar por descrição, categoria ou código..."
                       oninput="filtrarMateriaisMovimentacaoEstoque()"
                       onfocus="abrirResultadosMateriaisEstoque()"
                       onkeydown="teclaBuscaMaterialEstoque(event)">
                <button type="button" id="stock-move-search-clear" class="sm-search-clear" onclick="limparBuscaMaterialEstoque()" aria-label="Limpar busca de material">
                  <i class="fa-solid fa-xmark"></i>
                </button>
              </div>
              <div id="stock-move-results" class="sm-results" role="listbox" aria-label="Materiais encontrados"></div>
            </div>
            <div id="stock-move-selected" class="sm-selected" aria-live="polite"></div>
            <select id="stock-move-material" class="sm-native-select" aria-hidden="true" tabindex="-1"></select>
          </div>

          <!-- Quantidade com steppers, chips e prévia de saldo -->
          <div class="sm-block sm-qty-block">
            <div class="sm-label-row">
              <label class="sm-label" for="stock-move-qty" id="stock-move-qty-label">Quantidade</label>
              <span class="sm-hint">Enter adiciona à lista</span>
            </div>
            <div class="sm-stepper">
              <button type="button" class="sm-step" onclick="passoQuantidadeMovimentacaoEstoque(-1,event)" aria-label="Diminuir quantidade">−</button>
              <input type="number" id="stock-move-qty" step="any" min="0" inputmode="decimal" placeholder="0"
                     oninput="atualizarPreviewEstoque()" onkeydown="teclaQuantidadeEstoque(event)">
              <button type="button" class="sm-step" onclick="passoQuantidadeMovimentacaoEstoque(1,event)" aria-label="Aumentar quantidade">+</button>
            </div>
            <div class="sm-chips" role="group" aria-label="Quantidades rápidas">
              <button type="button" onclick="definirQuantidadeMovimentacaoEstoque(1)">1</button>
              <button type="button" onclick="definirQuantidadeMovimentacaoEstoque(5)">5</button>
              <button type="button" onclick="definirQuantidadeMovimentacaoEstoque(10)">10</button>
              <button type="button" id="stock-move-qty-total" onclick="definirQuantidadeMovimentacaoEstoque('saldo')">Saldo total</button>
            </div>
            <p id="stock-move-preview" class="sm-preview" aria-live="polite">Selecione um material e informe a quantidade.</p>
          </div>

          <button type="button" class="sm-add" onclick="adicionarItemMovimentacaoEstoque()">
            <i class="fa-solid fa-plus"></i><span>Adicionar à lista</span><kbd>Enter</kbd>
          </button>

          <!-- Itens lançados: linhas compactas, quantidade editável -->
          <div class="sm-block sm-lines-block">
            <div class="sm-label-row">
              <span class="sm-label">Itens desta movimentação</span>
              <span class="sm-hint"><span id="stock-move-count">0</span> item(ns)</span>
            </div>
            <div id="stock-move-lines" class="sm-lines"></div>
          </div>

          <!-- Observação recolhida + atalhos de texto -->
          <details class="sm-obs" id="stock-move-obs-details">
            <summary><span><i class="fa-regular fa-comment-dots"></i> Observação <small>(opcional)</small></span><i class="fa-solid fa-chevron-down"></i></summary>
            <div class="sm-obs-body">
              <input type="text" id="stock-move-obs" maxlength="160" placeholder="Ex.: materiais aplicados na atividade, NF, devolução...">
              <div class="sm-chips sm-chips-obs">
                <button type="button" onclick="aplicarObservacaoRapidaEstoque('NF')">NF</button>
                <button type="button" onclick="aplicarObservacaoRapidaEstoque('Devolução')">Devolução</button>
                <button type="button" onclick="aplicarObservacaoRapidaEstoque('Perda')">Perda</button>
                <button type="button" onclick="aplicarObservacaoRapidaEstoque('Consumo da atividade')">Consumo da atividade</button>
              </div>
            </div>
          </details>

          <!-- Histórico recolhido, em lista simples -->
          <div id="stock-move-history"></div>
        </div>

        <!-- Rodapé fixo: total sempre visível -->
        <footer class="sm-foot">
          <div class="sm-foot-total" aria-live="polite">
            <span class="sm-foot-label"><strong id="stock-move-count-foot">0</strong> item(ns)</span>
            <strong id="stock-move-total" class="sm-foot-value">R$ 0,00</strong>
          </div>
          <div class="sm-foot-actions">
            <button type="button" onclick="solicitarFechamentoMovimentacaoEstoque()" class="sm-btn sm-btn-ghost">Cancelar</button>
            <button type="button" id="stock-move-confirm" onclick="confirmarMovimentacaoEstoque()" class="sm-btn sm-btn-primary">
              <i class="fa-solid fa-check"></i><span>Confirmar movimentação</span><kbd>Ctrl+Enter</kbd>
            </button>
          </div>
        </footer>
      </div>
    </div>
`
  });

  Visao.templates.push({
    alvo: '#tab-content-stockmov',
    modo: 'innerHTML',
    id: 'tab-estoque-relatorio',
    html: `
      <div class="bg-white p-4 rounded-xl border border-zinc-200 shadow-2xs space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-bold text-zinc-900 uppercase tracking-wide flex items-center">
              <i class="fa-solid fa-arrow-right-arrow-left text-zinc-400 mr-2"></i> Relatório de Movimentações de Estoque
            </h2>
            <p class="text-[11px] text-zinc-500 mt-0.5">Complete, filtrável por período, serviço interno/externo, atividade e material. Valores calculados pelo preço unitário do material no lançamento.</p>
          </div>
          <div class="flex items-center gap-2 flex-wrap">
            <button type="button" onclick="abrirConferenciaEstoque()" class="btn btn-tonal" title="Comparar o estoque local com o D1"><i class="fa-solid fa-scale-balanced text-zinc-400"></i><span>Conferência de estoque</span></button>
            <label class="stock-toggle-counts" title="Entradas antigas de contagem, sem nota/instalação/atividade">
              <input type="checkbox" id="stock-report-include-counts" onchange="alternarIncluirContagensRelatorioEstoque(this.checked)">
              <span>Incluir entradas sem vínculo (contagens)</span>
            </label>
            <button type="button" onclick="limparFiltrosRelatorioEstoque()" class="chip-status">Limpar filtros</button>
            <button type="button" onclick="exportarRelatorioEstoqueCSV()" class="btn btn-tonal"><i class="fa-solid fa-file-csv text-zinc-400"></i><span>CSV</span></button>
            <button type="button" onclick="imprimirRelatorioEstoque()" class="btn btn-primary"><i class="fa-solid fa-print"></i><span>Imprimir / PDF</span></button>
            <button type="button" onclick="abrirModalLimpezaAjustesEstoque()" class="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors" title="Remover do histórico os AJUSTE/CADASTRO do filtro atual (com senha)">
              <i class="fa-solid fa-eraser"></i><span>Limpar ajustes filtrados</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 pt-2 border-t border-zinc-100">
          <label class="block"><span class="block text-[10px] font-bold uppercase text-zinc-500 mb-1">De</span><input type="date" id="stock-report-from" onchange="aplicarFiltrosRelatorioEstoque()" class="w-full text-xs font-mono border border-zinc-300 rounded-lg px-2 py-2 bg-white"></label>
          <label class="block"><span class="block text-[10px] font-bold uppercase text-zinc-500 mb-1">Até</span><input type="date" id="stock-report-to" onchange="aplicarFiltrosRelatorioEstoque()" class="w-full text-xs font-mono border border-zinc-300 rounded-lg px-2 py-2 bg-white"></label>
          <label class="block"><span class="block text-[10px] font-bold uppercase text-zinc-500 mb-1">Tipo</span><select id="stock-report-type" onchange="aplicarFiltrosRelatorioEstoque()" class="w-full text-xs border border-zinc-300 rounded-lg px-2 py-2 bg-white"><option value="">Todos</option><option value="ENTRADA">Entrada</option><option value="SAIDA">Saída</option><option value="AJUSTE">Ajuste</option><option value="CADASTRO">Cadastro</option><option value="EXCLUSAO">Exclusão</option></select></label>
          <label class="block"><span class="block text-[10px] font-bold uppercase text-zinc-500 mb-1">Origem</span><select id="stock-report-origin" onchange="aplicarFiltrosRelatorioEstoque()" class="w-full text-xs border border-zinc-300 rounded-lg px-2 py-2 bg-white"><option value="">Todas</option><option value="interno">Serviço interno</option><option value="externo">Obra externa</option><option value="nota">Nota fiscal</option><option value="semVinculo">Sem vínculo</option></select></label>
          <label class="block"><span class="block text-[10px] font-bold uppercase text-zinc-500 mb-1">Categoria</span><select id="stock-report-category" onchange="aplicarFiltrosRelatorioEstoque()" class="w-full text-xs border border-zinc-300 rounded-lg px-2 py-2 bg-white"></select></label>
          <label class="block"><span class="block text-[10px] font-bold uppercase text-zinc-500 mb-1">Material</span><select id="stock-report-material" onchange="aplicarFiltrosRelatorioEstoque()" class="w-full text-xs border border-zinc-300 rounded-lg px-2 py-2 bg-white"></select></label>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <div class="relative flex-1 min-w-[220px]">
            <i class="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 text-xs"></i>
            <input type="search" id="stock-report-search" oninput="aplicarFiltrosRelatorioEstoque()" placeholder="Buscar material, observação, cliente, código ou atividade..." class="w-full pl-8 pr-3 py-2 text-xs border border-zinc-300 rounded-lg bg-white">
          </div>
          <button type="button" onclick="exportarRelatorioEstoqueCSV()" class="text-[11px] font-semibold text-zinc-600 hover:text-zinc-900 underline">Baixar CSV do filtro atual</button>
        </div>
      </div>

      <div id="stock-report-body" class="space-y-3.5"></div>
    `
  });

  Visao.templates.push({
    alvo: '#modals-root',
    modo: 'beforeend',
    id: 'modal-limpeza-ajustes-estoque',
    html: `
    <div id="modal-clear-adjustments" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
      <div class="bg-white rounded-xl max-w-lg w-full p-6 shadow-xl border border-zinc-200 space-y-4">
        <div class="flex items-start justify-between border-b border-zinc-200 pb-3 gap-3">
          <div>
            <h3 class="font-bold text-base text-zinc-900 flex items-center"><i class="fa-solid fa-eraser text-rose-500 mr-2"></i> Limpar ajustes do histórico</h3>
            <p class="text-xs text-zinc-500 mt-1">Remove apenas lançamentos de AJUSTE/CADASTRO. O saldo atual dos materiais não é alterado.</p>
          </div>
          <button type="button" onclick="fecharModalLimpezaAjustesEstoque()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
        </div>
        <div id="clear-adjust-summary" class="text-sm bg-zinc-50 border border-zinc-200 rounded-lg p-3 space-y-1"></div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Justificativa (obrigatória)</label>
          <input type="text" id="clear-adjust-justification" maxlength="200" placeholder="Ex.: marco inicial do controle após contagem periódica" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white">
        </div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Senha de autorização</label>
          <input type="password" id="clear-adjust-password" autocomplete="off" placeholder="Senha para excluir" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white">
        </div>
        <p id="clear-adjust-error" class="hidden text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"></p>
        <div class="flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-zinc-200">
          <p class="text-[11px] text-zinc-500"><i class="fa-solid fa-circle-info text-amber-500 mr-1"></i> Entradas e saídas reais permanecem no histórico.</p>
          <div class="flex items-center gap-2">
            <button type="button" onclick="fecharModalLimpezaAjustesEstoque()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg">Cancelar</button>
            <button type="button" onclick="confirmarLimpezaAjustesEstoque()" class="bg-rose-700 hover:bg-rose-800 text-white text-sm font-bold px-5 py-2 rounded-lg shadow-sm">Excluir ajustes</button>
          </div>
        </div>
      </div>
    </div>`
  });

  return {
    abrirModalMovimentacaoEstoque,
    abrirResultadosMateriaisEstoque,
    alternarIncluirContagensRelatorioEstoque,
    alternarVerContagensRelatorioEstoque,
    aplicarObservacaoRapidaEstoque,
    atualizarPreviewDoModal,
    definirQuantidadeMovimentacaoEstoque,
    definirTipoMovimentacaoEstoque,
    fecharModalMovimentacaoEstoque,
    fecharResultadosMateriaisEstoque,
    limparBuscaMaterialEstoque,
    limparSelecaoMaterialEstoque,
    passoQuantidadeMovimentacaoEstoque,
    selecionarMaterialEstoque,
    solicitarFechamentoMovimentacaoEstoque,
    teclaBuscaMaterialEstoque,
    teclaQuantidadeEstoque,
    filtrarMateriaisMovimentacaoEstoque: preencherMateriaisDoModal,
    lerFiltrosRelatorioEstoque,
    limparFiltrosRelatorioEstoque: () => {
      estado.estoqueFiltrosRelatorio = { de: '', ate: '', tipo: '', origem: '', categoria: '', materialId: '', termo: '', incluirContagens: false, apenasContagens: false };
      renderizarRelatorioEstoque();
    },
    preencherFiltrosRelatorioEstoque,
    preencherMateriaisDoModal,
    renderizarHistoricoDoModal,
    renderizarHistoricoEstoqueGerenciamento,
    renderizarLinhasDoModal,
    renderizarRelatorioEstoque,
  };
})());
