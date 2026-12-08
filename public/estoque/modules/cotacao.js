/* ============================================================
 * MÓDULO: LISTA DE COTAÇÃO
 * Seleção de materiais + quantidade desejada + geração de PDF
 * da lista para o fornecedor (sem preços).
 * ============================================================ */

// Filtros da tela (persistem enquanto o usuário navega entre módulos)
const CotacaoView = { termo: '', categoria: '', status: '' };

// Rascunho da lista (espelha db.cotacao)
let cotacaoDraft = null;
let cotacaoSaveTimer = null;

function initModule_cotacao() {
    const db = EstoqueDB.carregar();
    const categorias = [...db.categorias].sort((a, b) => a.localeCompare(b, 'pt-BR'));

    if (CotacaoView.categoria && !categorias.includes(CotacaoView.categoria)) CotacaoView.categoria = '';

    const selCat = document.getElementById('cotFiltroCategoria');
    selCat.innerHTML = '<option value="">Todas as categorias</option>' +
        categorias.map(c => `<option value="${Util.esc(c)}">${Util.esc(c)}</option>`).join('');

    document.getElementById('cotBusca').value = CotacaoView.termo;
    selCat.value = CotacaoView.categoria;
    document.getElementById('cotFiltroStatus').value = CotacaoView.status;

    sincronizarCotacaoDoBanco();
    preencherCamposCotacao();
    renderizarCotacao();
}

function refresh_cotacao() {
    if (!cotacaoDraft || !document.getElementById('corpoTabelaCotacao')) {
        initModule_cotacao();
        return;
    }
    sincronizarCotacaoDoBanco();
    renderizarCotacao();
}

/* ============================================================
 * ESTADO / PERSISTÊNCIA
 * ============================================================ */
function sincronizarCotacaoDoBanco() {
    // Garante que uma alteração recente não seja perdida ao reabrir a tela
    if (cotacaoSaveTimer) gravarCotacaoAgora();
    cotacaoDraft = EstoqueDB.obterCotacao();
    sincronizarItensCotacao();
}

// Mantém descrição, categoria e unidade atualizadas com o cadastro do material
function sincronizarItensCotacao() {
    if (!cotacaoDraft) return;
    const db = EstoqueDB.carregar();
    let mudou = false;

    cotacaoDraft.itens.forEach(item => {
        if (!item.materialId) return;
        const mat = db.materiais.find(m => m.id === item.materialId);
        if (!mat) return;
        if (item.desc !== mat.desc || item.un !== mat.un || item.categoria !== mat.categoria || item.descOriginal !== (mat.descricaoOriginal || '')) {
            item.desc = mat.desc;
            item.descOriginal = mat.descricaoOriginal || '';
            item.un = mat.un;
            item.categoria = mat.categoria;
            mudou = true;
        }
    });

    if (mudou) agendarSalvarCotacao();
}

function agendarSalvarCotacao() {
    clearTimeout(cotacaoSaveTimer);
    cotacaoSaveTimer = setTimeout(gravarCotacaoAgora, 350);
}

function gravarCotacaoAgora() {
    clearTimeout(cotacaoSaveTimer);
    cotacaoSaveTimer = null;
    if (!cotacaoDraft) return;
    const salvo = EstoqueDB.salvarCotacao(cotacaoDraft);
    if (salvo) cotacaoDraft = salvo;
    AppRouter.atualizarContadorCotacao();
}

function obterItemCotacao(chave) {
    return cotacaoDraft.itens.find(i => i.chave === chave) || null;
}

function preencherCamposCotacao() {
    document.getElementById('cotNumero').value = cotacaoDraft.numero || '';
    document.getElementById('cotFornecedor').value = cotacaoDraft.fornecedor || '';
    document.getElementById('cotContato').value = cotacaoDraft.contato || '';
    document.getElementById('cotNecessidade').value = cotacaoDraft.necessidade || '';
    document.getElementById('cotObs').value = cotacaoDraft.obs || '';
}

function atualizarCampoCotacao(campo, valor) {
    if (!cotacaoDraft) return;
    cotacaoDraft[campo] = String(valor || '').trim();
    agendarSalvarCotacao();
}

/* ============================================================
 * SELEÇÃO / QUANTIDADES
 * ============================================================ */
function alternarItemCotacao(materialId, marcado) {
    const chave = 'm' + materialId;

    if (marcado) {
        const db = EstoqueDB.carregar();
        const mat = db.materiais.find(m => m.id === materialId);
        if (!mat) return;
        if (!obterItemCotacao(chave)) {
            cotacaoDraft.itens.push({
                chave,
                materialId: mat.id,
                desc: mat.desc,
                descOriginal: mat.descricaoOriginal || '',
                categoria: mat.categoria,
                un: mat.un,
                qtd: EstoqueDB.sugestaoReposicao(mat)
            });
        }
    } else {
        cotacaoDraft.itens = cotacaoDraft.itens.filter(i => i.chave !== chave);
    }

    agendarSalvarCotacao();
    renderizarCotacao();
}

function definirQtdItemCotacao(chave, valor) {
    const item = obterItemCotacao(chave);
    if (!item) return;

    const n = parseFloat(String(valor).replace(',', '.'));
    item.qtd = Number.isFinite(n) && n > 0 ? EstoqueDB.arredondar(n) : 0;
    agendarSalvarCotacao();
    atualizarResumoCotacao();
}

// Quantidade alterada na tabela do catálogo
function alterarQtdCatalogo(chave, valor) {
    definirQtdItemCotacao(chave, valor);
    renderizarCotacao();
}

// Quantidade alterada no painel da lista
function alterarQtdLista(chave, valor) {
    definirQtdItemCotacao(chave, valor);
    renderizarCatalogoCotacao();
}

function removerItemCotacao(chave) {
    cotacaoDraft.itens = cotacaoDraft.itens.filter(i => i.chave !== chave);
    agendarSalvarCotacao();
    renderizarCotacao();
}

function marcarTodosVisiveisCotacao(marcado) {
    const lista = obterListaCatalogoCotacao();
    if (!lista.length) {
        document.getElementById('cotMarcarTodos').checked = false;
        return;
    }

    if (marcado) {
        lista.forEach(mat => {
            const chave = 'm' + mat.id;
            if (!obterItemCotacao(chave)) {
                cotacaoDraft.itens.push({
                    chave,
                    materialId: mat.id,
                    desc: mat.desc,
                    descOriginal: mat.descricaoOriginal || '',
                    categoria: mat.categoria,
                    un: mat.un,
                    qtd: EstoqueDB.sugestaoReposicao(mat)
                });
            }
        });
        Util.toast(`${lista.length} item(ns) adicionado(s) à lista de cotação.`);
    } else {
        const remover = new Set(lista.map(m => 'm' + m.id));
        cotacaoDraft.itens = cotacaoDraft.itens.filter(i => !remover.has(i.chave));
        Util.toast('Itens visíveis removidos da lista.', 'aviso');
    }

    agendarSalvarCotacao();
    renderizarCotacao();
}

