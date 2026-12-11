/* =====================================================================
 * js/controlador/reclassificacao-estoque.js
 * Controlador — converter contagens (ENTRADA sem vínculo) em AJUSTE
 * ---------------------------------------------------------------------
 * Regra 2.x do pedido:
 *   • ENTRADA sem nota/instalação/atividade é uma CONTAGEM, não compra.
 *   • Converter para AJUSTE preserva quantidade, saldo anterior e saldo novo.
 *   • O tipo original, a data e o motivo ficam na auditoria; dá para desfazer.
 *   • Nunca aplica silenciosamente: mostra prévia e pede confirmação.
 *
 * Nesta versão a conversão é LOCAL (localStorage), porque a migration do D1
 * ainda depende da aprovação do usuário (ver docs/UI-REVISAO.md). Quando a
 * migration estiver aplicada, `window.V7_APLICAR_D1 = true` também espelha a
 * conversão no servidor pela rota POST /api/estoque/movimentacoes/:id/reclassificar.
 * ===================================================================== */
Object.assign(Controlador, (() => {
  'use strict';
  const { escaparAtributo, formatarMoeda, formatarNumero, formatarParaDDMMAAAA } = Util;
  const estado = Estado;

  function baseLocal() {
    return window.EstoqueDB && typeof window.EstoqueDB.carregar === 'function'
      ? window.EstoqueDB.carregar()
      : { materiais: [], movimentacoes: [] };
  }

  function mapaMateriais(db) {
    return new Map((db.materiais || []).map(m => [Number(m.id), m]));
  }

  function valorDaContagem(mov, porId) {
    if (typeof EstoqueIntegracao.valorBrutoDoMovimento === 'function') {
      return EstoqueIntegracao.valorBrutoDoMovimento(mov, porId);
    }
    return EstoqueIntegracao.valorDoMovimento(mov, porId);
  }

  /** Candidatos = ENTRADA sem vínculo, independentemente do filtro da tela. */
  function candidatosLocais() {
    if (window.EstoqueDB && typeof window.EstoqueDB.contagensReclassificaveis === 'function') {
      return window.EstoqueDB.contagensReclassificaveis();
    }
    return (baseLocal().movimentacoes || []).filter(EstoqueIntegracao.ehEntradaSemVinculo);
  }

  function reclassificadosLocais() {
    return (baseLocal().movimentacoes || [])
      .filter(m => m.tipo === 'AJUSTE' && m.tipoOriginal === 'ENTRADA');
  }

  /**
   * Prévia determinística, também usada nos testes automatizados.
   * Não altera nada: devolve números antes/depois e os saldos.
   */
  function previaReclassificacao() {
    const db = baseLocal();
    const porId = mapaMateriais(db);
    const candidatos = candidatosLocais();
    const todas = db.movimentacoes || [];
    const valorCandidatos = candidatos.reduce((soma, mov) => soma + valorDaContagem(mov, porId), 0);
    const quantidadeCandidatos = candidatos.reduce((soma, mov) => soma + Math.abs(EstoqueIntegracao.variacaoDoMovimento(mov)), 0);

    const resumo = EstoqueIntegracao.resumirMovimentos(todas);
    const simuladas = todas.map(mov => candidatos.some(c => c.id === mov.id) ? { ...mov, tipo: 'AJUSTE', tipoOriginal: 'ENTRADA' } : mov);
    const resumoDepois = EstoqueIntegracao.resumirMovimentos(simuladas);

    return {
      candidatos,
      totalCandidatos: candidatos.length,
      quantidadeCandidatos: EstoqueIntegracao.arredondar ? EstoqueIntegracao.arredondar(quantidadeCandidatos) : quantidadeCandidatos,
      valorCandidatos,
      antes: {
        entradas: resumo.entradas.valor,
        total: resumo.valor,
        lancamentos: resumo.lancamentos,
        itens: resumo.itens,
        quantidade: resumo.quantidade
      },
      depois: {
        entradas: resumoDepois.entradas.valor,
        total: resumoDepois.valor,
        lancamentos: resumoDepois.lancamentos,
        itens: resumoDepois.itens,
        quantidade: resumoDepois.quantidade
      },
      saldos: (db.materiais || []).map(m => ({ id: m.id, desc: m.desc, qtdEstoque: Number(m.qtdEstoque) || 0 }))
    };
  }

  const CHAVE_PAINEL = 'v7_reclass_painel_aberto';

  function painelAbertoNaSessao() {
    try { return window.sessionStorage.getItem(CHAVE_PAINEL) === '1'; } catch (_) { return false; }
  }

  function lembrarPainelReclassificacao(aberto) {
    try { window.sessionStorage.setItem(CHAVE_PAINEL, aberto ? '1' : '0'); } catch (_) {}
  }

  function fecharPainelReclassificacao() {
    lembrarPainelReclassificacao(false);
    const detalhes = document.getElementById('stock-reclass-details');
    if (detalhes) detalhes.open = false;
    const area = document.getElementById('stock-reclassificar-area');
    if (area) area.classList.remove('stock-reclass-sheet-aberta');
  }

  function s() {
    if (!estado.reclassificacaoEstoque) {
      estado.reclassificacaoEstoque = { reclassificados: [], modo: 'local', erro: '' };
    }
    return estado.reclassificacaoEstoque;
  }

  async function carregarReclassificacaoContagens() {
    const st = s();
    st.reclassificados = reclassificadosLocais();
    st.modo = 'local';
    st.erro = '';
    renderizarReclassificacaoContagens();
  }

  function renderizarReclassificacaoContagens() {
    const area = document.getElementById('stock-reclassificar-area');
    if (!area) return;
    const previa = previaReclassificacao();
    const st = s();
    const n = previa.totalCandidatos;
    const jaConvertidos = st.reclassificados.length;

    if (!n) {
      area.innerHTML = `
        <div class="stock-reclass-done">
          <i class="fa-solid fa-circle-check"></i>
          <div><strong>Nenhuma pendente</strong><span>${jaConvertidos
            ? `${jaConvertidos} contagem(ns) convertida(s) em AJUSTE. Elas aparecem no bloco “Ajustes” do relatório com R$ 0,00.`
            : 'Nenhuma ENTRADA sem vínculo encontrada no histórico.'}</span></div>
          ${jaConvertidos ? '<button type="button" class="stock-reclass-undo-btn" onclick="desfazerReclassificacaoContagens()">Desfazer</button>' : ''}
        </div>`;
      return;
    }

    const aberto = painelAbertoNaSessao();
    area.innerHTML = `
      <details class="stock-reclass ${aberto ? 'stock-reclass-aberto' : ''}" id="stock-reclass-details" ${aberto ? 'open' : ''} ontoggle="lembrarPainelReclassificacao(this.open)" onkeydown="if(event.key==='Escape'){event.preventDefault();fecharPainelReclassificacao();}">
        <summary>
          <span class="stock-reclass-summary">
            <i class="fa-solid fa-arrows-rotate"></i>
            <b>Contagens para reclassificar</b>
            <span class="stock-reclass-pill">${n} candidata(s) · ${formatarMoeda(Math.round((previa.valorCandidatos + 1e-6) * 100) / 100)}</span>
          </span>
          <span class="stock-reclass-summary-side"><span class="stock-reclass-chevron"><i class="fa-solid fa-chevron-down"></i></span></span>
        </summary>
        <div class="stock-reclass-body">
          <div class="stock-reclass-sheet-head">
            <strong>Contagens para reclassificar</strong>
            <button type="button" class="stock-reclass-close" onclick="fecharPainelReclassificacao()" aria-label="Fechar painel"><i class="fa-solid fa-xmark"></i></button>
          </div>
          <p class="stock-reclass-note">
            Entradas antigas sem nota, instalação ou atividade são <b>contagens</b>, não compras.
            Converter para <b>AJUSTE</b> zera o valor financeiro delas no relatório,
            <b>sem mudar nenhuma quantidade ou saldo</b>. Nada é aplicado sem sua confirmação.
          </p>

          <div class="stock-reclass-preview">
            <div><span>Entradas</span><strong>${formatarMoeda(previa.antes.entradas)} <i>→</i> ${formatarMoeda(previa.depois.entradas)}</strong></div>
            <div><span>Valor total movimentado</span><strong>${formatarMoeda(previa.antes.total)} <i>→</i> ${formatarMoeda(previa.depois.total)}</strong></div>
            <div><span>Lançamentos / itens</span><strong>${previa.antes.lancamentos} / ${previa.antes.itens} <i>→</i> ${previa.depois.lancamentos} / ${previa.depois.itens}</strong><small>sem alteração</small></div>
            <div><span>Quantidade</span><strong>${formatarNumero(previa.antes.quantidade)} <i>→</i> ${formatarNumero(previa.depois.quantidade)}</strong><small>saldo preservado</small></div>
          </div>

          ${n ? `
            <div class="stock-reclass-list stock-reclass-list-scroll" role="list">
              ${previa.candidatos.slice(0, 30).map(mov => {
                const material = mapaMateriais(baseLocal()).get(Number(mov.materialId)) || {};
                return `<div class="stock-reclass-row" role="listitem">
                  <span class="stock-reclass-date">${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))}</span>
                  <span class="stock-reclass-mat"><strong>${escaparAtributo(mov.desc || material.desc || 'Material')}</strong><small>#${mov.materialId} · ${formatarNumero(Math.abs(Number(mov.qtd) || 0))} ${escaparAtributo(mov.un || material.un || '')}</small></span>
                  <span class="stock-reclass-saldo">${formatarNumero(mov.saldoAnterior)} → ${formatarNumero(mov.saldoNovo)}</span>
                  <span class="stock-reclass-valor">${formatarMoeda(valorDaContagem(mov, mapaMateriais(baseLocal())))}</span>
                </div>`;
              }).join('')}
              ${n > 30 ? `<p class="stock-reclass-more">+${n - 30} lançamento(s). A conversão aplica todos de uma vez.</p>` : ''}
            </div>

            <div class="stock-reclass-actions">
              <label class="stock-reclass-motivo">Motivo (fica na auditoria)
                <input type="text" id="stock-reclass-motivo" maxlength="500" value="Contagem inicial — reclassificação para AJUSTE">
              </label>
              <button type="button" class="btn btn-primary" onclick="converterContagensReclassificacao()">
                <i class="fa-solid fa-check"></i><span>Converter ${n} em AJUSTE</span>
              </button>
            </div>
          ` : '<p class="stock-reclass-empty"><i class="fa-solid fa-check"></i> Não há mais contagens candidatas.</p>'}

          ${jaConvertidos ? `
            <div class="stock-reclass-undo">
              <span><i class="fa-solid fa-clock-rotate-left"></i> ${jaConvertidos} contagem(ns) convertida(s) neste navegador.</span>
              <button type="button" onclick="desfazerReclassificacaoContagens()">Desfazer conversão</button>
            </div>` : ''}

          <p class="stock-reclass-foot"><i class="fa-solid fa-database"></i> Conversão local (offline). O D1 só será alterado após a migration aprovada — veja os comandos em docs/UI-REVISAO.md.</p>
        </div>
      </details>`;
  }

  async function espelharNoD1(caminho, corpo) {
    if (window.V7_APLICAR_D1 !== true) return { tentado: false, falhas: [] };
    const api = window.ApiD1;
    if (!api || typeof api.requisicao !== 'function') return { tentado: true, falhas: ['ApiD1 indisponível'] };
    const falhas = [];
    for (const item of corpo) {
      try {
        await api.requisicao(caminho(item.id), { method: 'POST', body: { motivo: item.motivo } });
      } catch (erro) {
        falhas.push(`#${item.id}: ${(erro && erro.message) || 'falha'}`);
      }
    }
    return { tentado: true, falhas };
  }

  async function converterContagensReclassificacao() {
    const previa = previaReclassificacao();
    if (!previa.totalCandidatos) return;
    const campo = document.getElementById('stock-reclass-motivo');
    const motivo = (campo ? campo.value : '').trim();
    if (motivo.length < 5) {
      Visao.exibirAviso('Informe um motivo com pelo menos 5 caracteres.');
      if (campo) campo.focus();
      return;
    }
    const confirmar = window.confirm(
      `Converter ${previa.totalCandidatos} entrada(s) sem vínculo em AJUSTE?\n\n` +
      `Quantidade (${formatarNumero(previa.quantidadeCandidatos)} un.) e saldos NÃO mudam.\n` +
      `Entradas: ${formatarMoeda(previa.antes.entradas)} → ${formatarMoeda(previa.depois.entradas)}\n` +
      `Valor total: ${formatarMoeda(previa.antes.total)} → ${formatarMoeda(previa.depois.total)}`
    );
    if (!confirmar) return;

    const db = baseLocal();
    let feitos = 0;
    const falhas = [];
    previa.candidatos.forEach(mov => {
      const indice = (db.movimentacoes || []).findIndex(m => Number(m.id) === Number(mov.id));
      if (indice < 0) { falhas.push(mov.id); return; }
      const alvo = db.movimentacoes[indice];
      alvo.tipo = 'AJUSTE';
      alvo.tipoOriginal = 'ENTRADA';
      alvo.reclassificadoEm = new Date().toISOString();
      alvo.reclassificadoMotivo = motivo;
      feitos += 1;
    });
    if (feitos) {
      if (!window.EstoqueDB.salvar(db)) {
        Visao.exibirAviso('Falha ao gravar a conversão no armazenamento local.');
        return;
      }
      EstoqueIntegracao.limparCache();
    }

    /* Espelho opcional no D1: só quando o usuário liga a chave depois de
       aplicar a migration. A conversão local acontece de qualquer forma. */
    let d1 = { tentado: false, falhas: [] };
    if (window.V7_APLICAR_D1 === true && previa.candidatos.length) {
      d1 = await espelharNoD1(
        id => `/estoque/movimentacoes/${encodeURIComponent(id)}/reclassificar`,
        previa.candidatos.map(mov => ({ id: mov.id, motivo }))
      );
    }

    if (d1.tentado && d1.falhas.length) {
      Visao.exibirAviso(`${feitos} convertida(s) localmente; ${d1.falhas.length} falha(s) ao gravar no D1. ${d1.falhas.slice(0, 2).join(' · ')}`);
    } else if (d1.tentado) {
      Visao.exibirAviso(`${feitos} contagem(ns) convertida(s) em AJUSTE no navegador e no D1. Quantidades e saldos preservados.`);
    } else {
      Visao.exibirAviso(falhas.length
        ? `${feitos} contagem(ns) convertida(s); ${falhas.length} não encontrada(s).`
        : `${feitos} contagem(ns) convertida(s) em AJUSTE. Quantidades e saldos preservados.`);
    }
    Visao.renderizarTudo();
    if (typeof Visao.renderizarRelatorioEstoque === 'function') Visao.renderizarRelatorioEstoque(false);
    carregarReclassificacaoContagens();
  }

  async function desfazerReclassificacaoContagens() {
    const alvos = reclassificadosLocais();
    if (!alvos.length) return;
    const motivo = window.prompt(`Desfazer ${alvos.length} conversão(ões)?\n\nQuantidades e saldos continuam iguais. Informe o motivo:`, 'Revisão da classificação');
    if (motivo === null) return;
    if (String(motivo).trim().length < 5) {
      Visao.exibirAviso('Informe um motivo com pelo menos 5 caracteres para desfazer.');
      return;
    }
    const db = baseLocal();
    let feitos = 0;
    alvos.forEach(mov => {
      const alvo = (db.movimentacoes || []).find(m => Number(m.id) === Number(mov.id));
      if (!alvo) return;
      alvo.tipo = 'ENTRADA';
      alvo.tipoOriginal = '';
      alvo.reclassificadoEm = '';
      alvo.reclassificadoMotivo = 'Reclassificação desfeita: ' + String(motivo).trim();
      feitos += 1;
    });
    if (!feitos) return;
    window.EstoqueDB.salvar(db);
    EstoqueIntegracao.limparCache();
    let d1 = { tentado: false, falhas: [] };
    if (window.V7_APLICAR_D1 === true && alvos.length) {
      d1 = await espelharNoD1(
        id => `/estoque/movimentacoes/${encodeURIComponent(id)}/reclassificar/desfazer`,
        alvos.map(mov => ({ id: mov.id, motivo: String(motivo).trim() }))
      );
    }
    Visao.exibirAviso(d1.tentado && d1.falhas.length
      ? `${feitos} conversão(ões) desfeita(s) localmente; ${d1.falhas.length} falha(s) no D1.`
      : `${feitos} conversão(ões) desfeita(s); o tipo voltou para ENTRADA${d1.tentado ? ' no navegador e no D1' : ''}.`);
    Visao.renderizarTudo();
    if (typeof Visao.renderizarRelatorioEstoque === 'function') Visao.renderizarRelatorioEstoque(false);
    carregarReclassificacaoContagens();
  }

  return {
    carregarReclassificacaoContagens,
    converterContagensReclassificacao,
    desfazerReclassificacaoContagens,
    renderizarReclassificacaoContagens,
    previaReclassificacao,
    lembrarPainelReclassificacao,
    fecharPainelReclassificacao
  };
})());
