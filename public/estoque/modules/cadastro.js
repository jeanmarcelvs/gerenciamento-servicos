function initModule_cadastro() {
    popularSelectsCadastro();
    renderizarCategorias();
    renderizarUnidades();
    limparFormularioCategoria();
    limparFormularioUnidade();
    if (EstoqueDB.itemParaEdicao) {
        preencherFormularioEdicao(EstoqueDB.itemParaEdicao);
        EstoqueDB.itemParaEdicao = null;
    } else {
        limparFormularioCadastro();
    }
    abrirAbaCadastro('material');
}

/* ============================================================
 * ABAS
 * ============================================================ */
function abrirAbaCadastro(aba) {
    const mapa = { material: 'abaMaterial', categorias: 'abaCategorias', unidades: 'abaUnidades' };
    Object.entries(mapa).forEach(([nome, id]) => {
        document.getElementById(id).style.display = nome === aba ? 'block' : 'none';
    });
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === aba));
}

/* ============================================================
 * MATERIAL
 * ============================================================ */
// Preenche os selects com os cadastros do localStorage, preservando a seleção atual
function popularSelectsCadastro() {
    const db = EstoqueDB.carregar();
    const selCat = document.getElementById('categoria');
    const selUn = document.getElementById('unidade');
    const catAtual = selCat.value;
    const unAtual = selUn.value;

    const cats = [...db.categorias].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    selCat.innerHTML = '<option value="">' + (cats.length ? 'Selecione a categoria...' : 'Nenhuma categoria cadastrada') + '</option>' +
        cats.map(c => `<option value="${Util.esc(c)}">${Util.esc(c)}</option>`).join('');
    selUn.innerHTML = '<option value="">' + (db.unidades.length ? 'Selecione a unidade...' : 'Nenhuma unidade cadastrada') + '</option>' +
        db.unidades.map(u => `<option value="${Util.esc(u.sigla)}">${Util.esc(u.sigla)} (${Util.esc(u.nome)})</option>`).join('');

    if (cats.includes(catAtual)) selCat.value = catAtual;
    if (unAtual) selecionarUnidadeNoFormulario(unAtual);
}

/* Seleciona a unidade no formulário preservando o valor atual. Se a sigla não
 * existir em db.unidades, acrescenta uma opção temporária explícita
 * "X (não cadastrada)" — nunca deixa o select no placeholder silenciosamente. */
function selecionarUnidadeNoFormulario(un) {
    const sel = document.getElementById('unidade');
    if (!sel) return;
    const alvo = String(un == null ? '' : un).trim().toUpperCase();
    if (!alvo) {
        sel.value = '';
        atualizarAvisoUnidadeCadastro('');
        return;
    }
    let cadastrada = false;
    try {
        cadastrada = (EstoqueDB.carregar().unidades || []).some(u => String(u.sigla || '').toUpperCase() === alvo);
    } catch (_) { cadastrada = false; }
    let existeOpcao = false;
    if (sel.options && typeof sel.options.length === 'number') {
        existeOpcao = Array.prototype.some.call(sel.options, o => String(o.value).toUpperCase() === alvo);
    }
    if (!existeOpcao) {
        const opt = document.createElement('option');
        opt.value = alvo;
        opt.textContent = `${alvo} (não cadastrada)`;
        opt.setAttribute('data-unidade-temporaria', '1');
        sel.appendChild(opt);
    }
    sel.value = alvo;
    // Se não havia opção, alguns ambientes de teste não refletem o value; garante a seleção.
    if (String(sel.value).toUpperCase() !== alvo && sel.options) {
        Array.prototype.forEach.call(sel.options, o => { o.selected = String(o.value).toUpperCase() === alvo; });
    }
    atualizarAvisoUnidadeCadastro(alvo, !cadastrada);
}