function carregarItensEmFalta() {
    const db = EstoqueDB.carregar();
    const faltantes = db.materiais.filter(m => m.qtdEstoque <= m.qtdMinima);

    if (!faltantes.length) {
        Util.toast('Nenhum material abaixo do estoque mínimo.', 'aviso');
        return;
    }

    const res = EstoqueDB.adicionarItensCotacao(
        faltantes.map(m => ({ materialId: m.id, qtd: EstoqueDB.sugestaoReposicao(m) }))
    );
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }

    sincronizarCotacaoDoBanco();
    renderizarCotacao();
    Util.toast(res.adicionados
        ? `${res.adicionados} item(ns) em falta adicionado(s) com a quantidade sugerida.`
        : 'As quantidades dos itens em falta foram atualizadas na lista.');
}

function abrirFormularioAvulso() {
    const form = document.getElementById('formAvulsoCotacao');
    const abrir = form.style.display === 'none';
    form.style.display = abrir ? 'flex' : 'none';
    if (abrir) document.getElementById('avulsoDesc').focus();
}

function adicionarItemAvulso() {
    const desc = document.getElementById('avulsoDesc').value.trim();
    const un = (document.getElementById('avulsoUn').value.trim() || 'UN').toUpperCase().slice(0, 6);
    const qtd = parseFloat(String(document.getElementById('avulsoQtd').value).replace(',', '.'));

    if (!desc) { Util.toast('Informe a descrição do item avulso.', 'erro'); return; }
    if (!Number.isFinite(qtd) || qtd <= 0) { Util.toast('Informe uma quantidade maior que zero.', 'erro'); return; }

    cotacaoDraft.itens.push({
        chave: 'x' + Date.now() + Math.floor(Math.random() * 100),
        materialId: null,
        desc,
        categoria: 'Item não cadastrado',
        un: /\s/.test(un) ? 'UN' : un,
        qtd: EstoqueDB.arredondar(qtd)
    });

    document.getElementById('avulsoDesc').value = '';
    document.getElementById('avulsoQtd').value = '';
    agendarSalvarCotacao();
    renderizarCotacao();
    Util.toast('Item avulso adicionado à lista.');
}

function limparListaCotacao() {
    if (!cotacaoDraft.itens.length) { Util.toast('A lista de cotação já está vazia.', 'aviso'); return; }
    if (!Util.confirmarExclusao('a lista de cotação', `Serão removidos ${cotacaoDraft.itens.length} item(ns) e os dados do cabeçalho.`)) return;

    if (!EstoqueDB.limparCotacao()) { Util.toast('Falha ao gravar os dados.', 'erro'); return; }
    sincronizarCotacaoDoBanco();
    preencherCamposCotacao();
    renderizarCotacao();
    AppRouter.atualizarContadorCotacao();
    Util.toast('Lista de cotação limpa.');
}

/* ============================================================
 * RENDERIZAÇÃO
 * ============================================================ */
function filtrarCatalogoCotacao() {
    CotacaoView.termo = document.getElementById('cotBusca').value;
    CotacaoView.categoria = document.getElementById('cotFiltroCategoria').value;
    CotacaoView.status = document.getElementById('cotFiltroStatus').value;
    renderizarCatalogoCotacao();
}

function limparFiltrosCotacao() {
    CotacaoView.termo = '';
    CotacaoView.categoria = '';
    CotacaoView.status = '';
    document.getElementById('cotBusca').value = '';
    document.getElementById('cotFiltroCategoria').value = '';
    document.getElementById('cotFiltroStatus').value = '';
    renderizarCatalogoCotacao();
}

function obterListaCatalogoCotacao() {
    const db = EstoqueDB.carregar();
    const termo = CotacaoView.termo.trim().toLowerCase();
    const naLista = new Set(cotacaoDraft.itens.map(i => i.chave));
    const fornecedores = db.fornecedores || [];
    const codigos = db.codigosFornecedor || [];

    return db.materiais.filter(item => {
        const codigosItem = codigos.filter(c => c.materialId === item.id);
        const correspondeCodigo = codigosItem.some(c => {
            const fornecedor = fornecedores.find(f => f.id === c.fornecedorId);
            return String(c.codigo || '').toLowerCase().includes(termo) ||
                String(c.descricaoFornecedor || '').toLowerCase().includes(termo) ||
                (fornecedor && String(fornecedor.nome || '').toLowerCase().includes(termo));
        });
        const historico = Array.isArray(item.descricoesOriginais) ? item.descricoesOriginais : [];
        const combinaOriginal = String(item.descricaoOriginal || '').toLowerCase().includes(termo) ||
            historico.some(r => String((r && r.texto) || '').toLowerCase().includes(termo));
        if (termo && !(
            item.desc.toLowerCase().includes(termo) ||
            item.categoria.toLowerCase().includes(termo) ||
            String(item.id).includes(termo) ||
            combinaOriginal ||
            correspondeCodigo
        )) return false;
        if (CotacaoView.categoria && item.categoria !== CotacaoView.categoria) return false;
        if (CotacaoView.status === 'zerado' && item.qtdEstoque !== 0) return false;
        if (CotacaoView.status === 'abaixo' && item.qtdEstoque > item.qtdMinima) return false;
        if (CotacaoView.status === 'lista' && !naLista.has('m' + item.id)) return false;
        return true;
    }).sort((a, b) => {
        // Selecionados primeiro, depois itens críticos, depois descrição
        const sa = naLista.has('m' + a.id) ? 0 : 1;
        const sb = naLista.has('m' + b.id) ? 0 : 1;
        if (sa !== sb) return sa - sb;
        const ca = a.qtdEstoque <= a.qtdMinima ? 0 : 1;
        const cb = b.qtdEstoque <= b.qtdMinima ? 0 : 1;
        if (ca !== cb) return ca - cb;
        return a.desc.localeCompare(b.desc, 'pt-BR');
    });
}

