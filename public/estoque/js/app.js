/* ============================================================
 * UTILITÁRIOS COMPARTILHADOS ENTRE OS MÓDULOS
 * ============================================================ */
window.Util = {
    // Escapa texto antes de inserir em innerHTML (evita quebra de layout / XSS)
    esc(valor) {
        return String(valor ?? '').replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    },

    moeda(n) {
        return 'R$ ' + (Number(n) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },

    num(n) {
        return (Number(n) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
    },

    dataHora(iso) {
        const d = new Date(iso);
        return isNaN(d) ? '—' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    },

    // yyyy-mm-dd no fuso LOCAL (para filtros por data)
    dataLocalISO(iso) {
        const d = new Date(iso);
        const p = (n) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    },

    // Status do item: ok / repor / zerado
    statusItem(item) {
        if (item.qtdEstoque === 0) return { chave: 'zerado', texto: 'Sem Estoque', classe: 'badge-empty', ordem: 0 };
        if (item.qtdEstoque <= item.qtdMinima) return { chave: 'repor', texto: 'Repor', classe: 'badge-alert', ordem: 1 };
        return { chave: 'ok', texto: 'OK', classe: 'badge-ok', ordem: 2 };
    },

    // Exporta uma matriz de linhas como CSV (separador ";" e BOM para abrir certo no Excel pt-BR)
    baixarCSV(nomeArquivo, linhas) {
        const celula = (v) => {
            let s = String(v ?? '');
            // Evita injeção de fórmulas ao abrir no Excel (valores textuais iniciados por = + - @)
            if (/^[=+\-@]/.test(s) && !/^-?[\d.,]+$/.test(s)) s = "'" + s;
            return '"' + s.replace(/"/g, '""') + '"';
        };
        const csv = '﻿' + linhas.map(l => l.map(celula).join(';')).join('\r\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nomeArquivo;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    baixarBlob(nomeArquivo, blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = nomeArquivo;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
    },

    toast(mensagem, tipo = 'ok') {
        const container = document.getElementById('toastContainer');
        if (!container) return;
        const el = document.createElement('div');
        el.className = `toast toast-${tipo}`;
        el.textContent = mensagem;
        container.appendChild(el);
        setTimeout(() => {
            el.classList.add('toast-out');
            setTimeout(() => el.remove(), 300);
        }, 3200);
    },

    // Exclusão exige DUAS confirmações seguidas
    confirmarExclusao(alvo, detalhe = '') {
        if (!confirm(`Excluir ${alvo}?${detalhe ? '\n\n' + detalhe : ''}`)) return false;
        return confirm(`⚠ CONFIRMAÇÃO FINAL\n\nTem certeza que deseja excluir DEFINITIVAMENTE:\n${alvo}\n\nEsta ação não pode ser desfeita.`);
    },

    hojeArquivo() {
        return Util.dataLocalISO(new Date().toISOString());
    }
};

/* ============================================================
 * ROTEADOR DE MÓDULOS
 * ============================================================ */
window.AppRouter = {
    moduloAtual: null,
    scriptsCarregados: new Set(),
    _token: 0,

    async inicializar() {
        document.getElementById('lblVersaoSchema').innerText = CURRENT_SCHEMA_VERSION;
        await EstoqueDB.inicializar();
        this.atualizarContadorCotacao();
        await this.navegarPara('estoque');
    },

    // Mostra no menu a quantidade de itens já adicionados à lista de cotação
    atualizarContadorCotacao() {
        const badge = document.getElementById('navCotBadge');
        if (!badge) return;
        try {
            const total = EstoqueDB.contarItensCotacao();
            badge.textContent = total;
            badge.style.display = total ? 'inline-flex' : 'none';
        } catch (_) { /* base ainda não carregada */ }
    },

    async navegarPara(moduloId) {
        // Sem early-return: clicar no módulo atual recarrega a tela
        // (ex.: "Cadastrar Material" enquanto edita um item volta ao formulário limpo)
        const token = ++this._token;

        document.querySelectorAll('.nav-btn').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-module') === moduloId);
        });

        const container = document.getElementById('moduleContent');

        try {
            // Templates embutidos: funcionam também quando a aplicação é aberta por file://.
            // O fetch permanece como reserva para versões antigas do pacote.
            let htmlContent = window.MODULOS_HTML && window.MODULOS_HTML[moduloId];
            if (!htmlContent) {
                const responseHtml = await fetch(`modules/${moduloId}.html`);
                if (!responseHtml.ok) throw new Error(`Não foi possível carregar HTML do módulo ${moduloId}`);
                htmlContent = await responseHtml.text();
            }
            if (token !== this._token) return; // o usuário já navegou para outro módulo

            if (!this.scriptsCarregados.has(moduloId)) {
                await this.carregarScript(`modules/${moduloId}.js`);
                this.scriptsCarregados.add(moduloId);
                if (token !== this._token) return;
            }

            container.innerHTML = htmlContent;
            this.moduloAtual = moduloId;
            this.atualizarContadorCotacao();

            const initFunctionName = `initModule_${moduloId}`;
            if (typeof window[initFunctionName] === 'function') {
                window[initFunctionName]();
            }
        } catch (err) {
            console.error(`Erro ao carregar módulo [${moduloId}]:`, err);
            if (token !== this._token) return;
            const aviso = location.protocol === 'file:'
                ? ' Este sistema precisa ser aberto por um servidor local (ex.: "python -m http.server" ou extensão Live Server), não direto pelo arquivo.'
                : '';
            container.innerHTML = `<div class="card-panel"><h2 class="card-title">Erro ao carregar módulo</h2><p class="card-sub">${Util.esc(err.message)}${aviso}</p></div>`;
        }
    },

    // Reexecuta a renderização do módulo visível (chamado após movimentações pelo modal)
    atualizarAtual() {
        const fn = window[`refresh_${this.moduloAtual}`];
        if (typeof fn === 'function') fn();
    },

    carregarScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src;
            script.onload = () => resolve();
            script.onerror = () => reject(new Error(`Falha ao carregar o script: ${src}`));
            document.body.appendChild(script);
        });
    }
};

