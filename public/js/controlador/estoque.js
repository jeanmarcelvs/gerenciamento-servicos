/* =====================================================================
 * js/controlador/estoque.js
 * Controlador — ações de estoque no Quadro de Obras
 * ---------------------------------------------------------------------
 * Monta o carrinho do modal, confirma a movimentação com origem (atividade
 * ou instalação), exporta/imprime o relatório e avisa o módulo de estoque.
 * ===================================================================== */
Object.assign(Controlador, (() => {
  'use strict';
  const {
    escaparAtributo, formatarMoeda, formatarNumero, formatarParaDDMMAAAA, normalizarTexto
  } = Util;
  const {
    ROTULOS_TIPO, classificacaoDoMovimento, listarMateriais, obterMaterial,
    resumirMovimentos, rotuloOrigem, variacaoDoMovimento, valorDoMovimento
  } = EstoqueIntegracao;
  const {
    atualizarPreviewDoModal, fecharModalMovimentacaoEstoque, preencherMateriaisDoModal,
    renderizarHistoricoDoModal, renderizarHistoricoEstoqueGerenciamento,
    renderizarLinhasDoModal, renderizarRelatorioEstoque, renderizarTudo
  } = Visao;
  const estado = Estado;

  function contextoAtualDoEstoque() {
    if (!estado.estoqueContexto) return null;
    const cliente = estado.dadosClientes.find(c => c.id === estado.estoqueContexto.clienteId);
    if (!cliente) return null;
    const tarefa = estado.estoqueContexto.tarefaId
      ? (cliente.tasks || []).find(t => t.id === estado.estoqueContexto.tarefaId) || null
      : null;
    return { cliente, tarefa };
  }

  function avisarModuloEstoque() {
    try {
      const frame = document.getElementById('stock-frame');
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage({ tipo: 'estoque-atualizado' }, '*');
      }
    } catch (erro) {
      console.warn('Não foi possível avisar o módulo de estoque:', erro);
    }
  }

  function adicionarItemMovimentacaoEstoque() {
    const seletor = document.getElementById('stock-move-material');
    const campoQtd = document.getElementById('stock-move-qty');
    if (!seletor || !campoQtd) return;

    const materialId = parseInt(seletor.value, 10);
    const material = obterMaterial(materialId);
    if (!material) {
      Visao.exibirAviso('Selecione um material válido.');
      return;
    }
    const tipo = document.getElementById('stock-move-type')?.value || 'SAIDA';
    const qtd = Number(campoQtd.value);
    const minimo = tipo === 'AJUSTE' ? 0 : 0.001;
    if (!Number.isFinite(qtd) || qtd < minimo) {
      Visao.exibirAviso(tipo === 'AJUSTE' ? 'Informe o novo saldo (zero ou maior).' : 'Informe uma quantidade maior que zero.');
      campoQtd.focus();
      return;
    }

    /* Saída não pode ultrapassar o saldo disponível (somando o que já está na lista). */
    if (tipo === 'SAIDA') {
      const jaLancado = estado.estoqueLinhas
        .filter(l => l.materialId === materialId)
        .reduce((soma, l) => soma + (Number(l.qtd) || 0), 0);
      const disponivel = Number(material.qtdEstoque) || 0;
      if (jaLancado + qtd > disponivel + 1e-9) {
        Visao.exibirAviso(`Saldo insuficiente: disponível ${formatarNumero(disponivel)} ${material.un} para ${material.desc}.`);
        campoQtd.focus();
        campoQtd.select();
        return;
      }
    }

    const existente = estado.estoqueLinhas.find(l => l.materialId === materialId);
    if (existente) {
      existente.qtd = tipo === 'AJUSTE' ? qtd : existente.qtd + qtd;
      Visao.exibirAviso('Item já estava na lista; quantidade somada.');
    } else {
      estado.estoqueLinhas.push({ materialId, desc: material.desc, qtd });
    }

    campoQtd.value = '';
    Visao.limparSelecaoMaterialEstoque();
    renderizarLinhasDoModal();
    atualizarPreviewDoModal();
    const busca = document.getElementById('stock-move-search');
    if (busca) {
      Visao.fecharResultadosMateriaisEstoque();
      estado.estoqueSuprimirAberturaBusca = true;
      busca.focus();
      setTimeout(() => { estado.estoqueSuprimirAberturaBusca = false; }, 120);
    }
  }

  /* Edição de quantidade diretamente na lista (stepper ou campo). */
  function alterarQuantidadeItemMovimentacaoEstoque(indice, delta) {
    const posicao = parseInt(indice, 10);
    const linha = estado.estoqueLinhas[posicao];
    if (!linha) return;
    const tipo = document.getElementById('stock-move-type')?.value || 'SAIDA';
    const minimo = tipo === 'AJUSTE' ? 0 : 1;
    const material = obterMaterial(linha.materialId);
    let nova = Math.max(minimo, (Number(linha.qtd) || 0) + (Number(delta) < 0 ? -1 : 1));
    if (tipo === 'SAIDA' && material) {
      const outras = estado.estoqueLinhas.reduce((soma, l, i) => (i !== posicao && l.materialId === linha.materialId ? soma + (Number(l.qtd) || 0) : soma), 0);
      const limite = (Number(material.qtdEstoque) || 0) - outras;
      if (nova > limite + 1e-9) {
        Visao.exibirAviso(`Saldo insuficiente: limite de ${formatarNumero(Math.max(0, limite))} ${material.un} para este item.`);
        nova = Math.max(minimo, limite);
      }
    }
    linha.qtd = Number(nova.toFixed(3));
    renderizarLinhasDoModal();
    atualizarPreviewDoModal();
  }

  function definirQuantidadeItemMovimentacaoEstoque(indice, valor) {
    const posicao = parseInt(indice, 10);
    const linha = estado.estoqueLinhas[posicao];
    if (!linha) return;
    const tipo = document.getElementById('stock-move-type')?.value || 'SAIDA';
    const minimo = tipo === 'AJUSTE' ? 0 : 1;
    let nova = Number(valor);
    if (!Number.isFinite(nova) || nova < minimo) {
      Visao.exibirAviso(tipo === 'AJUSTE' ? 'Informe o novo saldo (zero ou maior).' : 'A quantidade deve ser maior que zero.');
      renderizarLinhasDoModal();
      atualizarPreviewDoModal();
      return;
    }
    const material = obterMaterial(linha.materialId);
    if (tipo === 'SAIDA' && material) {
      const outras = estado.estoqueLinhas.reduce((soma, l, i) => (i !== posicao && l.materialId === linha.materialId ? soma + (Number(l.qtd) || 0) : soma), 0);
      const limite = (Number(material.qtdEstoque) || 0) - outras;
      if (nova > limite + 1e-9) {
        Visao.exibirAviso(`Saldo insuficiente: limite de ${formatarNumero(Math.max(0, limite))} ${material.un} para este item.`);
        nova = Math.max(minimo, limite);
      }
    }
    linha.qtd = Number(nova.toFixed(3));
    renderizarLinhasDoModal();
    atualizarPreviewDoModal();
  }

  function removerItemMovimentacaoEstoque(indice) {
    const posicao = parseInt(indice, 10);
    if (!Number.isInteger(posicao) || posicao < 0 || posicao >= estado.estoqueLinhas.length) return;
    estado.estoqueLinhas.splice(posicao, 1);
    renderizarLinhasDoModal();
    atualizarPreviewDoModal();
  }

  function filtrarMateriaisMovimentacaoEstoque() {
    preencherMateriaisDoModal();
  }

  function atualizarPreviewEstoque() {
    atualizarPreviewDoModal();
  }

  function consolidarLinhas(tipo) {
    const mapa = new Map();
    estado.estoqueLinhas.forEach(linha => {
      if (!mapa.has(linha.materialId)) mapa.set(linha.materialId, { ...linha });
      else if (tipo === 'AJUSTE') mapa.get(linha.materialId).qtd = linha.qtd;
      else mapa.get(linha.materialId).qtd += linha.qtd;
    });
    return [...mapa.values()];
  }

  function confirmarMovimentacaoEstoque() {
    const contexto = contextoAtualDoEstoque();
    if (!contexto) {
      Visao.exibirAviso('Contexto da atividade não encontrado.');
      return;
    }
    if (!estado.estoqueLinhas.length) {
      Visao.exibirAviso('Adicione ao menos um material à lista.');
      return;
    }

    const tipo = document.getElementById('stock-move-type')?.value || 'SAIDA';
    const obs = (document.getElementById('stock-move-obs')?.value || '').trim();
    const itens = consolidarLinhas(tipo);

    if (tipo === 'SAIDA') {
      const invalido = itens.find(item => {
        const material = obterMaterial(item.materialId);
        return material && Number(item.qtd) > (Number(material.qtdEstoque) || 0) + 1e-9;
      });
      if (invalido) {
        const material = obterMaterial(invalido.materialId);
        Visao.exibirAviso(`Saldo insuficiente para ${material.desc}: disponível ${formatarNumero(material.qtdEstoque)} ${material.un}.`);
        return;
      }
    }

    const resultado = EstoqueIntegracao.movimentarParaContexto(itens, tipo, obs, contexto.cliente, contexto.tarefa);
    if (!resultado.ok) {
      Visao.exibirAviso(resultado.erro || 'Não foi possível movimentar o estoque.');
      return;
    }

    fecharModalMovimentacaoEstoque();
    Visao.exibirAviso(
      `${itens.length} item(ns) · ${ROTULOS_TIPO[tipo] || tipo} registrada(s) em ${contexto.tarefa ? 'atividade' : 'instalação'} — total ${formatarMoeda(resultado.totalValor)}.`
    );
    avisarModuloEstoque();
    renderizarTudo();

    if (estado.idClienteAtivo === contexto.cliente.id) {
      renderizarHistoricoEstoqueGerenciamento(contexto.cliente);
    }
    const abaRelatorio = document.getElementById('tab-content-stockmov');
    if (abaRelatorio && !abaRelatorio.classList.contains('hidden')) {
      renderizarRelatorioEstoque(false);
    }
  }

  function abrirModalLimpezaAjustesEstoque() {
    const relatorio = EstoqueIntegracao.gerarRelatorio(estado.estoqueFiltrosRelatorio);
    const ids = relatorio.lista
      .filter(mov => mov.tipo === 'AJUSTE' || mov.tipo === 'CADASTRO')
      .map(mov => mov.id);
    if (!ids.length) {
      Visao.exibirAviso('Não há lançamentos de AJUSTE ou CADASTRO no filtro atual.');
      return;
    }
    abrirModalLimpezaAjustes(ids, 'filtro atual do relatório');
  }

  function abrirModalExclusaoAjusteEstoque(id) {
    const mov = EstoqueIntegracao.obterBase().movimentacoes.find(m => m.id === parseInt(id, 10));
    if (!mov) {
      Visao.exibirAviso('Lançamento não encontrado.');
      return;
    }
    if (mov.tipo !== 'AJUSTE' && mov.tipo !== 'CADASTRO') {
      Visao.exibirAviso('Somente AJUSTE e CADASTRO podem ser excluídos.');
      return;
    }
    abrirModalLimpezaAjustes([mov.id], 'lançamento selecionado');
  }

  function abrirModalLimpezaAjustes(ids, escopo) {
    const base = EstoqueIntegracao.obterBase();
    const alvo = new Set(ids.map(id => parseInt(id, 10)));
    const movimentos = (base.movimentacoes || []).filter(mov => alvo.has(mov.id));
    if (!movimentos.length) {
      Visao.exibirAviso('Nenhum lançamento de AJUSTE/CADASTRO encontrado.');
      return;
    }

    estado.estoqueAjustesParaLimpar = movimentos.map(mov => mov.id);
    const resumo = resumirMovimentos(movimentos);
    const modal = document.getElementById('modal-clear-adjustments');
    if (!modal) return;

    const resumoEl = document.getElementById('clear-adjust-summary');
    if (resumoEl) {
      resumoEl.innerHTML = `
        <div class="flex items-center justify-between gap-2"><span class="text-zinc-600">Lançamentos de ajuste/cadastro</span><strong class="font-mono text-zinc-900">${movimentos.length}</strong></div>
        <div class="flex items-center justify-between gap-2"><span class="text-zinc-600">Valor histórico dos lançamentos</span><strong class="font-mono text-zinc-900">${formatarMoeda(resumo.valor)}</strong></div>
        <div class="flex items-center justify-between gap-2"><span class="text-zinc-600">Escopo</span><span class="text-zinc-700">${escaparAtributo(escopo)}</span></div>
        <p class="text-[11px] text-zinc-500 pt-1">O saldo atual dos materiais NÃO será alterado. Apenas os lançamentos e os totais do relatório serão recalculados.</p>`;
    }
    const justificativa = document.getElementById('clear-adjust-justification');
    const senha = document.getElementById('clear-adjust-password');
    const erro = document.getElementById('clear-adjust-error');
    if (justificativa) justificativa.value = '';
    if (senha) senha.value = '';
    if (erro) { erro.textContent = ''; erro.classList.add('hidden'); }
    modal.classList.remove('hidden');
    if (justificativa) setTimeout(() => justificativa.focus(), 50);
  }

  function fecharModalLimpezaAjustesEstoque() {
    const modal = document.getElementById('modal-clear-adjustments');
    if (modal) modal.classList.add('hidden');
    estado.estoqueAjustesParaLimpar = [];
  }

  function confirmarLimpezaAjustesEstoque() {
    const ids = estado.estoqueAjustesParaLimpar || [];
    const justificativa = document.getElementById('clear-adjust-justification')?.value || '';
    const senha = document.getElementById('clear-adjust-password')?.value || '';
    const erro = document.getElementById('clear-adjust-error');
    const mostrarErro = mensagem => {
      if (!erro) return;
      erro.textContent = mensagem;
      erro.classList.remove('hidden');
    };
    if (erro) erro.classList.add('hidden');

    if (!ids.length) return mostrarErro('Nenhum lançamento selecionado.');
    if (!justificativa.trim()) return mostrarErro('Informe a justificativa.');
    if (!senha) return mostrarErro('Informe a senha de autorização.');

    const resultado = EstoqueIntegracao.excluirAjustes(ids, senha, justificativa);
    if (!resultado.ok) {
      mostrarErro(resultado.erro || 'Não foi possível excluir os ajustes.');
      return;
    }

    fecharModalLimpezaAjustesEstoque();
    Visao.exibirAviso(`${resultado.removidos} lançamento(s) de ajuste/cadastro excluídos. O saldo atual foi mantido.`);
    avisarModuloEstoque();
    renderizarTudo();
    const abaRelatorio = document.getElementById('tab-content-stockmov');
    if (abaRelatorio && !abaRelatorio.classList.contains('hidden')) {
      renderizarRelatorioEstoque(false);
    }
    const cliente = estado.dadosClientes.find(c => c.id === estado.idClienteAtivo);
    if (cliente) renderizarHistoricoEstoqueGerenciamento(cliente);
  }

  function aplicarFiltrosRelatorioEstoque() {
    Visao.lerFiltrosRelatorioEstoque();
    renderizarRelatorioEstoque(false);
  }

  /* ---------------- Filtros e agrupamento do relatório (v7) ---------------- */
  function contarFiltrosAtivos() {
    const f = estado.estoqueFiltrosRelatorio || {};
    const simples = ['de', 'ate', 'tipo', 'destino', 'clienteId', 'tarefaId', 'fornecedor', 'categoria', 'materialId', 'termo'];
    return simples.filter(k => String(f[k] || '').trim() !== '').length + (f.incluirContagens ? 1 : 0) + (f.apenasContagens ? 1 : 0);
  }

  function alternarGrupoRelatorio(modo) {
    const permitidos = ['cliente', 'atividade', 'fornecedor', 'material', 'categoria'];
    estado.estoqueFiltrosRelatorio.agruparPor = permitidos.includes(modo) ? modo : 'cliente';
    renderizarRelatorioEstoque(false);
  }

  function aplicarAtalhoPeriodo(dias) {
    const fim = new Date();
    const inicio = new Date();
    inicio.setDate(inicio.getDate() - (Number(dias) || 0));
    if (dias === 'mes') {
      inicio.setDate(1);
    }
    const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    estado.estoqueFiltrosRelatorio.de = iso(inicio);
    estado.estoqueFiltrosRelatorio.ate = iso(fim);
    renderizarRelatorioEstoque(false);
  }

  function alternarPainelFiltrosEstoque(forcar) {
    estado.estoquePainelFiltrosAberto = typeof forcar === 'boolean' ? forcar : !estado.estoquePainelFiltrosAberto;
    const painel = document.getElementById('stock-filters-panel');
    const botao = document.getElementById('stock-filters-toggle');
    if (painel) painel.classList.toggle('aberto', estado.estoquePainelFiltrosAberto);
    if (botao) botao.setAttribute('aria-expanded', String(estado.estoquePainelFiltrosAberto));
  }

  function limparFiltrosEstoque() {
    estado.estoqueFiltrosRelatorio = {
      de: '', ate: '', tipo: '', destino: '', origem: '', clienteId: '', tarefaId: '',
      fornecedor: '', categoria: '', materialId: '', termo: '',
      incluirContagens: false, apenasContagens: false,
      agruparPor: estado.estoqueFiltrosRelatorio.agruparPor || 'cliente'
    };
    renderizarRelatorioEstoque();
  }

  /** Navegação ↑/↓ entre as quantidades das linhas do modal. */
  function focarLinhaMovimentacao(indice, delta) {
    const destino = parseInt(indice, 10) + (Number(delta) < 0 ? -1 : 1);
    const campo = document.getElementById('stock-line-qty-' + destino);
    if (campo) {
      campo.focus();
      campo.select();
    } else {
      const busca = document.getElementById('stock-move-search');
      if (busca) busca.focus();
    }
  }

  function exportarRelatorioEstoqueCSV() {
    const relatorio = EstoqueIntegracao.gerarRelatorio(estado.estoqueFiltrosRelatorio);
    const { listaDetalhe, porId, incluirContagens } = relatorio;
    if (!listaDetalhe.length) {
      Visao.exibirAviso('Não há movimentações para exportar com os filtros atuais.');
      return;
    }

    const d = relatorio.porDestino;
    const linhas = [
      [`Relatório de movimentações — contagens sem vínculo: ${incluirContagens ? 'INCLUÍDAS' : 'EXCLUÍDAS'}${relatorio.apenasContagens ? ' (detalhamento somente de contagens)' : ''}`],
      ['TOTAL UNIFICADO', d.unificado.lancamentos, d.unificado.itens, String(d.unificado.quantidade).replace('.', ','), d.unificado.valor.toFixed(2).replace('.', ',')],
      ['TOTAL SERVIÇOS INTERNOS', d.interno.lancamentos, d.interno.itens, String(d.interno.quantidade).replace('.', ','), d.interno.valor.toFixed(2).replace('.', ',')],
      ['TOTAL OBRAS/SERVIÇOS EXTERNOS', d.externo.lancamentos, d.externo.itens, String(d.externo.quantidade).replace('.', ','), d.externo.valor.toFixed(2).replace('.', ',')],
      ['TOTAL SEM DESTINO', d.semDestino.lancamentos, d.semDestino.itens, String(d.semDestino.quantidade).replace('.', ','), d.semDestino.valor.toFixed(2).replace('.', ',')],
      ['  Entradas por nota (compras)', d.comprasNota.lancamentos, d.comprasNota.itens, String(d.comprasNota.quantidade).replace('.', ','), d.comprasNota.valor.toFixed(2).replace('.', ',')],
      ['  Ajustes', d.ajustes.lancamentos, d.ajustes.itens, String(d.ajustes.quantidade).replace('.', ','), d.ajustes.valor.toFixed(2).replace('.', ',')],
      ['  Exclusões', d.exclusoes.lancamentos, d.exclusoes.itens, String(d.exclusoes.quantidade).replace('.', ','), d.exclusoes.valor.toFixed(2).replace('.', ',')],
      ['  Entradas sem vínculo / contagens', d.contagens.lancamentos, d.contagens.itens, String(d.contagens.quantidade).replace('.', ','), d.contagens.valor.toFixed(2).replace('.', ',')],
      ['  Saídas avulsas', d.saidasAvulsas.lancamentos, d.saidasAvulsas.itens, String(d.saidasAvulsas.quantidade).replace('.', ','), d.saidasAvulsas.valor.toFixed(2).replace('.', ',')],
      [],
      ['Data/Hora', 'Cód. Material', 'Material', 'Categoria', 'UN', 'Origem/Serviço',
        'Destino', 'Natureza', 'Tipo', 'Tipo original', 'Contagem sem vínculo', 'Quantidade movimentada', 'Valor (R$)', 'Saldo anterior', 'Saldo novo', 'Observação']
    ];
    const rotuloDestino = c => c === 'interno' ? 'Serviço interno' : c === 'externo' ? 'Obra externa' : c === 'nota' ? 'Compra/nota' : 'Sem destino';
    listaDetalhe.forEach(mov => {
      const material = porId.get(mov.materialId);
      const classe = classificacaoDoMovimento(mov);
      linhas.push([
        new Date(mov.data).toLocaleString('pt-BR'),
        mov.materialId,
        mov.desc,
        material ? material.categoria : '',
        material ? material.un : '',
        rotuloOrigem(mov),
        rotuloDestino(EstoqueIntegracao.destinoDoMovimento ? EstoqueIntegracao.destinoDoMovimento(mov) : classe),
        classe === 'interno' ? 'Serviço interno' : classe === 'externo' ? 'Obra externa' : classe === 'nota' ? 'Nota fiscal' : 'Sem vínculo',
        ROTULOS_TIPO[mov.tipo] || mov.tipo,
        mov.tipoOriginal || '',
        EstoqueIntegracao.ehEntradaSemVinculo(mov) ? 'SIM' : 'NÃO',
        String(Math.abs(variacaoDoMovimento(mov))).replace('.', ','),
        valorDoMovimento(mov, porId).toFixed(2).replace('.', ','),
        String(mov.saldoAnterior).replace('.', ','),
        String(mov.saldoNovo).replace('.', ','),
        mov.obs || ''
      ]);
    });

    const csv = '\ufeff' + linhas.map(linha => linha.map(celula => {
      let texto = String(celula ?? '');
      if (/^[=+\-@]/.test(texto) && !/^-?[\d.,]+$/.test(texto)) texto = "'" + texto;
      return '"' + texto.replace(/"/g, '""') + '"';
    }).join(';')).join('\r\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `movimentacoes_estoque_${obterDataHoje().replaceAll('-', '')}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    Visao.exibirAviso('CSV do relatório de estoque exportado.');
  }

  function obterDataHoje() {
    return Util.obterDataHojeISO();
  }

  function rotuloFiltrosRelatorio() {
    const f = estado.estoqueFiltrosRelatorio;
    const partes = [];
    if (f.de) partes.push('De ' + formatarParaDDMMAAAA(f.de));
    if (f.ate) partes.push('Até ' + formatarParaDDMMAAAA(f.ate));
    if (f.tipo) partes.push('Tipo: ' + (ROTULOS_TIPO[f.tipo] || f.tipo));
    if (f.origem) partes.push('Origem: ' + (f.origem === 'interno' ? 'Serviço interno' : f.origem === 'externo' ? 'Obra externa' : f.origem === 'nota' ? 'Nota fiscal' : 'Sem vínculo'));
    if (f.categoria) partes.push('Categoria: ' + f.categoria);
    if (f.materialId) {
      const material = obterMaterial(f.materialId);
      if (material) partes.push('Material: ' + material.desc);
    }
    if (f.termo) partes.push('Busca: ' + f.termo);
    partes.push('Contagens sem vínculo: ' + (f.incluirContagens ? 'incluídas' : 'excluídas'));
    if (f.apenasContagens) partes.push('Detalhamento: somente contagens');
    return partes.length ? partes.join(' · ') : 'Sem filtros';
  }

  function imprimirRelatorioEstoque() {
    const relatorio = EstoqueIntegracao.gerarRelatorio(estado.estoqueFiltrosRelatorio);
    const { listaDetalhe, resumo, porId, estoqueAtual, incluirContagens, contagens, porDestino } = relatorio;
    const area = document.getElementById('print-stock-report');
    if (!area) return;

    const linhas = listaDetalhe.map(mov => {
      const material = porId.get(mov.materialId);
      const classe = classificacaoDoMovimento(mov);
      return `<tr>
        <td>${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))}</td>
        <td>${escaparAtributo(mov.desc)}${material ? ' <span style="color:#64748b">(' + escaparAtributo(material.un) + ')</span>' : ''}</td>
        <td>${escaparAtributo(rotuloOrigem(mov))}<br><span style="color:#64748b">${classe === 'interno' ? 'Serviço interno' : classe === 'externo' ? 'Obra externa' : classe === 'nota' ? 'Nota fiscal' : 'Sem vínculo'}</span></td>
        <td style="text-align:center">${escaparAtributo(ROTULOS_TIPO[mov.tipo] || mov.tipo)}</td>
        <td style="text-align:right">${formatarNumero(Math.abs(variacaoDoMovimento(mov)))}</td>
        <td style="text-align:right">${formatarMoeda(valorDoMovimento(mov, porId))}</td>
        <td style="text-align:center">${formatarNumero(mov.saldoAnterior)} → ${formatarNumero(mov.saldoNovo)}</td>
        <td>${escaparAtributo(mov.obs || '')}</td>
      </tr>`;
    }).join('');

    area.innerHTML = `
      <div style="font-family: Arial, Helvetica, sans-serif; color:#0f172a; padding: 6px 0;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #0f172a; padding-bottom:8px; margin-bottom:10px;">
          <div>
            <h1 style="font-size:16pt; margin:0;">Relatório de Movimentações de Estoque</h1>
            <p style="font-size:9pt; margin:3px 0 0; color:#475569;">Quadro de Controle de Obras &amp; Serviços — Jean Marcel, Eng. Eletricista</p>
            <p style="font-size:8pt; margin:2px 0 0; color:#64748b;">${escaparAtributo(rotuloFiltrosRelatorio())}</p>
          </div>
          <div style="text-align:right; font-size:8pt; color:#475569;">
            <div>Gerado em ${formatarParaDDMMAAAA(obterDataHoje())}</div>
            <div>${listaDetalhe.length} lançamento(s) · contagens sem vínculo ${incluirContagens ? 'incluídas' : 'excluídas'}</div>
          </div>
        </div>

        <table style="width:100%; border-collapse:collapse; font-size:7.5pt; margin-bottom:10px;">
          <tr style="background:#f1f5f9;">
            <td style="border:1px solid #cbd5e1; padding:5px;"><strong>TOTAL UNIFICADO</strong><br>${formatarMoeda(porDestino.unificado.valor)}<br><span style="font-size:7pt;color:#64748b;">${porDestino.unificado.lancamentos} lanç. · ${porDestino.unificado.itens} itens · ${formatarNumero(porDestino.unificado.quantidade)} un.</span></td>
            <td style="border:1px solid #cbd5e1; padding:5px;"><strong>Serviços internos</strong><br>${formatarMoeda(porDestino.interno.valor)}<br><span style="font-size:7pt;color:#64748b;">${porDestino.interno.lancamentos} lanç. · ${porDestino.interno.itens} itens</span></td>
            <td style="border:1px solid #cbd5e1; padding:5px;"><strong>Obras externas</strong><br>${formatarMoeda(porDestino.externo.valor)}<br><span style="font-size:7pt;color:#64748b;">${porDestino.externo.lancamentos} lanç. · ${porDestino.externo.itens} itens</span></td>
            <td style="border:1px solid #cbd5e1; padding:5px;"><strong>Sem destino</strong><br>${formatarMoeda(porDestino.semDestino.valor)}<br><span style="font-size:7pt;color:#64748b;">${porDestino.semDestino.lancamentos} lanç. · ${porDestino.semDestino.itens} itens</span></td>
            <td style="border:1px solid #cbd5e1; padding:5px;"><strong>Entradas / Saídas / Ajustes</strong><br>${formatarMoeda(resumo.entradas.valor)} · ${formatarMoeda(resumo.saidas.valor)} · ${formatarMoeda(resumo.ajustes.valor)}<br><span style="font-size:7pt;color:#64748b;">Em estoque: ${formatarMoeda(estoqueAtual.valor)} · ${formatarNumero(estoqueAtual.quantidade)} un.</span></td>
          </tr>
        </table>

        <table style="width:100%; border-collapse:collapse; font-size:7pt; margin-bottom:10px;">
          <tr style="background:#fafafa;">
            <td style="border:1px solid #cbd5e1; padding:4px;"><strong>Sem destino · compras por nota</strong><br>${formatarMoeda(porDestino.comprasNota.valor)}<br><span style="color:#64748b;">${porDestino.comprasNota.lancamentos} lanç. · ${formatarNumero(porDestino.comprasNota.quantidade)} un.</span></td>
            <td style="border:1px solid #cbd5e1; padding:4px;"><strong>Sem destino · ajustes</strong><br>${formatarMoeda(porDestino.ajustes.valor)}<br><span style="color:#64748b;">${porDestino.ajustes.lancamentos} lanç. · ${formatarNumero(porDestino.ajustes.quantidade)} un.</span></td>
            <td style="border:1px solid #cbd5e1; padding:4px;"><strong>Sem destino · exclusões</strong><br>${formatarMoeda(porDestino.exclusoes.valor)}<br><span style="color:#64748b;">${porDestino.exclusoes.lancamentos} lanç. · ${formatarNumero(porDestino.exclusoes.quantidade)} un.</span></td>
            <td style="border:1px solid #cbd5e1; padding:4px;"><strong>Sem destino · contagens</strong><br>${formatarMoeda(porDestino.contagens.valor)}<br><span style="color:#64748b;">${porDestino.contagens.lancamentos} lanç. · ${formatarNumero(porDestino.contagens.quantidade)} un.</span></td>
            <td style="border:1px solid #cbd5e1; padding:4px;"><strong>Sem destino · saídas avulsas</strong><br>${formatarMoeda(porDestino.saidasAvulsas.valor)}<br><span style="color:#64748b;">${porDestino.saidasAvulsas.lancamentos} lanç. · ${formatarNumero(porDestino.saidasAvulsas.quantidade)} un.</span></td>
          </tr>
        </table>

        <table style="width:100%; border-collapse:collapse; font-size:7.5pt;">
          <thead>
            <tr style="background:#e2e8f0;">
              <th style="border:1px solid #cbd5e1; padding:4px; text-align:left;">Data</th>
              <th style="border:1px solid #cbd5e1; padding:4px; text-align:left;">Material</th>
              <th style="border:1px solid #cbd5e1; padding:4px; text-align:left;">Origem / Serviço</th>
              <th style="border:1px solid #cbd5e1; padding:4px;">Tipo</th>
              <th style="border:1px solid #cbd5e1; padding:4px; text-align:right;">Qtd.</th>
              <th style="border:1px solid #cbd5e1; padding:4px; text-align:right;">Valor</th>
              <th style="border:1px solid #cbd5e1; padding:4px;">Saldo</th>
              <th style="border:1px solid #cbd5e1; padding:4px; text-align:left;">Obs.</th>
            </tr>
          </thead>
          <tbody>${linhas || '<tr><td colspan="8" style="border:1px solid #cbd5e1; padding:8px; text-align:center;">Nenhum lançamento com os filtros atuais.</td></tr>'}</tbody>
        </table>

        <p style="margin-top:8px; font-size:7.5pt; color:#64748b;">
          Contagens sem vínculo: ${contagens.length} lançamento(s) · ${formatarNumero(relatorio.contagensResumo.quantidade)} un. · ${formatarMoeda(relatorio.contagensResumo.valor)} — ${incluirContagens ? 'incluídas nos totais acima' : 'excluídas dos totais acima'}.
        </p>
        <p style="margin-top:12px; font-size:7.5pt; color:#64748b; text-align:center; border-top:1px solid #cbd5e1; padding-top:6px;">
          Relatório de Estoque — Quadro de Controle de Obras &amp; Serviços · Eng. Eletricista Jean Marcel (CREA-AL 021480154-3)
        </p>
      </div>`;
    window.print();
  }

  return {
    abrirModalExclusaoAjusteEstoque,
    abrirModalLimpezaAjustesEstoque,
    alternarGrupoRelatorio,
    alternarPainelFiltrosEstoque,
    aplicarAtalhoPeriodo,
    contarFiltrosAtivos,
    focarLinhaMovimentacao,
    limparFiltrosEstoque,
    adicionarItemMovimentacaoEstoque,
    aplicarFiltrosRelatorioEstoque,
    confirmarLimpezaAjustesEstoque,
    fecharModalLimpezaAjustesEstoque,
    atualizarPreviewEstoque,
    confirmarMovimentacaoEstoque,
    exportarRelatorioEstoqueCSV,
    filtrarMateriaisMovimentacaoEstoque,
    imprimirRelatorioEstoque,
    removerItemMovimentacaoEstoque,
    alterarQuantidadeItemMovimentacaoEstoque,
    definirQuantidadeItemMovimentacaoEstoque,
  };
})());
