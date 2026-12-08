function initModule_dashboard() {
    renderizarDashboard();
}

function refresh_dashboard() {
    renderizarDashboard();
}

function renderizarDashboard() {
    if (!document.getElementById('dashTotalItens')) return;

    const db = EstoqueDB.carregar();
    const materiais = db.materiais;
    const valorTotal = materiais.reduce((acc, item) => acc + (item.precoUnitario * item.qtdEstoque), 0);

    document.getElementById('dashTotalItens').innerText = materiais.length;
    document.getElementById('dashValorEstoque').innerText = Util.moeda(valorTotal);
    document.getElementById('dashItensCriticos').innerText = materiais.filter(m => m.qtdEstoque <= m.qtdMinima).length;
    document.getElementById('dashItensZerados').innerText = materiais.filter(m => m.qtdEstoque === 0).length;

    // Resumo por categoria
    const porCategoria = {};
    materiais.forEach(m => {
        const c = porCategoria[m.categoria] || (porCategoria[m.categoria] = { itens: 0, criticos: 0, valor: 0 });
        c.itens++;
        if (m.qtdEstoque <= m.qtdMinima) c.criticos++;
        c.valor += m.precoUnitario * m.qtdEstoque;
    });
    const linhasCat = Object.entries(porCategoria).sort((a, b) => b[1].valor - a[1].valor);
    document.getElementById('dashCategorias').innerHTML = linhasCat.length
        ? linhasCat.map(([nome, c]) => `
            <tr>
                <td data-label="Categoria">${Util.esc(nome)}</td>
                <td class="text-center">${c.itens}</td>
                <td class="text-center ${c.criticos ? 'txt-warning' : ''}">${c.criticos}</td>
                <td class="text-right">${Util.moeda(c.valor)}</td>
            </tr>`).join('')
        : `<tr class="empty-row"><td colspan="4">Sem materiais cadastrados.</td></tr>`;

    // Últimas movimentações
    const ultimas = db.movimentacoes.slice(-8).reverse();
    document.getElementById('dashUltimasMov').innerHTML = ultimas.length
        ? ultimas.map(m => {
            const tipo = TIPOS_MOV[m.tipo];
            const delta = EstoqueDB.arredondar(m.saldoNovo - m.saldoAnterior);
            const cls = delta > 0 ? 'var-pos' : delta < 0 ? 'var-neg' : 'var-zero';
            const sinal = delta > 0 ? '+' : '';
            return `
            <tr>
                <td>${Util.dataHora(m.data)}</td>
                <td>${Util.esc(m.desc)}</td>
                <td class="text-center"><span class="badge ${tipo.classe}">${tipo.rotulo}</span></td>
                <td class="text-right ${cls}">${sinal}${Util.num(delta)}</td>
            </tr>`;
        }).join('')
        : `<tr class="empty-row"><td colspan="4">Nenhuma movimentação registrada ainda.</td></tr>`;
}

function exportarBackupJSON() {
    const db = EstoqueDB.carregar();
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backup_estoque_wallbox_${Util.hojeArquivo()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importarBackupJSON(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const bruto = JSON.parse(e.target.result);
            const valido = Array.isArray(bruto) || (bruto && typeof bruto === 'object' && Array.isArray(bruto.materiais));
            if (!valido) throw new Error('O arquivo não parece ser um backup deste sistema (campo "materiais" ausente).');

            const dbMigrado = EstoqueDB.normalizar(bruto);
            const msg = `Restaurar este backup?\n\n• ${dbMigrado.materiais.length} materiais\n• ${dbMigrado.movimentacoes.length} movimentações no histórico\n\nOs dados atuais serão SUBSTITUÍDOS.`;

            if (confirm(msg)) {
                if (!EstoqueDB.salvar(dbMigrado)) return;
                Util.toast('Base de dados restaurada com sucesso!');
                AppRouter.navegarPara('estoque');
            }
        } catch (err) {
            Util.toast('Erro ao ler o backup: ' + err.message, 'erro');
            console.error(err);
        }
    };
    reader.onerror = () => Util.toast('Não foi possível ler o arquivo.', 'erro');
    reader.readAsText(file);
}
