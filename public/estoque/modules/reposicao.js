function initModule_reposicao() {
    renderizarReposicao();
}

function refresh_reposicao() {
    renderizarReposicao();
}

// Quantidade sugerida: repor até 2x o mínimo (regra compartilhada no db.js)
function calcularSugestaoCompra(item) {
    return EstoqueDB.sugestaoReposicao(item);
}

function obterListaReposicao() {
    const db = EstoqueDB.carregar();
    return db.materiais
        .filter(m => m.qtdEstoque <= m.qtdMinima)
        .map(m => {
            const sugerido = calcularSugestaoCompra(m);
            return { ...m, sugerido, custo: sugerido * m.precoUnitario, status: Util.statusItem(m) };
        })
        .sort((a, b) => {
            // Mais urgentes primeiro: sem estoque, depois menor razão estoque/mínimo
            if (a.status.ordem !== b.status.ordem) return a.status.ordem - b.status.ordem;
            const ra = a.qtdMinima ? a.qtdEstoque / a.qtdMinima : 0;
            const rb = b.qtdMinima ? b.qtdEstoque / b.qtdMinima : 0;
            return ra - rb || a.desc.localeCompare(b.desc, 'pt-BR');
        });
}

function renderizarReposicao() {
    const tbody = document.getElementById('corpoTabelaReposicao');
    if (!tbody) return;

    const lista = obterListaReposicao();
    document.getElementById('repTotal').innerText = lista.length;
    document.getElementById('repZerados').innerText = lista.filter(i => i.qtdEstoque === 0).length;
    document.getElementById('repCusto').innerText = Util.moeda(lista.reduce((s, i) => s + i.custo, 0));

    if (lista.length === 0) {
        tbody.innerHTML = `<tr class="empty-row"><td colspan="10">Nenhum item abaixo do estoque mínimo. 🎉</td></tr>`;
        return;
    }

    tbody.innerHTML = lista.map(i => `
        <tr>
            <td data-label="Código"><strong>#${i.id}</strong></td>
            <td data-label="Material">${Util.esc(i.desc)}</td>
            <td data-label="Categoria">${Util.esc(i.categoria)}</td>
            <td data-label="UN" class="text-center">${Util.esc(i.un)}</td>
            <td data-label="Estoque" class="text-center"><strong>${Util.num(i.qtdEstoque)}</strong></td>
            <td data-label="Mínimo" class="text-center">${Util.num(i.qtdMinima)}</td>
            <td data-label="Comprar" class="text-center"><strong>${Util.num(i.sugerido)}</strong></td>
            <td data-label="Custo estimado" class="text-right">${Util.moeda(i.custo)}</td>
            <td data-label="Status" class="text-center"><span class="badge ${i.status.classe}">${i.status.texto}</span></td>
            <td data-label="Ações" class="text-center no-print" style="white-space: nowrap;">
                <button class="btn-action btn-warning btn-sm" onclick="abrirModalMovimentacao(${i.id})">Dar entrada</button>
                <button class="btn-action btn-outline btn-sm" onclick="cotarItemReposicao(${i.id}, ${i.sugerido})" title="Adicionar à lista de cotação">Cotar</button>
            </td>
        </tr>
    `).join('');
}

function exportarReposicaoCSV() {
    const lista = obterListaReposicao();
    if (!lista.length) { Util.toast('Não há itens para repor.', 'aviso'); return; }

    const linhas = [['Cód', 'Material', 'Categoria', 'UN', 'Estoque', 'Mínimo', 'Comprar', 'Preço Unit. (R$)', 'Custo Estimado (R$)', 'Status']];
    lista.forEach(i => linhas.push([
        i.id, i.desc, i.categoria, i.un,
        String(i.qtdEstoque).replace('.', ','),
        String(i.qtdMinima).replace('.', ','),
        String(i.sugerido).replace('.', ','),
        i.precoUnitario.toFixed(2).replace('.', ','),
        i.custo.toFixed(2).replace('.', ','),
        i.status.texto
    ]));
    Util.baixarCSV(`reposicao_${Util.hojeArquivo()}.csv`, linhas);
}

/* ============================================================
 * INTEGRAÇÃO COM A LISTA DE COTAÇÃO
 * ============================================================ */
function cotarItemReposicao(id, qtdSugerida) {
    const res = EstoqueDB.adicionarItemCotacao(id, qtdSugerida);
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }

    AppRouter.atualizarContadorCotacao();
    const total = EstoqueDB.contarItensCotacao();
    Util.toast(`Item adicionado à cotação (${total} na lista).`);
}

function enviarReposicaoParaCotacao() {
    const lista = obterListaReposicao();
    if (!lista.length) { Util.toast('Não há itens abaixo do mínimo para cotar.', 'aviso'); return; }

    const res = EstoqueDB.adicionarItensCotacao(
        lista.map(i => ({ materialId: i.id, qtd: i.sugerido }))
    );
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }

    AppRouter.atualizarContadorCotacao();
    Util.toast(res.adicionados
        ? `${res.adicionados} item(ns) enviados para a lista de cotação.`
        : 'As quantidades sugeridas já estavam atualizadas na lista de cotação.');
    AppRouter.navegarPara('cotacao');
}