function renderizarCatalogoCotacao() {
    const tbody = document.getElementById('corpoTabelaCotacao');
    if (!tbody || !cotacaoDraft) return;

    const lista = obterListaCatalogoCotacao();
    document.getElementById('cotExibindo').innerText = lista.length;
    document.getElementById('cotSelecionadosTopo').innerText = cotacaoDraft.itens.length;

    if (!lista.length) {
        tbody.innerHTML = `<tr class="empty-row"><td colspan="7">Nenhum material encontrado com esses filtros.</td></tr>`;
        return;
    }

    const db = EstoqueDB.carregar();
    const fornecedores = db.fornecedores || [];
    const codigos = db.codigosFornecedor || [];
    const codigosDoMaterial = materialId => codigos
        .filter(c => c.materialId === materialId)
        .map(c => {
            const fornecedor = fornecedores.find(f => f.id === c.fornecedorId);
            return `${fornecedor ? fornecedor.nome : 'Fornecedor'} · ${c.codigo}`;
        });

    tbody.innerHTML = lista.map(item => {
        const itemCot = obterItemCotacao('m' + item.id);
        const marcado = !!itemCot;
        const critico = item.qtdEstoque <= item.qtdMinima;
        const listaCodigos = codigosDoMaterial(item.id);
        const historico = Array.isArray(item.descricoesOriginais) ? item.descricoesOriginais : [];
        const original = String(item.descricaoOriginal || (historico.length ? historico[historico.length - 1].texto : '') || '');
        const originalSuspeita = original && typeof EstoqueDB.avaliarDescricaoOriginal === 'function' && !EstoqueDB.avaliarDescricaoOriginal(original).confiavel;
        const tituloHistorico = historico.map(r => [r.texto, r.fornecedor, r.documentoNumero ? 'Nº ' + r.documentoNumero : ''].filter(Boolean).join(' — ')).join('\n');
        return `
            <tr class="${marcado ? 'cot-selecionada' : ''}">
                <td data-label="Selecionar" class="text-center">
                    <input type="checkbox" ${marcado ? 'checked' : ''} onchange="alternarItemCotacao(${item.id}, this.checked)" aria-label="Incluir ${Util.esc(item.desc)}">
                </td>
                <td data-label="Código"><strong>#${item.id}</strong></td>
                <td data-label="Material">${Util.esc(item.desc)}${original && original !== item.desc ? `<div style="font-size:9px;color:${originalSuspeita ? '#b91c1c' : '#64748b'};line-height:1.3;" title="${Util.esc(tituloHistorico || original)}">${originalSuspeita ? '⚠ ' : ''}Original: ${Util.esc(original)}${historico.length > 1 ? ` (${historico.length})` : ''}</div>` : ''}${listaCodigos.length ? `<div class="cot-codigos-fornecedor">${listaCodigos.slice(0, 3).map(c => `<span>${Util.esc(c)}</span>`).join('')}</div>` : ''}</td>
                <td data-label="Categoria">${Util.esc(item.categoria)}</td>
                <td data-label="UN" class="text-center">${Util.esc(item.un)}</td>
                <td data-label="Estoque" class="text-center ${critico ? 'txt-warning' : ''}">${Util.num(item.qtdEstoque)}</td>
                <td data-label="Qtd. para cotar" class="text-center">
                    <input type="number" class="cot-qtd" step="any" min="0" value="${marcado ? itemCot.qtd : ''}"
                        placeholder="—" ${marcado ? '' : 'disabled'}
                        onchange="alterarQtdCatalogo('m${item.id}', this.value)">
                </td>
            </tr>`;
    }).join('');
}

function renderizarListaCotacao() {
    const container = document.getElementById('listaCotacao');
    if (!container || !cotacaoDraft) return;

    if (!cotacaoDraft.itens.length) {
        container.innerHTML = `<div class="cot-vazio">
            <strong>Sua lista está vazia.</strong><br>
            Marque os materiais na tabela ao lado e informe a quantidade que precisa do fornecedor.
        </div>`;
        return;
    }

    container.innerHTML = cotacaoDraft.itens.map(item => `
        <div class="cot-item">
            <div class="cot-item-info">
                <span class="cot-item-desc" title="${Util.esc(item.descOriginal || item.desc)}">${Util.esc(item.desc)}</span>
                ${item.descOriginal && item.descOriginal !== item.desc ? `<span class="cot-item-meta" style="font-size:9px;color:#64748b;" title="${Util.esc(item.descOriginal)}">Descrição da nota: ${Util.esc(item.descOriginal)}</span>` : ''}
                <span class="cot-item-meta">${item.materialId ? '#' + item.materialId : 'Avulso'} · ${Util.esc(item.categoria || 'Sem categoria')}</span>
            </div>
            <div class="cot-item-qtd">
                <input type="number" step="any" min="0" value="${item.qtd}" onchange="alterarQtdLista('${item.chave}', this.value)" aria-label="Quantidade de ${Util.esc(item.desc)}">
                <span class="cot-un">${Util.esc(item.un)}</span>
                <button type="button" class="cot-remover" onclick="removerItemCotacao('${item.chave}')" title="Remover da lista">&times;</button>
            </div>
        </div>
    `).join('');
}

function atualizarResumoCotacao() {
    if (!cotacaoDraft) return;
    const total = cotacaoDraft.itens.length;
    const comQtd = cotacaoDraft.itens.filter(i => Number(i.qtd) > 0).length;

    const badge = document.getElementById('cotBadgeLista');
    if (badge) badge.innerText = total;
    const resumoItens = document.getElementById('cotResumoItens');
    if (resumoItens) resumoItens.innerText = total;
    const resumoTela = document.getElementById('cotSelecionadosTopo');
    if (resumoTela) resumoTela.innerText = total;
    const linhas = document.getElementById('cotResumoLinhas');
    if (linhas) linhas.innerText = comQtd;

    const botao = document.getElementById('btnGerarPDF');
    if (botao) botao.disabled = total === 0;
}

function renderizarCotacao() {
    renderizarCatalogoCotacao();
    renderizarListaCotacao();
    atualizarResumoCotacao();
}

/* ============================================================
 * COMPARAÇÃO DE PREÇOS E LISTAS POR FORNECEDOR (schema 1.4.0)
 * Usa o histórico aditivo de preços por fornecedor+material.
 * ============================================================ */
function abrirComparacaoPrecosCotacao() {
    const modal = document.getElementById('cotModalPrecos');
    if (!modal) return;
    modal.style.display = 'flex';
    renderizarComparacaoPrecos();
}

function fecharComparacaoPrecosCotacao() {
    const modal = document.getElementById('cotModalPrecos');
    if (modal) modal.style.display = 'none';
}

function obterComparativoItensCotacao() {
    if (!cotacaoDraft) return [];
    if (typeof EstoqueDB.obterComparativoPrecos !== 'function') return [];
    const ids = cotacaoDraft.itens.map(i => i.materialId).filter(id => Number.isInteger(id) && id > 0);
    return EstoqueDB.obterComparativoPrecos(ids).map(info => ({
        ...info,
        itemCotacao: cotacaoDraft.itens.find(i => i.materialId === info.materialId) || null
    }));
}

function mapaAlocacoesCotacao() {
    const mapa = new Map();
    (cotacaoDraft && Array.isArray(cotacaoDraft.alocacoes) ? cotacaoDraft.alocacoes : []).forEach(a => {
        if (a && a.materialId && a.fornecedorId) mapa.set(parseInt(a.materialId), String(a.fornecedorId));
    });
    return mapa;
}

