// Estado da tela (persiste enquanto o usuário navega entre módulos)
const EstoqueView = { termo: '', categoria: '', status: '', ordem: 'id', dir: 1 };

const CHAVES_ORDENACAO = {
    id: m => m.id,
    desc: m => m.desc.toLowerCase(),
    categoria: m => m.categoria.toLowerCase(),
    precoUnitario: m => m.precoUnitario,
    qtdEstoque: m => m.qtdEstoque,
    total: m => m.precoUnitario * m.qtdEstoque,
    status: m => Util.statusItem(m).ordem
};

function initModule_estoque() {
    const db = EstoqueDB.carregar();
    const categorias = [...db.categorias].sort((a, b) => a.localeCompare(b, 'pt-BR'));

    if (EstoqueView.categoria && !categorias.includes(EstoqueView.categoria)) EstoqueView.categoria = '';

    const selCat = document.getElementById('filtroCategoria');
    selCat.innerHTML = '<option value="">Todas as categorias</option>' +
        categorias.map(c => `<option value="${Util.esc(c)}">${Util.esc(c)}</option>`).join('');

    document.getElementById('inputBusca').value = EstoqueView.termo;
    selCat.value = EstoqueView.categoria;
    document.getElementById('filtroStatus').value = EstoqueView.status;

    document.querySelectorAll('#tabelaEstoque th.sortable').forEach(th => {
        th.addEventListener('click', () => ordenarEstoquePor(th.dataset.sort));
    });

    renderizarTabelaEstoque();
}

function refresh_estoque() {
    renderizarTabelaEstoque();
}

function obterListaEstoqueVisivel(db) {
    const termo = EstoqueView.termo.trim().toLowerCase();

    let lista = db.materiais.filter(item => {
        const historico = Array.isArray(item.descricoesOriginais) ? item.descricoesOriginais : [];
        const combinaOriginal = String(item.descricaoOriginal || '').toLowerCase().includes(termo) ||
            historico.some(r => String((r && r.texto) || '').toLowerCase().includes(termo));
        if (termo && !(
            item.desc.toLowerCase().includes(termo) ||
            item.categoria.toLowerCase().includes(termo) ||
            String(item.id).includes(termo) ||
            combinaOriginal
        )) return false;
        if (EstoqueView.categoria && item.categoria !== EstoqueView.categoria) return false;
        if (EstoqueView.status && Util.statusItem(item).chave !== EstoqueView.status) return false;
        return true;
    });

    const chave = CHAVES_ORDENACAO[EstoqueView.ordem] || CHAVES_ORDENACAO.id;
    lista.sort((a, b) => {
        const va = chave(a), vb = chave(b);
        const cmp = (typeof va === 'string') ? va.localeCompare(vb, 'pt-BR') : va - vb;
        return cmp * EstoqueView.dir;
    });
    return lista;
}