function atualizarAvisoUnidadeCadastro(un, naoCadastrada) {
    const sel = document.getElementById('unidade');
    if (!sel) return;
    let aviso = document.getElementById('avisoUnidadeNaoCadastrada');
    const alvo = String(un == null ? '' : un).trim().toUpperCase();
    const mostrar = !!alvo && naoCadastrada === true;
    if (!mostrar) {
        if (aviso) { aviso.style.display = 'none'; aviso.textContent = ''; }
        return;
    }
    if (!aviso) {
        aviso = document.createElement('div');
        aviso.id = 'avisoUnidadeNaoCadastrada';
        aviso.className = 'nf-item-aviso nf-item-aviso-unidade';
        aviso.style.marginTop = '4px';
        if (sel.parentNode && sel.parentNode.insertBefore) {
            sel.parentNode.insertBefore(aviso, sel.nextSibling);
        }
    }
    aviso.style.display = 'block';
    aviso.textContent = `A unidade "${alvo}" não está cadastrada em Unidades de medida. Cadastre-a ou escolha outra unidade; salvar assim exigirá confirmação.`;
}

function preencherFormularioEdicao(item) {
    document.getElementById('materialId').value = item.id;
    document.getElementById('descricao').value = item.desc;
    const campoOriginal = document.getElementById('descricaoOriginal');
    if (campoOriginal) campoOriginal.value = item.descricaoOriginal || '';
    renderizarHistoricoDescricoesMaterial(item);
    document.getElementById('categoria').value = item.categoria;
    selecionarUnidadeNoFormulario(item.un);
    document.getElementById('precoUnitario').value = item.precoUnitario;
    renderizarCustoMedioMaterial(item);
    const resumoCusto = typeof EstoqueDB.obterResumoCustoMaterial === 'function' ? EstoqueDB.obterResumoCustoMaterial(item.id) : null;
    const campoPreco = document.getElementById('precoUnitario');
    if (campoPreco) {
        const somenteLeitura = !!(resumoCusto && !resumoCusto.semCamadas && resumoCusto.fornecedores.length);
        campoPreco.readOnly = somenteLeitura;
        campoPreco.style.background = somenteLeitura ? '#f1f5f9' : '';
        campoPreco.title = somenteLeitura ? 'Preço definido pelo custo médio das camadas de compra.' : '';
        if (somenteLeitura && resumoCusto) campoPreco.value = resumoCusto.custoMedio;
    }
    document.getElementById('qtdEstoque').value = item.qtdEstoque;
    document.getElementById('qtdMinima').value = item.qtdMinima;

    document.getElementById('formTitle').innerText = `Editar Material #${item.id}`;
    document.getElementById('formSub').innerText = 'Este cadastro altera apenas os dados do material. O saldo é movimentado exclusivamente pelo botão “Movimentar estoque”. O estoque mínimo pode ser ajustado aqui.';
    document.getElementById('lblQtdEstoque').innerText = 'Saldo Atual (somente leitura)';
    document.getElementById('btnSalvar').innerText = "Atualizar Material";
    document.getElementById('btnCancelar').style.display = "inline-flex";
    const btnMov = document.getElementById('btnMovimentarCadastro');
    if (btnMov) { btnMov.style.display = 'inline-flex'; btnMov.dataset.materialId = item.id; }
}

