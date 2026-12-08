function initModule_historico() {
    renderizarHistorico();
}

function refresh_historico() {
    renderizarHistorico();
}

function obterHistoricoFiltrado() {
    const db = EstoqueDB.carregar();
    const termo = document.getElementById('histBusca').value.trim().toLowerCase();
    const tipo = document.getElementById('histTipo').value;
    const de = document.getElementById('histDe').value;
    const ate = document.getElementById('histAte').value;

    const lista = db.movimentacoes.filter(m => {
        if (tipo && m.tipo !== tipo) return false;
        if (termo && !(
            m.desc.toLowerCase().includes(termo) ||
            m.obs.toLowerCase().includes(termo) ||
            String(m.materialId).includes(termo) ||
            (m.origem && (
                String(m.origem.rotulo || '').toLowerCase().includes(termo) ||
                String(m.origem.clienteNome || '').toLowerCase().includes(termo) ||
                String(m.origem.tarefaTexto || '').toLowerCase().includes(termo)
            ))
        )) return false;
        const dia = Util.dataLocalISO(m.data);
        if (de && dia < de) return false;
        if (ate && dia > ate) return false;
        return true;
    });

    return { total: db.movimentacoes.length, lista: lista.reverse() }; // mais recentes primeiro
}

function renderizarHistorico() {
    const tbody = document.getElementById('corpoTabelaHistorico');
    if (!tbody) return;

    const { total, lista } = obterHistoricoFiltrado();
    document.getElementById('histExibindo').innerText = lista.length;
    document.getElementById('histTotal').innerText = total;

    if (lista.length === 0) {
        tbody.innerHTML = `<tr class="empty-row"><td colspan="10">${total ? 'Nenhuma movimentação com esses filtros.' : 'Nenhuma movimentação registrada ainda.'}</td></tr>`;
        return;
    }

    tbody.innerHTML = lista.map(m => {
        const tipo = TIPOS_MOV[m.tipo];
        const delta = EstoqueDB.arredondar(m.saldoNovo - m.saldoAnterior);
        const cls = delta > 0 ? 'var-pos' : delta < 0 ? 'var-neg' : 'var-zero';
        const sinal = delta > 0 ? '+' : '';
        const valor = (Number(m.valorUnitario) || 0) * Math.abs(delta);
        const origem = m.origem
            ? `${m.origem.rotulo || m.origem.tarefaTexto || m.origem.clienteNome || 'Vinculado'}${m.origem.registroTipo ? ' · ' + (m.origem.registroTipo === 'interno' ? 'Interno' : 'Externo') : ''}`
            : '<span class="txt-muted">Sem vínculo</span>';
        return `
            <tr>
                <td data-label="Data / hora" style="white-space: nowrap;">${Util.dataHora(m.data)}</td>
                <td data-label="Código"><strong>#${m.materialId}</strong></td>
                <td data-label="Material">${Util.esc(m.desc)}</td>
                <td data-label="Origem / atividade">${Util.esc(origem)}</td>
                <td data-label="Tipo" class="text-center"><span class="badge ${tipo.classe}">${tipo.rotulo}</span></td>
                <td data-label="Variação" class="text-right ${cls}">${sinal}${Util.num(delta)}</td>
                <td data-label="Valor" class="text-right">${valor ? Util.moeda(valor) : '—'}</td>
                <td data-label="Saldo" class="text-center">${Util.num(m.saldoAnterior)} → <strong>${Util.num(m.saldoNovo)}</strong></td>
                <td data-label="Observação">${Util.esc(m.obs)}</td>
                <td data-label="Ações" class="text-center">
                    ${(m.tipo === 'AJUSTE' || m.tipo === 'CADASTRO')
                        ? `<button type="button" class="btn-action btn-outline btn-sm" onclick="abrirModalExclusaoMovimentacao(${m.id})" title="Excluir lançamento de teste (requer senha)">Excluir</button>`
                        : '<span class="txt-muted" title="Entradas e saídas reais não podem ser excluídas" style="font-size:11px;">—</span>'}
                </td>
            </tr>`;
    }).join('');
}

function limparFiltrosHistorico() {
    document.getElementById('histBusca').value = '';
    document.getElementById('histTipo').value = '';
    document.getElementById('histDe').value = '';
    document.getElementById('histAte').value = '';
    renderizarHistorico();
}

function exportarHistoricoCSV() {
    const { lista } = obterHistoricoFiltrado();
    if (!lista.length) { Util.toast('Não há movimentações para exportar.', 'aviso'); return; }

    const linhas = [['Data/Hora', 'Cód', 'Material', 'Origem/Atividade', 'Tipo', 'Variação', 'Valor (R$)', 'Saldo Anterior', 'Saldo Novo', 'Observação']];
    lista.forEach(m => {
        const delta = EstoqueDB.arredondar(m.saldoNovo - m.saldoAnterior);
        linhas.push([
            Util.dataHora(m.data), m.materialId, m.desc,
            m.origem ? (m.origem.rotulo || m.origem.tarefaTexto || m.origem.clienteNome || '') : '',
            TIPOS_MOV[m.tipo].rotulo,
            String(delta).replace('.', ','),
            ((Number(m.valorUnitario) || 0) * Math.abs(delta)).toFixed(2).replace('.', ','),
            String(m.saldoAnterior).replace('.', ','),
            String(m.saldoNovo).replace('.', ','),
            m.obs
        ]);
    });
    Util.baixarCSV(`historico_estoque_${Util.hojeArquivo()}.csv`, linhas);
}

