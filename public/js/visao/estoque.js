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
    const anterior = oculto ? oculto.value : '';
    /* Trocar a operação NUNCA descarta os itens. Se a semântica da
       quantidade muda (AJUSTE = saldo final), avisa antes. */
    if (!silencioso && anterior && anterior !== escolhido && estado.estoqueLinhas.length &&
        (anterior === 'AJUSTE' || escolhido === 'AJUSTE')) {
      const ok = window.confirm(
        escolhido === 'AJUSTE'
          ? `Você tem ${estado.estoqueLinhas.length} item(ns) lançado(s). Em AJUSTE a quantidade passa a ser o SALDO FINAL de cada item. Deseja continuar?`
          : `Você tem ${estado.estoqueLinhas.length} item(ns) lançado(s) como AJUSTE (saldo final). Em ${escolhido} a quantidade será tratada como movimento. Deseja continuar?`
      );
      if (!ok) return;
    }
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
            <input type="number" id="stock-line-qty-${indice}" min="0" step="any" inputmode="decimal" value="${linha.qtd}"
                   onfocus="this.select()"
                   onchange="definirQuantidadeItemMovimentacaoEstoque(${indice},this.value)"
                   onkeydown="if(event.key==='Enter'){event.preventDefault();this.blur();}else if(event.key==='ArrowDown'){event.preventDefault();focarLinhaMovimentacao(${indice},1);}else if(event.key==='ArrowUp'){event.preventDefault();focarLinhaMovimentacao(${indice},-1);}"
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
    const custo = document.getElementById('stock-move-unit-cost');
    if (custo) custo.textContent = material ? `${formatarMoeda(material.precoUnitario)} / ${material.un}` : '—';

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

    /* Backspace com a lista vazia fecha o modal (padrão de PDV). */
    if (evento.key === 'Backspace' && !elementoDigitavel(evento.target) && !estado.estoqueLinhas.length) {
      evento.preventDefault();
      fecharModalMovimentacaoEstoque();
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
  const ROTULOS_DESTINO = {
    interno: 'Serviço interno',
    externo: 'Obra / serviço externo',
    nota: 'Compra por nota',
    semVinculo: 'Sem destino'
  };
  const ROTULOS_GRUPO = {
    cliente: 'Cliente', atividade: 'Atividade', fornecedor: 'Fornecedor',
    material: 'Material', categoria: 'Categoria'
  };

  function opcoesHtml(lista, valorAtual, rotuloVazio) {
    return `<option value="">${rotuloVazio}</option>` + (lista || []).map(item => {
      const valor = item.id != null ? item.id : item;
      const rotulo = item.rotulo != null ? item.rotulo : item;
      return `<option value="${escaparAtributo(String(valor))}" ${String(valorAtual) === String(valor) ? 'selected' : ''}>${escaparAtributo(String(rotulo))}</option>`;
    }).join('');
  }

  function preencherFiltrosRelatorioEstoque() {
    const filtros = estado.estoqueFiltrosRelatorio;
    const relatorio = EstoqueIntegracao.gerarRelatorio(filtros);
    const opcoes = relatorio.opcoes;

    const campos = {
      'stock-report-from': filtros.de || '',
      'stock-report-to': filtros.ate || '',
      'stock-report-type': filtros.tipo || '',
      'stock-report-destino': filtros.destino || '',
      'stock-report-client': filtros.clienteId || '',
      'stock-report-task': filtros.tarefaId || '',
      'stock-report-supplier': filtros.fornecedor || '',
      'stock-report-category': filtros.categoria || '',
      'stock-report-material': filtros.materialId || '',
      'stock-report-search': filtros.termo || ''
    };
    Object.entries(campos).forEach(([id, valor]) => {
      const campo = document.getElementById(id);
      if (campo) campo.value = valor;
    });

    const cliente = document.getElementById('stock-report-client');
    if (cliente) cliente.innerHTML = opcoesHtml(opcoes.clientes, filtros.clienteId, 'Todos os clientes');
    const tarefa = document.getElementById('stock-report-task');
    if (tarefa) tarefa.innerHTML = opcoesHtml(opcoes.atividades, filtros.tarefaId, 'Todas as atividades');
    const fornecedor = document.getElementById('stock-report-supplier');
    if (fornecedor) fornecedor.innerHTML = opcoesHtml(opcoes.fornecedores, filtros.fornecedor, 'Todos os fornecedores');
    const material = document.getElementById('stock-report-material');
    if (material) material.innerHTML = opcoesHtml(opcoes.materiais.map(m => ({ id: m.id, rotulo: `#${m.id} · ${m.desc}` })), filtros.materialId, 'Todos os materiais');
    const categoria = document.getElementById('stock-report-category');
    if (categoria) categoria.innerHTML = opcoesHtml(opcoes.categorias, filtros.categoria, 'Todas as categorias');

    const incluir = document.getElementById('stock-report-include-counts');
    if (incluir) incluir.checked = !!filtros.incluirContagens;
    document.querySelectorAll('[data-group-mode]').forEach(botao => {
      const ativo = botao.getAttribute('data-group-mode') === (filtros.agruparPor || 'cliente');
      botao.classList.toggle('stock-seg-ativo', ativo);
      botao.setAttribute('aria-pressed', String(ativo));
    });
    const contador = document.getElementById('stock-filters-count');
    if (contador) {
      let ativos = 0;
      ['de', 'ate', 'tipo', 'destino', 'clienteId', 'tarefaId', 'fornecedor', 'categoria', 'materialId', 'termo'].forEach(k => {
        if (String(filtros[k] || '').trim()) ativos += 1;
      });
      if (filtros.incluirContagens) ativos += 1;
      if (filtros.apenasContagens) ativos += 1;
      contador.textContent = String(ativos);
      contador.classList.toggle('stock-filters-count-zero', ativos === 0);
    }
    const painel = document.getElementById('stock-filters-panel');
    if (painel) painel.classList.toggle('aberto', !!estado.estoquePainelFiltrosAberto);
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
      destino: valor('stock-report-destino'),
      clienteId: valor('stock-report-client'),
      tarefaId: valor('stock-report-task'),
      fornecedor: valor('stock-report-supplier'),
      categoria: valor('stock-report-category'),
      materialId: valor('stock-report-material'),
      termo: valor('stock-report-search').trim(),
      incluirContagens: !!(document.getElementById('stock-report-include-counts') || {}).checked,
      apenasContagens: !!anterior.apenasContagens,
      agruparPor: anterior.agruparPor || 'cliente'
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
    if (estado.estoqueFiltrosRelatorio.apenasContagens) estado.estoqueFiltrosRelatorio.incluirContagens = true;
    renderizarRelatorioEstoque(false);
  }

  function cartaoTotal(classe, rotulo, dados, destaque, comparativo) {
    const valor = comparativo
      ? `<strong class="stock-total-value stock-value-today">${formatarMoeda(comparativo.hoje)} <em>hoje</em></strong>
         <span class="stock-total-after"><i class="fa-solid fa-arrow-right"></i> ${formatarMoeda(comparativo.depois)} após converter ${comparativo.n}</span>`
      : `<strong class="stock-total-value">${formatarMoeda(dados.valor)}</strong>`;
    return `<div class="stock-total ${destaque ? 'stock-total-main' : ''} ${classe}">
      <span class="stock-total-label">${rotulo}</span>
      ${valor}
      <span class="stock-total-meta">${dados.lancamentos} lanç. · ${dados.itens} itens · ${formatarNumero(dados.quantidade)} un.</span>
    </div>`;
  }

  function blocoSemDestino(rotulo, dados, descricao, classe) {
    return `<div class="stock-sd-block ${classe || ''}">
      <span class="stock-sd-label">${rotulo}</span>
      <strong class="stock-sd-value">${formatarMoeda(dados.valor)}</strong>
      <span class="stock-sd-meta">${dados.lancamentos} lanç. · ${dados.itens} itens · ${formatarNumero(dados.quantidade)} un.</span>
      <p>${descricao}</p>
    </div>`;
  }

  function renderizarRelatorioEstoque(forcarFiltros) {
    const container = document.getElementById('stock-report-body');
    if (!container) return;
    if (forcarFiltros !== false) preencherFiltrosRelatorioEstoque();

    const relatorio = EstoqueIntegracao.gerarRelatorio(estado.estoqueFiltrosRelatorio);
    const {
      listaDetalhe, resumo, contagens, contagensResumo, estoqueAtual, incluirContagens,
      apenasContagens, porDestino, grupos, modoGrupo, porId
    } = relatorio;
    const filtros = estado.estoqueFiltrosRelatorio;

    const chipsFiltros = [];
    if (filtros.de) chipsFiltros.push(`De ${formatarParaDDMMAAAA(filtros.de)}`);
    if (filtros.ate) chipsFiltros.push(`Até ${formatarParaDDMMAAAA(filtros.ate)}`);
    if (filtros.tipo) chipsFiltros.push(ROTULOS_TIPO[filtros.tipo] || filtros.tipo);
    if (filtros.destino) chipsFiltros.push(ROTULOS_DESTINO[filtros.destino] || filtros.destino);
    if (filtros.clienteId) {
      const c = relatorio.opcoes.clientes.find(x => x.id === filtros.clienteId);
      chipsFiltros.push(c ? c.rotulo : 'Cliente');
    }
    if (filtros.tarefaId) {
      const t = relatorio.opcoes.atividades.find(x => x.id === filtros.tarefaId);
      chipsFiltros.push(t ? t.rotulo : 'Atividade');
    }
    if (filtros.fornecedor) chipsFiltros.push(filtros.fornecedor);
    if (filtros.categoria) chipsFiltros.push(filtros.categoria);
    if (filtros.materialId) {
      const m = relatorio.materiais.find(x => String(x.id) === String(filtros.materialId));
      chipsFiltros.push(m ? m.desc : 'Material');
    }
    if (filtros.termo) chipsFiltros.push(`“${filtros.termo}”`);

    const previaReclass = (typeof Controlador !== 'undefined' && typeof Controlador.previaReclassificacao === 'function')
      ? Controlador.previaReclassificacao()
      : null;
    const semFiltro = !filtros.de && !filtros.ate && !filtros.tipo && !filtros.destino &&
      !filtros.clienteId && !filtros.tarefaId && !filtros.fornecedor && !filtros.categoria &&
      !filtros.materialId && !filtros.termo && incluirContagens;
    const nCand = previaReclass ? previaReclass.totalCandidatos : 0;
    const valorCand = previaReclass ? previaReclass.valorCandidatos : 0;
    const comparativoTotal = nCand > 0 && semFiltro
      ? { hoje: resumo.valor, depois: Math.max(0, resumo.valor - valorCand), n: nCand }
      : null;
    const comparativoEntradas = nCand > 0 && semFiltro
      ? { hoje: resumo.entradas.valor, depois: Math.max(0, resumo.entradas.valor - valorCand), n: nCand }
      : null;

    const htmlTotais = `
      <div class="stock-totals">
        ${cartaoTotal('stock-total-unificado', 'TOTAL UNIFICADO', porDestino.unificado, true, comparativoTotal)}
        ${cartaoTotal('stock-total-interno', 'SERVIÇOS INTERNOS', porDestino.interno, false)}
        ${cartaoTotal('stock-total-externo', 'OBRAS / SERVIÇOS EXTERNOS', porDestino.externo, false)}
        ${cartaoTotal('stock-total-avulso', 'SEM DESTINO', porDestino.semDestino, false)}
      </div>
      <div class="stock-kpis">
        <div class="stock-kpi stock-kpi-entrada"><span>Entradas</span>
          ${comparativoEntradas
            ? `<strong>${formatarMoeda(comparativoEntradas.hoje)} <em>hoje</em></strong><small class="stock-kpi-after"><i class="fa-solid fa-arrow-right"></i> ${formatarMoeda(comparativoEntradas.depois)} após converter ${comparativoEntradas.n}</small>`
            : `<strong>${formatarMoeda(resumo.entradas.valor)}</strong>`}
          <small>${formatarNumero(resumo.entradas.qtd)} un. · ${resumo.entradas.lancamentos} lanç.</small></div>
        <div class="stock-kpi stock-kpi-saida"><span>Saídas</span><strong>${formatarMoeda(resumo.saidas.valor)}</strong><small>${formatarNumero(resumo.saidas.qtd)} un. · ${resumo.saidas.lancamentos} lanç.</small></div>
        <div class="stock-kpi stock-kpi-ajuste"><span>Ajustes</span><strong>${formatarMoeda(resumo.ajustes.valor)}</strong><small>${formatarNumero(resumo.ajustes.qtd)} un. · ${resumo.ajustes.lancamentos} lanç. · contagens convertidas: R$ 0,00</small></div>
        <div class="stock-kpi stock-kpi-estoque"><span>Em estoque hoje</span><strong>${formatarMoeda(estoqueAtual.valor)}</strong><small>${formatarNumero(estoqueAtual.quantidade)} un. · ${estoqueAtual.itens} itens</small></div>
      </div>
      <section class="stock-sd">
        <header class="stock-sd-head">
          <div>
            <h3>SEM DESTINO <b>${formatarMoeda(porDestino.semDestino.valor)}</b></h3>
            <p>Lançamentos que não pertencem a um cliente/atividade. Estão separados por natureza para não misturar compra, correção e consumo.</p>
          </div>
          <span class="stock-sd-sum">${porDestino.semDestino.lancamentos} lanç. · ${porDestino.semDestino.itens} itens · ${formatarNumero(porDestino.semDestino.quantidade)} un.</span>
        </header>
        <div class="stock-sd-grid">
          ${blocoSemDestino('Entradas por nota (compras)', porDestino.comprasNota, 'Compras com nota fiscal e fornecedor, ainda sem obra/atividade vinculada.', 'is-compra')}
          ${blocoSemDestino('Ajustes', porDestino.ajustes, 'Correções de saldo. As contagens convertidas entram aqui valendo R$ 0,00.', 'is-ajuste')}
          ${blocoSemDestino('Exclusões', porDestino.exclusoes, 'Materiais excluídos do cadastro; o saldo foi a zero e o ciclo de custo fechou.', 'is-exclusao')}
          ${blocoSemDestino('Entradas sem vínculo / contagens', porDestino.contagens, 'Contagens antigas lançadas como ENTRADA, ainda não convertidas em AJUSTE.', 'is-contagem')}
          ${porDestino.saidasAvulsas.lancamentos ? blocoSemDestino('Saídas avulsas', porDestino.saidasAvulsas, 'Consumo lançado sem cliente ou atividade; revise se deveria estar vinculado.', 'is-saida') : ''}
          ${porDestino.outros.lancamentos ? blocoSemDestino('Outros lançamentos', porDestino.outros, 'Cadastros e movimentos sem classificação de compra, ajuste ou consumo.', 'is-outros') : ''}
        </div>
      </section>`;

    const linhasGrupo = grupos.length ? grupos.map(g => `
      <tr>
        <td class="stock-cell-main">${escaparAtributo(g.rotulo)}<small>${escaparAtributo(g.detalhe || '')}</small></td>
        <td class="text-center">${g.lancamentos}</td>
        <td class="text-center">${g.itens}</td>
        <td class="text-right">${formatarNumero(g.quantidade)}</td>
        <td class="text-right"><b>${formatarMoeda(g.valor)}</b></td>
        <td class="text-right stock-pct"><span style="width:${Math.min(100, Math.max(2, g.percentual))}%"></span>${g.percentual.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</td>
      </tr>`).join('') : '<tr><td colspan="6" class="stock-empty-cell">Sem movimentações no período.</td></tr>';

    const linhasTabela = listaDetalhe.map(mov => {
      const classe = EstoqueIntegracao.classificacaoDoMovimento(mov);
      const material = porId.get(mov.materialId);
      const ehContagem = ehEntradaSemVinculo(mov);
      const destino = EstoqueIntegracao.destinoDoMovimento ? EstoqueIntegracao.destinoDoMovimento(mov) : classe;
      const origemTexto = ehContagem
        ? 'Sem vínculo (contagem)'
        : escaparAttOrigem(mov).replace(/<br>$/, '') + chipOrigem(classe);
      return `
        <tr class="stock-row ${ehContagem ? 'stock-row-contagem' : ''}">
          <td class="stock-cell-date">${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))}<small>${new Date(mov.data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</small></td>
          <td class="stock-cell-main">${escaparAtributo(mov.desc)}<small>${material ? escaparAtributo(material.categoria) + ' · ' + escaparAtributo(material.un) : ''}</small></td>
          <td class="stock-cell-origem">${origemTexto}${mov.tipoOriginal ? '<small class="stock-audit">era ' + escaparAtributo(mov.tipoOriginal) + (mov.reclassificadoMotivo ? ' · ' + escaparAtributo(mov.reclassificadoMotivo) : '') + '</small>' : ''}</td>
          <td class="text-center">${chipTipo(mov.tipo)}</td>
          <td class="text-right">${formatarNumero(Math.abs(variacaoDoMovimento(mov)))}</td>
          <td class="text-right">${formatarMoeda(valorDoMovimento(mov, porId))}</td>
          <td class="text-center stock-cell-saldo">${formatarNumero(mov.saldoAnterior)} → ${formatarNumero(mov.saldoNovo)}</td>
          <td class="stock-cell-obs">${escaparAtributo(mov.obs || '—')}</td>
          <td class="text-center">${(mov.tipo === 'AJUSTE' || mov.tipo === 'CADASTRO')
            ? `<button type="button" onclick="abrirModalExclusaoAjusteEstoque(${mov.id})" class="stock-link-danger" title="Excluir este ajuste/cadastro do histórico (com senha)">Excluir</button>`
            : '<span class="stock-dash">—</span>'}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="9" class="stock-empty-cell">Nenhuma movimentação encontrada com os filtros atuais.</td></tr>';

    const cartoesMobile = listaDetalhe.map(mov => {
      const classe = EstoqueIntegracao.classificacaoDoMovimento(mov);
      const material = porId.get(mov.materialId);
      return `<article class="stock-mcard ${ehEntradaSemVinculo(mov) ? 'stock-row-contagem' : ''}">
        <header><span>${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))}</span>${chipTipo(mov.tipo)}</header>
        <strong>${escaparAtributo(mov.desc)}</strong>
        <small>${material ? escaparAtributo(material.categoria) : ''} · ${ehEntradaSemVinculo(mov) ? 'Sem vínculo (contagem)' : escaparAtributo(rotuloOrigem(mov))}</small>
        <div class="stock-mcard-nums">
          <span>${formatarNumero(Math.abs(variacaoDoMovimento(mov)))} ${material ? escaparAtributo(material.un) : ''}</span>
          <span>${formatarMoeda(valorDoMovimento(mov, porId))}</span>
          <span>${formatarNumero(mov.saldoAnterior)} → ${formatarNumero(mov.saldoNovo)}</span>
        </div>
        <footer>${chipOrigem(classe)}</footer>
      </article>`;
    }).join('') || '<p class="stock-empty-cell">Nenhuma movimentação encontrada.</p>';

    const naturais = [
      ['todo', 'Todas'], ['interno', 'Interno'], ['externo', 'Externo']
    ].map(([v, r]) => `<option value="${v}" ${(filtros.destino || 'todo') === v ? 'selected' : ''}>${r}</option>`).join('');

    container.innerHTML = `
      <div id="stock-reclassificar-area" class="stock-reclassificar-area"></div>
      ${htmlTotais}

      <div class="stock-report-actions">
        <button type="button" id="stock-filters-toggle" class="stock-filter-toggle" onclick="alternarPainelFiltrosEstoque()" aria-expanded="${estado.estoquePainelFiltrosAberto ? 'true' : 'false'}">
          <i class="fa-solid fa-sliders"></i> Filtros <span id="stock-filters-count" class="stock-filters-count stock-filters-count-zero">0</span>
        </button>
        <div class="stock-report-links">
          <button type="button" onclick="exportarRelatorioEstoqueCSV()" class="stock-text-btn"><i class="fa-solid fa-file-csv"></i> CSV</button>
          <button type="button" onclick="imprimirRelatorioEstoque()" class="stock-text-btn"><i class="fa-solid fa-print"></i> Imprimir</button>
          <button type="button" onclick="abrirModalLimpezaAjustesEstoque()" class="stock-text-btn stock-text-danger"><i class="fa-solid fa-eraser"></i> Limpar ajustes</button>
          <button type="button" onclick="abrirModalResetEstoque()" class="stock-text-btn stock-text-danger" title="Zera o saldo e apaga todas as movimentações de estoque (D1 + navegador). Exige senha."><i class="fa-solid fa-rotate-left"></i> Zerar movimentações</button>
        </div>
      </div>

      <div class="stock-filters-panel ${estado.estoquePainelFiltrosAberto ? 'aberto' : ''}" id="stock-filters-panel">
        <div class="stock-filter-quick">
          <span>Período:</span>
          <button type="button" onclick="aplicarAtalhoPeriodo(7)">7 dias</button>
          <button type="button" onclick="aplicarAtalhoPeriodo(30)">30 dias</button>
          <button type="button" onclick="aplicarAtalhoPeriodo(90)">90 dias</button>
          <button type="button" onclick="aplicarAtalhoPeriodo('mes')">Mês atual</button>
          <button type="button" onclick="limparFiltrosEstoque()" class="stock-clear">Limpar filtros</button>
        </div>
        <div class="stock-filter-grid">
          <label><span>De</span><input type="date" id="stock-report-from" onchange="aplicarFiltrosRelatorioEstoque()"></label>
          <label><span>Até</span><input type="date" id="stock-report-to" onchange="aplicarFiltrosRelatorioEstoque()"></label>
          <label><span>Tipo</span><select id="stock-report-type" onchange="aplicarFiltrosRelatorioEstoque()"><option value="">Todos</option><option value="ENTRADA">Entrada</option><option value="SAIDA">Saída</option><option value="AJUSTE">Ajuste</option><option value="CADASTRO">Cadastro</option><option value="EXCLUSAO">Exclusão</option></select></label>
          <label><span>Destino</span><select id="stock-report-destino" onchange="aplicarFiltrosRelatorioEstoque()">${naturais}</select></label>
          <label><span>Cliente / instalação</span><select id="stock-report-client" onchange="aplicarFiltrosRelatorioEstoque()"></select></label>
          <label><span>Atividade</span><select id="stock-report-task" onchange="aplicarFiltrosRelatorioEstoque()"></select></label>
          <label><span>Fornecedor</span><select id="stock-report-supplier" onchange="aplicarFiltrosRelatorioEstoque()"></select></label>
          <label><span>Categoria</span><select id="stock-report-category" onchange="aplicarFiltrosRelatorioEstoque()"></select></label>
          <label><span>Material</span><select id="stock-report-material" onchange="aplicarFiltrosRelatorioEstoque()"></select></label>
          <label class="stock-filter-search"><span>Busca livre</span><input type="search" id="stock-report-search" oninput="aplicarFiltrosRelatorioEstoque()" placeholder="Material, cliente, código, observação..."></label>
        </div>
        <div class="stock-filter-foot">
          <label class="stock-toggle-counts" title="Entradas antigas de contagem, sem nota/instalação/atividade">
            <input type="checkbox" id="stock-report-include-counts" onchange="alternarIncluirContagensRelatorioEstoque(this.checked)">
            <span>Incluir entradas sem vínculo (contagens)</span>
          </label>
          ${chipsFiltros.length ? `<div class="stock-filter-chips">${chipsFiltros.map(c => `<span>${escaparAtributo(c)}</span>`).join('')}</div>` : '<span class="stock-filter-hint">Sem filtros ativos — mostrando todo o histórico do período.</span>'}
        </div>
      </div>

      <div class="stock-count-note ${incluirContagens ? 'stock-count-included' : ''}">
        <div class="stock-count-note-main">
          <i class="fa-solid fa-calculator"></i>
          <div>
            <strong>Contagens sem vínculo ${incluirContagens ? '(incluídas nos totais)' : '(excluídas dos totais)'}</strong>
            <span>${contagens.length} lançamento(s) · ${formatarNumero(contagensResumo.quantidade)} un. · ${formatarMoeda(contagensResumo.valor)}</span>
            <small>Converta-as em AJUSTE na área acima para que contem em lançamentos e quantidade sem inflar o valor de compras.</small>
          </div>
        </div>
        <button type="button" class="stock-count-link" onclick="alternarVerContagensRelatorioEstoque()">
          <i class="fa-solid ${apenasContagens ? 'fa-arrow-left' : 'fa-list'}"></i> ${apenasContagens ? 'Voltar ao relatório' : 'Ver quais'}
        </button>
      </div>

      <section class="stock-group">
        <header class="stock-group-head">
          <h3>Para onde foram os materiais</h3>
          <div class="stock-seg" role="group" aria-label="Agrupar por">
            ${Object.entries(ROTULOS_GRUPO).map(([modo, rotulo]) => `<button type="button" data-group-mode="${modo}" onclick="alternarGrupoRelatorio('${modo}')" class="${modoGrupo === modo ? 'stock-seg-ativo' : ''}" aria-pressed="${modoGrupo === modo}">${rotulo}</button>`).join('')}
          </div>
        </header>
        <div class="stock-table-wrap">
          <table class="stock-table">
            <thead><tr><th>${ROTULOS_GRUPO[modoGrupo]}</th><th class="text-center">Lanç.</th><th class="text-center">Itens</th><th class="text-right">Qtd.</th><th class="text-right">Valor</th><th class="text-right">% do total</th></tr></thead>
            <tbody>${linhasGrupo}</tbody>
          </table>
        </div>
      </section>

      <section class="stock-group">
        <header class="stock-group-head">
          <h3>Movimentações detalhadas <b>(${listaDetalhe.length})</b>${apenasContagens ? ' — contagens sem vínculo' : ''}</h3>
          <span class="stock-group-sub">${chipsFiltros.length ? escaparAtributo(chipsFiltros.join(' · ')) : 'Sem filtros'} · contagens ${incluirContagens ? 'incluídas' : 'excluídas'}</span>
        </header>
        <div class="stock-table-wrap stock-table-detail">
          <table class="stock-table">
            <thead><tr><th>Data</th><th>Material</th><th>Origem / destino</th><th class="text-center">Tipo</th><th class="text-right">Qtd.</th><th class="text-right">Valor</th><th class="text-center">Saldo</th><th>Obs.</th><th class="text-center">Ações</th></tr></thead>
            <tbody>${linhasTabela}</tbody>
          </table>
        </div>
        <div class="stock-mlist">${cartoesMobile}</div>
      </section>`;

    if (typeof carregarReclassificacaoContagens === 'function') {
      setTimeout(() => { try { carregarReclassificacaoContagens(); } catch (_) {} }, 0);
    }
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
          <!-- Operação: segmented control compacto (o hidden mantém o contrato do controlador) -->
          <div class="sm-ops-row">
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
            <span class="sm-shortcuts"><kbd>/</kbd> buscar <kbd>Ctrl</kbd>+<kbd>Enter</kbd> confirmar</span>
          </div>

          <!-- Linha única de lançamento (desktop). No celular empilha em 3 toques. -->
          <div class="sm-entry" id="stock-entry-row">
            <div class="sm-entry-field sm-entry-material">
              <label class="sm-label" for="stock-move-search">Material</label>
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

            <div class="sm-entry-field sm-entry-qty">
              <label class="sm-label" for="stock-move-qty" id="stock-move-qty-label">Qtd.</label>
              <div class="sm-stepper">
                <button type="button" class="sm-step" onclick="passoQuantidadeMovimentacaoEstoque(-1,event)" aria-label="Diminuir quantidade" tabindex="-1">−</button>
                <input type="number" id="stock-move-qty" step="any" min="0" inputmode="decimal" placeholder="0"
                       oninput="atualizarPreviewEstoque()" onkeydown="teclaQuantidadeEstoque(event)">
                <button type="button" class="sm-step" onclick="passoQuantidadeMovimentacaoEstoque(1,event)" aria-label="Aumentar quantidade" tabindex="-1">+</button>
              </div>
            </div>

            <div class="sm-entry-field sm-entry-cost">
              <span class="sm-label">Custo unit.</span>
              <output id="stock-move-unit-cost" class="sm-unit-cost">—</output>
            </div>

            <button type="button" class="sm-add" onclick="adicionarItemMovimentacaoEstoque()" title="Adicionar à lista (Enter)">
              <i class="fa-solid fa-plus"></i><span>Adicionar</span>
            </button>
          </div>

          <div class="sm-chips sm-qty-quick" role="group" aria-label="Quantidades rápidas">
            <button type="button" onclick="definirQuantidadeMovimentacaoEstoque(1)">1</button>
            <button type="button" onclick="definirQuantidadeMovimentacaoEstoque(5)">5</button>
            <button type="button" onclick="definirQuantidadeMovimentacaoEstoque(10)">10</button>
            <button type="button" id="stock-move-qty-total" onclick="definirQuantidadeMovimentacaoEstoque('saldo')">Saldo total</button>
          </div>

          <p id="stock-move-preview" class="sm-preview" aria-live="polite">Selecione um material e informe a quantidade.</p>

          <!-- Itens lançados: uma lista, sem moldura de card -->
          <div class="sm-lines-head">
            <span class="sm-label">Itens desta movimentação</span>
            <span class="sm-hint"><b id="stock-move-count">0</b> item(ns) · <kbd>Tab</kbd>/<kbd>↑</kbd><kbd>↓</kbd> navega · <kbd>Enter</kbd> aplica</span>
          </div>
          <div id="stock-move-lines" class="sm-lines"></div>

          <!-- Observação recolhida -->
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
      <div class="stock-report-shell">
        <header class="stock-report-head">
          <div>
            <h2>Relatório de movimentações</h2>
            <p>Totais unificados, serviços internos e obras externas. Filtre, agrupe e exporte sem perder o vínculo de origem.</p>
          </div>
          <div class="stock-report-head-actions">
            <button type="button" onclick="abrirGuiaUso()" class="guia-ajuda-inline" title="Como usar o estoque e o reset"><i class="fa-solid fa-circle-question"></i> Como usar</button>
            <button type="button" onclick="abrirConferenciaEstoque()" class="btn btn-tonal" title="Comparar o estoque local com o D1"><i class="fa-solid fa-scale-balanced"></i><span>Conferência</span></button>
          </div>
        </header>
        <div id="stock-report-body" class="stock-report-body"></div>
      </div>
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

  Visao.templates.push({
    alvo: '#modals-root',
    modo: 'beforeend',
    id: 'modal-reset-estoque',
    html: `
    <div id="modal-reset-stock" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
      <div class="bg-white rounded-xl max-w-xl w-full p-6 shadow-xl border border-zinc-200 space-y-4 max-h-[92vh] overflow-y-auto">
        <div class="flex items-start justify-between border-b border-zinc-200 pb-3 gap-3">
          <div>
            <h3 class="font-bold text-base text-zinc-900 flex items-center"><i class="fa-solid fa-triangle-exclamation text-rose-600 mr-2"></i> Zerar movimentações de estoque</h3>
            <p class="text-xs text-zinc-500 mt-1">Apaga o histórico e zera o saldo de todos os materiais. Cadastros, clientes, status, observações e Kanban/Gantt são preservados.</p>
          </div>
          <button type="button" onclick="fecharModalResetEstoque()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
        </div>

        <div id="reset-stock-summary" class="text-sm bg-zinc-50 border border-zinc-200 rounded-lg p-3 space-y-1"></div>

        <div class="text-[11px] leading-relaxed text-zinc-600 bg-amber-50 border border-amber-200 rounded-lg p-3">
          <strong class="text-amber-900">O que será apagado:</strong> entradas, saídas, ajustes, acertos, cadastros e exclusões — inclusive as movimentações vinculadas a clientes e atividades — e as camadas de custo. O saldo de todos os materiais vai para zero.<br>
          <strong class="text-amber-900">O que permanece:</strong> cadastro de clientes, tarefas, históricos, observações, status e posições no Kanban/Gantt/listas; <strong>cadastro de todos os produtos/materiais</strong> (descrição, preço, estoque mínimo, categoria, unidade), fornecedores, categorias, unidades e cotação.
        </div>

        <div>
          <label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">1. Frase de confirmação (obrigatória)</label>
          <input type="text" id="reset-stock-phrase" autocomplete="off" spellcheck="false" placeholder="Digite: ZERAR ESTOQUE" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white font-mono uppercase">
        </div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">2. Justificativa (obrigatória, mínimo 10 caracteres)</label>
          <input type="text" id="reset-stock-justification" maxlength="500" autocomplete="off" placeholder="Ex.: reinício do controle após inventário geral" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white">
        </div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">3. Senha de autorização</label>
          <input type="password" id="reset-stock-password" autocomplete="off" placeholder="Senha para zerar o estoque" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white">
          <p class="text-[11px] text-zinc-500 mt-1">A senha é conferida no servidor e precisa ser exatamente a senha de autorização do estoque.</p>
        </div>

        <p id="reset-stock-error" class="hidden text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"></p>

        <div class="flex flex-wrap justify-between items-center gap-3 pt-3 border-t border-zinc-200">
          <p class="text-[11px] text-zinc-500"><i class="fa-solid fa-database text-zinc-400 mr-1"></i> O D1 é limpo primeiro; se o servidor recusar, nada muda aqui.</p>
          <div class="flex items-center gap-2">
            <button type="button" onclick="fecharModalResetEstoque()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg">Cancelar</button>
            <button type="button" id="reset-stock-confirm" onclick="confirmarResetEstoque()" class="bg-rose-700 hover:bg-rose-800 text-white text-sm font-bold px-5 py-2 rounded-lg shadow-sm">Zerar movimentações</button>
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