/** Preenche a alocação padrão (menor preço) sem sobrescrever escolhas válidas. */
function garantirAlocacoesPadraoCotacao(comparativo) {
    if (!cotacaoDraft) return;
    const mapa = mapaAlocacoesCotacao();
    const db = EstoqueDB.carregar();
    const fornecedoresValidos = new Set((db.fornecedores || []).map(f => f.id));
    let mudou = false;
    comparativo.forEach(info => {
        if (!info.menorFornecedorId) return;
        const atual = mapa.get(info.materialId);
        // Preserva alocações manuais (inclusive fornecedor sem preço).
        const valida = atual && (fornecedoresValidos.has(atual) || info.fornecedores.some(f => f.fornecedorId === atual));
        if (!valida) {
            mapa.set(info.materialId, info.menorFornecedorId);
            mudou = true;
        }
    });
    if (!mudou) return;
    cotacaoDraft.alocacoes = [...mapa.entries()].map(([materialId, fornecedorId]) => ({ materialId, fornecedorId }));
    agendarSalvarCotacao();
}

function definirAlocacaoFornecedor(materialId, fornecedorId) {
    if (!cotacaoDraft) return;
    const id = parseInt(materialId);
    if (!Number.isInteger(id) || id <= 0) return;
    const mapa = mapaAlocacoesCotacao();
    if (fornecedorId) mapa.set(id, String(fornecedorId));
    else mapa.delete(id);
    cotacaoDraft.alocacoes = [...mapa.entries()].map(([matId, fornId]) => ({ materialId: matId, fornecedorId: fornId }));
    agendarSalvarCotacao();
    renderizarComparacaoPrecos();
}

function renderizarComparacaoPrecos() {
    const alvo = document.getElementById('cotComparacaoPrecos');
    const totais = document.getElementById('cotTotaisFornecedor');
    const resumo = document.getElementById('cotPrecosResumo');
    if (!alvo || !cotacaoDraft) return;

    const itensValidos = cotacaoDraft.itens.filter(i => i.materialId);
    if (!itensValidos.length) {
        alvo.innerHTML = '<div class="cot-vazio"><strong>Nenhum item do catálogo na lista.</strong><br>Itens avulsos não têm histórico de preços. Adicione materiais cadastrados para comparar.</div>';
        if (totais) totais.innerHTML = '';
        if (resumo) resumo.textContent = '';
        return;
    }

    const comparativo = obterComparativoItensCotacao();
    garantirAlocacoesPadraoCotacao(comparativo);
    const alocacoes = mapaAlocacoesCotacao();
    const db = EstoqueDB.carregar();
    const fornecedoresCadastro = (db.fornecedores || []).slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const comPreco = comparativo.filter(c => c.fornecedores.length).length;

    if (resumo) {
        resumo.textContent = `${comparativo.length} item(ns) na comparação · ${comPreco} com preço conhecido · ${comparativo.length - comPreco} sem preço (alocação manual).`;
    }

    alvo.innerHTML = comparativo.map(info => {
        const item = info.itemCotacao || {};
        const qtd = Number(item.qtd) || 0;
        const escolhido = alocacoes.get(info.materialId) || '';
        const opcoes = new Map();
        fornecedoresCadastro.forEach(f => opcoes.set(f.id, { id: f.id, nome: f.nome, preco: null, un: '' }));
        info.fornecedores.forEach(f => {
            const atual = opcoes.get(f.fornecedorId) || { id: f.fornecedorId, nome: f.fornecedorNome, preco: null, un: '' };
            atual.nome = f.fornecedorNome || atual.nome;
            atual.preco = f.preco;
            atual.un = f.unFornecedor || '';
            opcoes.set(f.fornecedorId, atual);
        });
        const linhas = info.fornecedores.length
            ? info.fornecedores.map(f => {
                const menor = f.fornecedorId === info.menorFornecedorId;
                const total = qtd * Number(f.preco || 0);
                return `<tr class="${menor ? 'cot-preco-menor' : ''}">
                    <td>${Util.esc(f.fornecedorNome)}${menor ? ' <span class="cot-badge-menor">menor preço</span>' : ''}${f.descricaoFornecedor ? `<small class="cot-preco-meta">${Util.esc(f.descricaoFornecedor)}</small>` : ''}</td>
                    <td class="text-right">${Util.moeda(f.preco)}</td>
                    <td class="text-center">${Util.esc(f.data ? dataBr(f.data) : '—')}</td>
                    <td class="text-center">${Util.esc(f.codigo || '—')}</td>
                    <td class="text-center">${Util.esc(f.unFornecedor || item.un || '')}</td>
                    <td class="text-right">${Util.moeda(total)}</td>
                </tr>`;
            }).join('')
            : `<tr><td colspan="6" class="cot-sem-preco">Nenhum preço registrado para este item. Escolha um fornecedor manualmente abaixo; a lista será gerada sem valores.</td></tr>`;

        return `<div class="cot-preco-item">
            <div class="cot-preco-cabecalho">
                <div>
                    <strong>${Util.esc(info.desc)}</strong>
                    <span class="cot-preco-meta">#${info.materialId} · ${Util.num(qtd)} ${Util.esc(item.un || info.un || '')}</span>
                    ${info.descricaoOriginal && info.descricaoOriginal !== info.desc ? `<small class="cot-preco-original">Descrição da nota: ${Util.esc(info.descricaoOriginal)}</small>` : ''}
                </div>
                <label class="cot-alocar">Fornecedor da lista
                    <select onchange="definirAlocacaoFornecedor(${info.materialId}, this.value)">
                        <option value="">— sem alocação —</option>
                        ${[...opcoes.values()].map(f => `<option value="${Util.esc(f.id)}" ${escolhido === f.id ? 'selected' : ''}>${Util.esc(f.nome)}${f.preco != null ? ' · ' + Util.moeda(f.preco) : ' · sem preço'}</option>`).join('')}
                    </select>
                </label>
            </div>
            <table class="cot-preco-tabela">
                <thead><tr><th>Fornecedor</th><th class="text-right">Último preço</th><th class="text-center">Data</th><th class="text-center">Código</th><th class="text-center">UN</th><th class="text-right">Total estimado</th></tr></thead>
                <tbody>${linhas}</tbody>
            </table>
        </div>`;
    }).join('');

    // Totais estimados por fornecedor conforme a alocação atual.
    const porFornecedor = new Map();
    comparativo.forEach(info => {
        const fornecedorId = alocacoes.get(info.materialId);
        if (!fornecedorId) return;
        const preco = info.fornecedores.find(f => f.fornecedorId === fornecedorId);
        if (!preco) return;
        const qtd = Number((info.itemCotacao || {}).qtd) || 0;
        const atual = porFornecedor.get(fornecedorId) || { nome: preco.fornecedorNome, itens: 0, total: 0 };
        atual.itens += 1;
        atual.total += qtd * Number(preco.preco || 0);
        porFornecedor.set(fornecedorId, atual);
    });
    if (totais) {
        if (!porFornecedor.size) {
            totais.innerHTML = '<span class="cot-preco-meta">Aloque os itens para ver o total estimado por fornecedor.</span>';
        } else {
            totais.innerHTML = '<strong>Total estimado por fornecedor (com os preços conhecidos):</strong>' +
                [...porFornecedor.values()].sort((a, b) => b.total - a.total).map(f =>
                    `<span class="cot-total-chip">${Util.esc(f.nome)} · ${f.itens} item(ns) · <strong>${Util.moeda(f.total)}</strong></span>`
                ).join('');
        }
    }
}