function salvarMaterialCadastro(event) {
    event.preventDefault();
    const idRaw = document.getElementById('materialId').value;
    const id = idRaw ? parseInt(idRaw) : null;

    const dados = {
        id,
        desc: document.getElementById('descricao').value.trim(),
        descricaoOriginal: document.getElementById('descricaoOriginal') ? document.getElementById('descricaoOriginal').value.trim() : '',
        categoria: document.getElementById('categoria').value,
        un: String(document.getElementById('unidade').value || '').trim().toUpperCase(),
        precoUnitario: parseFloat(document.getElementById('precoUnitario').value),
        qtdMinima: parseFloat(document.getElementById('qtdMinima').value)
    };

    if (!dados.un) {
        Util.toast('Selecione a unidade de medida que será usada na movimentação do material.', 'erro');
        return;
    }

    const dbAtual = EstoqueDB.carregar();
    if (!(dbAtual.unidades || []).some(u => String(u.sigla || '').toUpperCase() === dados.un)) {
        const confirmar = confirm(`A unidade "${dados.un}" não está cadastrada em Unidades de medida.\n\nDeseja cadastrá-la agora e salvar o material com essa unidade de movimentação?`);
        if (!confirmar) {
            Util.toast(`Cadastre a unidade "${dados.un}" em Unidades de medida ou escolha uma unidade existente.`, 'erro');
            return;
        }
        const resUnidade = EstoqueDB.adicionarUnidade(dados.un, dados.un);
        if (!resUnidade.ok) {
            Util.toast(resUnidade.erro, 'erro');
            return;
        }
        popularSelectsCadastro();
        selecionarUnidadeNoFormulario(dados.un);
    }

    if (EstoqueDB.existeDescricao(dados.desc, id)) {
        if (!confirm(`Já existe um material com a descrição "${dados.desc}".\n\nDeseja salvar mesmo assim?`)) return;
    }

    const res = EstoqueDB.salvarMaterial(dados);
    if (!res.ok) {
        Util.toast(res.erro, 'erro');
        return;
    }

    Util.toast(res.novo ? `Material #${res.id} cadastrado.` : `Material #${res.id} atualizado.`);
    AppRouter.navegarPara('estoque');
}

function cancelarEdicaoCadastro() {
    limparFormularioCadastro();
    AppRouter.navegarPara('estoque');
}

function limparFormularioCadastro() {
    const form = document.getElementById('materialForm');
    if (form) form.reset();
    document.getElementById('materialId').value = "";
    const campoOriginal = document.getElementById('descricaoOriginal');
    if (campoOriginal) campoOriginal.value = '';
    const hist = document.getElementById('historicoDescricoesMaterial');
    if (hist) { hist.style.display = 'none'; hist.innerHTML = ''; }
    document.getElementById('formTitle').innerText = "Cadastrar Novo Material";
    document.getElementById('formSub').innerText = "O cadastro não altera o saldo. Entradas, saídas e ajustes são feitos exclusivamente em “Movimentar”. O estoque mínimo permanece configurável aqui.";
    document.getElementById('lblQtdEstoque').innerText = "Saldo Atual (somente leitura)";
    const qtd = document.getElementById('qtdEstoque');
    if (qtd) qtd.value = 0;
    const campoPreco = document.getElementById('precoUnitario');
    if (campoPreco) { campoPreco.readOnly = false; campoPreco.style.background = ''; campoPreco.title = ''; }
    const caixaCusto = document.getElementById('custoMedioMaterialBox');
    if (caixaCusto) { caixaCusto.style.display = 'none'; caixaCusto.innerHTML = ''; }
    const btnMov = document.getElementById('btnMovimentarCadastro');
    if (btnMov) { btnMov.style.display = 'none'; btnMov.removeAttribute('data-material-id'); }
    document.getElementById('btnSalvar').innerText = "Salvar no Estoque";
    document.getElementById('btnCancelar').style.display = "none";
}

/* =====================================================================
 * Custo médio por camadas (v7)
 * ---------------------------------------------------------------------
 * Mostra custo médio das camadas válidas, último custo, custo de reposição,
 * ciclo atual e o histórico expansível por fornecedor. Deixa explícito que
 * o preço do catálogo É o custo médio calculado.
 * ===================================================================== */
