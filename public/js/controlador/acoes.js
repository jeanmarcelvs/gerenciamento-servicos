/* =====================================================================
 * js/controlador/acoes.js
 * Controlador — ações
 * ---------------------------------------------------------------------
 * Toda ação que altera dados ou estado: cadastrar, salvar, mover de etapa,
 * prioridades, filtros, notas, datas retroativas, relatório e renderização geral.
 * ===================================================================== */
const Controlador = (() => {
  'use strict';
  const { CHAVE_DE_SEGURANCA, ORDEM_DAS_SITUACOES, SENHA_RETROATIVA, VERSAO_DOS_DADOS } = Constantes;
  const {
    compararMomentos, escaparAtributo, formatarMomentoCurto, formatarParaDDMMAAAA, normalizarTexto,
    obterDataHojeISO, obterHoraAgoraHHMM
  } = Util;
  const {
    atribuirCodigosMinimalistas, extrairListaDoBackup, normalizarCliente, normalizarTarefa,
    normalizarTipoTarefa, obterContextoNotasFase, obterFaseAtualNotas, registrarEventoHistorico,
    sanearListaRegistros, sincronizarStatusInstalacao
  } = Modelo;
  const { gerenciadorArmazenamento, salvarEstado } = Armazenamento;
  const {
    abrirTelaGerenciamento, alternarAba, alternarFiltroPendentes,
    atualizarCamposGerenciamentoCliente, atualizarStatusNaTela, exibirAviso,
    fecharModalAdicionarCliente, fecharModalConfiguracaoRelatorio, fecharModalEditarDatas,
    fecharModalTarefaRapida, fecharModalTarefasPendentes, preencherOpcoesFiltroTarefasPendentes,
    renderizarConteudoModalTarefasPendentes, renderizarModalNotasFase, renderizarQuadroKanban,
    renderizarTudo
  } = Visao;
  const estado = Estado;

/* Chaves do módulo de estoque (mesma origem, mesmo localStorage). */
const CHAVE_ESTOQUE = 'estoque_materiais_wallbox_db';
const CHAVE_ESTOQUE_SEGURANCA = 'estoque_materiais_wallbox_db_seguranca';

/* Lê o banco do estoque para incluir no backup completo. Retorna null quando
   o módulo nunca foi usado neste navegador ou o conteúdo está ilegível. */
function lerEstoqueParaBackup() {
  try {
    const bruto = gerenciadorArmazenamento.obterItem(CHAVE_ESTOQUE);
    if (!bruto) return null;
    const dados = JSON.parse(bruto);
    if (!dados || typeof dados !== 'object' || !Array.isArray(dados.materiais)) return null;
    return dados;
  } catch (erro) {
    console.warn('Não foi possível ler o estoque para o backup:', erro);
    return null;
  }
}

/* Backup COMPLETO: cadastros (obras) + estoque (materiais, movimentações,
   fornecedores, preços, cotação). O formato antigo (só `data`) continua
   aceito na importação, para não invalidar backups anteriores. */
function exportarDadosJSON() {
  const estoque = lerEstoqueParaBackup();
  const pacote = {
    app: 'quadro-controle-obras',
    schemaVersion: VERSAO_DOS_DADOS,
    exportedAt: new Date().toISOString(),
    count: estado.dadosClientes.length,
    data: estado.dadosClientes,
    modulos: estoque ? ['obras', 'estoque'] : ['obras'],
    estoque,
    resumo: {
      cadastros: estado.dadosClientes.length,
      tarefas: estado.dadosClientes.reduce((soma, c) => soma + (Array.isArray(c.tasks) ? c.tasks.length : 0), 0),
      materiais: estoque ? estoque.materiais.length : 0,
      movimentacoes: estoque && Array.isArray(estoque.movimentacoes) ? estoque.movimentacoes.length : 0
    }
  };
  const blob = new Blob([JSON.stringify(pacote, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const linkDownload = document.createElement('a');
  linkDownload.href = url;
  linkDownload.download = 'backup_completo_' + obterDataHojeISO() + '.json';
  document.body.appendChild(linkDownload);
  linkDownload.click();
  document.body.removeChild(linkDownload);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  exibirAviso(
    estoque
      ? `Backup completo exportado: ${pacote.resumo.cadastros} cadastro(s) e ${pacote.resumo.materiais} material(is) de estoque.`
      : `Backup de cadastros exportado (${pacote.resumo.cadastros}). O módulo de estoque ainda não tem dados neste navegador.`
  );
}

function importarDadosJSON(evento) {
  const entrada = evento.target;
  const arquivo = entrada.files && entrada.files[0];
  if (!arquivo) return;

  const leitor = new FileReader();
  leitor.onload = function(e) {
    try {
      const dadosAnalisados = JSON.parse(e.target.result);
      const dadosBrutos = extrairListaDoBackup(dadosAnalisados);
      const importados = sanearListaRegistros(dadosBrutos);

      if (dadosBrutos.length > 0 && importados.length === 0) {
        throw new Error('Nenhum registro válido encontrado no arquivo.');
      }
      const versaoArquivo = dadosAnalisados && !Array.isArray(dadosAnalisados) ? Number(dadosAnalisados.schemaVersion) || 0 : 0;
      if (versaoArquivo > VERSAO_DOS_DADOS) {
        if (!confirm('Este backup foi gerado por uma versão mais nova da aplicação. Alguns campos podem ser ignorados. Continuar?')) {
          entrada.value = '';
          return;
        }
      }
      if (
        !confirm(
          `Importar ${importados.length} registro(s) substituirá os ${estado.dadosClientes.length} registro(s) atuais.\nUma cópia de segurança dos dados atuais será mantida no navegador. Continuar?`
        )
      ) {
        entrada.value = '';
        return;
      }

      // Cópia de segurança dos dados atuais antes de substituir
      gerenciadorArmazenamento.salvarItem(CHAVE_DE_SEGURANCA, JSON.stringify(estado.dadosClientes));

      estado.dadosClientes = importados;
      atribuirCodigosMinimalistas();
      salvarEstado();
      preencherOpcoesFiltroTarefasPendentes();
      renderizarTudo();

      /* Backup completo: restaura também o estoque, se o arquivo trouxer. */
      let estoqueRestaurado = 0;
      const estoque = dadosAnalisados && !Array.isArray(dadosAnalisados) ? dadosAnalisados.estoque : null;
      if (estoque && typeof estoque === 'object' && Array.isArray(estoque.materiais)) {
        const movimentos = Array.isArray(estoque.movimentacoes) ? estoque.movimentacoes.length : 0;
        if (
          confirm(
            `O arquivo também contém o estoque:\n\n• ${estoque.materiais.length} material(is)\n• ${movimentos} movimentação(ões)\n\nRestaurar o estoque também? Os dados atuais de estoque serão substituídos (uma cópia de segurança fica salva no navegador).`
          )
        ) {
          try {
            const atual = gerenciadorArmazenamento.obterItem(CHAVE_ESTOQUE);
            if (atual) gerenciadorArmazenamento.salvarItem(CHAVE_ESTOQUE_SEGURANCA, atual);
            gerenciadorArmazenamento.salvarItem(CHAVE_ESTOQUE, JSON.stringify(estoque));
            estoqueRestaurado = estoque.materiais.length;
          } catch (erro) {
            console.error('Erro ao restaurar o estoque:', erro);
            alert('Os cadastros foram importados, mas não foi possível restaurar o estoque: ' + (erro && erro.message ? erro.message : ''));
          }
        }
      }

      exibirAviso(
        `Backup importado: ${importados.length} registro(s)` +
          (estoqueRestaurado ? ` e ${estoqueRestaurado} material(is) de estoque` : '') +
          ' salvos no navegador!' +
          (estoqueRestaurado ? ' Recarregue a aba Estoque para ver os dados restaurados.' : '')
      );
      entrada.value = '';
    } catch (erro) {
      console.error('Erro ao importar JSON:', erro);
      alert('Erro ao importar: o arquivo selecionado não é compatível.\n' + (erro && erro.message ? erro.message : ''));
      entrada.value = '';
    }
  };
  leitor.onerror = function() {
    alert('Não foi possível ler o arquivo selecionado.');
    entrada.value = '';
  };
  leitor.readAsText(arquivo);
}

function lidarComAdicionarCliente(evento) {
  evento.preventDefault();
  const nome = document.getElementById('new-client-name').value.trim();
  const local = document.getElementById('new-client-building').value.trim();
  const valorDoCampo = id => {
    const campo = document.getElementById(id);
    return campo ? campo.value.trim() : '';
  };
  const cpf = valorDoCampo('new-client-cpf');
  const telefone = valorDoCampo('new-client-phone');
  const email = valorDoCampo('new-client-email');
  const endereco = valorDoCampo('new-client-address');
  const cep = valorDoCampo('new-client-postal-code');
  const referencia = valorDoCampo('new-client-reference');
  const tipoRegistro = document.getElementById('new-client-type')
    ? document.getElementById('new-client-type').value
    : 'obra';
  const urgente = document.getElementById('new-client-urgent')
    ? document.getElementById('new-client-urgent').checked
    : false;
  const dataAgendada = document.getElementById('new-client-scheduled-date').value;
  const horaAgendada = document.getElementById('new-client-scheduled-time').value;
  const observacaoInicial = document.getElementById('new-client-obs').value.trim();

  if (!nome) return;
  if (dataAgendada && !horaAgendada) {
    exibirAviso('Informe também a hora agendada.');
    document.getElementById('new-client-scheduled-time').focus();
    return;
  }

  const dataCadastro = obterDataHojeISO();
  const horaCadastro = obterHoraAgoraHHMM();
  const statusInicial = dataAgendada ? 'agendada' : 'ociosa';

  const novoCliente = normalizarCliente({
    id: 'c_' + Date.now(),
    name: nome,
    building: local,
    cpf,
    phone: telefone,
    email,
    address: endereco,
    postalCode: cep,
    reference: referencia,
    recordType: tipoRegistro,
    isUrgent: urgente,
    registrationDate: dataCadastro,
    registrationTime: horaCadastro,
    installationStatus: statusInicial,
    scheduledDate: dataAgendada,
    scheduledTime: horaAgendada,
    scheduledAtDate: dataAgendada ? dataCadastro : '',
    scheduledAtTime: dataAgendada ? horaCadastro : '',
    startDate: '',
    startTime: '',
    completionDate: '',
    completionTime: '',
    cancellationDate: '',
    cancellationTime: '',
    tasks: [],
    visitedStatuses: Array.from(new Set(['ociosa', statusInicial])),
    history: [
      {
        id: 'evt_' + Date.now() + '_init',
        timestamp: new Date().toISOString(),
        date: dataCadastro,
        time: horaCadastro,
        fromStatus: null,
        toStatus: statusInicial,
        type: 'creation',
        reason: tipoRegistro === 'interno' ? 'Cadastro inicial do serviço interno' : 'Cadastro inicial da obra',
        userNote: '',
        alreadyVisitedTarget: false,
        supersededByCorrection: false
      }
    ],
    observations: observacaoInicial
      ? [
          {
            id: 'obs_' + Date.now(),
            date: dataCadastro,
            text: observacaoInicial
          }
        ]
      : []
  });

  estado.dadosClientes.unshift(novoCliente);
  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  fecharModalAdicionarCliente();
  renderizarTudo();
  alternarAba('overview');
  exibirAviso('Registro cadastrado e salvo!');
}

function salvarTarefaRapida(evento) {
  evento.preventDefault();

  const clienteId = document.getElementById('qt-client')?.value;
  const texto = document.getElementById('qt-text')?.value.trim();
  const statusSugerido = document.getElementById('qt-status')?.value || '';
  const tipoTarefa = normalizarTipoTarefa(document.getElementById('qt-task-type')?.value || 'geral');
  let dataInicio = document.getElementById('qt-start')?.value || '';
  let dataAgendada = document.getElementById('qt-date')?.value || '';
  let horaAgendada = document.getElementById('qt-time')?.value || '';

  if (!texto) return;

  const cliente = estado.dadosClientes.find(c => c.id === clienteId);
  if (!cliente) {
    alert('Selecione a instalação (obra ou serviço interno) que receberá a tarefa.');
    return;
  }

  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();

  /* Status vindo da coluna/instalação de origem: garante coerência entre o
     clique no Kanban e a etapa em que a tarefa nasce. */
  if (statusSugerido === 'andamento' && !dataInicio) dataInicio = hojeISO;
  if (statusSugerido === 'agendada' && !dataAgendada) {
    dataAgendada = hojeISO;
    horaAgendada = agoraHHMM;
  }

  if (dataAgendada && !horaAgendada) {
    exibirAviso('Informe também a hora do agendamento.');
    document.getElementById('qt-time')?.focus();
    return;
  }

  if (!Array.isArray(cliente.tasks)) cliente.tasks = [];

  let statusKanban = dataInicio ? 'andamento' : dataAgendada ? 'agendada' : statusSugerido || 'ociosa';
  if (!['ociosa', 'agendada', 'andamento', 'concluida'].includes(statusKanban)) statusKanban = 'ociosa';
  if (statusKanban === 'concluida') statusKanban = 'ociosa';

  const novaTarefa = normalizarTarefa({
    id: 't_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    text: texto,
    type: tipoTarefa,
    status: 'pending',
    kanbanStatus: statusKanban,
    registrationDate: hojeISO,
    registrationTime: agoraHHMM,
    scheduledDate: dataAgendada,
    scheduledTime: horaAgendada,
    scheduledAtDate: dataAgendada ? hojeISO : '',
    scheduledAtTime: dataAgendada ? agoraHHMM : '',
    inProgressDate: dataInicio,
    inProgressTime: dataInicio ? agoraHHMM : '',
    startDate: dataInicio,
    startTime: dataInicio ? agoraHHMM : '',
    visitedStatuses: Array.from(new Set(['ociosa', statusKanban])),
    history: [
      {
        id: 'evt_' + Date.now() + '_init',
        timestamp: new Date().toISOString(),
        date: hojeISO,
        time: agoraHHMM,
        fromStatus: null,
        toStatus: statusKanban,
        type: 'creation',
        reason: 'Cadastro via Tarefa Rápida',
        userNote: '',
        alreadyVisitedTarget: false,
        supersededByCorrection: false
      }
    ]
  });

  cliente.tasks.push(novaTarefa);

  /* Ponto único: a instalação acompanha a tarefa (nunca fica oculta/atrasada
     em relação ao trabalho que já começou). */
  sincronizarStatusInstalacao(cliente, { acao: 'criacao', tarefa: novaTarefa });

  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  renderizarTudo();
  fecharModalTarefaRapida();
  exibirAviso('Tarefa criada e vinculada à instalação!');
}

function salvarEdicaoDatas() {
  const edicao = estado.edicaoDatas;
  if (!edicao) return;
  const { contexto, definicoes, original } = edicao;
  const entidade = contexto.entidade;
  const elemento = id => document.getElementById(id);
  const erro = mensagem => {
    elemento('ed-error').textContent = mensagem;
    elemento('ed-error').classList.remove('hidden');
  };
  elemento('ed-error').classList.add('hidden');

  const novos = {};
  let mudou = false;
  for (const definicao of definicoes) {
    const data = elemento(`ed-${definicao.chave}-date`).value;
    const hora = elemento(`ed-${definicao.chave}-time`).value;
    const antes = original[definicao.chave];
    if (antes.data && !data) return erro(`${definicao.rotulo}: não é possível apagar uma data já registrada.`);
    if (!data && hora) return erro(`${definicao.rotulo}: informe a data junto com a hora.`);
    if (antes.data !== data || antes.hora !== hora) mudou = true;
    novos[definicao.chave] = { data, hora };
  }
  if (!mudou) {
    fecharModalEditarDatas();
    exibirAviso('Nenhuma data foi alterada.');
    return;
  }

  // Coerência cronológica: cadastro <= agendamento <= início <= conclusão, sem datas futuras
  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();
  /* Apenas fatos reais entram na validação cronológica:
     Cadastro → Início → Conclusão.
     - Data agendada e prazo de conclusão são planejamento/alvo: podem ser
       anteriores ao cadastro, podem estar no futuro e podem ser remarcados.
     - O cadastro é a data de digitação e não limita os demais fatos. */
  const sequencia = [
    ...['inicio', 'conclusao']
      .filter(chave => novos[chave] && novos[chave].data)
      .map(chave => ({
        rotulo: chave === 'inicio' ? 'Início' : 'Conclusão',
        data: novos[chave].data,
        hora: novos[chave].hora
      }))
  ];
  let anterior = null;
  for (const momento of sequencia) {
    if (momento.data && compararMomentos(momento.data, momento.hora, hojeISO, agoraHHMM) > 0) {
      return erro(`${momento.rotulo}: não é permitido informar data/hora futura.`);
    }
    if (anterior && compararMomentos(momento.data, momento.hora, anterior.data, anterior.hora) < 0) {
      return erro(
        `Data incoerente: ${momento.rotulo.toLowerCase()} não pode ser anterior a ${anterior.rotulo.toLowerCase()} (${formatarMomentoCurto(anterior.data, anterior.hora)}).`
      );
    }
    anterior = momento;
  }
  // Prazo/hora juntos e coerência do prazo em relação à conclusão, se houver.
  if (novos.prazo && novos.prazo.hora && !novos.prazo.data) {
    return erro('Prazo de conclusão: informe a data junto com a hora.');
  }
  if (novos.prazo && novos.prazo.data && novos.conclusao && novos.conclusao.data &&
      compararMomentos(novos.conclusao.data, novos.conclusao.hora, novos.prazo.data, novos.prazo.hora) > 0) {
    // Não bloqueia: apenas informativo no resumo. O prazo é um alvo, não um fato.
  }
  // Autorização: gerente logado não precisa informar senha.
  const gerenteLogado = typeof Auth !== 'undefined' && Auth.ehGerente && Auth.ehGerente();
  if (!gerenteLogado) {
    const senha = elemento('ed-pass').value;
    if (senha !== SENHA_RETROATIVA) {
      elemento('ed-pass').value = '';
      return erro(senha ? 'Senha incorreta. Alteração não autorizada.' : 'Informe a senha de autorização para alterar datas.');
    }
  }

  // Aplica
  const resumo = [];
  definicoes.forEach(definicao => {
    const antes = original[definicao.chave];
    const depois = novos[definicao.chave];
    if (antes.data === depois.data && antes.hora === depois.hora) return;
    definicao.campos.forEach(([campoData, campoHora]) => {
      entidade[campoData] = depois.data;
      entidade[campoHora] = depois.hora;
    });
    resumo.push(
      `${definicao.chave === 'prazo' ? 'Prazo' : definicao.rotulo.split(' (')[0]}: ${antes.data ? formatarMomentoCurto(antes.data, antes.hora) : '—'} ➔ ${formatarMomentoCurto(
        depois.data,
        depois.hora
      )}`
    );
  });

  const fase = obterFaseAtualNotas(contexto);
  registrarEventoHistorico(entidade, fase, fase, 'datefix',
    gerenteLogado ? 'Correção retroativa de datas (gerente)' : 'Correção retroativa de datas (autorizada por senha)',
    resumo.join(' | '));

  /* Editar a data de uma tarefa de INSTALAÇÃO já concluída propaga na hora para
     a data de conclusão do cadastro (inclusive data retroativa). Fonte única. */
  if (
    contexto.tipo === 'tarefa' &&
    contexto.entidade &&
    normalizarTipoTarefa(contexto.entidade.type) === 'instalacao' &&
    contexto.entidade.kanbanStatus === 'concluida'
  ) {
    sincronizarStatusInstalacao(contexto.cliente, { acao: 'edicao', tarefa: contexto.entidade });
  }

  salvarEstado();
  fecharModalEditarDatas();
  renderizarTudo();
  atualizarCamposGerenciamentoCliente(contexto.cliente);
  exibirAviso('Datas atualizadas e registradas no histórico!');
}

function salvarNotaFase() {
  const contexto = obterContextoNotasFase();
  if (!contexto) return;
  const campo = document.getElementById('pn-text');
  const texto = campo ? campo.value.trim() : '';
  if (!texto) {
    if (campo) campo.focus();
    return;
  }

  if (!Array.isArray(contexto.entidade.phaseNotes)) contexto.entidade.phaseNotes = [];
  const notas = contexto.entidade.phaseNotes;
  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();

  const notaEditada = estado.idNotaFaseEmEdicao ? notas.find(nota => nota.id === estado.idNotaFaseEmEdicao) : null;
  if (notaEditada) {
    if (notaEditada.text !== texto) {
      notaEditada.text = texto;
      notaEditada.updatedDate = hojeISO;
      notaEditada.updatedTime = agoraHHMM;
    }
    exibirAviso('Observação atualizada!');
  } else {
    notas.unshift({
      id: 'pn_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      status: obterFaseAtualNotas(contexto),
      text: texto,
      createdDate: hojeISO,
      createdTime: agoraHHMM,
      updatedDate: '',
      updatedTime: ''
    });
    exibirAviso('Observação registrada!');
  }

  estado.idNotaFaseEmEdicao = null;
  salvarEstado();
  renderizarQuadroKanban();
  renderizarModalNotasFase();
}

function editarNotaFase(idNota) {
  estado.idNotaFaseEmEdicao = idNota;
  renderizarModalNotasFase();
  const campo = document.getElementById('pn-text');
  if (campo) campo.focus();
}

function excluirNotaFase(idNota) {
  const contexto = obterContextoNotasFase();
  if (!contexto || !Array.isArray(contexto.entidade.phaseNotes)) return;
  if (!confirm('Excluir esta observação?')) return;
  contexto.entidade.phaseNotes = contexto.entidade.phaseNotes.filter(nota => nota.id !== idNota);
  if (estado.idNotaFaseEmEdicao === idNota) estado.idNotaFaseEmEdicao = null;
  salvarEstado();
  renderizarQuadroKanban();
  renderizarModalNotasFase();
}

function concluirTarefaRapidoPeloPopup(clienteId, tarefaId) {
  const cliente = estado.dadosClientes.find(c => c.id === clienteId);
  if (!cliente) return;
  const tarefa = cliente.tasks.find(t => t.id === tarefaId);
  if (!tarefa) return;

  const statusAnterior = tarefa.kanbanStatus || 'ociosa';
  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();

  tarefa.status = 'completed';
  tarefa.kanbanStatus = 'concluida';

  if (!tarefa.inProgressDate && !tarefa.startDate) {
    tarefa.inProgressDate = hojeISO;
    tarefa.inProgressTime = agoraHHMM;
    tarefa.startDate = hojeISO;
    tarefa.startTime = agoraHHMM;
  }
  if (!tarefa.completionDate) {
    tarefa.completionDate = hojeISO;
    tarefa.completionTime = agoraHHMM;
  }

  registrarEventoHistorico(tarefa, statusAnterior, 'concluida', 'transition', 'Conclusão rápida via Popup', '');
  sincronizarStatusInstalacao(cliente, { acao: 'conclusao', tarefa });

  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  renderizarTudo();
  renderizarConteudoModalTarefasPendentes();
  exibirAviso('Atividade concluída!');
}

function abrirGerenciamentoPeloPopup(clienteId, tarefaId = '') {
  fecharModalTarefasPendentes();
  // Abre direto no item que originou o clique (tarefa), não só no módulo.
  abrirTelaGerenciamento(clienteId, tarefaId || null);
}

function irFiltrarPendentesNaTabela() {
  fecharModalTarefasPendentes();
  alternarAba('table');
  if (!estado.filtrarApenasTarefasPendentes) {
    alternarFiltroPendentes();
  }
}

function fecharTelaGerenciamento() {
  alternarAba(estado.abaAnteriorAtiva || 'overview');
}

function excluirClientePeloGerenciamento() {
  if (!estado.idClienteAtivo) return;
  const cliente = estado.dadosClientes.find(c => c.id === estado.idClienteAtivo);
  if (!cliente) return;

  if (
    confirm(
      `Tem certeza absoluta que deseja excluir definitivamente o registro "${cliente.name}"?\nEsta ação não poderá ser desfeita.`
    )
  ) {
    estado.dadosClientes = estado.dadosClientes.filter(c => c.id !== estado.idClienteAtivo);
    salvarEstado();
    preencherOpcoesFiltroTarefasPendentes();
    estado.idClienteAtivo = null;
    renderizarTudo();
    alternarAba(estado.abaAnteriorAtiva || 'overview');
    exibirAviso('Registro excluído com sucesso.');
  }
}

function salvarEFecharTelaGerenciamento() {
  const cliente = estado.dadosClientes.find(c => c.id === estado.idClienteAtivo);
  if (!cliente) return;

  const campoNome = document.getElementById('edit-client-name');
  if (campoNome) cliente.name = campoNome.value.trim();

  const campoLocal = document.getElementById('edit-client-building');
  if (campoLocal) cliente.building = campoLocal.value.trim();

  const camposContato = {
    cpf: 'edit-client-cpf',
    phone: 'edit-client-phone',
    email: 'edit-client-email',
    address: 'edit-client-address',
    postalCode: 'edit-client-postal-code',
    reference: 'edit-client-reference'
  };
  Object.entries(camposContato).forEach(([campo, id]) => {
    const elemento = document.getElementById(id);
    if (elemento) cliente[campo] = elemento.value.trim();
  });

  const campoTipo = document.getElementById('edit-client-type');
  if (campoTipo) cliente.recordType = campoTipo.value;

  const campoUrgente = document.getElementById('edit-client-urgent');
  if (campoUrgente) {
    cliente.isUrgent = campoUrgente.checked;
    if (!cliente.isUrgent) cliente.priorityRank = 0;
  }

  const campoDataCadastro = document.getElementById('edit-registration-date');
  const campoHoraCadastro = document.getElementById('edit-registration-time');
  if (campoDataCadastro) cliente.registrationDate = campoDataCadastro.value;
  if (campoHoraCadastro) cliente.registrationTime = campoHoraCadastro.value;

  const campoDataAgendada = document.getElementById('edit-scheduled-date');
  const campoHoraAgendada = document.getElementById('edit-scheduled-time');
  if (campoDataAgendada) cliente.scheduledDate = campoDataAgendada.value;
  if (campoHoraAgendada) cliente.scheduledTime = campoHoraAgendada.value;

  const campoDataPrazo = document.getElementById('edit-deadline-date');
  const campoHoraPrazo = document.getElementById('edit-deadline-time');
  if (campoDataPrazo) cliente.deadlineDate = campoDataPrazo.value;
  if (campoHoraPrazo) cliente.deadlineTime = campoDataPrazo ? (campoDataPrazo.value ? campoHoraPrazo.value : '') : cliente.deadlineTime;

  const campoDataInicio = document.getElementById('edit-start-date');
  const campoHoraInicio = document.getElementById('edit-start-time');
  if (campoDataInicio) cliente.startDate = campoDataInicio.value;
  if (campoHoraInicio) cliente.startTime = campoHoraInicio.value;

  const campoDataConclusao = document.getElementById('edit-completion-date');
  const campoHoraConclusao = document.getElementById('edit-completion-time');
  if (campoDataConclusao) cliente.completionDate = campoDataConclusao.value;
  if (campoHoraConclusao) cliente.completionTime = campoHoraConclusao.value;

  const linhasObservacao = document.querySelectorAll('#management-observations-list .obs-mgmt-row');
  cliente.observations = [];
  linhasObservacao.forEach(linha => {
    const entrada = linha.querySelector('.obs-text');
    if (entrada && entrada.value.trim()) {
      cliente.observations.push({
        id: 'obs_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        date: obterDataHojeISO(),
        text: entrada.value.trim()
      });
    }
  });

  const linhasTarefa = document.querySelectorAll('#management-tasks-list .task-mgmt-row');
  const tarefasAtualizadas = [];
  const hojeISO = obterDataHojeISO();
  const agoraHHMM = obterHoraAgoraHHMM();

  linhasTarefa.forEach(linha => {
    const entradaTexto = linha.querySelector('.task-text-input');
    const entradaNota = linha.querySelector('.task-note-input');
    const seletorTipoTarefa = linha.querySelector('.task-type-select');
    const entradaDataPrazo = linha.querySelector('.task-date-input');
    const entradaHoraPrazo = linha.querySelector('.task-time-input');
    const caixaConclusao = linha.querySelector('.task-status-checkbox');
    const seletorFase = linha.querySelector('.task-kstatus-select');

    const entradaDataCadastro = linha.querySelector('.task-reg-date-input');
    const entradaHoraCadastro = linha.querySelector('.task-reg-time-input');
    const entradaDataAgendadaFase = linha.querySelector('.task-sched-phase-date-input');
    const entradaHoraAgendadaFase = linha.querySelector('.task-sched-phase-time-input');
    const entradaDataAndamento = linha.querySelector('.task-progress-date-input');
    const entradaHoraAndamento = linha.querySelector('.task-progress-time-input');
    const entradaDataConclusao = linha.querySelector('.task-done-date-input');
    const entradaHoraConclusao = linha.querySelector('.task-done-time-input');

    if (entradaTexto && entradaTexto.value.trim()) {
      const idExistente = linha.dataset.taskId;
      const tarefaAntiga = (cliente.tasks || []).find(t => t.id === idExistente);

      const dataLimite = entradaDataPrazo ? entradaDataPrazo.value : '';
      const horaLimite = entradaHoraPrazo ? entradaHoraPrazo.value : '';
      let fase = seletorFase ? seletorFase.value : 'ociosa';

      if (caixaConclusao && caixaConclusao.checked) {
        fase = 'concluida';
      } else if (fase === 'concluida' && caixaConclusao && !caixaConclusao.checked) {
        fase = dataLimite ? 'agendada' : 'ociosa';
      }

      if (fase === 'ociosa' && dataLimite) fase = 'agendada';

      const dataCadastro = (entradaDataCadastro ? entradaDataCadastro.value : '') || linha.dataset.regDate || hojeISO;
      const horaCadastro = (entradaHoraCadastro ? entradaHoraCadastro.value : '') || linha.dataset.regTime || '';

      let dataAgendadaFase =
        (entradaDataAgendadaFase ? entradaDataAgendadaFase.value : '') || linha.dataset.scheduledAtDate || '';
      let horaAgendadaFase =
        (entradaHoraAgendadaFase ? entradaHoraAgendadaFase.value : '') || linha.dataset.scheduledAtTime || '';
      if ((fase === 'agendada' || dataLimite) && !dataAgendadaFase) {
        dataAgendadaFase = hojeISO;
        horaAgendadaFase = agoraHHMM;
      }

      let dataAndamento =
        (entradaDataAndamento ? entradaDataAndamento.value : '') ||
        linha.dataset.inProgressDate ||
        linha.dataset.startDate ||
        '';
      let horaAndamento =
        (entradaHoraAndamento ? entradaHoraAndamento.value : '') ||
        linha.dataset.inProgressTime ||
        linha.dataset.startTime ||
        '';
      if (fase === 'andamento' && !dataAndamento) {
        dataAndamento = hojeISO;
        horaAndamento = agoraHHMM;
      }

      let dataConclusao = (entradaDataConclusao ? entradaDataConclusao.value : '') || linha.dataset.completionDate || '';
      let horaConclusao = (entradaHoraConclusao ? entradaHoraConclusao.value : '') || linha.dataset.completionTime || '';
      if (fase === 'concluida') {
        if (!dataConclusao) {
          dataConclusao = hojeISO;
          horaConclusao = agoraHHMM;
        }
      } else {
        dataConclusao = '';
        horaConclusao = '';
      }

      const historicoObj = tarefaAntiga ? [...(tarefaAntiga.history || [])] : [];
      const visitadasObj = tarefaAntiga ? [...(tarefaAntiga.visitedStatuses || [])] : ['ociosa'];
      const faseAntiga = tarefaAntiga ? tarefaAntiga.kanbanStatus : null;

      if (faseAntiga && faseAntiga !== fase) {
        const ordemAntiga = ORDEM_DAS_SITUACOES[faseAntiga] || 1;
        const ordemNova = ORDEM_DAS_SITUACOES[fase] || 1;
        const tipoEvento = ordemNova < ordemAntiga ? 'regression' : 'transition';
        const motivoEvento =
          ordemNova < ordemAntiga ? 'Recuo de fase via Gerenciamento' : 'Avanço de fase via Gerenciamento';

        if (!visitadasObj.includes(fase)) visitadasObj.push(fase);

        historicoObj.unshift({
          id: 'evt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          timestamp: new Date().toISOString(),
          date: hojeISO,
          time: agoraHHMM,
          fromStatus: faseAntiga,
          toStatus: fase,
          type: tipoEvento,
          reason: motivoEvento,
          userNote: '',
          alreadyVisitedTarget: visitadasObj.includes(fase),
          supersededByCorrection: false
        });
      }

      tarefasAtualizadas.push({
        id: idExistente || 't_' + Math.random().toString(36).slice(2, 8),
        text: entradaTexto.value.trim(),
        type: normalizarTipoTarefa(
          (seletorTipoTarefa && seletorTipoTarefa.value) || linha.dataset.type || 'geral'
        ),
        note: entradaNota ? entradaNota.value.trim() : '',
        status: fase === 'concluida' ? 'completed' : 'pending',
        kanbanStatus: fase,
        isUrgent: linha.dataset.isUrgent === 'true',
        priorityRank: linha.dataset.isUrgent === 'true' ? Number(linha.dataset.priorityRank) || 0 : 0,
        registrationDate: dataCadastro,
        registrationTime: horaCadastro,
        scheduledDate: dataLimite,
        scheduledTime: horaLimite,
        scheduledAtDate: dataAgendadaFase,
        scheduledAtTime: horaAgendadaFase,
        inProgressDate: dataAndamento,
        inProgressTime: horaAndamento,
        startDate: dataAndamento,
        startTime: horaAndamento,
        completionDate: dataConclusao,
        completionTime: horaConclusao,
        visitedStatuses: visitadasObj,
        history: historicoObj,
        phaseNotes: tarefaAntiga && Array.isArray(tarefaAntiga.phaseNotes) ? tarefaAntiga.phaseNotes : []
      });
    }
  });

  cliente.tasks = tarefasAtualizadas;
  sincronizarStatusInstalacao(cliente, { acao: 'edicao' });

  salvarEstado();
  preencherOpcoesFiltroTarefasPendentes();
  estado.idClienteLinhaTempoSelecionado = null;
  renderizarTudo();
  alternarAba(estado.abaAnteriorAtiva || 'overview');
  exibirAviso('Registro salvo no navegador!');
}

function definirStatusInstalacaoRapido(novoStatus) {
  const cliente = estado.dadosClientes.find(c => c.id === estado.idClienteAtivo);
  if (!cliente) return;

  moverClienteParaStatus(cliente.id, novoStatus);
  atualizarStatusNaTela(cliente);
}

function gerarRelatorioPDFParametrizado() {
  const tipoEscopo = document.getElementById('rep-scope-type') ? document.getElementById('rep-scope-type').value : 'all';
  const filtroStatus = document.getElementById('rep-status-filter')
    ? document.getElementById('rep-status-filter').value
    : 'all';
  const filtroStatusNormalizado = normalizarTexto(filtroStatus);
  const filtroLocal = document.getElementById('rep-building-filter')
    ? document.getElementById('rep-building-filter').value.toLowerCase().trim()
    : '';
  const filtroNomeCliente = document.getElementById('rep-client-filter')
    ? document.getElementById('rep-client-filter').value.toLowerCase().trim()
    : '';
  const filtrarApenasPendentes = document.getElementById('rep-filter-only-pending-tasks')
    ? document.getElementById('rep-filter-only-pending-tasks').checked
    : false;

  const incluirTarefas = document.getElementById('rep-inc-tasks')
    ? document.getElementById('rep-inc-tasks').checked
    : true;
  const incluirObservacoes = document.getElementById('rep-inc-obs')
    ? document.getElementById('rep-inc-obs').checked
    : true;

  const rotulosPeriodo = [];
  const intervalosDatas = [];
  if (estado.abaRelatorioAtiva === 'cycles') {
    const selecionados = document.querySelectorAll('input[name="ref-month-card"]:checked');
    if (selecionados.length === 0) {
      alert('Selecione ao menos um mês de referência.');
      return;
    }
    selecionados.forEach(cb => {
      const partes = cb.value.split('|');
      intervalosDatas.push({ start: partes[0], end: partes[1] });
      rotulosPeriodo.push(partes[2] || `${partes[0]} a ${partes[1]}`);
    });
  } else {
    const dataInicio = document.getElementById('rep-date-start');
    const dataFim = document.getElementById('rep-date-end');
    intervalosDatas.push({ start: dataInicio ? dataInicio.value : '', end: dataFim ? dataFim.value : '' });
    if (dataInicio && dataInicio.value) {
      rotulosPeriodo.push(
        `${formatarParaDDMMAAAA(dataInicio.value)} a ${formatarParaDDMMAAAA(dataFim ? dataFim.value : dataInicio.value)}`
      );
    } else {
      rotulosPeriodo.push('Todo o histórico');
    }
  }

  function estaNoIntervalo(data) {
    return data && intervalosDatas.some(intervalo => data >= intervalo.start && data <= intervalo.end);
  }

  const clientesRelatorio = estado.dadosClientes.filter(cliente => {
    if (tipoEscopo !== 'all' && (cliente.recordType || 'obra') !== tipoEscopo) return false;

    const statusClienteNormalizado = normalizarTexto(cliente.installationStatus || 'ociosa');
    if (filtroStatusNormalizado !== 'ALL' && statusClienteNormalizado !== filtroStatusNormalizado) return false;

    if (
      filtroLocal &&
      !`${cliente.building || ''} ${cliente.address || ''} ${cliente.postalCode || ''}`
        .toLowerCase()
        .includes(filtroLocal)
    ) return false;
    if (
      filtroNomeCliente &&
      !`${cliente.name || ''} ${cliente.code || ''} ${cliente.cpf || ''} ${cliente.phone || ''} ${cliente.email || ''}`
        .toLowerCase()
        .includes(filtroNomeCliente)
    ) {
      return false;
    }

    if (filtrarApenasPendentes) {
      if (cliente.installationStatus === 'cancelada') return false;
      const temPendente =
        cliente.tasks && cliente.tasks.some(t => t.status !== 'completed' && t.text && t.text.trim() !== '');
      if (!temPendente) return false;
    }

    if (intervalosDatas.length > 0 && intervalosDatas[0].start) {
      const correspondeAlgumaData =
        estaNoIntervalo(cliente.registrationDate) ||
        estaNoIntervalo(cliente.scheduledDate) ||
        estaNoIntervalo(cliente.startDate) ||
        estaNoIntervalo(cliente.completionDate) ||
        estaNoIntervalo(cliente.cancellationDate);
      if (!correspondeAlgumaData) return false;
    }

    return true;
  });

  clientesRelatorio.sort((a, b) => {
    if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
    return 0;
  });

  const dataAtual = formatarParaDDMMAAAA(obterDataHojeISO());
  const descricaoEscopo =
    tipoEscopo === 'interno'
      ? 'Serviços Internos'
      : tipoEscopo === 'obra'
        ? 'Instalações Externas (Obras)'
        : 'Geral (Obras & Serviços)';

  const ROTULOS_STATUS_REL = {
    ociosa: 'Ociosa',
    agendada: 'Agendada',
    andamento: 'Em andamento',
    concluida: 'Concluída',
    cancelada: 'Cancelada'
  };
  const ORDEM_STATUS_REL = ['ociosa', 'agendada', 'andamento', 'concluida', 'cancelada'];
  const statusDe = cliente => cliente.installationStatus || 'ociosa';
  const localDe = cliente => cliente.building || cliente.address || 'Não informado';
  const classeDe = cliente =>
    cliente.classification || (cliente.recordType === 'interno' ? 'Serviço Interno' : 'Obra');
  const tarefasDe = cliente => (Array.isArray(cliente.tasks) ? cliente.tasks : []);
  const temPendencia = cliente =>
    tarefasDe(cliente).some(t => t && t.text && String(t.text).trim() !== '' && t.status !== 'completed');

  const totalRegistros = clientesRelatorio.length;
  const totalConcluidas = clientesRelatorio.filter(c => statusDe(c) === 'concluida').length;
  const totalAndamento = clientesRelatorio.filter(c => statusDe(c) === 'andamento').length;
  const totalAgendadasOciosas = clientesRelatorio.filter(
    c => statusDe(c) === 'agendada' || statusDe(c) === 'ociosa'
  ).length;
  const totalComPendencias = clientesRelatorio.filter(temPendencia).length;

  const locaisMap = new Map();
  clientesRelatorio.forEach(cliente => {
    const local = localDe(cliente);
    if (!locaisMap.has(local)) {
      locaisMap.set(local, { local, totais: {}, total: 0, registros: [] });
    }
    const grupo = locaisMap.get(local);
    const status = statusDe(cliente);
    grupo.totais[status] = (grupo.totais[status] || 0) + 1;
    grupo.total++;
    grupo.registros.push(cliente);
  });
  const locaisOrdenados = Array.from(locaisMap.values()).sort((a, b) =>
    normalizarTexto(a.local).localeCompare(normalizarTexto(b.local))
  );

  const classificacoesMap = new Map();
  clientesRelatorio.forEach(cliente => {
    const chave = classeDe(cliente);
    classificacoesMap.set(chave, (classificacoesMap.get(chave) || 0) + 1);
  });
  const classificacoesOrdenadas = Array.from(classificacoesMap.entries()).sort((a, b) =>
    normalizarTexto(a[0]).localeCompare(normalizarTexto(b[0]))
  );

  const pivotLinhas = locaisOrdenados
    .map(grupo => {
      const celulas = ORDEM_STATUS_REL.map(
        status => `<td class="rel-center">${grupo.totais[status] || 0}</td>`
      ).join('');
      return `<tr><td class="rel-forte">${escaparAtributo(grupo.local)}</td>${celulas}<td class="rel-center rel-forte">${grupo.total}</td></tr>`;
    })
    .join('');
  const pivotTotaisStatus = ORDEM_STATUS_REL.map(status => {
    const quantidade = clientesRelatorio.filter(c => statusDe(c) === status).length;
    return `<td class="rel-center rel-forte">${quantidade}</td>`;
  }).join('');
  const pivotTabela = locaisOrdenados.length
    ? `<table class="rel-table rel-pivot">
        <thead>
          <tr>
            <th style="width:38%">Local / Edifício</th>
            ${ORDEM_STATUS_REL.map(status => `<th class="rel-center" style="width:9%">${escaparAtributo(ROTULOS_STATUS_REL[status])}</th>`).join('')}
            <th class="rel-center" style="width:9%">Total</th>
          </tr>
        </thead>
        <tbody>
          ${pivotLinhas}
          <tr class="rel-total-row"><td class="rel-forte">TOTAL</td>${pivotTotaisStatus}<td class="rel-center rel-forte">${totalRegistros}</td></tr>
        </tbody>
      </table>`
    : '<p class="rel-empty">Nenhum registro encontrado para os parâmetros selecionados.</p>';

  const classificacaoTabela = classificacoesOrdenadas.length
    ? `<table class="rel-table rel-compact">
        <thead>
          <tr><th>Classificação</th><th class="rel-center" style="width:22%">Registros</th></tr>
        </thead>
        <tbody>
          ${classificacoesOrdenadas
            .map(([nome, quantidade]) => `<tr><td>${escaparAtributo(nome)}</td><td class="rel-center">${quantidade}</td></tr>`)
            .join('')}
          <tr class="rel-total-row"><td class="rel-forte">TOTAL</td><td class="rel-center rel-forte">${totalRegistros}</td></tr>
        </tbody>
      </table>`
    : '<p class="rel-empty">—</p>';

  const rotuloStatus = cliente => ROTULOS_STATUS_REL[statusDe(cliente)] || statusDe(cliente);
  const rotuloData = data => (data ? formatarParaDDMMAAAA(data) : '—');

  const ICONE_REL_OK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4l3.1 3.1 6.5-7.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICONE_REL_PENDENTE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.2v5.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="12.2" r="1.25" fill="currentColor"/></svg>';

  function htmlAtividadesRelatorio(cliente) {
    if (!incluirTarefas) return '<span class="rel-mini">—</span>';
    let tarefas = tarefasDe(cliente).filter(t => t && t.text && String(t.text).trim() !== '');
    if (filtrarApenasPendentes) tarefas = tarefas.filter(t => t.status !== 'completed');
    if (!tarefas.length) return '<span class="rel-mini">—</span>';
    const itens = tarefas
      .map(tarefa => {
        const concluida = tarefa.status === 'completed' || tarefa.kanbanStatus === 'concluida';
        const urgente = !!(tarefa.isUrgent || cliente.isUrgent);
        const urgenteConcluida = urgente && concluida;
        const codigo = tarefa.code
          ? `<span class="rel-task-code">${escaparAtributo(tarefa.code)}</span> `
          : '';
        const nota = tarefa.note
          ? ` <span class="rel-mini">— ${escaparAtributo(tarefa.note)}</span>`
          : '';
        return `<li class="rel-task ${concluida ? 'rel-task-ok' : 'rel-task-pend'}${urgente && !concluida ? ' rel-task-urgent' : ''}${urgenteConcluida ? ' rel-task-done-urgent' : ''}">
          <span class="rel-task-ico ${concluida ? 'rel-task-ico-ok' : 'rel-task-ico-pend'}" title="${concluida ? 'Concluída' : 'Pendente'}">${concluida ? ICONE_REL_OK : ICONE_REL_PENDENTE}</span>
          <span class="rel-task-txt">${codigo}${escaparAtributo(tarefa.text)}${nota}${urgente ? ` <span class="${urgenteConcluida ? 'rel-task-done-urgent-tag' : 'rel-task-urgent-tag'}">URGENTE</span>` : ''}</span>
        </li>`;
      })
      .join('');
    return `<ul class="rel-tasks">${itens}</ul>`;
  }

  function htmlObservacoesRelatorio(cliente) {
    if (!incluirObservacoes) return '<span class="rel-mini">—</span>';
    const observacoes = (Array.isArray(cliente.observations) ? cliente.observations : []).filter(
      o => o && o.text && String(o.text).trim() !== ''
    );
    if (!observacoes.length) return '<span class="rel-mini">—</span>';
    return `<ul class="rel-obs">${observacoes
      .map(obs => {
        const data = obs.date ? `${formatarParaDDMMAAAA(obs.date)}${obs.time ? ' ' + escaparAtributo(obs.time) : ''} — ` : '';
        return `<li>${data}${escaparAtributo(obs.text)}</li>`;
      })
      .join('')}</ul>`;
  }

  /* Layout em FICHA (bloco por registro): atividades e observações ficam em
     largura total, sem coluna estreita quebrando o texto. */
  function htmlBlocoDetalheRelatorio(cliente) {
    const contato = [cliente.cpf ? 'CPF ' + cliente.cpf : '', cliente.phone, cliente.email]
      .filter(Boolean)
      .map(item => escaparAtributo(item))
      .join(' · ');
    const enderecoPartes = [];
    if (cliente.address) enderecoPartes.push(escaparAtributo(cliente.address));
    if (cliente.postalCode) enderecoPartes.push('CEP ' + escaparAtributo(cliente.postalCode));
    if (cliente.reference) enderecoPartes.push('Ref.: ' + escaparAtributo(cliente.reference));
    const statusChave = statusDe(cliente);
    const datas = [
      ['Agendado', cliente.scheduledDate],
      ['Prazo', cliente.deadlineDate],
      ['Início', cliente.startDate],
      ['Conclusão', cliente.completionDate]
    ]
      .filter(([, data]) => data)
      .map(([rotulo, data]) => `<span class="rel-rec-date"><b>${rotulo}</b> ${formatarParaDDMMAAAA(data)}</span>`)
      .join('');
    const atividades = htmlAtividadesRelatorio(cliente);
    const observacoes = htmlObservacoesRelatorio(cliente);
    const temTexto = (incluirTarefas && atividades !== '<span class="rel-mini">—</span>') ||
      (incluirObservacoes && observacoes !== '<span class="rel-mini">—</span>');

    return `
      <article class="rel-rec${cliente.isUrgent ? ' rel-rec-urgent' : ''}">
        <header class="rel-rec-head">
          <span class="rel-rec-code">${escaparAtributo(cliente.code || '—')}</span>
          <strong class="rel-rec-name">${escaparAtributo(cliente.name || 'Sem nome')}</strong>
          ${cliente.isUrgent ? '<span class="rel-urgent">URGENTE</span>' : ''}
          <span class="rel-badge rel-badge-${escaparAtributo(statusChave)}">${escaparAtributo(rotuloStatus(cliente))}</span>
        </header>
        <div class="rel-rec-meta">
          <div class="rel-rec-meta-item">
            <span class="rel-rec-meta-lbl">Local e endereço</span>
            <div>${escaparAtributo(localDe(cliente))}${enderecoPartes.length ? '<br>' + enderecoPartes.join('<br>') : ''}</div>
          </div>
          <div class="rel-rec-meta-item">
            <span class="rel-rec-meta-lbl">Classificação / contato</span>
            <div>${escaparAtributo(classeDe(cliente))}</div>
            ${contato ? `<div class="rel-mini">${contato}</div>` : ''}
          </div>
          <div class="rel-rec-meta-item">
            <span class="rel-rec-meta-lbl">Datas</span>
            <div class="rel-rec-dates">${datas || '<span class="rel-mini">—</span>'}</div>
          </div>
        </div>
        ${temTexto ? `<div class="rel-rec-texts">
          ${incluirTarefas && atividades !== '<span class="rel-mini">—</span>' ? `<section class="rel-rec-text"><h4 class="rel-rec-text-h">Atividades</h4>${atividades}</section>` : ''}
          ${incluirObservacoes && observacoes !== '<span class="rel-mini">—</span>' ? `<section class="rel-rec-text"><h4 class="rel-rec-text-h">Observações</h4>${observacoes}</section>` : ''}
        </div>` : ''}
      </article>`;
  }

  const gruposDetalheMap = new Map();
  clientesRelatorio.forEach(cliente => {
    const chave = String(cliente.id || normalizarTexto(cliente.name || 'sem-nome'));
    if (!gruposDetalheMap.has(chave)) {
      gruposDetalheMap.set(chave, { nome: cliente.name || 'Sem nome', registros: [] });
    }
    gruposDetalheMap.get(chave).registros.push(cliente);
  });
  const gruposDetalhe = Array.from(gruposDetalheMap.values())
    .sort((a, b) => {
      if (!!a.registros[0].isUrgent !== !!b.registros[0].isUrgent) return a.registros[0].isUrgent ? -1 : 1;
      return normalizarTexto(a.nome).localeCompare(normalizarTexto(b.nome));
    })
    .map(grupo => {
      const registros = grupo.registros.slice().sort((a, b) => {
        if (a.isUrgent !== b.isUrgent) return a.isUrgent ? -1 : 1;
        const ca = a.completionDate || '';
        const cb = b.completionDate || '';
        if (!ca && !cb) return normalizarTexto(a.name).localeCompare(normalizarTexto(b.name));
        if (!ca) return 1;
        if (!cb) return -1;
        return ca.localeCompare(cb);
      });
      return `
        <div class="rel-group">
          <div class="rel-group-head">
            <strong>${escaparAtributo(grupo.nome)}</strong>
            <span>${registros.length} registro(s)</span>
          </div>
          <div class="rel-rec-list">
            ${registros.map(htmlBlocoDetalheRelatorio).join('')}
          </div>
        </div>`;
    })
    .join('');

  const detalhe = gruposDetalhe || '<p class="rel-empty">Nenhum registro encontrado para os parâmetros selecionados.</p>';

  let html = `
    <div class="rel-report">
      <div class="rel-header">
        <div>
          <h1 class="rel-title">RELATÓRIO GERAL DE INSTALAÇÕES E TAREFAS</h1>
          <p class="rel-subtitle">Jean Marcel — Engenheiro Eletricista</p>
        </div>
        <div class="rel-meta">
          <p><strong>Escopo:</strong> ${escaparAtributo(descricaoEscopo)}</p>
          <p><strong>Período:</strong> ${escaparAtributo(rotulosPeriodo.join(' · '))}</p>
          <p><strong>Emissão:</strong> ${escaparAtributo(dataAtual)}</p>
        </div>
      </div>

      <div class="rel-kpis">
        <div class="rel-kpi"><span class="rel-kpi-label">Registros</span><span class="rel-kpi-value">${totalRegistros}</span></div>
        <div class="rel-kpi"><span class="rel-kpi-label">Concluídas</span><span class="rel-kpi-value">${totalConcluidas}</span></div>
        <div class="rel-kpi"><span class="rel-kpi-label">Em andamento</span><span class="rel-kpi-value">${totalAndamento}</span></div>
        <div class="rel-kpi"><span class="rel-kpi-label">Agendadas / ociosas</span><span class="rel-kpi-value">${totalAgendadasOciosas}</span></div>
        <div class="rel-kpi"><span class="rel-kpi-label">Com pendências</span><span class="rel-kpi-value">${totalComPendencias}</span></div>
      </div>

      <div class="rel-section">
        <h2 class="rel-h2">Resumo por local / edifício e status</h2>
        ${pivotTabela}
      </div>

      <div class="rel-section rel-section-small">
        <h2 class="rel-h2">Totais por classificação</h2>
        ${classificacaoTabela}
      </div>

      <div class="rel-section">
        <h2 class="rel-h2">Detalhamento dos registros</h2>
        ${detalhe}
      </div>

      <div class="rel-footer">
        <span>Relatório gerencial interno — ${escaparAtributo(descricaoEscopo)}</span>
        <span>Emitido em ${escaparAtributo(dataAtual)} · Eng. Eletricista Jean Marcel (CREA-AL 021480154-3)</span>
      </div>
    </div>
  `;

  const conteudoImpressao = document.getElementById('print-executive-content');
  if (conteudoImpressao) {
    conteudoImpressao.innerHTML = html;
    fecharModalConfiguracaoRelatorio();
    window.print();
  } else {
    console.warn("Div 'print-executive-content' não encontrada no layout.");
  }
}

  return {
    abrirGerenciamentoPeloPopup,
    concluirTarefaRapidoPeloPopup,
    definirStatusInstalacaoRapido,
    editarNotaFase,
    excluirClientePeloGerenciamento,
    excluirNotaFase,
    exportarDadosJSON,
    fecharTelaGerenciamento,
    gerarRelatorioPDFParametrizado,
    importarDadosJSON,
    irFiltrarPendentesNaTabela,
    lidarComAdicionarCliente,
    salvarEFecharTelaGerenciamento,
    salvarEdicaoDatas,
    salvarNotaFase,
    salvarTarefaRapida,
  };
})();
