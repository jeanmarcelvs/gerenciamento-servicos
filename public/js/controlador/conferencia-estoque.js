/* =====================================================================
 * js/controlador/conferencia-estoque.js
 * Controlador — Conferência de estoque local × D1
 * ---------------------------------------------------------------------
 * Lê o estado local (EstoqueDB/localStorage) e o D1 pelas rotas existentes
 * GET /api/estoque/materiais e GET /api/estoque/movimentacoes.
 * Não altera schema nem a semântica de exclusão: oferece estorno explícito.
 * ===================================================================== */
Object.assign(Controlador, (() => {
  'use strict';
  const {
    escaparAtributo, formatarMoeda, formatarNumero, formatarParaDDMMAAAA, normalizarTexto
  } = Util;
  const estado = Estado;
  const TOLERANCIA = 0.01;

  const state = () => {
    if (!estado.conferenciaEstoque) {
      estado.conferenciaEstoque = {
        carregando: false,
        erro: '',
        d1: null,
        local: null,
        dados: null,
        termo: '',
        soDivergentes: false,
        atualizadoEm: ''
      };
    }
    return estado.conferenciaEstoque;
  };

  /* -------------------------------------------------------------------
   * Carregamento
   * ----------------------------------------------------------------- */
  async function buscarEstoqueD1() {
    if (!window.ApiD1 || typeof window.ApiD1.requisicao !== 'function') {
      throw new Error('Cliente da API não carregado.');
    }
    const [materiais, movimentacoes] = await Promise.all([
      window.ApiD1.requisicao('/estoque/materiais'),
      window.ApiD1.requisicao('/estoque/movimentacoes?limite=5000')
    ]);
    return {
      materiais: Array.isArray(materiais && materiais.materiais) ? materiais.materiais : [],
      movimentacoes: Array.isArray(movimentacoes && movimentacoes.movimentacoes) ? movimentacoes.movimentacoes : []
    };
  }

  function lerLocal() {
    const base = EstoqueIntegracao.obterBase();
    return {
      materiais: Array.isArray(base.materiais) ? base.materiais : [],
      movimentacoes: Array.isArray(base.movimentacoes) ? base.movimentacoes : [],
      exclusoes: Array.isArray(base.exclusoes) ? base.exclusoes : []
    };
  }

  async function carregarConferenciaEstoque() {
    const s = state();
    s.carregando = true;
    s.erro = '';
    renderizarConferenciaEstoque();
    try {
      s.d1 = await buscarEstoqueD1();
    } catch (erro) {
      s.d1 = null;
      s.erro = (erro && erro.message) || 'D1 não respondeu.';
    }
    s.local = lerLocal();
    s.dados = prepararConferencia(s.local, s.d1);
    s.carregando = false;
    s.atualizadoEm = new Date().toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'});
    renderizarConferenciaEstoque();
  }

  function abrirConferenciaEstoque() {
    if (Visao && typeof Visao.alternarAba === 'function') Visao.alternarAba('conferencia');
    carregarConferenciaEstoque();
  }

  /* -------------------------------------------------------------------
   * Cálculo da conferência
   * ----------------------------------------------------------------- */
  function somarMovimentos(movs) {
    const soma = { ENTRADA: 0, SAIDA: 0, AJUSTE: 0, EXCLUSAO: 0, CADASTRO: 0 };
    (movs || []).forEach(mov => {
      const tipo = String(mov.tipo || 'AJUSTE').toUpperCase();
      if (soma[tipo] !== undefined) soma[tipo] += Number(mov.qtd) || 0;
    });
    return {
      ...soma,
      assinada: soma.ENTRADA - soma.SAIDA + soma.AJUSTE
    };
  }

  function chaveMovimento(mov) {
    const data = String(mov.data || '').slice(0, 19);
    return [
      mov.materialId,
      String(mov.tipo || '').toUpperCase(),
      Number(mov.qtd || 0).toFixed(3),
      data,
      mov.grupoId || ''
    ].join('|');
  }

  function contarPorChave(movs) {
    const mapa = new Map();
    (movs || []).forEach(mov => {
      const chave = chaveMovimento(mov);
      mapa.set(chave, (mapa.get(chave) || 0) + 1);
    });
    return mapa;
  }

  /* Multiconjunto: devolve os itens de `a` que não têm par em `b`. */
  function somenteEm(a, b) {
    const restante = contarPorChave(b);
    return (a || []).filter(mov => {
      const chave = chaveMovimento(mov);
      const quantidade = restante.get(chave) || 0;
      if (quantidade > 0) {
        restante.set(chave, quantidade - 1);
        return false;
      }
      return true;
    });
  }

  function detectarDuplicatas(movs, origem) {
    const grupos = new Map();
    (movs || []).forEach(mov => {
      const chave = [
        mov.materialId,
        String(mov.tipo || '').toUpperCase(),
        Number(mov.qtd || 0).toFixed(3),
        mov.grupoId || '',
        String(mov.data || '').slice(0, 16)
      ].join('|');
      if (!grupos.has(chave)) grupos.set(chave, []);
      grupos.get(chave).push({ ...mov, _origem: origem });
    });
    return [...grupos.entries()]
      .filter(([, lista]) => lista.length > 1)
      .map(([chave, lista]) => ({ chave, movimentos: lista, extra: lista.length - 1 }));
  }

  function prepararConferencia(local, d1) {
    const materiaisLocal = new Map((local.materiais || []).map(m => [Number(m.id), m]));
    const materiaisD1 = new Map(((d1 && d1.materiais) || []).map(m => [Number(m.id), m]));
    const ids = new Set([...materiaisLocal.keys(), ...materiaisD1.keys()]);

    const movsLocais = local.movimentacoes || [];
    const movsD1 = (d1 && d1.movimentacoes) || [];
    const porMaterial = (movs) => {
      const mapa = new Map();
      movs.forEach(mov => {
        const id = Number(mov.materialId);
        if (!mapa.has(id)) mapa.set(id, []);
        mapa.get(id).push(mov);
      });
      return mapa;
    };
    const localPorMaterial = porMaterial(movsLocais);
    const d1PorMaterial = porMaterial(movsD1);

    const somenteD1 = somenteEm(movsD1, movsLocais);
    const somenteLocal = somenteEm(movsLocais, movsD1);
    const d1OnlyPorMaterial = porMaterial(somenteD1);
    const localOnlyPorMaterial = porMaterial(somenteLocal);

    /* O mesmo padrão duplicado aparece no D1 e no local: agrupa por assinatura
       para não contar duas vezes o mesmo problema. */
    const mapaDuplicatas = new Map();
    [...detectarDuplicatas(movsD1, 'D1'), ...detectarDuplicatas(movsLocais, 'Local')].forEach(grupo => {
      if (!mapaDuplicatas.has(grupo.chave)) {
        mapaDuplicatas.set(grupo.chave, { chave: grupo.chave, movimentos: [], extra: 0 });
      }
      const alvo = mapaDuplicatas.get(grupo.chave);
      grupo.movimentos.forEach(mov => alvo.movimentos.push(mov));
      alvo.extra = Math.max(alvo.extra, grupo.extra);
    });
    const duplicatas = [...mapaDuplicatas.values()];
    const materiaisDuplicados = new Set(duplicatas.flatMap(grupo => grupo.movimentos.map(mov => Number(mov.materialId))));

    const linhas = [...ids].map(id => {
      const mLocal = materiaisLocal.get(id) || null;
      const mD1 = materiaisD1.get(id) || null;
      const movsL = localPorMaterial.get(id) || [];
      const movsD = d1PorMaterial.get(id) || [];
      const somaLocal = somarMovimentos(movsL);
      const somaD1 = somarMovimentos(movsD);
      const saldoLocal = mLocal ? Number(mLocal.qtdEstoque) || 0 : null;
      const saldoD1 = mD1 ? Number(mD1.qtdEstoque) || 0 : null;
      const diferenca = saldoLocal !== null && saldoD1 !== null ? saldoLocal - saldoD1 : null;
      const cadeiaLocal = saldoLocal !== null && Math.abs(somaLocal.assinada - saldoLocal) > TOLERANCIA;
      const cadeiaD1 = saldoD1 !== null && Math.abs(somaD1.assinada - saldoD1) > TOLERANCIA;
      const soD1 = (d1OnlyPorMaterial.get(id) || []).length;
      const soLocal = (localOnlyPorMaterial.get(id) || []).length;
      const duplicado = materiaisDuplicados.has(id);
      const divergente = (diferenca !== null && Math.abs(diferenca) > TOLERANCIA) || soD1 > 0 || soLocal > 0 ||
        cadeiaLocal || cadeiaD1 || duplicado || !mLocal || !mD1;
      return {
        id,
        descricao: (mLocal && mLocal.desc) || (mD1 && mD1.desc) || `Material #${id}`,
        un: (mLocal && mLocal.un) || (mD1 && mD1.un) || '',
        categoria: (mLocal && mLocal.categoria) || (mD1 && mD1.categoria) || '',
        saldoLocal, saldoD1, diferenca,
        somaLocal, somaD1, movsL, movsD,
        cadeiaLocal, cadeiaD1, soD1, soLocal, duplicado, divergente
      };
    }).sort((a, b) => a.descricao.localeCompare(b.descricao, 'pt-BR'));

    return {
      linhas,
      somenteD1,
      somenteLocal,
      duplicatas,
      exclusoesLocais: (local.exclusoes || []).length,
      totais: {
        materiais: linhas.length,
        divergentes: linhas.filter(l => l.divergente).length,
        somenteD1: somenteD1.length,
        somenteLocal: somenteLocal.length,
        cadeias: linhas.filter(l => l.cadeiaLocal || l.cadeiaD1).length,
        duplicatas: duplicatas.reduce((soma, grupo) => soma + grupo.extra, 0)
      }
    };
  }

  /* -------------------------------------------------------------------
   * Renderização
   * ----------------------------------------------------------------- */
  function chipAlerta(texto, classe, icone) {
    return `<span class="conf-chip ${classe || ''}">${icone ? `<i class="fa-solid ${icone}"></i> ` : ''}${texto}</span>`;
  }

  function tiposResumo(soma) {
    return `<span class="conf-tipos"><b>${formatarNumero(soma.ENTRADA)}</b> E · <b>${formatarNumero(soma.SAIDA)}</b> S · <b>${formatarNumero(soma.AJUSTE)}</b> A</span>`;
  }

  function renderizarConferenciaEstoque() {
    const root = document.getElementById('conferencia-estoque-root');
    if (!root) return;
    const s = state();

    if (s.carregando) {
      root.innerHTML = `
        <div class="conf-shell">
          <div class="conf-loading"><i class="fa-solid fa-circle-notch fa-spin"></i> Carregando conferência de estoque…</div>
        </div>`;
      return;
    }

    if (!s.dados) {
      root.innerHTML = `
        <div class="conf-shell">
          <div class="conf-head">
            <div><span class="conf-eyebrow">Estoque</span><h2 class="conf-title">Conferência de estoque</h2></div>
            <button type="button" class="btn btn-primary" onclick="carregarConferenciaEstoque()"><i class="fa-solid fa-rotate"></i><span>Tentar novamente</span></button>
          </div>
          <div class="conf-banner conf-banner-erro"><i class="fa-solid fa-triangle-exclamation"></i> ${escaparAtributo(s.erro || 'Não foi possível carregar a conferência.')}</div>
        </div>`;
      return;
    }

    const d = s.dados;
    const semD1 = !s.d1;
    root.innerHTML = `
      <div class="conf-shell">
        <div class="conf-head">
          <div class="conf-head-id">
            <span class="conf-eyebrow">Estoque · auditoria</span>
            <h2 class="conf-title">Conferência de estoque <span>local × D1</span></h2>
            <p class="conf-sub">${semD1 ? 'D1 indisponível — mostrando apenas o lado local.' : `Comparação por material e por lançamento. Atualizado às ${s.atualizadoEm}.`}</p>
          </div>
          <div class="conf-head-actions">
            <span class="conf-status ${semD1 ? 'conf-status-off' : 'conf-status-on'}"><i class="fa-solid fa-circle"></i> ${semD1 ? 'D1 indisponível' : 'D1 conectado'}</span>
            <button type="button" class="btn btn-tonal" onclick="carregarConferenciaEstoque()"><i class="fa-solid fa-rotate"></i><span>Atualizar</span></button>
            <button type="button" class="btn btn-primary" onclick="exportarConferenciaEstoqueCSV()"><i class="fa-solid fa-file-csv"></i><span>Baixar CSV</span></button>
          </div>
        </div>

        ${s.erro ? `<div class="conf-banner conf-banner-erro"><i class="fa-solid fa-triangle-exclamation"></i><div><strong>Não foi possível ler o D1.</strong> ${escaparAtributo(s.erro)} A conferência continua com o estado local; o saldo do D1 aparece como “—”.</div></div>` : ''}

        <div class="conf-note">
          <i class="fa-solid fa-circle-info"></i>
          <div>
            <strong>Por que apagar um movimento no navegador não apaga no D1?</strong>
            <p>O D1 trata movimentações como <b>histórico imutável</b>: a API recusa <code>PUT</code> e <code>DELETE</code>. Ao excluir um AJUSTE/CADASTRO no navegador, ele sai do seu <code>localStorage</code> e é registrado em <code>exclusoes</code>, mas o lançamento e o saldo continuam no D1. O caminho seguro é registrar um <b>estorno</b> (lançamento inverso), preservando a auditoria.</p>
            ${d.exclusoesLocais ? `<span class="conf-note-meta">${d.exclusoesLocais} exclusão(ões) local(is) registrada(s) neste navegador.</span>` : ''}
          </div>
        </div>

        <div id="conf-counters" class="conf-counters">${htmlContadores(d)}</div>

        <div class="conf-filters">
          <label class="conf-search">
            <i class="fa-solid fa-magnifying-glass"></i>
            <input type="search" id="conf-busca" value="${escaparAtributo(s.termo)}" placeholder="Buscar material, código ou categoria..." oninput="filtrarConferenciaEstoque(this.value)">
          </label>
          <button type="button" id="conf-btn-divergentes" class="conf-toggle ${s.soDivergentes ? 'conf-toggle-on' : ''}" aria-pressed="${s.soDivergentes}" onclick="alternarSoDivergentesConferencia()">
            <i class="fa-solid fa-filter"></i><span>Só divergentes</span>
          </button>
          <span id="conf-resultado-info" class="conf-resultado-info"></span>
        </div>

        <div id="conf-materiais"></div>
        <div id="conf-movimentos"></div>
        <div id="conf-duplicatas"></div>

        <p class="conf-foot"><i class="fa-solid fa-lock"></i> Leitura apenas. Nenhuma movimentação é apagada ou alterada nesta tela; o estorno é um novo lançamento auditável.</p>
      </div>`;

    renderizarListasConferencia();
  }

  function htmlContadores(d) {
    const t = d.totais;
    const item = (rotulo, valor, classe, icone) => `
      <div class="conf-counter ${classe || ''}">
        <span class="conf-counter-label"><i class="fa-solid ${icone}"></i> ${rotulo}</span>
        <strong class="conf-counter-value">${valor}</strong>
      </div>`;
    return [
      item('Materiais', t.materiais, '', 'fa-boxes-stacked'),
      item('Divergentes', t.divergentes, t.divergentes ? 'conf-counter-warn' : '', 'fa-scale-unbalanced'),
      item('Só no D1', t.somenteD1, t.somenteD1 ? 'conf-counter-alert' : '', 'fa-cloud-arrow-down'),
      item('Só no local', t.somenteLocal, t.somenteLocal ? 'conf-counter-info' : '', 'fa-cloud-arrow-up'),
      item('Cadeia quebrada', t.cadeias, t.cadeias ? 'conf-counter-warn' : '', 'fa-link-slash'),
      item('Duplicatas', t.duplicatas, t.duplicatas ? 'conf-counter-alert' : '', 'fa-clone')
    ].join('');
  }

  function linhasFiltradas() {
    const s = state();
    const d = s.dados;
    if (!d) return [];
    const termo = normalizarTexto(s.termo || '');
    return d.linhas.filter(linha => {
      if (s.soDivergentes && !linha.divergente) return false;
      if (!termo) return true;
      return normalizarTexto(`${linha.descricao} ${linha.id} ${linha.categoria} ${linha.un}`).includes(termo);
    });
  }

  function renderizarListasConferencia() {
    const s = state();
    const d = s.dados;
    if (!d) return;
    const linhas = linhasFiltradas();

    const info = document.getElementById('conf-resultado-info');
    if (info) info.textContent = `${linhas.length} de ${d.linhas.length} material(is)`;
    const botao = document.getElementById('conf-btn-divergentes');
    if (botao) {
      botao.classList.toggle('conf-toggle-on', s.soDivergentes);
      botao.setAttribute('aria-pressed', String(s.soDivergentes));
    }
    const contadores = document.getElementById('conf-counters');
    if (contadores) contadores.innerHTML = htmlContadores(d);

    renderizarTabelaConferencia(linhas);
    renderizarMovimentosConferencia();
    renderizarDuplicatasConferencia();
  }

  function renderizarTabelaConferencia(linhas) {
    const alvo = document.getElementById('conf-materiais');
    if (!alvo) return;
    if (!linhas.length) {
      alvo.innerHTML = '<div class="conf-empty"><i class="fa-solid fa-check-circle"></i> Nenhum material encontrado com os filtros atuais.</div>';
      return;
    }
    alvo.innerHTML = `
      <div class="conf-card">
        <div class="conf-card-head">
          <h3><i class="fa-solid fa-boxes-stacked"></i> Materiais <span>${linhas.length}</span></h3>
          <span class="conf-legend">E = entradas · S = saídas · A = ajustes</span>
        </div>
        <div class="conf-table-wrap">
          <table class="conf-table">
            <thead>
              <tr>
                <th>Material</th>
                <th class="num">Saldo local</th>
                <th class="num">Saldo D1</th>
                <th class="num">Diferença</th>
                <th>Mov. local</th>
                <th>Mov. D1</th>
                <th>Alertas</th>
              </tr>
            </thead>
            <tbody>
              ${linhas.map(linha => {
                const diff = linha.diferenca;
                const classeDiff = diff === null ? 'conf-muted' : Math.abs(diff) > TOLERANCIA ? 'conf-diff' : 'conf-ok';
                const sinais = [];
                if (linha.cadeiaLocal) sinais.push(chipAlerta('Cadeia local', 'conf-chip-warn', 'fa-link-slash'));
                if (linha.cadeiaD1) sinais.push(chipAlerta('Cadeia D1', 'conf-chip-warn', 'fa-link-slash'));
                if (linha.soD1) sinais.push(chipAlerta(`${linha.soD1} só no D1`, 'conf-chip-alert', 'fa-cloud-arrow-down'));
                if (linha.soLocal) sinais.push(chipAlerta(`${linha.soLocal} só local`, 'conf-chip-info', 'fa-cloud-arrow-up'));
                if (linha.duplicado) sinais.push(chipAlerta('Duplicata', 'conf-chip-alert', 'fa-clone'));
                if (!linha.saldoD1 && linha.saldoD1 !== 0) sinais.push(chipAlerta('Sem D1', 'conf-chip-muted'));
                if (!linha.saldoLocal && linha.saldoLocal !== 0) sinais.push(chipAlerta('Sem local', 'conf-chip-muted'));
                return `
                  <tr class="${linha.divergente ? 'conf-row-divergente' : ''}">
                    <td data-label="Material">
                      <span class="conf-mat-code">#${linha.id}</span>
                      <strong>${escaparAtributo(linha.descricao)}</strong>
                      <span class="conf-mat-meta">${escaparAtributo(linha.categoria || '—')} · ${escaparAtributo(linha.un || '—')}</span>
                    </td>
                    <td class="num" data-label="Saldo local"><span class="conf-num">${linha.saldoLocal === null ? '—' : formatarNumero(linha.saldoLocal)}</span></td>
                    <td class="num" data-label="Saldo D1"><span class="conf-num">${linha.saldoD1 === null ? '—' : formatarNumero(linha.saldoD1)}</span></td>
                    <td class="num" data-label="Diferença"><span class="conf-num ${classeDiff}">${diff === null ? '—' : (diff > 0 ? '+' : '') + formatarNumero(diff)}</span></td>
                    <td data-label="Mov. local">${linha.saldoLocal === null && !linha.movsL.length ? '—' : tiposResumo(linha.somaLocal)}</td>
                    <td data-label="Mov. D1">${linha.saldoD1 === null && !linha.movsD.length ? '—' : tiposResumo(linha.somaD1)}</td>
                    <td data-label="Alertas"><div class="conf-alertas">${sinais.join('') || chipAlerta('OK', 'conf-chip-ok', 'fa-check')}</div></td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function htmlLinhaMovimento(mov, origem) {
    const data = mov.data ? new Date(mov.data) : null;
    const dataTxt = data && !isNaN(data.getTime())
      ? `${formatarParaDDMMAAAA(String(mov.data).slice(0, 10))} ${String(mov.data).slice(11, 16)}`
      : String(mov.data || '—').slice(0, 16).replace('T', ' ');
    const materialLocal = state().local && (state().local.materiais || []).find(m => Number(m.id) === Number(mov.materialId));
    const botao = origem === 'D1'
      ? (materialLocal
          ? `<button type="button" class="conf-btn-estorno" onclick="criarEstornoConferenciaEstoque(${mov.id})" title="Lançar o movimento inverso, sem apagar o histórico"><i class="fa-solid fa-rotate-left"></i> Criar estorno</button>`
          : '<span class="conf-chip conf-chip-muted">Material ausente</span>')
      : chipAlerta('Pendente de envio', 'conf-chip-info', 'fa-cloud-arrow-up');
    return `
      <div class="conf-mov">
        <span class="conf-mov-data">${dataTxt}</span>
        <span class="conf-mov-main">
          <strong>${escaparAtributo(mov.desc || (materialLocal && materialLocal.desc) || `Material #${mov.materialId}`)}</strong>
          <span class="conf-mov-meta"><span class="conf-mat-code">#${mov.materialId}</span> ${escaparAtributo(mov.tipo || '')} · ${formatarNumero(Math.abs(Number(mov.qtd) || 0))} ${escaparAtributo(mov.un || (materialLocal && materialLocal.un) || '')}${mov.grupoId ? ` · ${escaparAtributo(mov.grupoId)}` : ''}</span>
        </span>
        <span class="conf-mov-side">${botao}</span>
      </div>`;
  }

  function renderizarMovimentosConferencia() {
    const alvo = document.getElementById('conf-movimentos');
    if (!alvo) return;
    const d = state().dados;
    if (!d) return;
    if (!state().d1) {
      alvo.innerHTML = `<div class="conf-card"><div class="conf-card-head"><h3><i class="fa-solid fa-cloud"></i> Movimentos</h3></div><div class="conf-empty">Sem D1 conectado: não é possível comparar movimentos. O lado local está disponível acima.</div></div>`;
      return;
    }
    const listaD1 = d.somenteD1.slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    const listaLocal = d.somenteLocal.slice().sort((a, b) => String(b.data).localeCompare(String(a.data)));
    alvo.innerHTML = `
      <div class="conf-mov-grid">
        <details class="conf-card conf-details" open>
          <summary>
            <span><i class="fa-solid fa-cloud-arrow-down"></i> Só no D1 <b>(${listaD1.length})</b> <small>apagados localmente — causa principal</small></span>
            <i class="fa-solid fa-chevron-down"></i>
          </summary>
          <div class="conf-mov-list">
            ${listaD1.length ? listaD1.slice(0, 120).map(mov => htmlLinhaMovimento(mov, 'D1')).join('') : '<div class="conf-empty"><i class="fa-solid fa-check"></i> Nenhum lançamento exclusivo do D1.</div>'}
            ${listaD1.length > 120 ? `<p class="conf-more">+${listaD1.length - 120} lançamento(s). Use o CSV para a lista completa.</p>` : ''}
          </div>
        </details>
        <details class="conf-card conf-details">
          <summary>
            <span><i class="fa-solid fa-cloud-arrow-up"></i> Só no local <b>(${listaLocal.length})</b> <small>pendentes de envio</small></span>
            <i class="fa-solid fa-chevron-down"></i>
          </summary>
          <div class="conf-mov-list">
            ${listaLocal.length ? listaLocal.slice(0, 120).map(mov => htmlLinhaMovimento(mov, 'Local')).join('') : '<div class="conf-empty"><i class="fa-solid fa-check"></i> Nenhum lançamento exclusivo do local.</div>'}
            ${listaLocal.length > 120 ? `<p class="conf-more">+${listaLocal.length - 120} lançamento(s). Use o CSV para a lista completa.</p>` : ''}
          </div>
        </details>
      </div>`;
  }

  function renderizarDuplicatasConferencia() {
    const alvo = document.getElementById('conf-duplicatas');
    if (!alvo) return;
    const d = state().dados;
    if (!d || !d.duplicatas.length) { alvo.innerHTML = ''; return; }
    alvo.innerHTML = `
      <div class="conf-card conf-card-dup">
        <div class="conf-card-head"><h3><i class="fa-solid fa-clone"></i> Duplicatas detectadas <span>${d.duplicatas.length}</span></h3><span class="conf-legend">mesmo material + tipo + qtd + grupo + minuto</span></div>
        ${d.duplicatas.map(grupo => {
          const mov = grupo.movimentos[0];
          return `<div class="conf-dup">
            <div class="conf-dup-main"><strong>${escaparAtributo(mov.desc || 'Material')}</strong><span>${mov.tipo} · ${formatarNumero(mov.qtd)} ${escaparAtributo(mov.un || '')} · grupo ${escaparAtributo(mov.grupoId || '—')}</span></div>
            <div class="conf-dup-side"><span>${String(mov.data).slice(0, 16).replace('T', ' ')}</span><span>${grupo.movimentos.map(m => `#${m.id} (${m._origem})`).join(' · ')}</span></div>
          </div>`;
        }).join('')}
      </div>`;
  }

  function filtrarConferenciaEstoque(valor) {
    state().termo = valor || '';
    renderizarListasConferencia();
  }

  function alternarSoDivergentesConferencia() {
    const s = state();
    s.soDivergentes = !s.soDivergentes;
    renderizarListasConferencia();
  }

  /* -------------------------------------------------------------------
   * CSV
   * ----------------------------------------------------------------- */
  function exportarConferenciaEstoqueCSV() {
    const s = state();
    if (!s.dados) return;
    const linhas = [['Código', 'Material', 'UN', 'Categoria', 'Saldo local', 'Saldo D1', 'Diferença',
      'Entradas local', 'Saídas local', 'Ajustes local', 'Soma assinada local',
      'Entradas D1', 'Saídas D1', 'Ajustes D1', 'Soma assinada D1',
      'Só no D1', 'Só no local', 'Cadeia local quebrada', 'Cadeia D1 quebrada', 'Duplicata']];
    s.dados.linhas.forEach(l => {
      linhas.push([
        l.id, l.descricao, l.un, l.categoria,
        l.saldoLocal === null ? '' : l.saldoLocal,
        l.saldoD1 === null ? '' : l.saldoD1,
        l.diferenca === null ? '' : l.diferenca,
        l.somaLocal.ENTRADA, l.somaLocal.SAIDA, l.somaLocal.AJUSTE, l.somaLocal.assinada,
        l.somaD1.ENTRADA, l.somaD1.SAIDA, l.somaD1.AJUSTE, l.somaD1.assinada,
        l.soD1, l.soLocal, l.cadeiaLocal ? 'SIM' : 'NÃO', l.cadeiaD1 ? 'SIM' : 'NÃO', l.duplicado ? 'SIM' : 'NÃO'
      ]);
    });
    const csv = '\uFEFF' + linhas.map(linha => linha.map(valor => {
      const texto = String(valor === null || valor === undefined ? '' : valor);
      return /[;"\n]/.test(texto) ? '"' + texto.replace(/"/g, '""') + '"' : texto;
    }).join(';')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `conferencia-estoque-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* -------------------------------------------------------------------
   * Estorno (novo lançamento inverso — não apaga nada)
   * ----------------------------------------------------------------- */
  function criarEstornoConferenciaEstoque(idMovimento) {
    const s = state();
    if (!s.d1) return;
    const mov = (s.d1.movimentacoes || []).find(m => Number(m.id) === Number(idMovimento));
    if (!mov) { Visao.exibirAviso('Lançamento do D1 não encontrado.'); return; }
    const db = window.EstoqueDB && window.EstoqueDB.carregar ? window.EstoqueDB.carregar() : null;
    const material = db && (db.materiais || []).find(m => Number(m.id) === Number(mov.materialId));
    if (!material) {
      Visao.exibirAviso('O material deste lançamento não existe no estado local; o estorno precisa ser feito manualmente no estoque.');
      return;
    }

    const tipoOriginal = String(mov.tipo || '').toUpperCase();
    let tipo = tipoOriginal === 'ENTRADA' ? 'SAIDA'
      : tipoOriginal === 'SAIDA' ? 'ENTRADA'
        : tipoOriginal === 'EXCLUSAO' ? 'ENTRADA'
          : 'AJUSTE';
    let quantidade = Math.abs(Number(mov.qtd) || 0);
    if (tipoOriginal === 'AJUSTE' || tipoOriginal === 'CADASTRO') {
      const delta = (Number(mov.saldoAnterior) || 0) - (Number(mov.saldoNovo) || 0);
      quantidade = Math.max(0, (Number(material.qtdEstoque) || 0) + delta);
    }
    if (tipo !== 'AJUSTE' && quantidade <= 0) {
      Visao.exibirAviso('Este lançamento não gera um estorno automático seguro. Faça um ajuste manual.');
      return;
    }
    const descricao = tipoOriginal === 'AJUSTE' || tipoOriginal === 'CADASTRO'
      ? `Estorno do ${tipoOriginal} D1 #${mov.id} (saldo anterior ${formatarNumero(mov.saldoAnterior)}).`
      : `Estorno do lançamento ${tipoOriginal} D1 #${mov.id}, que não existe mais no cache local.`;
    if (!window.confirm(`${descricao}\n\nSerá registrado: ${tipo} de ${formatarNumero(quantidade)} ${material.un} em ${material.desc}.\nO histórico do D1 não será apagado.`)) return;

    const resultado = window.EstoqueDB.movimentarVarios(
      [{ materialId: material.id, qtd: quantidade }],
      tipo,
      descricao,
      null
    );
    if (!resultado || !resultado.ok) {
      Visao.exibirAviso((resultado && resultado.erro) || 'Não foi possível criar o estorno.');
      return;
    }
    EstoqueIntegracao.limparCache();
    Visao.exibirAviso(`Estorno criado (${tipo} de ${formatarNumero(quantidade)} ${material.un}). O lançamento original permanece no D1.`);
    Visao.renderizarTudo();
    carregarConferenciaEstoque();
  }

  return {
    abrirConferenciaEstoque,
    alternarSoDivergentesConferencia,
    carregarConferenciaEstoque,
    criarEstornoConferenciaEstoque,
    exportarConferenciaEstoqueCSV,
    filtrarConferenciaEstoque,
    renderizarConferenciaEstoque
  };
})());