function renderizarCustoMedioMaterial(item) {
    const caixa = document.getElementById('custoMedioMaterialBox');
    if (!caixa) return;
    if (!item || !item.id) { caixa.style.display = 'none'; caixa.innerHTML = ''; return; }
    const resumo = typeof EstoqueDB.obterResumoCustoMaterial === 'function'
        ? EstoqueDB.obterResumoCustoMaterial(item.id)
        : null;
    if (!resumo) { caixa.style.display = 'none'; caixa.innerHTML = ''; return; }
    const fornecedores = resumo.fornecedores || [];
    const variacao = resumo.ultimoCusto > 0 && resumo.custoMedio > 0
        ? ((resumo.custoMedio - resumo.ultimoCusto) / resumo.ultimoCusto) * 100
        : null;
    caixa.style.display = 'block';
    caixa.innerHTML = `
        <div class="custo-camadas">
            <div class="custo-camadas-head">
                <div>
                    <span class="custo-camadas-eyebrow">Formação de preço · camadas</span>
                    <strong>Custo médio por camadas</strong>
                    <p>O preço do catálogo é a média ponderada pela <b>quantidade restante</b> de cada entrada. Camada consumida tem peso zero; acima de ${resumo.validadeDias} dias também. O ciclo ${resumo.ciclo} ${resumo.cicloFechadoEm ? 'está fechado (saldo zerado)' : 'está aberto'}.</p>
                </div>
                <div class="custo-camadas-nums">
                    <div class="custo-num-main"><span>Custo médio (camadas)</span><strong>${Util.moeda(resumo.custoMedio)}</strong></div>
                    <div><span>Último custo</span><strong>${Util.moeda(resumo.ultimoCusto)}</strong></div>
                    <div><span>Custo de reposição</span><strong>${Util.moeda(resumo.custoReposicao)}</strong></div>
                    <div><span>Variação</span><strong class="${variacao == null ? '' : variacao > 0 ? 'custo-var-up' : 'custo-var-down'}">${variacao == null ? '—' : (variacao > 0 ? '+' : '') + variacao.toFixed(1).replace('.', ',') + '%'}</strong></div>
                </div>
            </div>
            <div class="custo-camadas-meta">
                <span><b>Ciclo atual:</b> ${resumo.ciclo} · ${resumo.camadasAtivas} camada(s) com saldo</span>
                ${resumo.camadasVencidas ? `<span class="custo-aviso"><i class="fa-solid fa-clock"></i> ${resumo.camadasVencidas} camada(s) acima de ${resumo.validadeDias} dias (peso zero, mantidas no histórico)</span>` : ''}
                ${resumo.ultimaData ? `<span>Última compra: ${Util.esc(String(resumo.ultimaData).slice(0,10))}${resumo.ultimaNF ? ' · NF/documento ' + Util.esc(resumo.ultimaNF) : ''}</span>` : '<span>Sem compra por nota registrada.</span>'}
            </div>
            <details class="custo-camadas-fornecedores" ${fornecedores.length ? '' : 'open'}>
                <summary>Por fornecedor (${fornecedores.length})</summary>
                ${fornecedores.length ? fornecedores.map(f => `
                    <div class="custo-forn">
                        <div class="custo-forn-name"><strong>${Util.esc(f.fornecedorNome)}</strong><small>${f.ultimaNF ? 'Última NF ' + Util.esc(f.ultimaNF) : 'Sem NF'}${f.ultimaData ? ' · ' + Util.esc(String(f.ultimaData).slice(0,10)) : ''}</small></div>
                        <div class="custo-forn-nums">
                            <span>Último <b>${Util.moeda(f.ultimoPreco)}</b></span>
                            <span>Médio <b>${Util.moeda(f.precoMedio)}</b></span>
                            <span>Comprado <b>${Util.num(f.quantidade)}</b></span>
                            <span>Restante <b>${Util.num(f.quantidadeRestante)}</b></span>
                        </div>
                        ${f.descricoes && f.descricoes.length ? `<div class="custo-forn-desc">${f.descricoes.map(d => `<span>${Util.esc(d)}</span>`).join('')}</div>` : ''}
                    </div>`).join('') : '<p class="custo-vazio">Sem compras com fornecedor. Ajustes de saldo não criam fornecedor e não distorcem a média.</p>'}
            </details>
            <p class="custo-camadas-regra"><i class="fa-solid fa-circle-info"></i> Saídas consomem FIFO (mais antiga primeiro). Ao zerar o saldo o ciclo fecha; a próxima entrada começa um novo ciclo e as camadas antigas deixam de pesar.</p>
        </div>`;
}

