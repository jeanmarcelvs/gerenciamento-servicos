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
    movimentosDoRegistroCompleto, obterMaterial, resumirMovimentos, rotuloOrigem,
    valorDoMovimento, variacaoDoMovimento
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
    const contexto = contextoDoEstoque();
    if (!contexto) return;

    const modal = document.getElementById('modal-stock-move');
    if (!modal) return;

    const titulo = document.getElementById('stock-move-title');
    if (titulo) {
      titulo.innerHTML = contexto.tarefa
        ? `<i class="fa-solid fa-boxes-stacked text-zinc-400 mr-2"></i> Movimentar Estoque da Atividade`
        : `<i class="fa-solid fa-boxes-stacked text-zinc-400 mr-2"></i> Movimentar Estoque da Instalação`;
    }
    const subtitulo = document.getElementById('stock-move-subtitle');
    if (subtitulo) {
      const codigo = contexto.tarefa ? contexto.tarefa.code : contexto.cliente.code;
      const nome = contexto.tarefa ? contexto.tarefa.text : contexto.cliente.name;
      const tipo = contexto.cliente.recordType === 'interno' ? 'Serviço interno' : 'Obra externa';
      subtitulo.innerHTML = `<span class="font-mono text-[10px] bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700 mr-1">${escaparAtributo(codigo || '')}</span>${escaparAtributo(nome || '')} <span class="text-zinc-400">· ${tipo}</span>`;
    }

    const seletorTipo = document.getElementById('stock-move-type');
    if (seletorTipo) seletorTipo.value = 'SAIDA';
    const campoObs = document.getElementById('stock-move-obs');
    if (campoObs) campoObs.value = '';
    const campoBusca = document.getElementById('stock-move-search');
    if (campoBusca) campoBusca.value = '';
    const campoQtd = document.getElementById('stock-move-qty');
    if (campoQtd) campoQtd.value = '';

    preencherMateriaisDoModal();
    renderizarLinhasDoModal();
    renderizarHistoricoDoModal();
    atualizarPreviewDoModal();

    modal.classList.remove('hidden');
  }

  function fecharModalMovimentacaoEstoque() {
    const modal = document.getElementById('modal-stock-move');
    if (modal) modal.classList.add('hidden');
    estado.estoqueContexto = null;
    estado.estoqueLinhas = [];
  }

  function materiaisFiltradosDoModal() {
    const campo = document.getElementById('stock-move-search');
    const termo = Util.normalizarTexto(campo ? campo.value : '');
    return listarMateriais().filter(m => {
      if (!termo) return true;
      return Util.normalizarTexto(`${m.desc} ${m.categoria} ${m.id}`).includes(termo);
    });
  }

  function preencherMateriaisDoModal() {
    const seletor = document.getElementById('stock-move-material');
    if (!seletor) return;
    const atual = seletor.value;
    const lista = materiaisFiltradosDoModal();
    seletor.innerHTML = lista.length
      ? lista.map(m => `<option value="${m.id}">#${m.id} · ${escaparAtributo(m.desc)} — ${formatarNumero(m.qtdEstoque)} ${escaparAtributo(m.un)} · ${formatarMoeda(m.precoUnitario)}</option>`).join('')
      : '<option value="">Nenhum material encontrado</option>';
    if (lista.some(m => String(m.id) === atual)) seletor.value = atual;
    else if (lista.length) seletor.value = String(lista[0].id);
  }

  function renderizarLinhasDoModal() {
    const corpo = document.getElementById('stock-move-lines');
    if (!corpo) return;
    if (!estado.estoqueLinhas.length) {
      corpo.innerHTML = '<tr><td colspan="5" class="p-4 text-center text-xs text-zinc-400 italic">Nenhum item adicionado. Selecione o material e informe a quantidade.</td></tr>';
      return;
    }
    corpo.innerHTML = estado.estoqueLinhas.map((linha, indice) => {
      const material = obterMaterial(linha.materialId);
      const un = material ? material.un : '';
      const preco = material ? material.precoUnitario : 0;
      return `
        <tr class="border-b border-zinc-100">
          <td class="p-2 text-xs"><span class="font-mono text-[10px] text-zinc-500 mr-1">#${linha.materialId}</span>${escaparAtributo(linha.desc)}</td>
          <td class="p-2 text-center text-xs font-mono">${formatarNumero(linha.qtd)} ${escaparAtributo(un)}</td>
          <td class="p-2 text-right text-xs font-mono">${formatarMoeda(preco)}</td>
          <td class="p-2 text-right text-xs font-mono font-bold">${formatarMoeda(preco * linha.qtd)}</td>
          <td class="p-2 text-center"><button type="button" onclick="removerItemMovimentacaoEstoque(${indice})" class="text-zinc-400 hover:text-rose-600 p-1" title="Remover"><i class="fa-solid fa-xmark"></i></button></td>
        </tr>`;
    }).join('');
  }

  function atualizarPreviewDoModal() {
    const tipo = document.getElementById('stock-move-type');
    const rotuloQtd = document.getElementById('stock-move-qty-label');
    if (rotuloQtd) rotuloQtd.textContent = tipo && tipo.value === 'AJUSTE' ? 'Novo saldo exato' : 'Quantidade';
    const total = estado.estoqueLinhas.reduce((soma, linha) => {
      const material = obterMaterial(linha.materialId);
      return soma + (material ? material.precoUnitario * linha.qtd : 0);
    }, 0);
    const alvo = document.getElementById('stock-move-total');
    if (alvo) alvo.textContent = formatarMoeda(total);
    const contador = document.getElementById('stock-move-count');
    if (contador) contador.textContent = String(estado.estoqueLinhas.length);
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
      container.innerHTML = '<p class="text-xs text-zinc-400 italic p-2">Nenhuma movimentação de estoque registrada neste contexto ainda.</p>';
      return;
    }

    container.innerHTML = `
      <div class="flex flex-wrap items-center gap-2 pb-2">
        <span class="text-[11px] font-bold uppercase text-zinc-500">Histórico deste contexto</span>
        <span class="kb-chip bg-zinc-100 text-zinc-700 border-zinc-300">${resumo.lancamentos} lançamento(s)</span>
        <span class="kb-chip bg-zinc-100 text-zinc-700 border-zinc-300">${formatarNumero(resumo.quantidade)} un.</span>
        <span class="kb-chip bg-zinc-900 text-white border-zinc-900">${formatarMoeda(resumo.valor)}</span>
      </div>
      <div class="max-h-44 overflow-y-auto rounded-lg border border-zinc-200">
        <table class="w-full text-left">
          <thead class="bg-zinc-50 text-[10px] uppercase text-zinc-500 sticky top-0">
            <tr><th class="p-2">Data</th><th class="p-2">Material</th><th class="p-2 text-center">Tipo</th><th class="p-2 text-right">Qtd.</th><th class="p-2 text-right">Valor</th></tr>
          </thead>
          <tbody>
            ${movimentos.map(mov => `
              <tr class="border-t border-zinc-100">
                <td class="p-2 text-[11px] font-mono whitespace-nowrap">${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))}</td>
                <td class="p-2 text-[11px]">${escaparAtributo(mov.desc)}</td>
                <td class="p-2 text-center">${chipTipo(mov.tipo)}</td>
                <td class="p-2 text-right text-[11px] font-mono">${formatarNumero(Math.abs(variacaoDoMovimento(mov)))}</td>
                <td class="p-2 text-right text-[11px] font-mono">${formatarMoeda(valorDoMovimento(mov, new Map([[mov.materialId, obterMaterial(mov.materialId)]])))}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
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
  }

  function lerFiltrosRelatorioEstoque() {
    const valor = id => {
      const campo = document.getElementById(id);
      return campo ? campo.value : '';
    };
    estado.estoqueFiltrosRelatorio = {
      de: valor('stock-report-from'),
      ate: valor('stock-report-to'),
      tipo: valor('stock-report-type'),
      origem: valor('stock-report-origin'),
      categoria: valor('stock-report-category'),
      materialId: valor('stock-report-material'),
      termo: valor('stock-report-search').trim()
    };
    return estado.estoqueFiltrosRelatorio;
  }

  function renderizarRelatorioEstoque(forcarFiltros) {
    const container = document.getElementById('stock-report-body');
    if (!container) return;
    if (forcarFiltros !== false) preencherFiltrosRelatorioEstoque();

    const relatorio = EstoqueIntegracao.gerarRelatorio(estado.estoqueFiltrosRelatorio);
    const { lista, resumo, porAtividade, porMaterial, porId } = relatorio;

    const filtrosAtivos = Object.entries(estado.estoqueFiltrosRelatorio)
      .filter(([, v]) => v !== '')
      .map(([k, v]) => `${k}=${v}`).join(' · ');

    const htmlResumo = `
      <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        <div class="p-3 rounded-lg border border-zinc-200 bg-white"><span class="block text-[10px] font-bold uppercase text-zinc-500">Lançamentos</span><strong class="text-lg font-mono">${resumo.lancamentos}</strong></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white"><span class="block text-[10px] font-bold uppercase text-zinc-500">Itens</span><strong class="text-lg font-mono">${resumo.itens}</strong></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white"><span class="block text-[10px] font-bold uppercase text-zinc-500">Quantidade</span><strong class="text-lg font-mono">${formatarNumero(resumo.quantidade)}</strong></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white"><span class="block text-[10px] font-bold uppercase text-zinc-500">Valor total</span><strong class="text-lg font-mono">${formatarMoeda(resumo.valor)}</strong></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-emerald-500"><span class="block text-[10px] font-bold uppercase text-zinc-500">Entradas</span><strong class="text-lg font-mono text-zinc-900">${formatarMoeda(resumo.entradas.valor)}</strong><span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.entradas.qtd)} un.</span></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-rose-500"><span class="block text-[10px] font-bold uppercase text-zinc-500">Saídas</span><strong class="text-lg font-mono text-zinc-900">${formatarMoeda(resumo.saidas.valor)}</strong><span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.saidas.qtd)} un.</span></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-slate-400"><span class="block text-[10px] font-bold uppercase text-zinc-500">Interno (saídas)</span><strong class="text-lg font-mono text-zinc-900">${formatarMoeda(resumo.interno.valor)}</strong><span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.interno.qtd)} un. · total mov. ${formatarMoeda(resumo.internoTotal.valor)}</span></div>
        <div class="p-3 rounded-lg border border-zinc-200 bg-white border-l-2 border-l-amber-500"><span class="block text-[10px] font-bold uppercase text-zinc-500">Externo (saídas)</span><strong class="text-lg font-mono text-zinc-900">${formatarMoeda(resumo.externo.valor)}</strong><span class="block text-[10px] text-zinc-500">${formatarNumero(resumo.externo.qtd)} un. · total mov. ${formatarMoeda(resumo.externoTotal.valor)}</span></div>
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

    const linhasTabela = lista.map(mov => {
      const classe = EstoqueIntegracao.classificacaoDoMovimento(mov);
      const material = porId.get(mov.materialId);
      return `
        <tr class="border-b border-zinc-100 hover:bg-zinc-50/70">
          <td class="p-2.5 text-[11px] font-mono whitespace-nowrap">${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))} ${new Date(mov.data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</td>
          <td class="p-2.5 text-[11px] text-zinc-600">${escaparAtributo(mov.desc)}<br><span class="text-[10px] text-zinc-400">${material ? escaparAtributo(material.categoria) + ' · ' + escaparAtributo(material.un) : ''}${mov.grupoId ? ' · grupo ' + escaparAtributo(mov.grupoId.slice(-6)) : ''}</span></td>
          <td class="p-2.5 text-xs">${escaparAttOrigem(mov)}${chipOrigem(classe)}</td>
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
          <h3 class="text-xs font-bold uppercase text-zinc-600"><i class="fa-solid fa-list mr-1.5 text-zinc-400"></i> Movimentações detalhadas (${lista.length})</h3>
          <span class="text-[10px] text-zinc-400">${filtrosAtivos ? 'Filtros: ' + escaparAtributo(filtrosAtivos) : 'Sem filtros'}</span>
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
    <div id="modal-stock-move" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
      <div class="bg-white rounded-xl max-w-3xl w-full p-5 sm:p-6 shadow-xl border border-zinc-200 max-h-[92vh] flex flex-col">
        <div class="flex items-start justify-between border-b border-zinc-200 pb-3 gap-3">
          <div class="min-w-0">
            <h3 id="stock-move-title" class="font-bold text-base text-zinc-900 flex items-center">Movimentar Estoque</h3>
            <p id="stock-move-subtitle" class="text-xs text-zinc-500 mt-1 break-words">—</p>
          </div>
          <button type="button" onclick="fecharModalMovimentacaoEstoque()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
        </div>

        <div class="overflow-y-auto flex-1 pr-1 space-y-4 pt-3">
          <div class="p-3.5 rounded-xl border border-zinc-200 bg-zinc-50/70 space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Operação</label>
                <select id="stock-move-type" onchange="atualizarPreviewEstoque()" class="w-full text-sm border border-zinc-300 rounded-lg px-2.5 py-2 bg-white">
                  <option value="SAIDA">Saída (− consumo da atividade)</option>
                  <option value="ENTRADA">Entrada (+ devolução/compra)</option>
                  <option value="AJUSTE">Ajuste (= definir saldo)</option>
                </select>
              </div>
              <div class="sm:col-span-2">
                <label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Buscar material</label>
                <input type="search" id="stock-move-search" oninput="filtrarMateriaisMovimentacaoEstoque()" placeholder="Descrição, categoria ou código..." class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white">
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-[1fr_130px_auto] gap-2 items-end">
              <div>
                <label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Material</label>
                <select id="stock-move-material" class="w-full text-sm border border-zinc-300 rounded-lg px-2.5 py-2 bg-white"></select>
              </div>
              <div>
                <label id="stock-move-qty-label" class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Quantidade</label>
                <input type="number" id="stock-move-qty" step="any" min="0" placeholder="0" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-2.5 py-2 bg-white">
              </div>
              <button type="button" onclick="adicionarItemMovimentacaoEstoque()" class="bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold px-3.5 py-2.5 rounded-lg transition-all flex items-center justify-center">
                <i class="fa-solid fa-plus mr-1.5"></i> Adicionar
              </button>
            </div>
            <div class="rounded-lg border border-zinc-200 overflow-hidden bg-white">
              <table class="w-full text-left">
                <thead class="bg-zinc-100/70 text-[10px] uppercase text-zinc-500"><tr><th class="p-2">Material</th><th class="p-2 text-center">Qtd.</th><th class="p-2 text-right">Unit.</th><th class="p-2 text-right">Total</th><th class="p-2"></th></tr></thead>
                <tbody id="stock-move-lines"></tbody>
              </table>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs text-zinc-500"><strong id="stock-move-count">0</strong> item(ns) na lista</span>
              <span class="text-sm font-bold text-zinc-900">Total: <span id="stock-move-total" class="font-mono">R$ 0,00</span></span>
            </div>
            <div>
              <label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Observação do lançamento</label>
              <input type="text" id="stock-move-obs" maxlength="160" placeholder="Ex: materiais aplicados na atividade, NF, devolução..." class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white">
            </div>
          </div>

          <div id="stock-move-history" class="space-y-2"></div>
        </div>

        <div class="flex flex-wrap justify-between items-center gap-3 pt-3 mt-1 border-t border-zinc-200">
          <p class="text-[11px] text-zinc-500"><i class="fa-solid fa-circle-info text-amber-500 mr-1"></i> A saída baixa o saldo e fica vinculada a esta atividade/instalação.</p>
          <div class="flex items-center gap-2">
            <button type="button" onclick="fecharModalMovimentacaoEstoque()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg">Cancelar</button>
            <button type="button" onclick="confirmarMovimentacaoEstoque()" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-5 py-2 rounded-lg shadow-sm flex items-center">
              <i class="fa-solid fa-check mr-1.5"></i> Confirmar movimentação
            </button>
          </div>
        </div>
      </div>
    </div>`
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
    atualizarPreviewDoModal,
    fecharModalMovimentacaoEstoque,
    filtrarMateriaisMovimentacaoEstoque: preencherMateriaisDoModal,
    lerFiltrosRelatorioEstoque,
    limparFiltrosRelatorioEstoque: () => {
      estado.estoqueFiltrosRelatorio = { de: '', ate: '', tipo: '', origem: '', categoria: '', materialId: '', termo: '' };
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
