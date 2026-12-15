/* =====================================================================
 * js/controlador/guia-ux.js
 * Orientação e clareza de uso (UX 2026)
 * ---------------------------------------------------------------------
 * • Selo de versão no cabeçalho (confirma qual build está no ar).
 * • Faixa "Comece por aqui" na primeira abertura (dispensável).
 * • Modal "Como usar" com o passo a passo dos fluxos principais.
 * • Atalhos para Kanban, Estoque, Movimentações e reset seguro.
 *
 * Não altera dados nem regras de negócio: apenas orienta e navega.
 * ===================================================================== */
(function () {
  'use strict';

  const CHAVE_FAIXA = 'ux_guia_inicio_dispensado_v1';
  let modal = null;

  function escapar(valor) {
    return String(valor === undefined || valor === null ? '' : valor)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function versao() {
    try {
      if (typeof Constantes !== 'undefined' && Constantes.VERSAO_DA_APP) return Constantes.VERSAO_DA_APP;
    } catch (_) {}
    return '3.15.0';
  }

  function lerDispensado() {
    try { return window.localStorage.getItem(CHAVE_FAIXA) === '1'; } catch (_) { return false; }
  }

  function gravarDispensado() {
    try { window.localStorage.setItem(CHAVE_FAIXA, '1'); } catch (_) {}
  }

  /* ---------------- Modal "Como usar" ---------------- */
  function garantirModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'guia-uso-modal';
    modal.className = 'guia-modal no-print';
    modal.hidden = true;
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'guia-uso-titulo');
    modal.innerHTML = `
      <div class="guia-modal-card" role="document">
        <div class="guia-modal-head">
          <div>
            <h2 id="guia-uso-titulo"><i class="fa-solid fa-compass"></i> Como usar o sistema</h2>
            <p>Um mapa rápido de onde está cada coisa. Nada aqui altera seus dados.</p>
          </div>
          <button type="button" class="guia-inicio-fechar" onclick="fecharGuiaUso()" aria-label="Fechar guia">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="guia-modal-corpo">
          <div class="guia-bloco">
            <h3><i class="fa-solid fa-table-columns"></i> 1. Kanban — o dia a dia</h3>
            <ul>
              <li><i class="fa-solid fa-circle"></i><span><strong>Arraste o cartão</strong> entre as colunas para mudar a etapa (A agendar → Agendada → Em andamento → Concluída).</span></li>
              <li><i class="fa-solid fa-circle"></i><span><strong>Clique no cartão</strong> para abrir o detalhe do registro ou da atividade.</span></li>
              <li><i class="fa-solid fa-circle"></i><span><strong>Menu “⋯” do cartão</strong>: abrir detalhe, observações da etapa, datas, estoque, mover etapa, nova tarefa e prioridade.</span></li>
              <li><i class="fa-solid fa-circle"></i><span>Use a <strong>busca</strong> e os filtros no topo do quadro para achar um cartão rápido.</span></li>
            </ul>
          </div>
          <div class="guia-bloco">
            <h3><i class="fa-solid fa-boxes-stacked"></i> 2. Estoque — materiais e movimentações</h3>
            <ul>
              <li><i class="fa-solid fa-circle"></i><span>A aba <strong>Estoque</strong> abre o módulo completo: cadastro de materiais, entrada por nota, repositores, cotação e histórico.</span></li>
              <li><i class="fa-solid fa-circle"></i><span>Para lançar consumo de uma obra/atividade, use o <strong>ícone de caixas no cartão</strong> ou <strong>Menu “⋯” → Estoque</strong>. O número ao lado é a quantidade de lançamentos daquele contexto.</span></li>
              <li><i class="fa-solid fa-circle"></i><span>A aba <strong>Mov. estoque</strong> mostra o relatório consolidado, filtros, exportação CSV/impressão e a <strong>Conferência</strong> entre este navegador e o D1.</span></li>
            </ul>
          </div>
          <div class="guia-bloco">
            <h3><i class="fa-solid fa-list-check"></i> 3. Lista, Gantt e Cronograma</h3>
            <ul>
              <li><i class="fa-solid fa-circle"></i><span><strong>Lista</strong>: todos os registros em tabela, com busca e filtros por status, tipo e pendências.</span></li>
              <li><i class="fa-solid fa-circle"></i><span><strong>Gantt</strong>: prazos e barras por registro/atividade.</span></li>
              <li><i class="fa-solid fa-circle"></i><span><strong>Cronograma</strong>: agendamentos do dia a dia.</span></li>
            </ul>
          </div>
          <div class="guia-bloco">
            <h3><i class="fa-solid fa-rotate-left"></i> 4. Zerar movimentações de estoque (com senha)</h3>
            <p>Fica em <strong>Mov. estoque → Relatório de movimentações → Zerar movimentações</strong> (ou no módulo Estoque → Histórico). Apaga somente o histórico de movimentações, camadas de custo e zera os saldos. Cadastros, clientes, status, observações e posições do Kanban/Gantt são preservados.</p>
            <ul>
              <li><i class="fa-solid fa-circle"></i><span>Exige a frase <strong>ZERAR ESTOQUE</strong>, uma justificativa e a senha <strong>18192320</strong>.</span></li>
              <li><i class="fa-solid fa-circle"></i><span>O D1 é limpo primeiro; se a senha estiver errada, nada muda neste navegador.</span></li>
            </ul>
          </div>
          <div class="guia-nota">
            <strong>Dica:</strong> o selo de sincronização no topo mostra o estado do D1. Se aparecer “Offline” ou “pendente”, suas alterações ficam guardadas neste navegador e sobem sozinhas quando a conexão voltar.
          </div>
          <div class="guia-modal-acoes">
            <button type="button" class="guia-btn guia-btn-primario" onclick="fecharGuiaUso();alternarAba('overview')"><i class="fa-solid fa-table-columns"></i> Ir para o Kanban</button>
            <button type="button" class="guia-btn" onclick="fecharGuiaUso();alternarAba('stock')"><i class="fa-solid fa-boxes-stacked"></i> Abrir Estoque</button>
            <button type="button" class="guia-btn" onclick="fecharGuiaUso();alternarAba('stockmov')"><i class="fa-solid fa-chart-column"></i> Movimentações</button>
            <button type="button" class="guia-btn" onclick="fecharGuiaUso()">Fechar</button>
          </div>
        </div>
      </div>`;
    modal.addEventListener('click', function (evento) {
      if (evento.target === modal) fecharGuiaUso();
    });
    document.body.appendChild(modal);
    return modal;
  }

  function abrirGuiaUso() {
    const m = garantirModal();
    m.hidden = false;
    document.body.style.overflow = 'hidden';
    const foco = m.querySelector('.guia-inicio-fechar');
    if (foco) setTimeout(function () { foco.focus(); }, 30);
  }

  function fecharGuiaUso() {
    if (!modal) return;
    modal.hidden = true;
    document.body.style.overflow = '';
  }

  document.addEventListener('keydown', function (evento) {
    if (evento.key === 'Escape' && modal && !modal.hidden) fecharGuiaUso();
  });

  /* ---------------- Faixa "Comece por aqui" ---------------- */
  function garantirFaixa() {
    if (document.getElementById('guia-inicio')) return document.getElementById('guia-inicio');
    const faixa = document.createElement('section');
    faixa.id = 'guia-inicio';
    faixa.className = 'guia-inicio no-print';
    faixa.hidden = true;
    faixa.innerHTML = `
      <div class="guia-inicio-card">
        <div class="guia-inicio-head">
          <div>
            <h2><i class="fa-solid fa-compass"></i> Comece por aqui</h2>
            <p>Quatro passos para entender o sistema em menos de um minuto.</p>
          </div>
          <button type="button" class="guia-inicio-fechar" onclick="dispensarGuiaInicio()" title="Não mostrar mais" aria-label="Dispensar orientação">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="guia-passos">
          <button type="button" class="guia-passo" onclick="alternarAba('overview')">
            <span class="guia-passo-top"><span class="guia-num">1</span><i class="fa-solid fa-table-columns"></i> Kanban</span>
            <small>Arraste cartões entre as colunas para mudar a etapa. Clique no cartão para ver o detalhe.</small>
          </button>
          <button type="button" class="guia-passo" onclick="abrirGuiaUso()">
            <span class="guia-passo-top"><span class="guia-num">2</span><i class="fa-solid fa-ellipsis"></i> Menu “⋯” do cartão</span>
            <small>Todas as ações do cartão ficam aqui: datas, observações, estoque, mover etapa e nova tarefa.</small>
          </button>
          <button type="button" class="guia-passo" onclick="alternarAba('stock')">
            <span class="guia-passo-top"><span class="guia-num">3</span><i class="fa-solid fa-boxes-stacked"></i> Estoque</span>
            <small>Cadastro de materiais, entradas por nota e movimentações. O saldo fica sempre visível.</small>
          </button>
          <button type="button" class="guia-passo" onclick="alternarAba('stockmov')">
            <span class="guia-passo-top"><span class="guia-num">4</span><i class="fa-solid fa-chart-column"></i> Movimentações</span>
            <small>Relatório com filtros, exportação, conferência com o D1 e o reset seguro do estoque.</small>
          </button>
        </div>
        <div class="guia-inicio-acoes">
          <button type="button" class="guia-btn guia-btn-primario" onclick="abrirGuiaUso()"><i class="fa-solid fa-book-open"></i> Ver guia completo</button>
          <button type="button" class="guia-btn" onclick="dispensarGuiaInicio()">Entendi, ocultar</button>
        </div>
      </div>`;
    const main = document.querySelector('main');
    if (main && main.parentNode) main.parentNode.insertBefore(faixa, main);
    else document.body.appendChild(faixa);
    return faixa;
  }

  function dispensarGuiaInicio() {
    gravarDispensado();
    const faixa = document.getElementById('guia-inicio');
    if (faixa) faixa.hidden = true;
  }

  function mostrarFaixaSeNecessario() {
    if (lerDispensado()) return;
    const faixa = garantirFaixa();
    faixa.hidden = false;
  }

  /* ---------------- Selo de versão ---------------- */
  function aplicarVersao() {
    const selo = document.getElementById('app-versao-badge');
    if (selo) {
      selo.innerHTML = '<i class="fa-solid fa-circle-check"></i> v' + escapar(versao());
      selo.title = 'Versão instalada do sistema: ' + versao();
    }
  }

  function iniciar() {
    aplicarVersao();
    mostrarFaixaSeNecessario();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();

  window.abrirGuiaUso = abrirGuiaUso;
  window.fecharGuiaUso = fecharGuiaUso;
  window.dispensarGuiaInicio = dispensarGuiaInicio;
})();
