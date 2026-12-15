/* =====================================================================
 * js/visao/telas.js
 * Visão — telas de leitura
 * ---------------------------------------------------------------------
 * Lista geral, cronograma de agendamentos, indicadores (KPI), distribuição
 * operacional, painel financeiro e sino de pendências.
 * ===================================================================== */
Object.assign(Visao, (() => {
  'use strict';
  const { escaparAtributo, formatarDataInteligente, formatarParaDDMMAAAA, obterClassesCorData } = Util;
  const { obterTodasTarefasPendentes } = Modelo;
  const { renderizarGantt, renderizarQuadroKanban } = Visao;
  /* Estoque/relatório vivem em visao/estoque.js (carregado depois). */
  const renderizarRelatorioEstoque = (...args) => Visao.renderizarRelatorioEstoque(...args);
  function garantirIframeEstoque() {
    const frame = document.getElementById('stock-frame');
    if (frame && !frame.getAttribute('src')) {
      frame.src = frame.getAttribute('data-src') || 'estoque/index.html?embed=1';
    }
  }
  /* `abrirTelaGerenciamento` vive em gerenciamento.js, que carrega depois deste
     arquivo. Um alias direto capturaria `undefined`; o wrapper resolve no clique. */
  const abrirTelaGerenciamento = (...argumentos) => Visao.abrirTelaGerenciamento(...argumentos);
  /* A regra de faturamento vive em visao/faturamento.js (carregado depois).
     O wrapper resolve a dependência só no momento do clique/render. */
  const calcularResumoFaturamento = (...argumentos) => Visao.calcularResumoFaturamento(...argumentos);
  const obterCicloFaturamento = (...argumentos) => Visao.obterCicloFaturamento(...argumentos);
  const estado = Estado;

function alternarAba(idAba) {
  fecharMenuMobile();
  if (idAba !== 'manage') {
    estado.abaAnteriorAtiva = idAba;
  }
  ['overview', 'table', 'gantt', 'schedule', 'stock', 'stockmov', 'manage', 'conferencia'].forEach(aba => {
    const conteudo = document.getElementById('tab-content-' + aba);
    if (conteudo) conteudo.classList.add('hidden');
    const botao = document.getElementById('nav-tab-' + aba);
    if (botao) {
      botao.className = 'nav-tab';
      botao.removeAttribute('aria-current');
    }
  });

  const conteudoAlvo = document.getElementById('tab-content-' + idAba);
  if (conteudoAlvo) conteudoAlvo.classList.remove('hidden');

  const botaoAtivo = document.getElementById('nav-tab-' + idAba);
  if (botaoAtivo) {
    botaoAtivo.className = 'nav-tab nav-tab-ativo';
    botaoAtivo.setAttribute('aria-current', 'page');
  }

  const barraNavegacao = document.getElementById('main-navbar');
  if (barraNavegacao) {
    /* '' devolve o controle ao CSS: no mobile a navegação superior é oculta
       e a barra inferior assume; no desktop a barra volta a ser exibida. */
    barraNavegacao.style.display = idAba === 'manage' ? 'none' : '';
  }

  /* Barra inferior do celular: espelha a aba ativa. "Movimentos" acende
     Estoque, porque no mobile ele vive dentro dessa aba. */
  const abaDaBarra = idAba === 'stockmov' || idAba === 'conferencia' ? 'stock' : idAba;
  document.querySelectorAll('#mobile-bottom-nav .mbn-item').forEach(botao => {
    const ativa = botao.getAttribute('data-aba') === abaDaBarra;
    botao.classList.toggle('mbn-ativo', ativa);
    if (ativa) botao.setAttribute('aria-current', 'page');
    else botao.removeAttribute('aria-current');
  });
  document.body.classList.toggle('aba-manage-ativa', idAba === 'manage');
  document.body.classList.toggle('aba-table-ativa', idAba === 'table');
  document.body.classList.toggle('aba-conferencia-ativa', idAba === 'conferencia');
  document.body.classList.toggle('aba-stockmov-ativa', idAba === 'stockmov');

  if (idAba === 'stock') {
    garantirIframeEstoque();
  } else if (idAba === 'stockmov') {
    try { renderizarRelatorioEstoque(); } catch (erro) { console.error('[estoque] falha ao renderizar relatório:', erro); }
  }
}

/* ===== Gaveta de menu (telas <= 768 px) =====
   O cabeçalho desktop continua intacto: as mesmas ações apenas passam a
   viver dentro de uma gaveta acessível pelo botão hambúrguer. */
function alternarMenuMobile(forcarAbertura) {
  const corpo = document.body;
  const abrir = typeof forcarAbertura === 'boolean'
    ? forcarAbertura
    : !corpo.classList.contains('menu-mobile-aberto');
  corpo.classList.toggle('menu-mobile-aberto', abrir);
  const botao = document.getElementById('btn-mobile-menu');
  if (botao) botao.setAttribute('aria-expanded', String(abrir));
}

function fecharMenuMobile() {
  if (!document.body.classList.contains('menu-mobile-aberto')) return;
  document.body.classList.remove('menu-mobile-aberto');
  const botao = document.getElementById('btn-mobile-menu');
  if (botao) botao.setAttribute('aria-expanded', 'false');
}

document.addEventListener('keydown', evento => {
  if (evento.key === 'Escape') fecharMenuMobile();
});

function alternarAbaEFiltrar(status) {
  definirFiltroStatus(status);
  alternarAba('table');
}

function calcularERenderizarFinanceiro() {
  const ciclo = obterCicloFaturamento();
  const rotuloProximaData = document.getElementById('lbl-next-date');
  if (rotuloProximaData) {
    rotuloProximaData.textContent = `Apuração do ciclo: ${ciclo.rotulo}`;
  }

  /* Mesma regra usada no relatório de faturamento: ciclo 06→05, obras
     concluídas, R$ 100,00 por conclusão. Concluídas sem data entram no ciclo. */
  const resumo = calcularResumoFaturamento({
    periodo: 'livre',
    inicioISO: ciclo.inicioISO,
    fimISO: ciclo.fimISO,
    baseData: 'conclusao',
    escopo: 'obra',
    status: 'concluida'
  });

  const concluidasNoCiclo = resumo.concluidas;
  const valorVariavel = resumo.valorVariavel;
  const totalPrevisto = resumo.total;

  const elementoFinanceiro = document.getElementById('dash-financial-next5');
  if (elementoFinanceiro) {
    elementoFinanceiro.textContent = `R$ ${totalPrevisto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
  }

  const rotuloQuantidade = document.getElementById('lbl-completed-count');
  if (rotuloQuantidade) rotuloQuantidade.textContent = concluidasNoCiclo;

  const rotuloVariavel = document.getElementById('lbl-variable-amount');
  if (rotuloVariavel) rotuloVariavel.textContent = `+ R$ ${valorVariavel.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
}

function alternarCaixaFinanceiraPrivada() {
  const cartao = document.getElementById('private-financial-card');
  if (cartao) {
    cartao.classList.toggle('hidden');
  }
}

function statusEfetivoDoCadastro(cliente) {
  try {
    if (typeof Modelo !== 'undefined' && Modelo && typeof Modelo.obterStatusPorTarefas === 'function') {
      return Modelo.obterStatusPorTarefas(cliente);
    }
  } catch (_) {}
  return (cliente && cliente.installationStatus) || 'ociosa';
}

function renderizarEstatisticasEGraficos() {
  /* Indicadores por TAREFA (o cadastro é apenas o agrupador). */
  const contagens = { concluida: 0, andamento: 0, agendada: 0, ociosa: 0, cancelada: 0 };
  let total = 0;

  estado.dadosClientes.forEach(cliente => {
    const cancelado = cliente.installationStatus === 'cancelada';
    (cliente.tasks || []).forEach(tarefa => {
      if (!tarefa || !String(tarefa.text || '').trim()) return;
      total += 1;
      const status = tarefa.kanbanStatus || 'ociosa';
      if (cancelado) { contagens.cancelada++; return; }
      if (contagens[status] !== undefined) contagens[status]++;
      else contagens.ociosa++;
    });
  });

  const definirTextoElemento = (id, valor) => {
    const elemento = document.getElementById(id);
    if (elemento) elemento.textContent = valor;
  };

  definirTextoElemento('stat-total', total);
  definirTextoElemento('stat-completed', contagens.concluida);
  definirTextoElemento('stat-progress', contagens.andamento);
  definirTextoElemento('stat-scheduled', contagens.agendada);
  definirTextoElemento('stat-idle', contagens.ociosa);
  definirTextoElemento('stat-cancelled', contagens.cancelada);

  const totalAtivo = contagens.concluida + contagens.andamento + contagens.agendada + contagens.ociosa;

  const definirBarra = chaveStatus => {
    const valor = contagens[chaveStatus];
    const percentual = totalAtivo > 0 ? Math.round((valor / totalAtivo) * 100) : 0;
    definirTextoElemento(`bar-val-${chaveStatus}`, `${valor} (${percentual}%)`);
    const barra = document.getElementById(`bar-${chaveStatus}`);
    if (barra) barra.style.width = percentual + '%';
  };

  definirBarra('concluida');
  definirBarra('andamento');
  definirBarra('agendada');
  definirBarra('ociosa');

  /* Resumo textual da distribuição (cabeçalho recolhível) */
  const resumoDistribuicao = document.getElementById('distribuicao-resumo');
  if (resumoDistribuicao) {
    resumoDistribuicao.textContent = totalAtivo
      ? `${contagens.concluida} concl. · ${contagens.andamento} andam. · ${contagens.agendada} agend. · ${contagens.ociosa} a agendar`
      : 'sem registros ativos';
  }
}

function renderizarTabela() {
  const corpoTabela = document.getElementById('client-table-body');
  if (!corpoTabela) return;
  try { atualizarContadorFiltros(); } catch (_) {}
  const termoBusca = (document.getElementById('search-input').value || '').toLowerCase().trim();
  const filtroTarefaSelecionado = document.getElementById('filter-task-type').value;
  corpoTabela.innerHTML = '';

  const filtrados = estado.dadosClientes.filter(cliente => {
    if (estado.filtrarApenasTarefasPendentes) {
      if (cliente.installationStatus === 'cancelada') return false;
      if (!cliente.tasks || !cliente.tasks.some(t => t.status !== 'completed')) return false;
    }

    const correspondeObs =
      cliente.observations && cliente.observations.some(o => (o.text || '').toLowerCase().includes(termoBusca));
    const correspondeBusca =
      (cliente.name || '').toLowerCase().includes(termoBusca) ||
      (cliente.building || '').toLowerCase().includes(termoBusca) ||
      (cliente.code || '').toLowerCase().includes(termoBusca) ||
      (cliente.cpf || '').toLowerCase().includes(termoBusca) ||
      (cliente.phone || '').toLowerCase().includes(termoBusca) ||
      (cliente.email || '').toLowerCase().includes(termoBusca) ||
      (cliente.address || '').toLowerCase().includes(termoBusca) ||
      (cliente.postalCode || '').toLowerCase().includes(termoBusca) ||
      (cliente.reference || '').toLowerCase().includes(termoBusca) ||
      correspondeObs ||
      (cliente.tasks &&
        cliente.tasks.some(
          t =>
            (t.text || '').toLowerCase().includes(termoBusca) ||
            (t.note || '').toLowerCase().includes(termoBusca) ||
            (t.code || '').toLowerCase().includes(termoBusca)
        ));
    if (!correspondeBusca) return false;

    if (estado.filtroStatusAtual !== 'all' && statusEfetivoDoCadastro(cliente) !== estado.filtroStatusAtual) return false;

    if (filtroTarefaSelecionado !== 'all') {
      if (cliente.installationStatus === 'cancelada') return false;
      if (
        !cliente.tasks ||
        !cliente.tasks.some(t => (t.text || '').trim() === filtroTarefaSelecionado && t.status !== 'completed')
      ) {
        return false;
      }
    }

    return true;
  });

  filtrados.sort((a, b) => {
    if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
    const dataHoraA = (a.registrationDate || '1970-01-01') + 'T' + (a.registrationTime || '00:00');
    const dataHoraB = (b.registrationDate || '1970-01-01') + 'T' + (b.registrationTime || '00:00');
    return new Date(dataHoraB) - new Date(dataHoraA);
  });

  if (filtrados.length === 0) {
    corpoTabela.innerHTML =
      '<tr class="linha-vazia"><td colspan="5" class="p-6 text-center text-zinc-400 text-sm italic">Nenhum registro encontrado.</td></tr>';
    return;
  }

  filtrados.forEach(cliente => {
    const linha = document.createElement('tr');
    linha.className = cliente.isUrgent
      ? 'bg-rose-50/60 hover:bg-rose-100/50 transition-colors border-l-4 border-l-rose-600'
      : cliente.installationStatus === 'cancelada'
        ? 'hover:bg-zinc-50 bg-zinc-50/40 transition-colors'
        : 'hover:bg-zinc-50 transition-colors';

    const status = statusEfetivoDoCadastro(cliente);
    let badgeStatus = '';
    if (status === 'cancelada') {
      badgeStatus = `<span class="bg-zinc-100 text-zinc-600 border border-zinc-200 text-xs px-2.5 py-1 rounded-md font-medium inline-flex items-center"><i class="fa-solid fa-ban mr-1.5 text-xs"></i> Cancelada</span>`;
    } else if (status === 'concluida') {
      badgeStatus = `<span class="bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs px-2.5 py-1 rounded-md font-medium inline-flex items-center"><i class="fa-solid fa-circle-check mr-1.5 text-xs"></i> Concluída</span>`;
    } else if (status === 'agendada') {
      badgeStatus = `<span class="bg-slate-50 text-slate-800 border border-slate-200 text-xs px-2.5 py-1 rounded-md font-medium inline-flex items-center"><i class="fa-solid fa-calendar-check mr-1.5 text-xs"></i> Agendada</span>`;
    } else if (status === 'andamento') {
      badgeStatus = `<span class="bg-blue-50 text-blue-700 border border-blue-200 text-xs px-2.5 py-1 rounded-md font-medium inline-flex items-center"><i class="fa-solid fa-bolt mr-1.5 text-xs"></i> Em Andamento</span>`;
    } else {
      badgeStatus = `<span class="bg-amber-100 text-amber-900 border border-amber-300 text-xs px-2.5 py-1 rounded-md font-bold inline-flex items-center"><i class="fa-solid fa-clock mr-1.5 text-xs"></i> A Agendar</span>`;
    }

    const tarefas = cliente.tasks || [];
    const totalTarefas = tarefas.length;
    const concluidasTarefas = tarefas.filter(t => t.status === 'completed').length;
    const pendentesTarefas = totalTarefas - concluidasTarefas;

    let htmlStatusTarefa = '';
    if (status === 'cancelada') {
      htmlStatusTarefa = `<span class="text-zinc-400 text-sm italic">Cancelado</span>`;
    } else if (pendentesTarefas > 0) {
      htmlStatusTarefa = `<span class="text-zinc-700 font-semibold text-sm"><i class="fa-solid fa-clock text-amber-600 mr-1"></i>${pendentesTarefas} pendente(s)</span>`;
    } else {
      htmlStatusTarefa = `<span class="text-zinc-500 font-medium text-sm"><i class="fa-solid fa-check text-emerald-600 mr-1"></i>Concluídas (${concluidasTarefas}/${totalTarefas})</span>`;
    }

    let htmlDataExibicao = '';
    if (cliente.scheduledDate) {
      htmlDataExibicao = `<div class="text-xs font-mono text-zinc-600 mt-1"><i class="fa-solid fa-calendar-day mr-1"></i>${formatarDataInteligente(
        cliente.scheduledDate,
        cliente.scheduledTime
      )}</div>`;
    } else if (cliente.completionDate) {
      htmlDataExibicao = `<div class="text-xs font-mono text-zinc-500 mt-1"><i class="fa-solid fa-check mr-1"></i>${formatarDataInteligente(
        cliente.completionDate,
        cliente.completionTime
      )}</div>`;
    }

    const dataCadastroFormatada = formatarParaDDMMAAAA(cliente.registrationDate);
    const ehInterno = cliente.recordType === 'interno';
    const badgeTipo = ehInterno
      ? `<span class="bg-zinc-100 text-zinc-600 border border-zinc-200 text-[10px] px-2 py-0.5 rounded font-bold uppercase mr-1.5 inline-flex items-center"><i class="fa-solid fa-screwdriver-wrench mr-1"></i> Interno</span>`
      : `<span class="bg-zinc-100 text-zinc-600 border border-zinc-200 text-[10px] px-2 py-0.5 rounded font-bold uppercase mr-1.5 inline-flex items-center"><i class="fa-solid fa-building mr-1"></i> Obra</span>`;

    const badgeUrgente = cliente.isUrgent
      ? `<span class="bg-rose-600 text-white text-[10px] font-extrabold px-2 py-0.5 rounded uppercase mr-1.5 inline-flex items-center shadow-xs"><i class="fa-solid fa-triangle-exclamation mr-1"></i> URGENTE</span>`
      : '';

    linha.innerHTML = `
      <td class="p-3.5 text-center font-mono text-xs text-zinc-600 font-semibold whitespace-nowrap col-cadastro" data-label="Cadastro">
        <div class="font-bold text-zinc-900 mb-0.5"><span class="bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded">${
          cliente.code || ''
        }</span></div>
        <div class="text-[11px] text-zinc-500"><i class="fa-solid fa-calendar-plus mr-1"></i>${dataCadastroFormatada}</div>
      </td>
      <td class="p-3.5 col-cliente" data-label="Cliente / Descrição">
        <div class="flex items-center gap-1.5 mb-0.5 flex-wrap">
          ${badgeTipo}
          ${badgeUrgente}
          <span class="font-bold text-base text-zinc-900 ${
            status === 'cancelada' ? 'line-through text-zinc-400' : ''
          }">${escaparAtributo(cliente.name)}</span>
        </div>
        <div class="text-sm text-zinc-500">${escaparAtributo(cliente.building || cliente.address || 'Local não informado')}</div>
        ${cliente.address ? `<div class="text-xs text-zinc-400">${escaparAtributo(cliente.address)}</div>` : ''}
        ${
          (cliente.cpf || cliente.phone)
            ? `<div class="text-[10px] text-zinc-400 font-mono mt-0.5">${escaparAtributo([cliente.cpf, cliente.phone].filter(Boolean).join(' · '))}</div>`
            : ''
        }
      </td>
      <td class="p-3.5 text-center col-status" data-label="Status e agendamento">
        ${badgeStatus}
        ${htmlDataExibicao}
      </td>
      <td class="p-3.5 text-center col-tarefas" data-label="Tarefas">${htmlStatusTarefa}</td>
      <td class="p-3.5 text-right col-acoes" data-label="Ações">
        <button onclick="abrirTelaGerenciamento('${
          cliente.id
        }')" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-sm px-3.5 py-2 rounded-lg transition-all font-semibold inline-flex items-center shadow-2xs">
          <i class="fa-solid fa-folder-open mr-2 text-sm text-zinc-300"></i> Gerenciar
        </button>
      </td>
    `;
    corpoTabela.appendChild(linha);
  });
}

function preencherOpcoesFiltroTarefasPendentes() {
  const seletor = document.getElementById('filter-task-type');
  if (!seletor) return;
  const valorAtual = seletor.value;
  const conjuntoTarefasPendentes = new Set();

  estado.dadosClientes.forEach(cliente => {
    if (cliente.installationStatus !== 'cancelada' && Array.isArray(cliente.tasks)) {
      cliente.tasks.forEach(tarefa => {
        if (tarefa.text && tarefa.status !== 'completed') {
          conjuntoTarefasPendentes.add(tarefa.text.trim());
        }
      });
    }
  });

  seletor.innerHTML = '<option value="all">Todas</option>';
  conjuntoTarefasPendentes.forEach(nomeTarefa => {
    const opcao = document.createElement('option');
    opcao.value = nomeTarefa;
    opcao.textContent = nomeTarefa;
    if (nomeTarefa === valorAtual) opcao.selected = true;
    seletor.appendChild(opcao);
  });
}

/* Estado visual dos filtros: uma classe só (.ativo) em vez de reescrever
   listas de utilitários do Tailwind a cada clique (menos frágil). */
const CHAVES_DE_STATUS = ['all', 'ociosa', 'agendada', 'andamento', 'concluida', 'cancelada'];

function marcarChipDeStatus(status) {
  const seletorMobile = document.getElementById('filter-status-mobile');
  if (seletorMobile) seletorMobile.value = status;
  CHAVES_DE_STATUS.forEach(chave => {
    const botao = document.getElementById('btn-filter-' + chave);
    if (!botao) return;
    const ativo = chave === status;
    botao.classList.toggle('ativo', ativo);
    botao.setAttribute('aria-pressed', String(ativo));
  });
}

function marcarBotaoPendentes(ativo) {
  const botao = document.getElementById('btn-filter-pending-only');
  if (!botao) return;
  botao.classList.toggle('ativo', ativo);
  botao.setAttribute('aria-pressed', String(ativo));
}

function definirFiltroStatus(status) {
  estado.filtroStatusAtual = status;
  estado.filtrarApenasTarefasPendentes = false;
  marcarChipDeStatus(status);
  marcarBotaoPendentes(false);
  renderizarTudo();
}

/* ===== Filtros da Lista: painel recolhível com contador =====
   Desktop: painel sempre aberto (CSS). Mobile: folha inferior aberta pelo
   botão "Filtros". Nenhum filtro foi removido — apenas agrupado. */
function alternarPainelFiltros(forcarAbertura) {
  const painel = document.getElementById('filtros-painel');
  const botao = document.getElementById('btn-toggle-filtros');
  if (!painel) return;
  const abrir = typeof forcarAbertura === 'boolean' ? forcarAbertura : !painel.classList.contains('aberto');
  /* Estado de sessão: sobrevive a re-renderizações e à troca de aba. */
  estado.filtrosPainelAberto = abrir;
  painel.classList.toggle('aberto', abrir);
  document.body.classList.toggle('filtros-mobile-abertos', abrir);
  if (botao) botao.setAttribute('aria-expanded', String(abrir));
  if (abrir) atualizarContadorFiltros();
}

/* Reaplica o estado salvo após qualquer re-render (nunca abre sozinho). */
function sincronizarPainelFiltros() {
  if (typeof estado.filtrosPainelAberto !== 'boolean') return;
  const painel = document.getElementById('filtros-painel');
  const botao = document.getElementById('btn-toggle-filtros');
  if (!painel) return;
  painel.classList.toggle('aberto', estado.filtrosPainelAberto);
  document.body.classList.toggle('filtros-mobile-abertos', estado.filtrosPainelAberto);
  if (botao) botao.setAttribute('aria-expanded', String(estado.filtrosPainelAberto));
}

function contarFiltrosAtivos() {
  let total = 0;
  if ((estado.filtroStatusAtual || 'all') !== 'all') total += 1;
  if (estado.filtrarApenasTarefasPendentes) total += 1;
  const tipo = document.getElementById('filter-task-type');
  if (tipo && tipo.value && tipo.value !== 'all') total += 1;
  const busca = document.getElementById('search-input');
  if (busca && busca.value.trim()) total += 1;
  return total;
}

function atualizarContadorFiltros() {
  const total = contarFiltrosAtivos();
  const selo = document.getElementById('filtros-ativos-badge');
  if (selo) {
    selo.textContent = total;
    selo.hidden = total === 0;
  }
  const botao = document.getElementById('btn-toggle-filtros');
  if (botao) botao.classList.toggle('tem-filtros', total > 0);
}

function alternarFiltroPendentes() {
  estado.filtrarApenasTarefasPendentes = !estado.filtrarApenasTarefasPendentes;
  estado.filtroStatusAtual = 'all';
  marcarChipDeStatus('all');
  marcarBotaoPendentes(estado.filtrarApenasTarefasPendentes);
  renderizarTudo();
}

function renderizarWidgetLinhaTempo() {
  const container = document.getElementById('timeline-container-full');
  if (!container) return;
  container.innerHTML = '';
  const todosEventos = [];

  estado.dadosClientes.forEach(cliente => {
    if (cliente.installationStatus === 'cancelada') return;

    if (cliente.scheduledDate && cliente.installationStatus !== 'concluida') {
      todosEventos.push({
        clientId: cliente.id,
        code: cliente.code,
        isUrgent: cliente.isUrgent,
        date: cliente.scheduledDate,
        time: cliente.scheduledTime || '',
        title: 'Instalação Agendada',
        clientName: cliente.name,
        building: cliente.building || cliente.address || 'Local não informado'
      });
    }

    if (Array.isArray(cliente.tasks)) {
      cliente.tasks.forEach(tarefa => {
        if (tarefa.scheduledDate && tarefa.status !== 'completed') {
          todosEventos.push({
            clientId: cliente.id,
            taskId: tarefa.id,
            code: tarefa.code,
            isUrgent: cliente.isUrgent,
            date: tarefa.scheduledDate,
            time: tarefa.scheduledTime || '',
            title: tarefa.text || 'Tarefa Pendente',
            clientName: cliente.name,
            building: cliente.building || cliente.address || 'Local não informado'
          });
        }
      });
    }
  });

  if (todosEventos.length === 0) {
    container.innerHTML =
      '<div class="col-span-full text-center py-6 text-zinc-400 text-sm italic">Nenhum agendamento registrado no momento.</div>';
    return;
  }

  todosEventos.sort((a, b) => {
    if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
    return new Date(a.date + (a.time ? 'T' + a.time : '')) - new Date(b.date + (b.time ? 'T' + b.time : ''));
  });

  todosEventos.forEach(evento => {
    const metaCor = obterClassesCorData(evento.date);
    const cartao = document.createElement('div');
    const destaqueUrgente = evento.isUrgent
      ? 'border-rose-300 bg-rose-50/40 text-zinc-900'
      : 'border-zinc-200 bg-white text-zinc-900';
    cartao.className = `cronograma-card p-3.5 rounded-lg border border-l-4 text-sm transition-all cursor-pointer shadow-2xs ${destaqueUrgente} hover:shadow-md hover:-translate-y-px`;
    cartao.style.borderLeftColor = evento.isUrgent ? '#e11d48' : (metaCor.accent || '#d4d4d8');
    cartao.title = `${evento.title} — ${evento.clientName} (${evento.building}) · ${formatarDataInteligente(
      evento.date,
      evento.time
    )}`;

    cartao.onclick = function() {
      abrirTelaGerenciamento(evento.clientId, evento.taskId || null);
    };

    cartao.innerHTML = `
      <div class="cronograma-topo">
        <div class="cronograma-meta">
          <span class="font-mono text-[10px] bg-white/90 border border-zinc-300 px-1 rounded shrink-0">${
            evento.code || ''
          }</span>
          ${
            evento.isUrgent
              ? '<span class="bg-rose-600 text-white text-[10px] px-1.5 py-0.5 rounded font-extrabold shrink-0">URGENTE</span>'
              : ''
          }
          ${metaCor.icon}
        </div>
        <span class="cronograma-data text-xs font-mono px-2 py-0.5 rounded bg-white/90 border border-zinc-200">${formatarDataInteligente(
          evento.date,
          evento.time
        )}</span>
      </div>
      <div class="cronograma-texto">${escaparAtributo(evento.title)}</div>
      <div class="cronograma-cliente opacity-90"><strong>${escaparAtributo(
        evento.clientName
      )}</strong> <span class="text-xs">(${escaparAtributo(evento.building)})</span></div>
    `;
    container.appendChild(cartao);
  });
}

function atualizarBadgeSinoPendencias() {
  const dadosPendentes = obterTodasTarefasPendentes();
  const totalTarefas = dadosPendentes.reduce((soma, item) => soma + item.tasks.length, 0);
  const badge = document.getElementById('pending-tasks-badge');
  if (badge) {
    badge.textContent = totalTarefas;
    if (totalTarefas > 0) {
      badge.classList.remove('bg-zinc-200', 'text-zinc-600');
      badge.classList.add('bg-rose-500', 'text-white');
    } else {
      badge.classList.remove('bg-rose-500', 'text-white');
      badge.classList.add('bg-zinc-200', 'text-zinc-600');
    }
  }
}

function renderizarConteudoModalTarefasPendentes() {
  const container = document.getElementById('pending-modal-list');
  const contador = document.getElementById('popup-pending-count');
  if (!container) return;

  const dadosPendentes = obterTodasTarefasPendentes();
  const totalTarefas = dadosPendentes.reduce((soma, item) => soma + item.tasks.length, 0);
  if (contador) contador.textContent = `${totalTarefas} pendência(s) em ${dadosPendentes.length} obra(s)`;

  if (totalTarefas === 0) {
    container.innerHTML = `
      <div class="text-center py-10 space-y-3">
        <i class="fa-solid fa-circle-check text-4xl text-emerald-500"></i>
        <p class="text-base font-bold text-zinc-800">Parabéns! Todas as atividades estão concluídas.</p>
        <p class="text-sm text-zinc-500">Não existem tarefas pendentes em registros ativos.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = '';

  dadosPendentes.forEach(item => {
    const cartao = document.createElement('div');
    cartao.className = 'p-4 bg-zinc-50 rounded-lg border border-zinc-200 space-y-3 shadow-2xs';

    let htmlTarefas = '';
    item.tasks.forEach(tarefa => {
      const infoAgendamento = tarefa.scheduledDate
        ? `<span class="text-xs font-mono text-amber-800 bg-amber-100 px-2 py-0.5 rounded ml-2"><i class="fa-solid fa-clock mr-1"></i>${formatarDataInteligente(
            tarefa.scheduledDate,
            tarefa.scheduledTime
          )}</span>`
        : '';

      htmlTarefas += `
        <div class="flex items-center justify-between p-2.5 bg-white rounded-md border border-amber-200 hover:border-amber-300 text-sm gap-2">
          <button type="button" onclick="abrirGerenciamentoPeloPopup('${item.client.id}', '${tarefa.id}')"
                  class="flex items-center gap-2.5 min-w-0 flex-1 text-left hover:text-zinc-900 transition-colors"
                  title="Abrir esta atividade no registro">
            <span class="font-mono text-[10px] bg-zinc-100 border border-zinc-200 px-1 rounded text-zinc-600 shrink-0">${
              tarefa.code || ''
            }</span>
            <i class="fa-solid fa-triangle-exclamation text-amber-600 shrink-0"></i>
            <span class="font-medium text-zinc-800 tarefa-pendente-texto">${escaparAtributo(tarefa.text)}</span>
            ${infoAgendamento}
          </button>
          <button onclick="concluirTarefaRapidoPeloPopup('${item.client.id}', '${
        tarefa.id
      }')" class="shrink-0 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs px-2.5 py-1 rounded font-semibold transition-all flex items-center" title="Marcar como Concluída">
            <i class="fa-solid fa-check mr-1"></i> Concluir
          </button>
        </div>
      `;
    });

    cartao.innerHTML = `
      <div class="flex items-center justify-between border-b border-zinc-200 pb-2">
        <div>
          <h4 class="font-bold text-zinc-900 text-sm flex items-center">
            <span class="font-mono text-xs bg-zinc-100 border border-zinc-200 px-1.5 rounded mr-2 text-zinc-700">${
              item.client.code || ''
            }</span>
            <i class="fa-solid fa-building text-zinc-400 mr-2 text-xs"></i>
            ${escaparAtributo(item.client.name)}
          </h4>
          <p class="text-xs text-zinc-500">${escaparAtributo(item.client.building || 'Local não informado')}</p>
        </div>
        <button onclick="abrirGerenciamentoPeloPopup('${item.client.id}')" class="text-xs bg-zinc-800 hover:bg-zinc-700 text-white font-medium px-3 py-1.5 rounded transition-all flex items-center shadow-2xs">
          <i class="fa-solid fa-folder-open mr-1.5 text-xs text-zinc-300"></i> Gerenciar
        </button>
      </div>
      <div class="space-y-2">
        ${htmlTarefas}
      </div>
    `;
    container.appendChild(cartao);
  });
}

function abrirModalTarefasPendentes() {
  renderizarConteudoModalTarefasPendentes();
  document.getElementById('modal-pending-tasks').classList.remove('hidden');
}

function fecharModalTarefasPendentes() {
  document.getElementById('modal-pending-tasks').classList.add('hidden');
}

/* Alguns navegadores/gerenciadores de senha preenchem o campo de busca do
   Kanban com e-mail/usuário. O filtro é transitório: ao carregar a página,
   limpamos valor e estado para não filtrar cartões sem intenção. */
function limparAutofillBuscaKanban() {
  const campo = document.getElementById('kanban-search-input');
  if (!campo) return;
  const valor = (campo.textContent || '').trim();
  // Preserva digitação real; limpa eventual conteúdo restaurado/injetado
  // (o campo agora é editável e sem histórico nativo de e-mails).
  if (valor && !valor.includes('@') && estado.buscaKanban === valor.toLowerCase()) return;
  campo.innerHTML = '';
  estado.buscaKanban = '';
}

function renderizarTudo() {
  try { sincronizarPainelFiltros(); } catch (_) {}
  /* Cada área é renderizada de forma independente. Se uma falhar, o erro vai
     para o console identificando a área e as outras continuam funcionando —
     antes, uma exceção no Kanban deixava Gantt, tabela e cronograma vazios. */
  const areas = [
    ['financeiro', calcularERenderizarFinanceiro],
    ['indicadores', renderizarEstatisticasEGraficos],
    ['kanban', renderizarQuadroKanban],
    ['gantt', renderizarGantt],
    ['tabela', renderizarTabela],
    ['cronograma', renderizarWidgetLinhaTempo],
    ['pendencias', atualizarBadgeSinoPendencias]
  ];
  areas.forEach(([nome, renderizar]) => {
    try {
      renderizar();
    } catch (erro) {
      console.error(`[render] falha ao renderizar "${nome}":`, erro);
    }
  });
}

  return {
    abrirModalTarefasPendentes,
    alternarAba,
    alternarAbaEFiltrar,
    alternarPainelFiltros,
    sincronizarPainelFiltros,
    atualizarContadorFiltros,
    contarFiltrosAtivos,
    alternarMenuMobile,
    fecharMenuMobile,
    alternarCaixaFinanceiraPrivada,
    alternarFiltroPendentes,
    atualizarBadgeSinoPendencias,
    calcularERenderizarFinanceiro,
    definirFiltroStatus,
    fecharModalTarefasPendentes,
    garantirIframeEstoque,
    limparAutofillBuscaKanban,
    preencherOpcoesFiltroTarefasPendentes,
    renderizarConteudoModalTarefasPendentes,
    renderizarEstatisticasEGraficos,
    renderizarTabela,
    renderizarTudo,
    renderizarWidgetLinhaTempo,
  };
})());