function renderizarTabelaEstoque() {
    const tbody = document.getElementById('corpoTabelaEstoque');
    if (!tbody) return; // usuário saiu da tela

    const db = EstoqueDB.carregar();
    const lista = obterListaEstoqueVisivel(db);

    document.getElementById('lblExibindo').innerText = lista.length;
    document.getElementById('lblTotalItensQuick').innerText = db.materiais.length;
    document.getElementById('lblCriticosQuick').innerText =
        db.materiais.filter(m => m.qtdEstoque <= m.qtdMinima).length;

    document.querySelectorAll('#tabelaEstoque th.sortable').forEach(th => {
        if (th.dataset.sort === EstoqueView.ordem) th.dataset.dir = EstoqueView.dir;
        else th.removeAttribute('data-dir');
    });

    if (lista.length === 0) {
        tbody.innerHTML = `<tr class="empty-row"><td colspan="9">${db.materiais.length ? 'Nenhum material encontrado.' : 'Estoque vazio. Cadastre um material ou restaure um backup na aba Dashboard & Backups.'}</td></tr>`;
        return;
    }

    tbody.innerHTML = lista.map(item => {
        const st = Util.statusItem(item);
        const historico = Array.isArray(item.descricoesOriginais) ? item.descricoesOriginais : [];
        const original = String(item.descricaoOriginal || (historico.length ? historico[historico.length - 1].texto : '') || '');
        const originalSuspeita = original && typeof EstoqueDB.avaliarDescricaoOriginal === 'function' && !EstoqueDB.avaliarDescricaoOriginal(original).confiavel;
        const tituloHistorico = historico.map(r => [r.texto, r.fornecedor, r.documentoNumero ? 'Nº ' + r.documentoNumero : '', r.data].filter(Boolean).join(' — ')).join('\n');
        return `
            <tr>
                <td data-label="Código"><strong>#${item.id}</strong></td>
                <td data-label="Material">${Util.esc(item.desc)}${original && original !== item.desc ? `<div style="font-size:9px;color:${originalSuspeita ? '#b91c1c' : '#64748b'};line-height:1.3;margin-top:2px;" title="${Util.esc(tituloHistorico || original)}">${originalSuspeita ? '⚠ ' : ''}Nota: ${Util.esc(original)}${historico.length > 1 ? ` <span style="color:#334155;">(${historico.length})</span>` : ''}</div>` : ''}</td>
                <td data-label="Categoria">${Util.esc(item.categoria)}</td>
                <td class="text-center" data-label="UN">${Util.esc(item.un)}</td>
                <td class="text-right" data-label="Preço unit.">${Util.moeda(item.precoUnitario)}</td>
                <td class="text-center" data-label="Qtd. em estoque"><strong>${Util.num(item.qtdEstoque)}</strong></td>
                <td class="text-right" data-label="Total">${Util.moeda(item.precoUnitario * item.qtdEstoque)}</td>
                <td class="text-center" data-label="Status"><span class="badge ${st.classe}">${st.texto}</span></td>
                <td class="text-center" data-label="Ações" style="white-space: nowrap;">
                    <button class="btn-action btn-warning btn-sm" onclick="abrirModalMovimentacao(${item.id})">Movimentar</button>
                    <button class="btn-action btn-outline btn-sm" onclick="adicionarMaterialAoCotacao(${item.id})" title="Adicionar este material à lista de cotação">Cotar</button>
                    <button class="btn-action btn-secondary btn-sm" onclick="editarMaterial(${item.id})">Editar</button>
                    <button class="btn-action btn-danger btn-sm" onclick="excluirMaterialEstoque(${item.id})">Excluir</button>
                </td>
            </tr>
        `;
    }).join('');
}

function filtrarTabelaEstoque() {
    EstoqueView.termo = document.getElementById('inputBusca').value;
    EstoqueView.categoria = document.getElementById('filtroCategoria').value;
    EstoqueView.status = document.getElementById('filtroStatus').value;
    renderizarTabelaEstoque();
}

function limparFiltrosEstoque() {
    EstoqueView.termo = '';
    EstoqueView.categoria = '';
    EstoqueView.status = '';
    document.getElementById('inputBusca').value = '';
    document.getElementById('filtroCategoria').value = '';
    document.getElementById('filtroStatus').value = '';
    renderizarTabelaEstoque();
}

function ordenarEstoquePor(campo) {
    if (EstoqueView.ordem === campo) {
        EstoqueView.dir *= -1;
    } else {
        EstoqueView.ordem = campo;
        EstoqueView.dir = 1;
    }
    renderizarTabelaEstoque();
}

function editarMaterial(id) {
    const db = EstoqueDB.carregar();
    EstoqueDB.itemParaEdicao = db.materiais.find(m => m.id === id) || null;
    AppRouter.navegarPara('cadastro');
}

function excluirMaterialEstoque(id) {
    const db = EstoqueDB.carregar();
    const item = db.materiais.find(m => m.id === id);
    if (!item) return;

    if (Util.confirmarExclusao(`o material #${item.id} "${item.desc}"`, 'A exclusão fica registrada no histórico.')) {
        const res = EstoqueDB.excluirMaterial(id);
        if (!res.ok) { Util.toast(res.erro, 'erro'); return; }
        Util.toast('Material excluído.');
        initModule_estoque(); // recarrega também a lista de categorias do filtro
    }
}

function exportarEstoqueCSV() {
    const db = EstoqueDB.carregar();
    const lista = obterListaEstoqueVisivel(db);
    const linhas = [['Cód', 'Descrição', 'Categoria', 'UN', 'Preço Unit. (R$)', 'Qtd. Estoque', 'Qtd. Mínima', 'Total (R$)', 'Status']];
    lista.forEach(m => {
        linhas.push([
            m.id, m.desc, m.categoria, m.un,
            m.precoUnitario.toFixed(2).replace('.', ','),
            String(m.qtdEstoque).replace('.', ','),
            String(m.qtdMinima).replace('.', ','),
            (m.precoUnitario * m.qtdEstoque).toFixed(2).replace('.', ','),
            Util.statusItem(m).texto
        ]);
    });
    Util.baixarCSV(`estoque_${Util.hojeArquivo()}.csv`, linhas);
}