/* Histórico de descrições de nota de entrada exibido na edição do material.
 * Agrupado por fornecedor; cada registro mostra código, documento, data,
 * origem e revisão. Cada item pode ser removido com confirmação explícita. */
function renderizarHistoricoDescricoesMaterial(item) {
    const caixa = document.getElementById('historicoDescricoesMaterial');
    if (!caixa) return;
    if (!item || !item.id) {
        caixa.style.display = 'none';
        caixa.innerHTML = '';
        return;
    }
    const grupos = typeof EstoqueDB.obterDescricoesOriginaisPorFornecedor === 'function'
        ? EstoqueDB.obterDescricoesOriginaisPorFornecedor(item.id)
        : [];
    const historico = grupos.reduce((soma, g) => soma + g.registros.length, 0);
    if (!historico) {
        caixa.style.display = 'none';
        caixa.innerHTML = '';
        return;
    }
    const rotulo = { nota_fiscal: 'NF', orcamento: 'Orçamento', pedido: 'Pedido', documento: 'Documento', manual: 'Manual', manual_revisado: 'Revisado' };
    caixa.style.display = 'block';
    caixa.innerHTML = `<details open><summary style="cursor:pointer;font-size:11px;color:#334155;">Histórico de descrições de nota de entrada por fornecedor (${historico})</summary>
        ${grupos.map(g => `<div class="hist-fornecedor-grupo">
            <strong class="hist-fornecedor-nome">${Util.esc(g.fornecedor)}</strong>
            <ul style="margin:4px 0 8px 16px;padding:0;font-size:11px;color:#475569;">${g.registros.slice().reverse().map(r => {
                const partes = [rotulo[r.origem] || r.origem || '', r.documentoNumero ? 'Nº ' + r.documentoNumero : '', r.data || ''].filter(Boolean).join(' · ');
                const suspeita = typeof EstoqueDB.avaliarDescricaoOriginal === 'function' && !EstoqueDB.avaliarDescricaoOriginal(r.texto).confiavel;
                const revisada = r.revisado === true || r.origem === 'manual_revisado';
                const reconhecido = r.textoReconhecido && r.textoReconhecido !== r.texto
                    ? `<small style="color:#94a3b8;display:block;">Reconhecido: ${Util.esc(r.textoReconhecido)}</small>` : '';
                return `<li style="margin-bottom:4px;color:${suspeita ? '#b91c1c' : '#475569'};">
                    ${suspeita ? '⚠ ' : ''}${Util.esc(r.texto)}${revisada ? ' <span class="nf-tag-revisada">revisada</span>' : ''}
                    ${r.codigo ? `<small style="color:#334155;"> · Cód. ${Util.esc(r.codigo)}</small>` : ''}
                    ${partes ? ` <small style="color:#64748b;">— ${Util.esc(partes)}</small>` : ''}
                    <button type="button" class="link-btn" style="font-size:10px;color:#b91c1c;margin-left:4px;"
                        data-material="${item.id}" data-chave="${Util.esc(r.id || '')}"
                        onclick="removerDescricaoHistoricoMaterial(this.dataset.material, this.dataset.chave)">Remover</button>
                    ${reconhecido}</li>`;
            }).join('')}</ul>
        </div>`).join('')}</details>`;
}

/* Remoção manual de uma descrição do histórico. Sempre pede confirmação e
 * nunca toca em saldo, preço ou movimentações. */
