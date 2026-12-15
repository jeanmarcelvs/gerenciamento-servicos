/* =====================================================================
 * js/controlador/reset-estoque.js
 * Controlador — reset seguro das movimentações de estoque (D1 + local)
 * ---------------------------------------------------------------------
 * O que apaga:
 *   • todo o histórico de movimentações (entradas, saídas, ajustes,
 *     acertos, cadastros, exclusões — inclusive as de clientes/atividades);
 *   • as camadas de custo;
 *   • zera a quantidade em estoque de todos os materiais.
 *
 * O que preserva:
 *   • clientes, tarefas, históricos, observações, status e posições no
 *     Kanban/Gantt/listas;
 *   • cadastro de materiais (descrição, preço, mínimo, categoria, unidade),
 *     fornecedores, preços de fornecedor, categorias, unidades e cotação.
 *
 * Segurança:
 *   • o D1 é limpo primeiro, por uma rota que confere a senha no servidor;
 *   • o navegador só é limpo depois que o servidor confirma;
 *   • exige frase de confirmação + justificativa + senha.
 * ===================================================================== */
Object.assign(Controlador, (() => {
  'use strict';
  const estado = Estado;

  const FRASE = 'ZERAR ESTOQUE';
  let executando = false;

  function baseLocal() {
    return window.EstoqueDB && typeof window.EstoqueDB.carregar === 'function'
      ? window.EstoqueDB.carregar()
      : null;
  }

  function elemento(id) {
    return document.getElementById(id);
  }

  function mostrarErro(mensagem) {
    const alvo = elemento('reset-stock-error');
    if (!alvo) return;
    alvo.textContent = mensagem || '';
    alvo.classList.toggle('hidden', !mensagem);
  }

  function avisarModuloEstoque() {
    try {
      const frame = elemento('stock-frame');
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage({ tipo: 'estoque-atualizado' }, '*');
      }
    } catch (_) { /* iframe ausente */ }
  }

  /* ---------------- Abertura / prévia ---------------- */
  async function abrirModalResetEstoque() {
    const modal = elemento('modal-reset-stock');
    if (!modal) return;

    elemento('reset-stock-phrase').value = '';
    elemento('reset-stock-justification').value = '';
    elemento('reset-stock-password').value = '';
    elemento('reset-stock-confirm').disabled = false;
    mostrarErro('');

    const resumo = elemento('reset-stock-summary');
    if (resumo) resumo.innerHTML = '<p class="text-xs text-zinc-500">Consultando o D1…</p>';
    modal.classList.remove('hidden');

    try {
      const previa = await window.ApiD1.requisicao('/estoque/reset-movimentacoes');
      if (resumo) {
        resumo.innerHTML = `
          <div class="flex items-center justify-between gap-2"><span class="text-zinc-600">Movimentações no D1</span><strong class="font-mono text-zinc-900">${Number(previa.movimentacoes || 0).toLocaleString('pt-BR')}</strong></div>
          <div class="flex items-center justify-between gap-2"><span class="text-zinc-600">Camadas de custo</span><strong class="font-mono text-zinc-900">${Number(previa.camadas || 0).toLocaleString('pt-BR')}</strong></div>
          <div class="flex items-center justify-between gap-2"><span class="text-zinc-600">Produtos/materiais cadastrados (preservados)</span><strong class="font-mono text-zinc-900">${Number(previa.materiais || 0).toLocaleString('pt-BR')}</strong></div>
          <div class="flex items-center justify-between gap-2"><span class="text-zinc-600">Produtos com saldo (saldo zerado, cadastro mantido)</span><strong class="font-mono text-rose-700">${Number(previa.materiaisComSaldo || 0).toLocaleString('pt-BR')}</strong></div>
          ${previa.ultimoReset ? `<p class="text-[11px] text-zinc-500 pt-1">Último reset: ${String(previa.ultimoReset.em || '').slice(0, 16).replace('T', ' ')} — ${previa.ultimoReset.justificativa || ''}</p>` : ''}`;
      }
    } catch (erro) {
      if (resumo) {
        resumo.innerHTML = `<p class="text-xs font-semibold text-rose-700">Não foi possível consultar o D1: ${(erro && erro.message) || 'falha de conexão'}.</p><p class="text-[11px] text-zinc-500 pt-1">O reset exige o D1 online. Nada será alterado até a confirmação.</p>`;
      }
    }

    setTimeout(() => {
      const campo = elemento('reset-stock-phrase');
      if (campo) campo.focus();
    }, 60);
  }

  function fecharModalResetEstoque() {
    const modal = elemento('modal-reset-stock');
    if (modal) modal.classList.add('hidden');
    if (!executando) {
      const senha = elemento('reset-stock-password');
      if (senha) senha.value = '';
    }
  }

  /* ---------------- Aplicação local (só após o D1 confirmar) ---------------- */
  function aplicarResetLocal(justificativa, resposta) {
    const db = baseLocal();
    if (!db) return { ok: false, erro: 'Módulo de estoque não carregado no navegador.' };

    /* Nada de movimentação antiga pode ficar na fila de sincronização. */
    if (window.Sincronizacao && typeof window.Sincronizacao.descartarPendenciasEstoque === 'function') {
      window.Sincronizacao.descartarPendenciasEstoque(['movimentacoes', 'camadasCusto', 'materiais']);
    }

    const movimentosAntes = Array.isArray(db.movimentacoes) ? db.movimentacoes.length : 0;
    db.movimentacoes = [];
    db.camadasCusto = [];
    if (!Array.isArray(db.exclusoes)) db.exclusoes = [];
    db.exclusoes.push({
      id: 'exc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
      data: new Date().toISOString(),
      movimento: null,
      justificativa: `RESET GERAL (${movimentosAntes} lançamento(s), D1 + navegador): ${justificativa}`,
      usuario: ''
    });
    if (db.exclusoes.length > 1000) db.exclusoes.splice(0, db.exclusoes.length - 1000);

    (db.materiais || []).forEach(material => {
      material.qtdEstoque = 0;
      material.cicloCusto = 1;
      material.cicloFechadoEm = '';
      material.custoMedioEm = '';
    });

    db.dataAtualizacao = new Date().toISOString();
    if (!window.EstoqueDB.salvar(db)) {
      return { ok: false, erro: 'O D1 foi limpo, mas a gravação local falhou. Recarregue a página para sincronizar.' };
    }

    if (typeof EstoqueIntegracao !== 'undefined' && EstoqueIntegracao.limparCache) {
      EstoqueIntegracao.limparCache();
    }

    /* O que salvar() tiver enfileirado com saldo antigo também é descartado. */
    if (window.Sincronizacao) {
      if (typeof window.Sincronizacao.descartarPendenciasEstoque === 'function') {
        window.Sincronizacao.descartarPendenciasEstoque(['movimentacoes', 'camadasCusto', 'materiais']);
      }
      if (typeof window.Sincronizacao.marcarEstoqueSincronizado === 'function') {
        window.Sincronizacao.marcarEstoqueSincronizado(db, ['movimentacoes', 'camadasCusto', 'materiais']);
      }
    }

    return { ok: true, resposta: resposta || null };
  }

  /* ---------------- Confirmação ---------------- */
  async function confirmarResetEstoque() {
    if (executando) return;
    mostrarErro('');

    const frase = (elemento('reset-stock-phrase')?.value || '').trim().toUpperCase();
    const justificativa = (elemento('reset-stock-justification')?.value || '').trim();
    const senha = elemento('reset-stock-password')?.value || '';

    if (frase !== FRASE) return mostrarErro(`Digite exatamente a frase: ${FRASE}`);
    if (justificativa.length < 10) return mostrarErro('Informe uma justificativa com pelo menos 10 caracteres.');
    if (!senha) return mostrarErro('Informe a senha de autorização.');

    const confirmar = window.confirm(
      'RESET DEFINITIVO DO ESTOQUE\n\n' +
      'Serão apagados no D1 e neste navegador:\n' +
      '• todas as movimentações (entradas, saídas, ajustes, acertos e as vinculadas a clientes);\n' +
      '• as camadas de custo;\n' +
      '• o saldo de todos os materiais será zerado.\n\n' +
      'Cadastros de produtos/materiais, clientes, status, observações, Kanban/Gantt e posições NÃO serão alterados.\n\n' +
      'Esta ação não pode ser desfeita. Continuar?'
    );
    if (!confirmar) return;

    executando = true;
    /* Antes de limpar o D1: tira da fila o que ainda ia enviar movimentações
       antigas e espera qualquer envio em curso terminar. Assim nada volta
       para o D1 depois do reset (o contador do cartão ficaria preso). */
    if (window.Sincronizacao) {
      try {
        if (typeof window.Sincronizacao.descartarPendenciasEstoque === 'function') {
          window.Sincronizacao.descartarPendenciasEstoque(['movimentacoes', 'camadasCusto']);
        }
        const situacao = typeof window.Sincronizacao.estado === 'function' ? window.Sincronizacao.estado() : null;
        if (situacao && situacao.sincronizando && typeof window.Sincronizacao.processarFila === 'function') {
          await window.Sincronizacao.processarFila();
        }
      } catch (_) { /* segue para o reset mesmo se a fila falhar */ }
    }

    const botao = elemento('reset-stock-confirm');
    if (botao) {
      botao.disabled = true;
      botao.textContent = 'Zerando…';
    }

    try {
      const resposta = await window.ApiD1.requisicao('/estoque/reset-movimentacoes', {
        method: 'POST',
        body: { senha, confirmacao: frase, justificativa },
        timeoutMs: 30000
      });

      const local = aplicarResetLocal(justificativa, resposta);
      if (!local.ok) {
        mostrarErro(local.erro);
        return;
      }

      const senhaCampo = elemento('reset-stock-password');
      if (senhaCampo) senhaCampo.value = '';

      fecharModalResetEstoque();
      if (typeof Visao.exibirAviso === 'function') {
        Visao.exibirAviso(
          `Reset concluído: ${Number(resposta.movimentacoesRemovidas || 0)} movimentação(ões) apagada(s), ` +
          `${Number(resposta.materiaisZerados || 0)} produto(s) com saldo zerado no D1 e neste navegador. ` +
          'Cadastros de produtos, clientes e Kanban preservados.'
        );
      }
      avisarModuloEstoque();
      if (typeof Visao.renderizarTudo === 'function') Visao.renderizarTudo();
      if (typeof Visao.renderizarRelatorioEstoque === 'function') Visao.renderizarRelatorioEstoque(false);
    } catch (erro) {
      const mensagem = (erro && erro.message) || 'Falha ao resetar o estoque.';
      mostrarErro(mensagem + ' Nada foi alterado neste navegador.');
    } finally {
      executando = false;
      if (botao) {
        botao.disabled = false;
        botao.textContent = 'Zerar movimentações';
      }
    }
  }

  return {
    abrirModalResetEstoque,
    fecharModalResetEstoque,
    confirmarResetEstoque
  };
})());