/** Monta os grupos de itens alocados por fornecedor, sem valores. */
function obterListasPorFornecedor() {
    const comparativo = obterComparativoItensCotacao();
    const alocacoes = mapaAlocacoesCotacao();
    const db = EstoqueDB.carregar();
    const grupos = new Map();

    comparativo.forEach(info => {
        const fornecedorId = alocacoes.get(info.materialId);
        if (!fornecedorId) return;
        const cadastro = (db.fornecedores || []).find(f => f.id === fornecedorId) || null;
        const itemCot = info.itemCotacao || {};
        const precoFornecedor = info.fornecedores.find(f => f.fornecedorId === fornecedorId) || null;

        // Descrição original DAQUELE fornecedor; senão, a descrição técnica.
        let descricao = info.desc;
        if (precoFornecedor && precoFornecedor.descricaoFornecedor) {
            descricao = precoFornecedor.descricaoFornecedor;
        } else {
            const material = (db.materiais || []).find(m => m.id === info.materialId);
            const registros = material ? EstoqueDB.normalizarDescricoesOriginais(material, db) : [];
            const doFornecedor = registros.filter(r => r.fornecedorId === fornecedorId);
            if (doFornecedor.length) descricao = doFornecedor[doFornecedor.length - 1].texto;
        }

        let codigo = precoFornecedor ? precoFornecedor.codigo : '';
        if (!codigo) {
            const cf = (db.codigosFornecedor || []).find(c => c.fornecedorId === fornecedorId && c.materialId === info.materialId);
            codigo = cf ? cf.codigo : '';
        }

        if (!grupos.has(fornecedorId)) {
            grupos.set(fornecedorId, {
                fornecedorId,
                fornecedor: cadastro ? cadastro.nome : (precoFornecedor ? precoFornecedor.fornecedorNome : 'Fornecedor'),
                documento: cadastro ? cadastro.documento : '',
                contato: cadastro ? [cadastro.telefone, cadastro.email].filter(Boolean).join(' · ') : '',
                itens: []
            });
        }
        grupos.get(fornecedorId).itens.push({
            materialId: info.materialId,
            desc: descricao || info.desc,
            descTecnica: info.desc,
            codigo: codigo || '',
            un: (precoFornecedor && precoFornecedor.unFornecedor) || itemCot.un || info.un || 'UN',
            qtd: Number(itemCot.qtd) || 0
        });
    });

    return [...grupos.values()].map(g => ({
        ...g,
        itens: ordenarItensCotacao(g.itens)
    })).sort((a, b) => a.fornecedor.localeCompare(b.fornecedor, 'pt-BR'));
}

function garantirNumeroCotacao() {
    if (!cotacaoDraft) return '';
    if (cotacaoDraft.numero) return cotacaoDraft.numero;
    const numero = EstoqueDB.proximoNumeroCotacao();
    if (numero) {
        cotacaoDraft.numero = numero;
        const campo = document.getElementById('cotNumero');
        if (campo) campo.value = numero;
        gravarCotacaoAgora();
    }
    return numero || '';
}