function removerDescricaoHistoricoMaterial(materialId, chave) {
    if (!materialId || !chave) return;
    if (!confirm('Remover esta descrição de nota de entrada do histórico?\n\nEsta ação não altera o saldo nem as movimentações do estoque.')) return;
    const res = typeof EstoqueDB.removerDescricaoOriginal === 'function'
        ? EstoqueDB.removerDescricaoOriginal(materialId, chave)
        : { ok: false, erro: 'Recurso indisponível nesta versão.' };
    if (!res.ok) {
        Util.toast(res.erro || 'Não foi possível remover a descrição.', 'erro');
        return;
    }
    Util.toast('Descrição de nota de entrada removida do histórico.');
    const item = EstoqueDB.carregar().materiais.find(m => m.id === parseInt(materialId));
    renderizarHistoricoDescricoesMaterial(item || null);
    const campoOriginal = document.getElementById('descricaoOriginal');
    if (campoOriginal && item) campoOriginal.value = item.descricaoOriginal || '';
}

/* ============================================================
 * CATEGORIAS
 * ============================================================ */
function renderizarCategorias() {
    const tbody = document.getElementById('corpoTabelaCategorias');
    if (!tbody) return;
    const db = EstoqueDB.carregar();
    const cats = [...db.categorias].sort((a, b) => a.localeCompare(b, 'pt-BR'));

    if (!cats.length) {
        tbody.innerHTML = `<tr class="empty-row"><td colspan="3">Nenhuma categoria cadastrada.</td></tr>`;
        return;
    }

    tbody.innerHTML = cats.map((nome, i) => `
        <tr>
            <td data-label="Categoria"><strong>${Util.esc(nome)}</strong></td>
            <td data-label="Materiais" class="text-center">${EstoqueDB.contarUsoCategoria(db, nome)}</td>
            <td data-label="Ações" class="text-center" style="white-space: nowrap;">
                <button class="btn-action btn-secondary btn-sm" data-i="${i}" onclick="editarCategoria(this.dataset.nome)" data-nome="${Util.esc(nome)}">Renomear</button>
                <button class="btn-action btn-danger btn-sm" onclick="excluirCategoria(this.dataset.nome)" data-nome="${Util.esc(nome)}">Excluir</button>
            </td>
        </tr>
    `).join('');
}

function salvarCategoria(event) {
    event.preventDefault();
    const original = document.getElementById('catOriginal').value;
    const nome = document.getElementById('catNome').value;

    const res = original ? EstoqueDB.renomearCategoria(original, nome) : EstoqueDB.adicionarCategoria(nome);
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }

    Util.toast(original ? 'Categoria renomeada.' : 'Categoria cadastrada.');
    limparFormularioCategoria();
    renderizarCategorias();
    popularSelectsCadastro();
}

function editarCategoria(nome) {
    document.getElementById('catOriginal').value = nome;
    document.getElementById('catNome').value = nome;
    document.getElementById('catTitle').innerText = `Renomear Categoria "${nome}"`;
    document.getElementById('btnSalvarCat').innerText = 'Salvar Alteração';
    document.getElementById('btnCancelarCat').style.display = 'inline-flex';
    document.getElementById('catNome').focus();
}

function excluirCategoria(nome) {
    const db = EstoqueDB.carregar();
    const uso = EstoqueDB.contarUsoCategoria(db, nome);
    if (uso > 0) {
        Util.toast(`A categoria "${nome}" está em uso por ${uso} material(is). Mude a categoria deles antes de excluir.`, 'erro');
        return;
    }
    if (!Util.confirmarExclusao(`a categoria "${nome}"`)) return;

    const res = EstoqueDB.excluirCategoria(nome);
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }
    Util.toast('Categoria excluída.');
    limparFormularioCategoria();
    renderizarCategorias();
    popularSelectsCadastro();
}

function limparFormularioCategoria() {
    document.getElementById('catOriginal').value = '';
    document.getElementById('catNome').value = '';
    document.getElementById('catTitle').innerText = 'Cadastrar Nova Categoria';
    document.getElementById('btnSalvarCat').innerText = 'Adicionar Categoria';
    document.getElementById('btnCancelarCat').style.display = 'none';
}

