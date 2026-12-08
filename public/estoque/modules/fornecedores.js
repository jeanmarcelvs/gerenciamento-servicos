/* ============================================================
 * MÓDULO: FORNECEDORES E CÓDIGOS DE PRODUTO
 * Consulta criada a partir das entradas por nota fiscal. Cada fornecedor
 * mantém seus próprios códigos para o mesmo material — útil na cotação.
 * ============================================================ */

const FornecedoresView = { termo: '', fornecedorId: null };

function initModule_fornecedores() {
    renderizarFornecedores();
}

function refresh_fornecedores() {
    renderizarFornecedores();
}

function obterDadosFornecedores() {
    const db = EstoqueDB.carregar();
    const fornecedores = EstoqueDB.obterFornecedores();
    const codigos = Array.isArray(db.codigosFornecedor) ? db.codigosFornecedor : [];
    const mapaCodigos = new Map();
    codigos.forEach(c => {
        const atual = mapaCodigos.get(c.fornecedorId) || [];
        atual.push(c);
        mapaCodigos.set(c.fornecedorId, atual);
    });
    return { db, fornecedores, codigos, mapaCodigos };
}

function fornecedorCorrespondeBusca(fornecedor, mapaCodigos, termo, db) {
    if (!termo) return true;
    const alvo = termo.toLowerCase();
    if (
        String(fornecedor.nome || '').toLowerCase().includes(alvo) ||
        String(fornecedor.documento || '').toLowerCase().includes(alvo) ||
        String(fornecedor.nomeFantasia || '').toLowerCase().includes(alvo)
    ) return true;
    return (mapaCodigos.get(fornecedor.id) || []).some(c => {
        const material = db.materiais.find(m => m.id === c.materialId);
        return String(c.codigo || '').toLowerCase().includes(alvo) ||
            String(c.descricaoFornecedor || '').toLowerCase().includes(alvo) ||
            (material && String(material.desc || '').toLowerCase().includes(alvo));
    });
}

function filtrarFornecedores() {
    const campo = document.getElementById('fornBusca');
    FornecedoresView.termo = campo ? campo.value.trim() : '';
    renderizarFornecedores();
}

function selecionarFornecedor(id) {
    FornecedoresView.fornecedorId = id;
    renderizarFornecedores();
}

function renderizarFornecedores() {
    const tbody = document.getElementById('corpoTabelaFornecedores');
    if (!tbody) return;

    const { db, fornecedores, codigos, mapaCodigos } = obterDadosFornecedores();
    const filtrados = fornecedores.filter(f => fornecedorCorrespondeBusca(f, mapaCodigos, FornecedoresView.termo, db));

    document.getElementById('fornTotal').innerText = fornecedores.length;
    document.getElementById('fornTotalCodigos').innerText = codigos.length;
    document.getElementById('fornTotalMateriais').innerText = new Set(codigos.map(c => c.materialId)).size;

    if (!filtrados.some(f => f.id === FornecedoresView.fornecedorId)) {
        FornecedoresView.fornecedorId = filtrados.length ? filtrados[0].id : null;
    }

    if (!filtrados.length) {
        tbody.innerHTML = `<tr class="empty-row"><td colspan="3">${fornecedores.length ? 'Nenhum fornecedor encontrado.' : 'Nenhum fornecedor cadastrado. Importe uma nota fiscal para criar os fornecedores automaticamente.'}</td></tr>`;
    } else {
        tbody.innerHTML = filtrados.map(f => {
            const ativo = f.id === FornecedoresView.fornecedorId;
            return `<tr class="${ativo ? 'forn-linha-ativa' : ''}" onclick="selecionarFornecedor('${f.id}')" style="cursor:pointer;">
                <td data-label="Fornecedor"><strong>${Util.esc(f.nome)}</strong>${f.nomeFantasia ? `<div class="txt-muted" style="font-size:10px;">${Util.esc(f.nomeFantasia)}</div>` : ''}</td>
                <td data-label="Documento">${Util.esc(f.documento || '—')}</td>
                <td data-label="Códigos" class="text-center"><span class="badge badge-info">${f.totalCodigos}</span></td>
            </tr>`;
        }).join('');
    }

    renderizarCodigosFornecedorSelecionado(db, fornecedores, mapaCodigos);
}