/* ============================================================
 * ATALHO: ADICIONAR MATERIAL À LISTA DE COTAÇÃO
 * ============================================================ */
window.adicionarMaterialAoCotacao = function (id) {
    const res = EstoqueDB.adicionarItemCotacao(id);
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }
    AppRouter.atualizarContadorCotacao();
    const total = EstoqueDB.contarItensCotacao();
    Util.toast(`Material adicionado à lista de cotação (${total} item(ns) na lista).`);

    // Se a tela de cotação já estiver aberta, atualiza na hora
    if (AppRouter.moduloAtual === 'cotacao' && typeof window.refresh_cotacao === 'function') {
        window.refresh_cotacao();
    }
};

/* ============================================================
 * MODAL DE MOVIMENTAÇÃO
 * ============================================================ */
function abrirModalMovimentacao(id) {
    const db = EstoqueDB.carregar();
    const item = db.materiais.find(m => m.id === id);
    if (!item) return;

    document.getElementById('modalMaterialId').value = item.id;
    document.getElementById('modalMaterialDesc').value = `#${item.id} - ${item.desc} (Atual: ${Util.num(item.qtdEstoque)} ${item.un})`;
    document.getElementById('modalTipoOperacao').value = "ENTRADA";
    document.getElementById('modalQtd').value = "";
    document.getElementById('modalObs').value = "";
    atualizarLabelQtdModal();

    document.getElementById('modalMovimentacao').style.display = "flex";
    document.getElementById('modalQtd').focus();
}

function fecharModalMovimentacao() {
    document.getElementById('modalMovimentacao').style.display = "none";
}

function atualizarLabelQtdModal() {
    const tipo = document.getElementById('modalTipoOperacao').value;
    document.getElementById('lblModalQtd').innerText = tipo === "AJUSTE" ? "Novo Saldo Exato" : "Quantidade";
    atualizarPreviewModal();
}

// Mostra o saldo resultante antes de confirmar
function atualizarPreviewModal() {
    const preview = document.getElementById('modalPreview');
    const id = parseInt(document.getElementById('modalMaterialId').value);
    const tipo = document.getElementById('modalTipoOperacao').value;
    const val = parseFloat(document.getElementById('modalQtd').value);
    const item = EstoqueDB.carregar().materiais.find(m => m.id === id);

    preview.className = 'modal-preview';
    if (!item || !Number.isFinite(val)) { preview.textContent = ''; return; }

    let novo;
    if (tipo === 'ENTRADA') novo = item.qtdEstoque + val;
    else if (tipo === 'SAIDA') novo = item.qtdEstoque - val;
    else novo = val;
    novo = EstoqueDB.arredondar(novo);

    if (novo < 0) {
        preview.textContent = `Estoque insuficiente: saldo atual é ${Util.num(item.qtdEstoque)} ${item.un}.`;
        preview.classList.add('preview-erro');
    } else {
        preview.textContent = `Saldo após a operação: ${Util.num(novo)} ${item.un}`;
    }
}

function confirmarMovimentacaoModal(event) {
    event.preventDefault();
    const id = parseInt(document.getElementById('modalMaterialId').value);
    const tipo = document.getElementById('modalTipoOperacao').value;
    const val = parseFloat(document.getElementById('modalQtd').value);
    const obs = document.getElementById('modalObs').value.trim();

    const res = EstoqueDB.movimentar(id, tipo, val, obs);
    if (!res.ok) {
        Util.toast(res.erro, 'erro');
        return;
    }

    fecharModalMovimentacao();
    Util.toast(`Saldo atualizado: ${Util.num(res.anterior)} → ${Util.num(res.novo)} ${res.item.un}`);
    AppRouter.atualizarAtual();
}

// Fecha o modal com ESC ou clicando fora da caixa
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fecharModalMovimentacao();
});
document.addEventListener('mousedown', (e) => {
    if (e.target.id === 'modalMovimentacao') fecharModalMovimentacao();
});

/* ============================================================
 * INTEGRAÇÃO COM O QUADRO DE OBRAS (iframe / outra aba)
 * O Quadro grava movimentações vinculadas a uma atividade; ao terminar,
 * avisa este módulo para recarregar saldos e histórico sem recarregar a página.
 * ============================================================ */
window.addEventListener('message', (evento) => {
    const dados = evento && evento.data;
    if (!dados || dados.tipo !== 'estoque-atualizado') return;
    try {
        AppRouter.atualizarContadorCotacao();
        AppRouter.atualizarAtual();
        const db = EstoqueDB.carregar();
        const total = db.movimentacoes.length;
        Util.toast(`Estoque atualizado pelo Quadro de Obras (${total} lançamento(s) no histórico).`);
    } catch (erro) {
        console.warn('Não foi possível atualizar o módulo de estoque:', erro);
    }
});

// Outra aba/iframe alterou o localStorage: mantém a tela coerente.
window.addEventListener('storage', (evento) => {
    if (evento.key !== STORAGE_KEY || !evento.newValue) return;
    try {
        AppRouter.atualizarContadorCotacao();
        AppRouter.atualizarAtual();
    } catch (erro) {
        console.warn('Falha ao sincronizar estoque entre abas:', erro);
    }
});

window.onload = () => window.AppRouter.inicializar();