function gerarListasPorFornecedorPDF() {
    if (typeof PdfDoc === 'undefined') {
        Util.toast('Gerador de PDF não carregado (js/pdf.js).', 'erro');
        return;
    }
    const grupos = obterListasPorFornecedor();
    if (!grupos.length) {
        Util.toast('Nenhum item alocado. Escolha um fornecedor para pelo menos um item.', 'aviso');
        return;
    }
    const semAlocar = cotacaoDraft.itens.filter(i => i.materialId && !mapaAlocacoesCotacao().get(i.materialId)).length;
    const numero = garantirNumeroCotacao();

    grupos.forEach(grupo => {
        const doc = PdfDoc.criar({
            titulo: `Solicitação de Cotação ${numero} — ${grupo.fornecedor}`.trim(),
            assunto: 'Solicitação de cotação de materiais por fornecedor'
        });
        const M = 40;
        const LARG = doc.largura - M * 2;
        const LIMITE = doc.altura - 82;
        const agora = new Date();
        const colunas = [
            { titulo: '#', w: 24, alinhamento: 'center' },
            { titulo: 'CÓD.', w: 62, alinhamento: 'center' },
            { titulo: 'DESCRIÇÃO DO MATERIAL', w: 300, alinhamento: 'left' },
            { titulo: 'UN', w: 36, alinhamento: 'center' },
            { titulo: 'QTD.', w: 93, alinhamento: 'right' }
        ];
        const cabecalhoTabela = (y) => {
            doc.retangulo(M, y, LARG, 22, { fill: COT_CORES.escuro });
            let x = M;
            colunas.forEach(col => {
                const tx = col.alinhamento === 'right' ? x + col.w - 7
                    : col.alinhamento === 'center' ? x + col.w / 2 : x + 7;
                doc.texto(tx, y + 14, col.titulo, { fonte: 'HB', tamanho: 7.2, cor: COT_CORES.branco, alinhamento: col.alinhamento });
                x += col.w;
            });
            return y + 22;
        };
        const novaPagina = () => {
            doc.novaPagina();
            doc.texto(M, 48, 'SOLICITAÇÃO DE COTAÇÃO — continuação', { fonte: 'HB', tamanho: 8, cor: COT_CORES.cinza });
            doc.texto(M + LARG, 48, grupo.fornecedor, { fonte: 'H', tamanho: 8, cor: COT_CORES.cinza, alinhamento: 'right' });
            return cabecalhoTabela(58);
        };

        doc.retangulo(M, 40, LARG, 4, { fill: COT_CORES.escuro });
        doc.texto(M, 78, 'SOLICITAÇÃO DE COTAÇÃO', { fonte: 'HB', tamanho: 19, cor: COT_CORES.escuro });
        doc.texto(M, 96, 'Lista por fornecedor — sem preços', { fonte: 'H', tamanho: 9, cor: COT_CORES.medio });
        doc.texto(M + LARG, 62, `Nº ${numero || '—'}`, { fonte: 'HB', tamanho: 11, cor: COT_CORES.escuro, alinhamento: 'right' });
        doc.texto(M + LARG, 78, `Emitido em ${agora.toLocaleDateString('pt-BR')}`, { fonte: 'H', tamanho: 8.5, cor: COT_CORES.cinza, alinhamento: 'right' });
        doc.linha(M, 114, M + LARG, 114, { cor: COT_CORES.borda, largura: 1 });

        const blocoInfo = (x, y, rotulo, valor, negrito) => {
            doc.texto(x, y, rotulo.toUpperCase(), { fonte: 'HB', tamanho: 6.8, cor: COT_CORES.cinza });
            doc.texto(x, y + 14, valor || '—', { fonte: negrito ? 'HB' : 'H', tamanho: negrito ? 11 : 9.8, cor: COT_CORES.escuro });
        };
        const colDir = M + LARG / 2 + 10;
        blocoInfo(M, 136, 'Fornecedor', grupo.fornecedor, true);
        blocoInfo(M, 172, 'Documento / contato', [grupo.documento, grupo.contato].filter(Boolean).join(' · '));
        blocoInfo(colDir, 136, 'Necessário até', dataBr(cotacaoDraft.necessidade) || '—', true);
        blocoInfo(colDir, 172, 'Itens', String(grupo.itens.length));

        let y = 206;
        if (cotacaoDraft.obs) {
            const linhasObs = PdfDoc.quebrarTexto(cotacaoDraft.obs, LARG - 20, 'H', 9).slice(0, 6);
            const alturaObs = 26 + linhasObs.length * 12;
            doc.retangulo(M, y, LARG, alturaObs, { fill: COT_CORES.zebra, borda: COT_CORES.linha });
            doc.texto(M + 8, y + 13, 'OBSERVAÇÕES', { fonte: 'HB', tamanho: 6.8, cor: COT_CORES.cinza });
            linhasObs.forEach((linha, i) => {
                doc.texto(M + 8, y + 28 + i * 12, linha, { fonte: 'H', tamanho: 9, cor: COT_CORES.escuro });
            });
            y += alturaObs + 16;
        }
        y = cabecalhoTabela(y);

        let zebra = false;
        grupo.itens.forEach((item, idx) => {
            const larguraDesc = 278;
            let descLinhas = PdfDoc.quebrarTexto(item.desc, larguraDesc, 'H', 8.6);
            if (descLinhas.length > 3) {
                descLinhas = descLinhas.slice(0, 3);
                descLinhas[2] = PdfDoc.truncarTexto(descLinhas[2] + ' …', larguraDesc, 'H', 8.6);
            }
            const altura = Math.max(22, descLinhas.length * 10.6 + 8);
            if (y + altura > LIMITE) { y = novaPagina(); zebra = false; }
            if (zebra) doc.retangulo(M, y, LARG, altura, { fill: COT_CORES.zebra });
            zebra = !zebra;

            const base = y + (altura - (descLinhas.length - 1) * 10.6) / 2 + 3.2;
            let x = M;
            doc.texto(x + colunas[0].w / 2, base, String(idx + 1), { fonte: 'H', tamanho: 8, cor: COT_CORES.cinza, alinhamento: 'center' });
            x += colunas[0].w;
            doc.texto(x + colunas[1].w / 2, base, item.codigo || '—', { fonte: 'H', tamanho: 7.6, cor: COT_CORES.medio, alinhamento: 'center' });
            x += colunas[1].w;
            descLinhas.forEach((linha, i) => {
                doc.texto(x + 7, base + i * 10.6, linha, { fonte: i === 0 ? 'HB' : 'H', tamanho: 8.6, cor: COT_CORES.escuro });
            });
            x += colunas[2].w;
            doc.texto(x + colunas[3].w / 2, base, item.un, { fonte: 'HB', tamanho: 8, cor: COT_CORES.medio, alinhamento: 'center' });
            x += colunas[3].w;
            doc.texto(x + colunas[4].w - 7, base, Util.num(item.qtd), { fonte: 'HB', tamanho: 9, cor: COT_CORES.escuro, alinhamento: 'right' });
            doc.linha(M, y + altura, M + LARG, y + altura, { cor: COT_CORES.linha, largura: 0.6 });
            y += altura;
        });

        doc.retangulo(M, y, LARG, 24, { fill: '#f1f5f9', borda: COT_CORES.borda });
        doc.texto(M + 8, y + 16, `Total de itens: ${grupo.itens.length}`, { fonte: 'HB', tamanho: 8.5, cor: COT_CORES.escuro });
        y += 24;
        y += 24;
        if (y + 70 > doc.altura - 56) { doc.novaPagina(); y = 56; }
        const yAss = y + 48;
        doc.linha(M, yAss, M + 190, yAss, { cor: COT_CORES.medio, largura: 0.8 });
        doc.linha(M + LARG - 190, yAss, M + LARG, yAss, { cor: COT_CORES.medio, largura: 0.8 });
        doc.texto(M, yAss + 13, 'Responsável pela solicitação', { fonte: 'H', tamanho: 7.5, cor: COT_CORES.cinza });
        doc.texto(M + LARG, yAss + 13, 'Fornecedor', { fonte: 'H', tamanho: 7.5, cor: COT_CORES.cinza, alinhamento: 'right' });

        doc.rodape((d, i, total) => {
            const base = d.altura - 32;
            d.linha(M, base - 14, M + LARG, base - 14, { cor: '#e2e8f0', largura: 0.6, pagina: i });
            d.texto(M + LARG, base, `Página ${i + 1} de ${total}`, { fonte: 'H', tamanho: 7.5, cor: '#94a3b8', alinhamento: 'right', pagina: i });
        });

        const sufixo = (grupo.fornecedor || 'fornecedor').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^0-9a-zA-Z]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'fornecedor';
        const numeroArq = (numero || 'lista').replace(/[^0-9a-zA-Z]+/g, '-');
        doc.salvar(`cotacao_${numeroArq}_${sufixo}_${Util.hojeArquivo()}.pdf`);
    });

    Util.toast(`${grupos.length} PDF(s) gerado(s), um por fornecedor.` + (semAlocar ? ` ${semAlocar} item(ns) ficaram sem alocação.` : ''));
}

function exportarListasPorFornecedorCSV() {
    const grupos = obterListasPorFornecedor();
    if (!grupos.length) { Util.toast('Nenhum item alocado para exportar.', 'aviso'); return; }
    const numero = garantirNumeroCotacao();
    grupos.forEach(grupo => {
        const linhas = [
            ['Solicitação', numero || '—'],
            ['Fornecedor', grupo.fornecedor],
            ['Documento / contato', [grupo.documento, grupo.contato].filter(Boolean).join(' · ')],
            ['Necessário até', dataBr(cotacaoDraft.necessidade) || ''],
            ['Observações', cotacaoDraft.obs || ''],
            [],
            ['Item', 'Código do fornecedor', 'Descrição', 'UN', 'Quantidade']
        ];
        grupo.itens.forEach((i, idx) => linhas.push([idx + 1, i.codigo || '', i.desc, i.un, String(i.qtd).replace('.', ',')]));
        const sufixo = (grupo.fornecedor || 'fornecedor').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^0-9a-zA-Z]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'fornecedor';
        const numeroArq = (numero || 'lista').replace(/[^0-9a-zA-Z]+/g, '-');
        Util.baixarCSV(`cotacao_${numeroArq}_${sufixo}_${Util.hojeArquivo()}.csv`, linhas);
    });
    Util.toast(`${grupos.length} CSV(s) gerado(s), um por fornecedor.`);
}