function limparAjustesFiltrados() {
    const { lista } = obterHistoricoFiltrado();
    const ajustes = lista.filter(m => m.tipo === 'AJUSTE' || m.tipo === 'CADASTRO');
    if (!ajustes.length) {
        Util.toast('Não há ajustes/cadastros no filtro atual.', 'aviso');
        return;
    }
    if (!confirm(`Excluir ${ajustes.length} lançamento(s) de AJUSTE/CADASTRO do histórico?\n\nO saldo atual dos materiais NÃO será alterado. Entradas e saídas reais permanecem.`)) return;

    const senha = prompt('Senha de autorização para limpar os ajustes:');
    if (senha === null) return;
    const justificativa = prompt('Justificativa obrigatória para esta limpeza:');
    if (justificativa === null) return;

    const res = EstoqueDB.excluirMovimentacoes(ajustes.map(m => m.id), senha, justificativa);
    if (!res.ok) {
        Util.toast(res.erro, 'erro');
        return;
    }
    Util.toast(`${res.removidos} ajuste(s)/cadastro(s) excluído(s). Saldo atual mantido.`);
    renderizarHistorico();
    try {
        if (window.parent && window.parent !== window) {
            window.parent.postMessage({ tipo: 'estoque-atualizado', origem: 'estoque' }, '*');
        }
    } catch (_) {}
}

function limparHistoricoCompleto() {
    const total = EstoqueDB.carregar().movimentacoes.length;
    if (!total) { Util.toast('O histórico já está vazio.', 'aviso'); return; }
    if (!Util.confirmarExclusao(`as ${total} movimentações do histórico`, 'Os saldos do estoque NÃO são alterados. Recomenda-se baixar um backup antes.\n\nOs lançamentos vinculados a atividades/instalações do Quadro de Obras também serão removidos do histórico dessas atividades.')) return;

    const senha = prompt('Senha de autorização para apagar todo o histórico:');
    if (senha === null) return;
    const justificativa = prompt('Justificativa obrigatória para a limpeza total:');
    if (justificativa === null) return;

    if (!EstoqueDB.limparHistorico(senha, justificativa)) {
        Util.toast('Não foi possível apagar: senha inválida ou justificativa muito curta.', 'erro');
        return;
    }
    Util.toast('Histórico apagado. A limpeza foi registrada na auditoria.');
    renderizarHistorico();
    try {
        if (window.parent && window.parent !== window) {
            window.parent.postMessage({ tipo: 'estoque-atualizado', origem: 'estoque' }, '*');
        }
    } catch (_) {}
}


/* ============================================================
 * EXCLUSÃO AUDITADA DE LANÇAMENTOS DE TESTE (AJUSTE / CADASTRO)
 * ============================================================ */
function abrirModalExclusaoMovimentacao(id) {
    const db = EstoqueDB.carregar();
    const mov = db.movimentacoes.find(m => m.id === parseInt(id));
    if (!mov) { Util.toast('Movimentação não encontrada.', 'erro'); return; }

    document.getElementById('excMovId').value = mov.id;
    document.getElementById('excMovResumo').value =
        `#${mov.id} · ${TIPOS_MOV[mov.tipo].rotulo} · ${mov.desc} · ${Util.num(mov.qtd)} un. · ${Util.dataHora(mov.data)}`;
    document.getElementById('excMovJustificativa').value = '';
    document.getElementById('excMovSenha').value = '';

    document.getElementById('modalExclusaoMovimentacao').style.display = 'flex';
    document.getElementById('excMovJustificativa').focus();
}

function fecharModalExclusaoMovimentacao() {
    const modal = document.getElementById('modalExclusaoMovimentacao');
    if (modal) modal.style.display = 'none';
}

function confirmarExclusaoMovimentacao(event) {
    event.preventDefault();
    const id = parseInt(document.getElementById('excMovId').value);
    const justificativa = document.getElementById('excMovJustificativa').value.trim();
    const senha = document.getElementById('excMovSenha').value;

    const res = EstoqueDB.excluirMovimentacao(id, senha, justificativa);
    if (!res.ok) {
        Util.toast(res.erro, 'erro');
        return;
    }

    fecharModalExclusaoMovimentacao();
    renderizarHistorico();
    Util.toast(`Lançamento #${res.movimento.id} excluído do histórico. Justificativa registrada na auditoria.`);

    try {
        if (window.parent && window.parent !== window) {
            window.parent.postMessage({ tipo: 'estoque-atualizado', origem: 'estoque' }, '*');
        }
    } catch (_) {}
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fecharModalExclusaoMovimentacao();
});