function renderizarCodigosFornecedorSelecionado(db, fornecedores, mapaCodigos) {
    const tbody = document.getElementById('corpoTabelaCodigosFornecedor');
    const cabecalho = document.getElementById('fornDetalheCabecalho');
    if (!tbody || !cabecalho) return;

    const fornecedor = fornecedores.find(f => f.id === FornecedoresView.fornecedorId);
    if (!fornecedor) {
        cabecalho.innerHTML = '<h2 class="card-title">Códigos do fornecedor</h2><p class="card-sub">Selecione um fornecedor para ver os códigos e os materiais correspondentes.</p>';
        tbody.innerHTML = '<tr class="empty-row"><td colspan="7">Nenhum fornecedor selecionado.</td></tr>';
        return;
    }

    const registros = EstoqueDB.obterCodigosFornecedor(fornecedor.id);
    cabecalho.innerHTML = `<h2 class="card-title">${Util.esc(fornecedor.nome)}</h2>
        <p class="card-sub">${Util.esc(fornecedor.documento || 'Documento não informado')} · ${registros.length} código(s) de produto</p>`;

    if (!registros.length) {
        tbody.innerHTML = '<tr class="empty-row"><td colspan="7">Este fornecedor ainda não possui códigos de produto.</td></tr>';
        return;
    }

    tbody.innerHTML = registros.map(c => `
        <tr>
            <td data-label="Material"><strong>${Util.esc(c.materialDesc)}</strong><div class="txt-muted" style="font-size:10px;">Saldo: ${Util.num(c.materialEstoque)} ${Util.esc(c.materialUn || '')}</div></td>
            <td data-label="Código"><span class="forn-codigo">${Util.esc(c.codigo)}</span></td>
            <td data-label="Descrição do fornecedor">${Util.esc(c.descricaoFornecedor || '—')}</td>
            <td data-label="UN" class="text-center">${Util.esc(c.unFornecedor || c.materialUn || '—')}</td>
            <td data-label="Último preço" class="text-right">${c.ultimoPreco ? Util.moeda(c.ultimoPreco) : '—'}</td>
            <td data-label="Atualizado" class="text-center" style="font-size:11px;">${c.atualizadoEm ? Util.dataHora(c.atualizadoEm) : '—'}</td>
            <td data-label="Ação" class="text-center no-print"><button type="button" class="btn-action btn-outline btn-sm" onclick="abrirMaterialDoFornecedor(${c.materialId})">Abrir</button></td>
        </tr>`).join('');
}

function abrirMaterialDoFornecedor(materialId) {
    const db = EstoqueDB.carregar();
    const item = db.materiais.find(m => m.id === parseInt(materialId));
    if (!item) { Util.toast('Material não encontrado.', 'erro'); return; }
    EstoqueDB.itemParaEdicao = item;
    AppRouter.navegarPara('cadastro');
}

function exportarFornecedoresCSV() {
    const { fornecedores, mapaCodigos, db } = obterDadosFornecedores();
    if (!fornecedores.length) { Util.toast('Nenhum fornecedor para exportar.', 'aviso'); return; }
    const linhas = [['Fornecedor', 'Documento', 'Material no estoque', 'Código do fornecedor', 'Descrição do fornecedor', 'UN', 'Último preço (R$)', 'Atualizado em']];
    fornecedores.forEach(f => {
        (mapaCodigos.get(f.id) || []).forEach(c => {
            const material = db.materiais.find(m => m.id === c.materialId);
            linhas.push([
                f.nome, f.documento, material ? material.desc : 'Material removido', c.codigo,
                c.descricaoFornecedor || '', c.unFornecedor || (material ? material.un : ''),
                (Number(c.ultimoPreco) || 0).toFixed(2).replace('.', ','),
                c.atualizadoEm ? Util.dataHora(c.atualizadoEm) : ''
            ]);
        });
    });
    Util.baixarCSV(`fornecedores_codigos_${Util.hojeArquivo()}.csv`, linhas);
}