/* ============================================================
 * PDF DA SOLICITAÇÃO (SEM PREÇOS)
 * ============================================================ */
const COT_CORES = {
    escuro: '#1e293b',
    medio: '#475569',
    cinza: '#64748b',
    borda: '#cbd5e1',
    linha: '#e2e8f0',
    zebra: '#f8fafc',
    azul: '#2563eb',
    branco: '#ffffff'
};

const COT_COLUNAS = [
    { chave: 'idx',  titulo: '#',                     w: 26,     alinhamento: 'center' },
    { chave: 'cod',  titulo: 'CÓD.',                  w: 40,     alinhamento: 'center' },
    { chave: 'desc', titulo: 'DESCRIÇÃO DO MATERIAL', w: 246,    alinhamento: 'left' },
    { chave: 'cat',  titulo: 'CATEGORIA',             w: 92,     alinhamento: 'left' },
    { chave: 'un',   titulo: 'UN',                    w: 28,     alinhamento: 'center' },
    { chave: 'qtd',  titulo: 'QTD.',                  w: 83.28,  alinhamento: 'right' }
];

/* ============================================================
 * ORDENAÇÃO ALFABÉTICA (PDF e CSV)
 * ============================================================ */
function ordenarItensCotacao(itens) {
    const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });
    return [...itens].sort((a, b) =>
        collator.compare(a.desc, b.desc) ||
        collator.compare(a.un, b.un) ||
        (a.materialId || 0) - (b.materialId || 0)
    );
}

function dataBr(valorIso) {
    if (!valorIso) return '';
    const partes = String(valorIso).split('-');
    if (partes.length !== 3) return valorIso;
    return `${partes[2]}/${partes[1]}/${partes[0]}`;
}