/* ============================================================
 * UNIDADES DE MEDIDA
 * ============================================================ */
function renderizarUnidades() {
    const tbody = document.getElementById('corpoTabelaUnidades');
    if (!tbody) return;
    const db = EstoqueDB.carregar();

    if (!db.unidades.length) {
        tbody.innerHTML = `<tr class="empty-row"><td colspan="4">Nenhuma unidade cadastrada.</td></tr>`;
        return;
    }

    tbody.innerHTML = db.unidades.map(u => `
        <tr>
            <td data-label="Sigla"><strong>${Util.esc(u.sigla)}</strong></td>
            <td data-label="Nome">${Util.esc(u.nome)}</td>
            <td data-label="Materiais" class="text-center">${EstoqueDB.contarUsoUnidade(db, u.sigla)}</td>
            <td class="text-center" style="white-space: nowrap;">
                <button class="btn-action btn-secondary btn-sm" onclick="editarUnidade(this.dataset.sigla)" data-sigla="${Util.esc(u.sigla)}">Editar</button>
                <button class="btn-action btn-danger btn-sm" onclick="excluirUnidade(this.dataset.sigla)" data-sigla="${Util.esc(u.sigla)}">Excluir</button>
            </td>
        </tr>
    `).join('');
}

function salvarUnidade(event) {
    event.preventDefault();
    const original = document.getElementById('unOriginal').value;
    const sigla = document.getElementById('unSigla').value;
    const nome = document.getElementById('unNome').value;

    const res = original ? EstoqueDB.editarUnidade(original, sigla, nome) : EstoqueDB.adicionarUnidade(sigla, nome);
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }

    Util.toast(original ? 'Unidade atualizada.' : 'Unidade cadastrada.');
    limparFormularioUnidade();
    renderizarUnidades();
    popularSelectsCadastro();
}

function editarUnidade(sigla) {
    const un = EstoqueDB.carregar().unidades.find(u => u.sigla === sigla);
    if (!un) return;
    document.getElementById('unOriginal').value = un.sigla;
    document.getElementById('unSigla').value = un.sigla;
    document.getElementById('unNome').value = un.nome;
    document.getElementById('unTitle').innerText = `Editar Unidade "${un.sigla}"`;
    document.getElementById('btnSalvarUn').innerText = 'Salvar Alteração';
    document.getElementById('btnCancelarUn').style.display = 'inline-flex';
    document.getElementById('unNome').focus();
}

function excluirUnidade(sigla) {
    const db = EstoqueDB.carregar();
    const uso = EstoqueDB.contarUsoUnidade(db, sigla);
    if (uso > 0) {
        Util.toast(`A unidade "${sigla}" está em uso por ${uso} material(is). Mude a unidade deles antes de excluir.`, 'erro');
        return;
    }
    if (!Util.confirmarExclusao(`a unidade de medida "${sigla}"`)) return;

    const res = EstoqueDB.excluirUnidade(sigla);
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }
    Util.toast('Unidade excluída.');
    limparFormularioUnidade();
    renderizarUnidades();
    popularSelectsCadastro();
}

function limparFormularioUnidade() {
    document.getElementById('unOriginal').value = '';
    document.getElementById('unSigla').value = '';
    document.getElementById('unNome').value = '';
    document.getElementById('unTitle').innerText = 'Cadastrar Nova Unidade de Medida';
    document.getElementById('btnSalvarUn').innerText = 'Adicionar Unidade';
    document.getElementById('btnCancelarUn').style.display = 'none';
}


/* O cadastro não movimenta mais o saldo. Este atalho leva ao modal de movimentação. */
function movimentarMaterialDoCadastro() {
    const btn = document.getElementById('btnMovimentarCadastro');
    const id = btn ? parseInt(btn.dataset.materialId) : 0;
    if (!id) { Util.toast('Salve o material primeiro; para um novo material, use a aba Estoque.', 'aviso'); return; }
    abrirModalMovimentacao(id);
}
