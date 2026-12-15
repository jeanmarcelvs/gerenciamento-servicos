/* =====================================================================
 * js/visao/dialogos.js
 * Visão — modais
 * ---------------------------------------------------------------------
 * Markup e preenchimento dos modais (cadastro, tarefa rápida, pendências,
 * relatório, observações por etapa, movimentação e alteração de datas).
 * ===================================================================== */
Object.assign(Visao, (() => {
  'use strict';
  const { MESES_CURTOS, ORDEM_DAS_SITUACOES, TIPOS_DE_TAREFA } = Constantes;
  const { escaparAtributo, formatarMomentoCurto, formatarParaDDMMAAAA, obterDataHojeISO, obterHoraAgoraHHMM } = Util;
  const {
    calcularLimitesCoerencia, normalizarTipoTarefa, obterContextoMovimentacao,
    obterContextoNotasFase, obterFaseAtualNotas, obterRotuloFaseNotas
  } = Modelo;
  const estado = Estado;

function gerenteLogado() {
  try { return !!(typeof Auth !== 'undefined' && Auth.ehGerente && Auth.ehGerente()); } catch (_) { return false; }
}

function abrirModalAdicionarCliente() {
  const modal = document.getElementById('modal-add-client');
  if (modal) modal.classList.remove('hidden');
}

function fecharModalAdicionarCliente() {
  const modal = document.getElementById('modal-add-client');
  if (modal) modal.classList.add('hidden');
}

function abrirModalTarefaRapida(tipo = 'obra', clienteId = '', statusSugerido = '', tipoTarefa = 'geral') {
  const modal = document.getElementById('modal-quick-task');
  if (!modal) return;

  const tipoNormalizado = tipo === 'interno' ? 'interno' : 'obra';
  const statusValido = ['ociosa', 'agendada', 'andamento'].includes(statusSugerido) ? statusSugerido : '';
  const entradaTipo = document.getElementById('qt-type');
  const entradaStatus = document.getElementById('qt-status');
  const tituloModal = document.getElementById('qt-title');
  const seletorCliente = document.getElementById('qt-client');
  const entradaTexto = document.getElementById('qt-text');
  const entradaInicio = document.getElementById('qt-start');
  const entradaData = document.getElementById('qt-date');
  const entradaHora = document.getElementById('qt-time');
  const seletorTipoTarefa = document.getElementById('qt-task-type');

  if (entradaTipo) entradaTipo.value = tipoNormalizado;
  if (seletorTipoTarefa) {
    seletorTipoTarefa.innerHTML = TIPOS_DE_TAREFA.map(
      item => `<option value="${item.key}">${escaparAtributo(item.label)}</option>`
    ).join('');
    seletorTipoTarefa.value = normalizarTipoTarefa(tipoTarefa);
  }
  if (entradaStatus) entradaStatus.value = statusValido;

  if (seletorCliente) {
    const candidatos = estado.dadosClientes.filter(
      c => c.installationStatus !== 'cancelada' && (c.recordType === 'interno' ? 'interno' : 'obra') === tipoNormalizado
    );

    if (candidatos.length === 0) {
      seletorCliente.innerHTML = '<option value="">Nenhum registro ativo disponível</option>';
    } else {
      seletorCliente.innerHTML = candidatos
        .map(
          c =>
            `<option value="${escaparAtributo(c.id)}">${escaparAtributo(c.code ? c.code + ' - ' : '')}${escaparAtributo(
              c.name
            )}${c.building ? ' (' + escaparAtributo(c.building) + ')' : ''}</option>`
        )
        .join('');
      const clienteValido = clienteId && candidatos.some(c => c.id === clienteId);
      seletorCliente.value = clienteValido ? clienteId : candidatos[0].id;
    }
  }

  const clienteAlvo = clienteId ? estado.dadosClientes.find(c => c.id === clienteId) : null;
  if (tituloModal) {
    const contexto = clienteAlvo
      ? ` — ${clienteAlvo.code ? clienteAlvo.code + ' · ' : ''}${clienteAlvo.name}`
      : tipoNormalizado === 'interno'
        ? ' — Serviço Interno'
        : ' — Instalação Externa';
    tituloModal.textContent = 'Nova Tarefa' + contexto;
  }

  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();
  if (entradaTexto) entradaTexto.value = '';
  if (entradaInicio) entradaInicio.value = statusValido === 'andamento' ? hojeISO : '';
  if (entradaData) entradaData.value = statusValido === 'agendada' ? hojeISO : '';
  if (entradaHora) entradaHora.value = statusValido === 'agendada' ? agoraHHMM : '';

  modal.classList.remove('hidden');
  if (entradaTexto) setTimeout(() => entradaTexto.focus(), 50);
}

function fecharModalTarefaRapida() {
  const modal = document.getElementById('modal-quick-task');
  if (modal) modal.classList.add('hidden');
}

function abrirModalNotasFase(clienteId, tarefaId) {
  estado.alvoNotasFase = { clienteId, tarefaId: tarefaId || '' };
  estado.idNotaFaseEmEdicao = null;
  const modal = document.getElementById('modal-phase-notes');
  if (!modal) return;
  renderizarModalNotasFase();
  modal.classList.remove('hidden');
  const campo = document.getElementById('pn-text');
  if (campo) setTimeout(() => campo.focus(), 50);
}

function fecharModalNotasFase() {
  estado.alvoNotasFase = null;
  estado.idNotaFaseEmEdicao = null;
  const modal = document.getElementById('modal-phase-notes');
  if (modal) modal.classList.add('hidden');
}

function renderizarModalNotasFase() {
  const contexto = obterContextoNotasFase();
  if (!contexto) return;
  const faseAtual = obterFaseAtualNotas(contexto);
  const notas = Array.isArray(contexto.entidade.phaseNotes) ? contexto.entidade.phaseNotes : [];
  const notaEditada = estado.idNotaFaseEmEdicao ? notas.find(nota => nota.id === estado.idNotaFaseEmEdicao) : null;
  if (estado.idNotaFaseEmEdicao && !notaEditada) estado.idNotaFaseEmEdicao = null;

  const titulo = document.getElementById('pn-title');
  if (titulo) {
    const nomeEntidade = contexto.tipo === 'tarefa' ? contexto.entidade.text : contexto.entidade.name;
    titulo.innerHTML = `<span class="font-mono text-xs bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700 mr-1.5">${escaparAtributo(
      contexto.entidade.code || ''
    )}</span>${escaparAtributo(nomeEntidade)}`;
  }

  const rotuloEtapa = document.getElementById('pn-phase');
  if (rotuloEtapa) {
    const faseForm = notaEditada ? notaEditada.status : faseAtual;
    rotuloEtapa.textContent = notaEditada
      ? `Editando observação da etapa: ${obterRotuloFaseNotas(contexto, faseForm)}`
      : `Nova observação na etapa atual: ${obterRotuloFaseNotas(contexto, faseForm)}`;
  }

  const campo = document.getElementById('pn-text');
  if (campo) campo.value = notaEditada ? notaEditada.text : '';
  const botaoSalvar = document.getElementById('pn-submit');
  if (botaoSalvar) botaoSalvar.textContent = notaEditada ? 'Salvar edição' : 'Adicionar observação';
  const botaoCancelar = document.getElementById('pn-cancel-edit');
  if (botaoCancelar) botaoCancelar.classList.toggle('hidden', !notaEditada);

  const lista = document.getElementById('pn-list');
  if (!lista) return;

  const statusPresentes = Array.from(new Set(notas.map(nota => nota.status)));
  const ordemGrupos = [faseAtual, ...statusPresentes.filter(s => s !== faseAtual).sort((a, b) => (ORDEM_DAS_SITUACOES[a] || 9) - (ORDEM_DAS_SITUACOES[b] || 9))];

  const formatarCarimbo = (data, hora) => `${formatarParaDDMMAAAA(data)}${hora ? ' às ' + hora : ''}`;

  let html = '';
  ordemGrupos.forEach(status => {
    const doGrupo = notas.filter(nota => nota.status === status);
    const ehAtual = status === faseAtual;
    if (!doGrupo.length && !ehAtual) return;
    html += `<div class="space-y-2">
      <div class="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wide ${ehAtual ? 'text-zinc-900' : 'text-zinc-500'}">
        <span>${escaparAtributo(obterRotuloFaseNotas(contexto, status))}</span>
        ${ehAtual ? '<span class="kb-chip bg-zinc-100 text-zinc-700 border-zinc-300">etapa atual</span>' : ''}
      </div>`;
    if (!doGrupo.length) {
      html += '<div class="text-xs text-zinc-400 italic">Nenhuma observação nesta etapa ainda.</div>';
    }
    doGrupo.forEach(nota => {
      html += `<div class="p-3 rounded-lg border ${
        nota.id === estado.idNotaFaseEmEdicao ? 'border-zinc-400 bg-zinc-50' : 'border-zinc-200 bg-white'
      } text-sm space-y-1.5">
        <p class="text-zinc-800 whitespace-pre-wrap break-words">${escaparAtributo(nota.text)}</p>
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <span class="text-[11px] font-mono text-zinc-400">
            <i class="fa-regular fa-clock mr-1"></i>Criada em ${formatarCarimbo(nota.createdDate, nota.createdTime)}${
        nota.updatedDate ? ` · <span class="text-zinc-500">Atualizada em ${formatarCarimbo(nota.updatedDate, nota.updatedTime)}</span>` : ''
      }
          </span>
          <span class="flex items-center gap-1">
            <button type="button" onclick="editarNotaFase('${nota.id}')" class="text-xs text-zinc-500 hover:text-zinc-900 px-1.5 py-0.5" title="Editar"><i class="fa-solid fa-pen"></i></button>
            <button type="button" onclick="excluirNotaFase('${nota.id}')" class="text-xs text-zinc-400 hover:text-rose-600 px-1.5 py-0.5" title="Excluir"><i class="fa-solid fa-trash-can"></i></button>
          </span>
        </div>
      </div>`;
    });
    html += '</div>';
  });
  lista.innerHTML = html;
}

function cancelarEdicaoNotaFase() {
  estado.idNotaFaseEmEdicao = null;
  renderizarModalNotasFase();
}

function obterModoDataDialogo(mov) {
  if (mov.statusDestino === 'agendada') return 'agendar';
  if (!mov.ehRecuo && (mov.statusDestino === 'andamento' || mov.statusDestino === 'concluida')) return 'momento';
  return null;
}

function mostrarErroDialogo(mensagem) {
  const caixa = document.getElementById('md-error');
  if (!caixa) return;
  caixa.textContent = mensagem;
  caixa.classList.remove('hidden');
}

function limparErroDialogo() {
  const caixa = document.getElementById('md-error');
  if (caixa) caixa.classList.add('hidden');
}

function abrirDialogoMovimentacao(alvo, tipoEntidade, statusDestino, ehRecuo) {
  const mov = { alvo, tipoEntidade, statusDestino, ehRecuo };
  const contexto = obterContextoMovimentacao(mov);
  const modal = document.getElementById('modal-move-dialog');
  if (!contexto || !modal) return;
  estado.movimentacaoPendente = mov;

  const elemento = id => document.getElementById(id);
  const nome = contexto.tipo === 'tarefa' ? contexto.entidade.text : contexto.entidade.name;
  const rotuloOrigem = obterRotuloFaseNotas(contexto, obterFaseAtualNotas(contexto));
  const rotuloDestino = obterRotuloFaseNotas(contexto, statusDestino);

  elemento('md-title').textContent = ehRecuo ? 'Recuar / reagendar etapa' : 'Mover para: ' + rotuloDestino;
  elemento('md-subtitle').innerHTML = `<span class="font-mono text-xs bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700 mr-1">${escaparAtributo(
    contexto.entidade.code || ''
  )}</span>${escaparAtributo(nome)} · ${escaparAtributo(rotuloOrigem)} ➔ <strong>${escaparAtributo(rotuloDestino)}</strong>`;

  elemento('md-reason-section').classList.toggle('hidden', !ehRecuo);
  elemento('md-reason-text').value = '';
  elemento('md-reason-preset').value = '';
  elemento('md-is-correction').checked = false;

  const modo = obterModoDataDialogo(mov);
  elemento('md-date-section').classList.toggle('hidden', !modo);
  elemento('md-sched-block').classList.toggle('hidden', modo !== 'agendar');
  elemento('md-when-block').classList.toggle('hidden', modo !== 'momento');
  elemento('md-pass').value = '';
  elemento('md-pass-block').classList.add('hidden');
  limparErroDialogo();

  if (modo === 'agendar') {
    elemento('md-sched-date').value = contexto.entidade.scheduledDate || '';
    // Sem mínimo de cadastro: agendamento retroativo é permitido.
    elemento('md-sched-date').min = '';
    elemento('md-sched-time').value = contexto.entidade.scheduledTime || '';
    atualizarEstadoDialogoMovimentacao();
  } else if (modo === 'momento') {
    elemento('md-when-label').textContent = statusDestino === 'andamento' ? 'Data e hora de início' : 'Data e hora de conclusão';
    elemento('md-retro-toggle').checked = false;
    const limites = calcularLimitesCoerencia(contexto.entidade, contexto.tipo, statusDestino);
    elemento('md-when-date').min = limites.min ? limites.min.data : '';
    elemento('md-when-date').max = obterDataHojeISO();
    alternarRetroDialogo();
  }

  modal.classList.remove('hidden');
  setTimeout(() => {
    const foco = ehRecuo ? elemento('md-reason-preset') : modo === 'agendar' ? elemento('md-sched-date') : elemento('md-confirm');
    if (foco) foco.focus();
  }, 50);
}

function alternarRetroDialogo() {
  const elemento = id => document.getElementById(id);
  elemento('md-when-date').value = obterDataHojeISO();
  elemento('md-when-time').value = obterHoraAgoraHHMM();
  elemento('md-pass').value = '';
  limparErroDialogo();
  atualizarEstadoDialogoMovimentacao();
}

function atualizarEstadoDialogoMovimentacao() {
  const mov = estado.movimentacaoPendente;
  if (!mov) return;
  const contexto = obterContextoMovimentacao(mov);
  if (!contexto) return;
  const elemento = id => document.getElementById(id);
  const modo = obterModoDataDialogo(mov);
  const gerente = gerenteLogado();
  let senhaNecessaria = false;

  if (modo === 'momento') {
    const ativo = elemento('md-retro-toggle').checked;
    elemento('md-when-date').disabled = !ativo;
    elemento('md-when-time').disabled = !ativo;
    if (ativo) {
      senhaNecessaria = !gerente;
      const limites = calcularLimitesCoerencia(contexto.entidade, contexto.tipo, mov.statusDestino);
      const inferior = limites.min
        ? `${formatarMomentoCurto(limites.min.data, limites.min.hora)} (${limites.min.rotulo.toLowerCase()})`
        : 'sem limite anterior';
      const superior = limites.max
        ? ` e ${formatarMomentoCurto(limites.max.data, limites.max.hora)} (${limites.max.rotulo.toLowerCase()})`
        : ' e agora';
      const sufixo = gerente ? 'Gerente logado: não é exigida senha.' : 'Exige a senha de autorização.';
      elemento('md-hint').textContent = limites.min || limites.max
        ? `Registro retroativo: informe uma data/hora entre ${inferior}${superior}. ${sufixo}`
        : `Registro retroativo: informe a data/hora real do evento (não pode ser futura). A data agendada e o cadastro não limitam este registro. ${sufixo}`;
    } else {
      elemento('md-hint').textContent =
        'O registro será feito automaticamente com a data e a hora de agora. Marque a opção acima somente para registro retroativo.';
    }
  } else if (modo === 'agendar') {
    const dataEscolhida = elemento('md-sched-date').value;
    const retroativo = !!dataEscolhida && dataEscolhida < obterDataHojeISO();
    senhaNecessaria = retroativo && !gerente;
    elemento('md-hint').textContent = retroativo
      ? (gerente
          ? 'Data anterior a hoje é registro retroativo. Gerente logado: não é exigida senha.'
          : 'Data anterior a hoje é registro retroativo e exige a senha de autorização.')
      : 'Informe para qual data e hora a tarefa foi agendada. O momento do agendamento é registrado automaticamente.';
  }
  elemento('md-pass-block').classList.toggle('hidden', !senhaNecessaria);
}

function fecharModalMotivo() {
  estado.movimentacaoPendente = null;
  const modal = document.getElementById('modal-move-dialog');
  if (modal) modal.classList.add('hidden');
}

function definirCamposEdicaoDatas(tipo) {
  const tarefa = tipo === 'tarefa';
  return [
    { chave: 'agendamento', rotulo: 'Registrado em (quando o agendamento foi lançado no sistema)', minOrdem: 1, campos: [['scheduledAtDate', 'scheduledAtTime']] },
    { chave: 'agendado', rotulo: 'Agendado para (data marcada do serviço)', minOrdem: 1, campos: [['scheduledDate', 'scheduledTime']] },
    { chave: 'prazo', rotulo: 'Prazo de conclusão (opcional — não é a data agendada)', minOrdem: 1, campos: [['deadlineDate', 'deadlineTime']] },
    {
      chave: 'inicio',
      rotulo: 'Início (entrou em andamento)',
      minOrdem: 3,
      campos: tarefa ? [['inProgressDate', 'inProgressTime'], ['startDate', 'startTime']] : [['startDate', 'startTime']]
    },
    { chave: 'conclusao', rotulo: 'Conclusão', minOrdem: 4, campos: [['completionDate', 'completionTime']] }
  ];
}

function abrirModalEditarDatas(clienteId, tarefaId) {
  const cliente = estado.dadosClientes.find(item => item.id === clienteId);
  const modal = document.getElementById('modal-edit-dates');
  if (!cliente || !modal) return;
  let tipo = 'cliente';
  let entidade = cliente;
  if (tarefaId) {
    const tarefa = (cliente.tasks || []).find(item => item.id === tarefaId);
    if (!tarefa) return;
    tipo = 'tarefa';
    entidade = tarefa;
  }
  const contexto = { tipo, entidade, cliente };
  const ordemAtual = ORDEM_DAS_SITUACOES[obterFaseAtualNotas(contexto)] || 1;

  const lerValor = (definicao, indice) => entidade[definicao.campos[0][indice]] || (definicao.campos[1] ? entidade[definicao.campos[1][indice]] || '' : '');
  const definicoes = definirCamposEdicaoDatas(tipo).filter(definicao => definicao.minOrdem <= ordemAtual || lerValor(definicao, 0));
  const original = {};
  definicoes.forEach(definicao => {
    original[definicao.chave] = { data: lerValor(definicao, 0), hora: lerValor(definicao, 1) };
  });
  estado.edicaoDatas = { contexto, definicoes, original };

  const nome = tipo === 'tarefa' ? entidade.text : entidade.name;
  document.getElementById('ed-subtitle').innerHTML = `<span class="font-mono text-xs bg-zinc-100 border border-zinc-200 px-1.5 py-0.5 rounded font-bold text-zinc-700 mr-1">${escaparAtributo(
    entidade.code || ''
  )}</span>${escaparAtributo(nome)} · etapa atual: <strong>${escaparAtributo(obterRotuloFaseNotas(contexto, obterFaseAtualNotas(contexto)))}</strong>`;

  const entradaCss = 'w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50';
  let campos = `<div class="text-xs text-zinc-500 bg-zinc-50 border border-zinc-200 rounded-lg px-3 py-2"><strong>Cadastro:</strong> ${formatarMomentoCurto(
    entidade.registrationDate,
    entidade.registrationTime
  )} <span class="text-zinc-400">(data de registro no sistema; pode ser posterior a um agendamento/execução retroativa)</span></div>`;
  if (!definicoes.length) campos += '<p class="text-xs text-zinc-500 italic">Esta etapa ainda não possui datas além do cadastro.</p>';
  definicoes.forEach(definicao => {
    campos += `<div class="space-y-1">
      <label class="block text-xs font-bold text-zinc-700 uppercase">${definicao.rotulo}</label>
      <div class="grid grid-cols-2 gap-2">
        <input type="date" id="ed-${definicao.chave}-date" value="${escaparAtributo(original[definicao.chave].data)}" class="${entradaCss}">
        <input type="time" id="ed-${definicao.chave}-time" value="${escaparAtributo(original[definicao.chave].hora)}" class="${entradaCss}">
      </div></div>`;
  });
  document.getElementById('ed-fields').innerHTML = campos;
  document.getElementById('ed-pass').value = '';
  const blocoSenha = document.getElementById('ed-pass-block');
  if (blocoSenha) blocoSenha.classList.toggle('hidden', gerenteLogado());
  document.getElementById('ed-error').classList.add('hidden');
  modal.classList.remove('hidden');
}

function fecharModalEditarDatas() {
  estado.edicaoDatas = null;
  const modal = document.getElementById('modal-edit-dates');
  if (modal) modal.classList.add('hidden');
}

function abrirModalConfiguracaoRelatorio() {
  const dataInicio = document.getElementById('rep-date-start');
  const dataFim = document.getElementById('rep-date-end');
  const hojeISO = obterDataHojeISO();
  if (dataInicio) dataInicio.value = hojeISO;
  if (dataFim) dataFim.value = hojeISO;
  gerarCartoesMesesReferenciaUI();
  alternarAbaRelatorio('cycles');
  const modalRelatorio = document.getElementById('modal-report-config');
  if (modalRelatorio) modalRelatorio.classList.remove('hidden');
}

function alternarAbaRelatorio(aba) {
  estado.abaRelatorioAtiva = aba;
  const botaoCiclos = document.getElementById('tab-btn-cycles');
  const botaoPersonalizado = document.getElementById('tab-btn-custom');
  if (botaoCiclos) {
    botaoCiclos.className =
      aba === 'cycles'
        ? 'py-2 text-sm font-bold rounded-md transition-all bg-white text-zinc-900 shadow-2xs'
        : 'py-2 text-sm font-semibold rounded-md transition-all text-zinc-600 hover:text-zinc-900';
  }
  if (botaoPersonalizado) {
    botaoPersonalizado.className =
      aba === 'custom'
        ? 'py-2 text-sm font-bold rounded-md transition-all bg-white text-zinc-900 shadow-2xs'
        : 'py-2 text-sm font-semibold rounded-md transition-all text-zinc-600 hover:text-zinc-900';
  }

  const secaoCiclos = document.getElementById('report-section-cycles');
  const secaoPersonalizada = document.getElementById('report-section-custom');
  if (secaoCiclos) secaoCiclos.classList.toggle('hidden', aba !== 'cycles');
  if (secaoPersonalizada) secaoPersonalizada.classList.toggle('hidden', aba !== 'custom');
}

function gerarCartoesMesesReferenciaUI() {
  const container = document.getElementById('ref-months-grid');
  if (!container) return;
  container.innerHTML = '';
  const hoje = new Date();

  for (let i = -10; i <= 2; i++) {
    const ponteiro = new Date(hoje.getFullYear(), hoje.getMonth() + i, 1);
    const mes = ponteiro.getMonth();
    const ano = ponteiro.getFullYear();
    const dataInicial = new Date(ano, mes - 1, 6);
    const dataFinal = new Date(ano, mes, 5, 23, 59, 59);
    const nomeReferencia = `${MESES_CURTOS[mes]}/${ano}`;

    const rotuloCartao = document.createElement('label');
    rotuloCartao.className = 'relative block cursor-pointer select-none group';
    rotuloCartao.innerHTML = `
      <input type="checkbox" name="ref-month-card" value="${dataInicial.toISOString().split('T')[0]}|${
      dataFinal.toISOString().split('T')[0]
    }|${nomeReferencia}" ${i === 0 ? 'checked' : ''} class="cycle-card-input sr-only">
      <div class="cycle-card-box p-2.5 rounded-lg border border-zinc-200 bg-white transition-all flex flex-col justify-between h-full">
        <span class="text-xs font-bold text-zinc-900">${nomeReferencia}</span>
        <span class="text-[10px] text-zinc-500 font-mono mt-0.5">06/${String(mes).padStart(2, '0')} a 05/${String(
      mes + 1
    ).padStart(2, '0')}</span>
      </div>
    `;
    container.appendChild(rotuloCartao);
  }
}

function selecionarTodosMesesReferencia(marcado) {
  document.querySelectorAll('input[name="ref-month-card"]').forEach(checkbox => {
    checkbox.checked = marcado;
  });
}

function fecharModalConfiguracaoRelatorio() {
  const modalRelatorio = document.getElementById('modal-report-config');
  if (modalRelatorio) modalRelatorio.classList.add('hidden');
}



/* =====================================================================
 * js/templates/modal-cadastro.js
 * Template — Modal de cadastro
 * ---------------------------------------------------------------------
 * Novo registro de obra ou serviço interno.
 * Markup movido do index.html sem alteração: os IDs são contrato com
 * o JS (data-* são acrescentados, IDs nunca).
 * ===================================================================== */
Visao.templates.push({
  alvo: '#modals-root',
  modo: 'beforeend',
  id: 'modal-cadastro',
  html: `
  <div id="modal-add-client" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
    <div class="bg-white rounded-xl max-w-2xl w-full p-6 shadow-xl space-y-4 border border-zinc-200 max-h-[92vh] overflow-y-auto">
      <div class="flex items-center justify-between border-b border-zinc-200 pb-3">
        <h3 class="font-bold text-base text-zinc-900 flex items-center">
          <i class="fa-solid fa-plus-circle text-zinc-400 mr-2"></i> Cadastrar Novo Registro
        </h3>
        <button onclick="fecharModalAdicionarCliente()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
      </div>
      <form onsubmit="lidarComAdicionarCliente(event)" class="space-y-3.5">
        <div>
          <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Nome do Cliente / Título *</label>
          <input type="text" id="new-client-name" required placeholder="Ex: Ângelo Mário de Sá Bonfim Filho" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">CPF</label>
            <input type="text" id="new-client-cpf" inputmode="numeric" placeholder="000.000.000-00" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
          </div>
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Telefone</label>
            <input type="tel" id="new-client-phone" placeholder="(82) 98813-5713" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
          </div>
        </div>

        <div>
          <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">E-mail</label>
          <input type="email" id="new-client-email" placeholder="cliente@email.com" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
        </div>

        <div>
          <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Endereço</label>
          <input type="text" id="new-client-address" placeholder="Rua / Avenida, número - bairro" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-[1fr_150px] gap-3">
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Local / Edifício / Clínica</label>
            <input type="text" id="new-client-building" placeholder="Ex: Clínica Imagem Plena" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
          </div>
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">CEP</label>
            <input type="text" id="new-client-postal-code" inputmode="numeric" placeholder="57037-590" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
          </div>
        </div>

        <div>
          <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Ponto de Referência</label>
          <input type="text" id="new-client-reference" placeholder="Ex: em frente à Sicred" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Classificação</label>
            <select id="new-client-type" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
              <option value="obra">Obra (Instalação de Cliente)</option>
              <option value="interno">Serviço Interno (Oficina/Manutenção)</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Data Agendada</label>
            <input type="date" id="new-client-scheduled-date" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
          </div>
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Hora Agendada</label>
            <input type="time" id="new-client-scheduled-time" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
          </div>
        </div>

        <div class="flex items-center space-x-2 p-2 bg-rose-50/50 rounded-lg border border-rose-200 mt-1">
          <input type="checkbox" id="new-client-urgent" class="w-4 h-4 accent-rose-600 rounded border-zinc-300 cursor-pointer">
          <label for="new-client-urgent" class="text-xs font-bold text-rose-800 uppercase cursor-pointer flex items-center">
            <i class="fa-solid fa-triangle-exclamation mr-1.5 text-rose-600"></i> Caráter de Urgência (Alta Prioridade)
          </label>
        </div>

        <div>
          <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Observação Inicial</label>
          <textarea id="new-client-obs" rows="2" placeholder="Detalhes iniciais..." class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60"></textarea>
        </div>

        <div class="flex justify-end space-x-2 pt-2 border-t border-zinc-200">
          <button type="button" onclick="fecharModalAdicionarCliente()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg transition-all">Cancelar</button>
          <button type="submit" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-5 py-2 rounded-lg shadow-sm transition-all">Cadastrar</button>
        </div>
      </form>
    </div>
  </div>
`
});

/* =====================================================================
 * js/templates/modal-tarefa-rapida.js
 * Template — Modal de tarefa rápida
 * ---------------------------------------------------------------------
 * Criação de tarefa vinculada a um registro.
 * Markup movido do index.html sem alteração: os IDs são contrato com
 * o JS (data-* são acrescentados, IDs nunca).
 * ===================================================================== */
Visao.templates.push({
  alvo: '#modals-root',
  modo: 'beforeend',
  id: 'modal-tarefa-rapida',
  html: `
  <div id="modal-quick-task" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
    <div class="bg-white rounded-xl max-w-md w-full p-6 shadow-xl space-y-4 border border-zinc-200">
      <div class="flex items-center justify-between border-b border-zinc-200 pb-3">
        <h3 id="qt-title" class="font-bold text-base text-zinc-900">Nova Tarefa</h3>
        <button type="button" onclick="fecharModalTarefaRapida()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
      </div>
      <form onsubmit="salvarTarefaRapida(event)" class="space-y-3.5">
        <input type="hidden" id="qt-type">
        <input type="hidden" id="qt-status">
        <div>
          <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Vincular a *</label>
          <select id="qt-client" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50"></select>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Tipo da tarefa *</label>
            <select id="qt-task-type" required class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60"></select>
          </div>
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Tarefa *</label>
            <input type="text" id="qt-text" required placeholder="Ex: Trocar disjuntor do quadro 2" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
          </div>
        </div>
        <div class="grid grid-cols-3 gap-3">
          <div><label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Início</label><input type="date" id="qt-start" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-2 py-2 bg-zinc-50"></div>
          <div><label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Data limite</label><input type="date" id="qt-date" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50"></div>
          <div><label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Hora</label><input type="time" id="qt-time" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50"></div>
        </div>
        <p class="text-[11px] text-zinc-500">A tarefa herda o cadastro escolhido. O tipo define a regra de conclusão da instalação (somente o tipo <b>Instalação</b> conclui a obra). Com início, entra em "Em Andamento"; só com data, em "Agendadas"; sem data, em "Ociosas".</p>
        <div class="flex justify-end space-x-2 pt-2 border-t border-zinc-200">
          <button type="button" onclick="fecharModalTarefaRapida()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg">Cancelar</button>
          <button type="submit" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-5 py-2 rounded-lg shadow-sm">Criar Tarefa</button>
        </div>
      </form>
    </div>
  </div>
`
});

/* =====================================================================
 * js/templates/modal-pendencias.js
 * Template — Modal de pendências
 * ---------------------------------------------------------------------
 * Lista de atividades pendentes com conclusão rápida.
 * Markup movido do index.html sem alteração: os IDs são contrato com
 * o JS (data-* são acrescentados, IDs nunca).
 * ===================================================================== */
Visao.templates.push({
  alvo: '#modals-root',
  modo: 'beforeend',
  id: 'modal-pendencias',
  html: `
  <div id="modal-pending-tasks" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
    <div class="bg-white rounded-xl max-w-2xl w-full p-6 shadow-xl space-y-4 border border-zinc-200 max-h-[85vh] flex flex-col">
      <div class="flex items-center justify-between border-b border-zinc-200 pb-3">
        <div class="flex items-center space-x-2.5">
          <div class="bg-zinc-100 text-zinc-600 p-2.5 rounded-xl"><i class="fa-solid fa-bell text-lg"></i></div>
          <div>
            <h3 class="font-bold text-base text-zinc-900">Atividades Pendentes</h3>
            <p id="popup-pending-count" class="text-xs text-zinc-500">Calculando pendências...</p>
          </div>
        </div>
        <button onclick="fecharModalTarefasPendentes()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
      </div>

      <div id="pending-modal-list" class="overflow-y-auto space-y-3.5 flex-1 pr-1">
        <!-- Renderizado via JS -->
      </div>

      <div class="flex items-center justify-between pt-3 border-t border-zinc-200">
        <button onclick="irFiltrarPendentesNaTabela()" class="bg-white hover:bg-zinc-50 text-zinc-700 border border-zinc-300 text-xs font-semibold px-3.5 py-2 rounded-lg transition-all flex items-center">
          <i class="fa-solid fa-filter mr-1.5"></i> Filtrar na Tabela
        </button>
        <button onclick="fecharModalTarefasPendentes()" class="bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-all">Fechar</button>
      </div>
    </div>
  </div>
`
});

/* =====================================================================
 * js/templates/modal-relatorio.js
 * Template — Modal de relatório
 * ---------------------------------------------------------------------
 * Configuração de filtros, ciclos e conteúdo do relatório executivo.
 * Markup movido do index.html sem alteração: os IDs são contrato com
 * o JS (data-* são acrescentados, IDs nunca).
 * ===================================================================== */
Visao.templates.push({
  alvo: '#modals-root',
  modo: 'beforeend',
  id: 'modal-relatorio',
  html: `
  <div id="modal-report-config" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
    <div class="bg-white rounded-xl max-w-xl w-full p-6 shadow-xl space-y-4 border border-zinc-200 max-h-[90vh] overflow-y-auto">
      <div class="flex items-center justify-between border-b border-zinc-200 pb-3">
        <h3 class="font-bold text-base text-zinc-900 flex items-center">
          <i class="fa-solid fa-file-pdf text-zinc-400 mr-2"></i> Relatório Executivo Personalizado
        </h3>
        <button onclick="fecharModalConfiguracaoRelatorio()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
      </div>

      <div class="space-y-4 text-sm">
        <!-- Escopo do Relatório -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Escopo de Registros</label>
            <select id="rep-scope-type" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
              <option value="all">Todas as Obras e Serviços</option>
              <option value="obra">Somente Instalações Externas (Obras)</option>
              <option value="interno">Somente Serviços Internos (Cycosa)</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Status Operacional / Fila</label>
            <select id="rep-status-filter" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
              <option value="all">Todos os Status</option>
              <option value="ociosa">Ociosas (Sem Agendamento)</option>
              <option value="agendada">Agendadas / Programadas</option>
              <option value="andamento">Em Andamento / Execução</option>
              <option value="concluida">Concluídas / Feitas</option>
              <option value="cancelada">Canceladas</option>
            </select>
          </div>
        </div>

        <!-- Filtro Específico de Instalação / Local -->
        <div>
          <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Filtrar por Instalação / Local Específico (Opcional)</label>
          <input type="text" id="rep-building-filter" placeholder="Ex: Ed. Venanzi, Oficina, etc. (Deixe em branco para todos)" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
        </div>

        <!-- Checkbox Avançado para Tarefas -->
        <div class="p-3 bg-zinc-50 rounded-lg border border-zinc-200 space-y-2">
          <label class="flex items-center space-x-2 cursor-pointer">
            <input type="checkbox" id="rep-filter-only-pending-tasks" class="w-4 h-4 accent-brand rounded">
            <span class="text-sm font-bold text-zinc-900">Mostrar somente instalações/serviços com Tarefas Pendentes</span>
          </label>
          <p class="text-xs text-zinc-500 pl-6">Filtra o relatório para exibir apenas registros que possuem pendências ativas em aberto.</p>
        </div>

        <!-- Período de Apuração -->
        <div class="space-y-2">
          <label class="block text-xs font-bold text-zinc-700 uppercase">Período de Apuração / Ciclos</label>
          <div class="flex space-x-2 bg-zinc-100 p-1 rounded-lg">
            <button type="button" onclick="alternarAbaRelatorio('cycles')" id="tab-btn-cycles" class="flex-1 py-2 text-sm font-bold rounded-md transition-all bg-white text-zinc-900 shadow-2xs">Ciclos Mensais (06 a 05)</button>
            <button type="button" onclick="alternarAbaRelatorio('custom')" id="tab-btn-custom" class="flex-1 py-2 text-sm font-semibold rounded-md transition-all text-zinc-600 hover:text-zinc-900">Período Específico</button>
          </div>
        </div>

        <div id="report-section-cycles" class="space-y-2">
          <div class="flex justify-between items-center text-xs">
            <span class="font-semibold text-zinc-600">Selecione os Ciclos:</span>
            <div class="space-x-2">
              <button type="button" onclick="selecionarTodosMesesReferencia(true)" class="text-brand-strong font-semibold hover:underline">Marcar Todos</button>
              <span class="text-zinc-300">|</span>
              <button type="button" onclick="selecionarTodosMesesReferencia(false)" class="text-zinc-600 font-bold hover:underline">Desmarcar</button>
            </div>
          </div>
          <div id="ref-months-grid" class="grid grid-cols-3 gap-2 max-h-40 overflow-y-auto p-1 border border-zinc-200 rounded-lg bg-zinc-50">
            <!-- Preenchido via JS -->
          </div>
        </div>

        <div id="report-section-custom" class="grid grid-cols-2 gap-3 hidden">
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Data Início</label>
            <input type="date" id="rep-date-start" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
          </div>
          <div>
            <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Data Fim</label>
            <input type="date" id="rep-date-end" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
          </div>
        </div>

        <div class="space-y-2 pt-2 border-t border-zinc-100">
          <label class="flex items-center space-x-2 cursor-pointer">
            <input type="checkbox" id="rep-inc-tasks" checked class="w-4 h-4 accent-brand rounded">
            <span class="text-sm text-zinc-700 font-medium">Incluir Checklist de Atividades Detalhado</span>
          </label>
          <label class="flex items-center space-x-2 cursor-pointer">
            <input type="checkbox" id="rep-inc-obs" checked class="w-4 h-4 accent-brand rounded">
            <span class="text-sm text-zinc-700 font-medium">Incluir Observações de Campo</span>
          </label>
        </div>
      </div>

      <div class="flex justify-end space-x-2 pt-3 border-t border-zinc-200">
        <button type="button" onclick="fecharModalConfiguracaoRelatorio()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg transition-all">Cancelar</button>
        <button type="button" onclick="gerarRelatorioPDFParametrizado()" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-5 py-2 rounded-lg shadow-sm transition-all flex items-center">
          <i class="fa-solid fa-print mr-2"></i> Gerar Relatório Executivo
        </button>
      </div>
    </div>
  </div>
`
});

/* =====================================================================
 * js/templates/modal-notas-etapa.js
 * Template — Modal de observações por etapa
 * ---------------------------------------------------------------------
 * Notas vinculadas à coluna do cartão no Kanban.
 * Markup movido do index.html sem alteração: os IDs são contrato com
 * o JS (data-* são acrescentados, IDs nunca).
 * ===================================================================== */
Visao.templates.push({
  alvo: '#modals-root',
  modo: 'beforeend',
  id: 'modal-notas-etapa',
  html: `
  <div id="modal-phase-notes" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
    <div class="bg-white rounded-xl max-w-lg w-full p-6 shadow-xl space-y-4 border border-zinc-200 max-h-[88vh] flex flex-col">
      <div class="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-zinc-900 flex items-center"><i class="fa-regular fa-note-sticky text-zinc-400 mr-2"></i> Observações do Cartão</h3>
          <p id="pn-title" class="text-sm text-zinc-600 mt-1 truncate"></p>
        </div>
        <button type="button" onclick="fecharModalNotasFase()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
      </div>
      <div class="space-y-2">
        <label id="pn-phase" class="block text-xs font-bold text-zinc-700 uppercase"></label>
        <textarea id="pn-text" rows="3" placeholder="Ex: Testando! (data e hora são registradas automaticamente)" onkeydown="if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){salvarNotaFase();}" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60"></textarea>
        <div class="flex justify-end gap-2">
          <button type="button" id="pn-cancel-edit" onclick="cancelarEdicaoNotaFase()" class="hidden bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold px-3 py-2 rounded-lg">Cancelar edição</button>
          <button type="button" id="pn-submit" onclick="salvarNotaFase()" class="bg-zinc-900 hover:bg-zinc-700 text-white text-xs font-bold px-4 py-2 rounded-lg shadow-sm">Adicionar observação</button>
        </div>
      </div>
      <div id="pn-list" class="overflow-y-auto space-y-4 flex-1 pr-1 border-t border-zinc-100 pt-3"></div>
    </div>
  </div>
`
});

/* =====================================================================
 * js/templates/modal-movimentacao.js
 * Template — Modal de movimentação de etapa
 * ---------------------------------------------------------------------
 * Motivo, datas e autorização retroativa ao mover cartões.
 * Markup movido do index.html sem alteração: os IDs são contrato com
 * o JS (data-* são acrescentados, IDs nunca).
 * ===================================================================== */
Visao.templates.push({
  alvo: '#modals-root',
  modo: 'beforeend',
  id: 'modal-movimentacao',
  html: `
  <div id="modal-move-dialog" onkeydown="if(event.key==='Escape'){fecharModalMotivo();}else if(event.key==='Enter'&&event.target.tagName!=='TEXTAREA'&&event.target.tagName!=='BUTTON'){event.preventDefault();confirmarMotivoMovimentacao();}" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
    <div class="bg-white rounded-xl max-w-md w-full p-6 shadow-xl space-y-4 border border-zinc-200 max-h-[90vh] overflow-y-auto">
      <div class="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3">
        <div class="min-w-0">
          <h3 id="md-title" class="font-bold text-base text-zinc-900">Mover cartão</h3>
          <p id="md-subtitle" class="text-sm text-zinc-600 mt-1"></p>
        </div>
        <button type="button" onclick="fecharModalMotivo()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
      </div>

      <!-- Motivo (apenas recuos / reagendamentos) -->
      <div id="md-reason-section" class="space-y-2 hidden">
        <label class="block text-xs font-bold text-zinc-700 uppercase">Motivo da movimentação</label>
        <select id="md-reason-preset" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
          <option value="">Selecione um motivo...</option>
          <option value="Reagendamento a pedido do cliente">Reagendamento a pedido do cliente</option>
          <option value="Falta de material / equipamento">Falta de material / equipamento</option>
          <option value="Imprevisto na execução">Imprevisto na execução</option>
          <option value="Retrabalho / correção técnica">Retrabalho / correção técnica</option>
          <option value="Cancelamento">Cancelamento</option>
          <option value="Outro motivo">Outro motivo</option>
        </select>
        <textarea id="md-reason-text" rows="2" placeholder="Justificativa (opcional se escolher um motivo)" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60"></textarea>
        <label class="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
          <input type="checkbox" id="md-is-correction" class="w-4 h-4 accent-slate-600 rounded">
          Foi um engano (coluna errada) — registrar como correção
        </label>
      </div>

      <!-- Datas -->
      <div id="md-date-section" class="space-y-3 hidden">
        <div id="md-sched-block" class="space-y-1.5 hidden">
          <label class="block text-xs font-bold text-zinc-700 uppercase">Agendada para quando? *</label>
          <div class="grid grid-cols-2 gap-2">
            <input type="date" id="md-sched-date" oninput="atualizarEstadoDialogoMovimentacao()" onchange="atualizarEstadoDialogoMovimentacao()" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
            <input type="time" id="md-sched-time" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50" title="Hora do agendamento">
          </div>
        </div>

        <div id="md-when-block" class="space-y-1.5 hidden">
          <label id="md-when-label" class="block text-xs font-bold text-zinc-700 uppercase">Data e hora</label>
          <div class="grid grid-cols-2 gap-2">
            <input type="date" id="md-when-date" disabled class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-100 disabled:text-zinc-500">
            <input type="time" id="md-when-time" disabled class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-100 disabled:text-zinc-500">
          </div>
          <label class="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer pt-1">
            <input type="checkbox" id="md-retro-toggle" onchange="alternarRetroDialogo()" class="w-4 h-4 accent-brand rounded">
            Informar outra data/hora (registro retroativo)
          </label>
        </div>

        <p id="md-hint" class="text-[11px] text-zinc-500"></p>

        <div id="md-pass-block" class="space-y-1 hidden">
          <label class="block text-xs font-bold text-rose-800 uppercase"><i class="fa-solid fa-lock mr-1"></i> Senha de autorização</label>
          <input type="text" id="md-pass" name="aut-retro-mov" autocomplete="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" placeholder="Senha para registro retroativo" class="pass-mask w-full text-sm border border-rose-300 rounded-lg px-3 py-2 bg-rose-50/40 focus:outline-none focus:ring-1 focus:ring-rose-500">
        </div>
      </div>

      <p id="md-error" class="hidden text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"></p>

      <div class="flex justify-end space-x-2 pt-2 border-t border-zinc-200">
        <button type="button" onclick="fecharModalMotivo()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg transition-all">Cancelar</button>
        <button type="button" id="md-confirm" onclick="confirmarMotivoMovimentacao()" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-5 py-2 rounded-lg shadow-sm transition-all">Confirmar</button>
      </div>
    </div>
  </div>
`
});

/* =====================================================================
 * js/templates/modal-editar-datas.js
 * Template — Modal de alteração de datas
 * ---------------------------------------------------------------------
 * Correção retroativa de datas com senha de autorização.
 * Markup movido do index.html sem alteração: os IDs são contrato com
 * o JS (data-* são acrescentados, IDs nunca).
 * ===================================================================== */
Visao.templates.push({
  alvo: '#modals-root',
  modo: 'beforeend',
  id: 'modal-editar-datas',
  html: `
  <div id="modal-edit-dates" onkeydown="if(event.key==='Escape'){fecharModalEditarDatas();}" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
    <div class="bg-white rounded-xl max-w-md w-full p-6 shadow-xl space-y-4 border border-zinc-200 max-h-[90vh] overflow-y-auto">
      <div class="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3">
        <div class="min-w-0">
          <h3 class="font-bold text-base text-zinc-900 flex items-center"><i class="fa-solid fa-calendar-days text-zinc-400 mr-2"></i> Alterar datas (retroativo)</h3>
          <p id="ed-subtitle" class="text-sm text-zinc-600 mt-1"></p>
        </div>
        <button type="button" onclick="fecharModalEditarDatas()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
      </div>
      <p class="text-[11px] text-zinc-500">As datas precisam ser coerentes entre si (cadastro → agendamento → início → conclusão) e não podem ser futuras. Gerente logado não precisa de senha; nos demais casos a alteração exige a senha de autorização. Tudo fica registrado no histórico.</p>
      <div id="ed-fields" class="space-y-3"></div>
      <div id="ed-pass-block" class="space-y-1">
        <label class="block text-xs font-bold text-rose-800 uppercase"><i class="fa-solid fa-lock mr-1"></i> Senha de autorização</label>
        <input type="text" id="ed-pass" name="aut-retro-datas" autocomplete="off" spellcheck="false" data-lpignore="true" data-1p-ignore="true" placeholder="Senha para alterar datas" onkeydown="if(event.key==='Enter'){event.preventDefault();salvarEdicaoDatas();}" class="pass-mask w-full text-sm border border-rose-300 rounded-lg px-3 py-2 bg-rose-50/40 focus:outline-none focus:ring-1 focus:ring-rose-500">
      </div>
      <p id="ed-error" class="hidden text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2"></p>
      <div class="flex justify-end space-x-2 pt-2 border-t border-zinc-200">
        <button type="button" onclick="fecharModalEditarDatas()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg transition-all">Cancelar</button>
        <button type="button" onclick="salvarEdicaoDatas()" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-5 py-2 rounded-lg shadow-sm transition-all">Salvar datas</button>
      </div>
    </div>
  </div>
`
});

/* =====================================================================
 * js/templates/modal-mover-mobile.js
 * Template — Seletor de etapa para o celular
 * ---------------------------------------------------------------------
 * Substitui o arrastar-e-soltar ao toque por uma lista de etapas com alvos
 * grandes. As ações chamam as MESMAS funções do desktop (moverTarefaParaStatus
 * / moverClienteParaStatus), preservando motivos, datas e regras.
 * ===================================================================== */
Visao.templates.push({
  alvo: '#modals-root',
  modo: 'beforeend',
  id: 'modal-mover-mobile',
  html: `
  <div id="modal-mover-mobile" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print" role="dialog" aria-modal="true" aria-labelledby="mm-title">
    <div class="modal-painel bg-white rounded-xl max-w-md w-full p-6 shadow-xl space-y-4 border border-zinc-200">
      <div class="modal-cabecalho flex items-start justify-between gap-3 border-b border-zinc-200 pb-3">
        <div class="min-w-0">
          <h3 id="mm-title" class="font-bold text-base text-zinc-900">Mover cartão</h3>
          <p id="mm-sub" class="text-sm text-zinc-600 mt-1"></p>
        </div>
        <button type="button" onclick="fecharModalMoverMobile()" class="text-zinc-400 hover:text-zinc-700 p-1" aria-label="Fechar seletor de etapa"><i class="fa-solid fa-xmark text-lg"></i></button>
      </div>
      <div id="mm-corpo" class="modal-corpo space-y-2"></div>
      <div class="modal-acoes flex justify-end gap-2 pt-2 border-t border-zinc-200">
        <button type="button" id="mm-abrir" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2.5 rounded-lg transition-all" onclick="abrirCartaoDoSeletorMobile()">
          <i class="fa-solid fa-pen-to-square mr-1.5"></i> Abrir / editar
        </button>
        <button type="button" onclick="fecharModalMoverMobile()" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-5 py-2.5 rounded-lg shadow-sm transition-all">Fechar</button>
      </div>
    </div>
  </div>
`
});

  return {
    abrirDialogoMovimentacao,
    abrirModalAdicionarCliente,
    abrirModalConfiguracaoRelatorio,
    abrirModalEditarDatas,
    abrirModalNotasFase,
    abrirModalTarefaRapida,
    alternarAbaRelatorio,
    alternarRetroDialogo,
    atualizarEstadoDialogoMovimentacao,
    cancelarEdicaoNotaFase,
    definirCamposEdicaoDatas,
    fecharModalAdicionarCliente,
    fecharModalConfiguracaoRelatorio,
    fecharModalEditarDatas,
    fecharModalMotivo,
    fecharModalNotasFase,
    fecharModalTarefaRapida,
    gerarCartoesMesesReferenciaUI,
    limparErroDialogo,
    mostrarErroDialogo,
    obterModoDataDialogo,
    renderizarModalNotasFase,
    selecionarTodosMesesReferencia,
  };
})());