function gerarPDFCotacao() {
    if (typeof PdfDoc === 'undefined') {
        Util.toast('Gerador de PDF não carregado (js/pdf.js).', 'erro');
        return;
    }

    sincronizarItensCotacao();

    if (!cotacaoDraft.itens.length) {
        Util.toast('Adicione materiais à lista antes de gerar o PDF.', 'aviso');
        return;
    }

    const semQtd = cotacaoDraft.itens.filter(i => !(Number(i.qtd) > 0));
    if (semQtd.length) {
        Util.toast(`Informe a quantidade de "${semQtd[0].desc}".`, 'erro');
        return;
    }

    gravarCotacaoAgora();

    // Número sequencial automático na primeira geração
    if (!cotacaoDraft.numero) {
        const numero = EstoqueDB.proximoNumeroCotacao();
        if (numero) {
            cotacaoDraft.numero = numero;
            const campo = document.getElementById('cotNumero');
            if (campo) campo.value = numero;
            gravarCotacaoAgora();
        }
    }

    const doc = PdfDoc.criar({
        titulo: `Solicitação de Cotação ${cotacaoDraft.numero || ''}`.trim(),
        assunto: 'Solicitação de cotação de materiais'
    });

    const M = 40;
    const LARG = doc.largura - M * 2;
    const LIMITE = doc.altura - 82;
    const agora = new Date();
    const emitido = agora.toLocaleDateString('pt-BR');

    const cabecalhoTabela = (y) => {
        doc.retangulo(M, y, LARG, 22, { fill: COT_CORES.escuro });
        let x = M;
        COT_COLUNAS.forEach(col => {
            const tx = col.alinhamento === 'right' ? x + col.w - 7
                : col.alinhamento === 'center' ? x + col.w / 2
                : x + 7;
            doc.texto(tx, y + 14, col.titulo, {
                fonte: 'HB', tamanho: 7.2, cor: COT_CORES.branco, alinhamento: col.alinhamento
            });
            x += col.w;
        });
        return y + 22;
    };

    const novaPaginaTabela = () => {
        doc.novaPagina();
        doc.texto(M, 48, 'SOLICITAÇÃO DE COTAÇÃO — continuação', { fonte: 'HB', tamanho: 8, cor: COT_CORES.cinza });
        doc.texto(M + LARG, 48, cotacaoDraft.numero || '', { fonte: 'H', tamanho: 8, cor: COT_CORES.cinza, alinhamento: 'right' });
        return cabecalhoTabela(58);
    };

    /* ---------- Cabeçalho ---------- */
    doc.retangulo(M, 40, LARG, 4, { fill: COT_CORES.escuro });

    doc.texto(M, 78, 'SOLICITAÇÃO DE COTAÇÃO', { fonte: 'HB', tamanho: 19, cor: COT_CORES.escuro });
    doc.texto(M, 96, 'Eng. Eletricista: Jean Marcel Vieira Silva (CREA/AL 021480154-3)', { fonte: 'H', tamanho: 9, cor: COT_CORES.medio });

    doc.texto(M + LARG, 62, `Nº ${cotacaoDraft.numero || '—'}`, { fonte: 'HB', tamanho: 11, cor: COT_CORES.escuro, alinhamento: 'right' });
    doc.texto(M + LARG, 78, `Emitido em ${emitido}`, { fonte: 'H', tamanho: 8.5, cor: COT_CORES.cinza, alinhamento: 'right' });

    doc.linha(M, 114, M + LARG, 114, { cor: COT_CORES.borda, largura: 1 });

    const blocoInfo = (x, y, rotulo, valor, negrito) => {
        doc.texto(x, y, rotulo.toUpperCase(), { fonte: 'HB', tamanho: 6.8, cor: COT_CORES.cinza });
        doc.texto(x, y + 14, valor || '—', {
            fonte: negrito ? 'HB' : 'H',
            tamanho: negrito ? 11 : 9.8,
            cor: COT_CORES.escuro
        });
    };

    const colDir = M + LARG / 2 + 10;
    blocoInfo(M, 136, 'Fornecedor', cotacaoDraft.fornecedor, true);
    blocoInfo(M, 172, 'Contato', cotacaoDraft.contato);
    blocoInfo(colDir, 136, 'Data da solicitação', agora.toLocaleDateString('pt-BR'), true);
    blocoInfo(colDir, 172, 'Necessário até', dataBr(cotacaoDraft.necessidade));

    let y = 206;

    /* ---------- Observações ---------- */
    if (cotacaoDraft.obs) {
        const linhasObs = PdfDoc.quebrarTexto(cotacaoDraft.obs, LARG - 20, 'H', 9).slice(0, 6);
        const alturaObs = 26 + linhasObs.length * 12;
        doc.retangulo(M, y, LARG, alturaObs, { fill: COT_CORES.zebra, borda: COT_CORES.linha });
        doc.texto(M + 8, y + 13, 'OBSERVAÇÕES', { fonte: 'HB', tamanho: 6.8, cor: COT_CORES.cinza });
        linhasObs.forEach((linha, i) => {
            doc.texto(M + 8, y + 28 + i * 12, linha, { fonte: 'H', tamanho: 9, cor: COT_CORES.escuro });
        });
        y += alturaObs + 16;
    }

    /* ---------- Tabela de materiais ---------- */
    y = cabecalhoTabela(y);

    const itens = ordenarItensCotacao(cotacaoDraft.itens);
    let zebra = false;

    itens.forEach((item, idx) => {
        const larguraDesc = COT_COLUNAS[2].w - 22;
        const larguraCat = COT_COLUNAS[3].w - 14;

        let descLinhas = PdfDoc.quebrarTexto(item.desc, larguraDesc, 'H', 8.6);
        if (descLinhas.length > 3) {
            descLinhas = descLinhas.slice(0, 3);
            descLinhas[2] = PdfDoc.truncarTexto(descLinhas[2] + ' …', larguraDesc, 'H', 8.6);
        }
        let catLinhas = PdfDoc.quebrarTexto(item.categoria || '—', larguraCat, 'H', 7.8);
        if (catLinhas.length > 2) {
            catLinhas = catLinhas.slice(0, 2);
            catLinhas[1] = PdfDoc.truncarTexto(catLinhas[1] + ' …', larguraCat, 'H', 7.8);
        }

        const nLinhas = Math.max(descLinhas.length, catLinhas.length, 1);
        const altura = Math.max(22, nLinhas * 10.6 + 8);

        if (y + altura > LIMITE) {
            y = novaPaginaTabela();
            zebra = false;
        }

        if (zebra) doc.retangulo(M, y, LARG, altura, { fill: COT_CORES.zebra });
        zebra = !zebra;

        const base = y + (altura - (nLinhas - 1) * 10.6) / 2 + 3.2;
        let x = M;
        const centro = (col) => x + col.w / 2;
        const direita = (col) => x + col.w - 7;

        // Índice
        doc.texto(centro(COT_COLUNAS[0]), base, String(idx + 1), { fonte: 'H', tamanho: 8, cor: COT_CORES.cinza, alinhamento: 'center' });
        x += COT_COLUNAS[0].w;

        // Código
        doc.texto(centro(COT_COLUNAS[1]), base, item.materialId ? `#${item.materialId}` : '—', { fonte: 'H', tamanho: 8, cor: COT_CORES.medio, alinhamento: 'center' });
        x += COT_COLUNAS[1].w;

        // Descrição
        descLinhas.forEach((linha, i) => {
            doc.texto(x + 7, base + i * 10.6, linha, { fonte: i === 0 ? 'HB' : 'H', tamanho: 8.6, cor: COT_CORES.escuro });
        });
        x += COT_COLUNAS[2].w;

        // Categoria
        catLinhas.forEach((linha, i) => {
            doc.texto(x + 7, base + i * 10.6, linha, { fonte: 'H', tamanho: 7.8, cor: COT_CORES.cinza });
        });
        x += COT_COLUNAS[3].w;

        // Unidade
        doc.texto(centro(COT_COLUNAS[4]), base, item.un, { fonte: 'HB', tamanho: 8, cor: COT_CORES.medio, alinhamento: 'center' });
        x += COT_COLUNAS[4].w;

        // Quantidade
        doc.texto(direita(COT_COLUNAS[5]), base, Util.num(item.qtd), { fonte: 'HB', tamanho: 9, cor: COT_CORES.escuro, alinhamento: 'right' });

        doc.linha(M, y + altura, M + LARG, y + altura, { cor: COT_CORES.linha, largura: 0.6 });
        y += altura;
    });

    // Resumo (fecha a tabela)
    doc.retangulo(M, y, LARG, 24, { fill: '#f1f5f9', borda: COT_CORES.borda });
    doc.texto(M + 8, y + 16, `Total de itens solicitados: ${itens.length}`, { fonte: 'HB', tamanho: 8.5, cor: COT_CORES.escuro });
    y += 24;

    /* ---------- Assinaturas ---------- */
    y += 24;
    if (y + 70 > doc.altura - 56) {
        doc.novaPagina();
        y = 56;
    }
    const yAss = y + 48;
    doc.linha(M, yAss, M + 190, yAss, { cor: COT_CORES.medio, largura: 0.8 });
    doc.linha(M + LARG - 190, yAss, M + LARG, yAss, { cor: COT_CORES.medio, largura: 0.8 });
    doc.texto(M, yAss + 13, 'Responsável pela solicitação', { fonte: 'H', tamanho: 7.5, cor: COT_CORES.cinza });
    doc.texto(M + LARG, yAss + 13, 'Fornecedor', { fonte: 'H', tamanho: 7.5, cor: COT_CORES.cinza, alinhamento: 'right' });

    /* ---------- Rodapé em todas as páginas ---------- */
    doc.rodape((d, i, total) => {
        const base = d.altura - 32;
        d.linha(M, base - 14, M + LARG, base - 14, { cor: '#e2e8f0', largura: 0.6, pagina: i });
        d.texto(M + LARG, base, `Página ${i + 1} de ${total}`, { fonte: 'H', tamanho: 7.5, cor: '#94a3b8', alinhamento: 'right', pagina: i });
    });

    const sufixo = (cotacaoDraft.numero || 'lista').replace(/[^0-9a-zA-Z]+/g, '-');
    const nomeArquivo = `cotacao_${sufixo}_${Util.hojeArquivo()}.pdf`;
    doc.salvar(nomeArquivo);

    AppRouter.atualizarContadorCotacao();
    Util.toast(`PDF gerado com ${itens.length} item(ns): ${nomeArquivo}`);
}

/* ============================================================
 * CSV (também sem preços)
 * ============================================================ */
function exportarCotacaoCSV() {
    const itens = ordenarItensCotacao(cotacaoDraft.itens.filter(i => Number(i.qtd) > 0));
    if (!itens.length) { Util.toast('Adicione itens com quantidade para exportar.', 'aviso'); return; }

    const linhas = [['Item', 'Código', 'Descrição', 'Categoria', 'UN', 'Quantidade']];
    itens.forEach((i, idx) => linhas.push([
        idx + 1,
        i.materialId || '',
        i.desc,
        i.categoria,
        i.un,
        String(i.qtd).replace('.', ',')
    ]));

    const sufixo = (cotacaoDraft.numero || 'lista').replace(/[^0-9a-zA-Z]+/g, '-');
    Util.baixarCSV(`cotacao_${sufixo}_${Util.hojeArquivo()}.csv`, linhas);
}
