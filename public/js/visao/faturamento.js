/* =====================================================================
 * js/visao/faturamento.js
 * Visão — Relatório de Faturamento
 * ---------------------------------------------------------------------
 * Regra única de apuração (06 → 05, R$ 3.800,00 fixo + R$ 100,00 por
 * instalação concluída) compartilhada pelo card do topo e pelo relatório
 * personalizável. Concentra: cálculo do ciclo, resumo, modal de filtros,
 * relatório imprimível (window.print) e exportação CSV.
 * ===================================================================== */
Object.assign(Visao, (() => {
  'use strict';
  const {
    escaparAtributo, formatarParaDDMMAAAA, normalizarTexto, obterDataHojeISO, obterHoraAgoraHHMM
  } = Util;
  const estado = Estado;

  const VALOR_FIXO = 3800;
  const VALOR_POR_CONCLUSAO = 100;

  const ROTULOS_STATUS = {
    ociosa: 'Ociosa',
    agendada: 'Agendada',
    andamento: 'Em andamento',
    concluida: 'Concluída',
    cancelada: 'Cancelada'
  };
  const ROTULOS_BASE_DATA = {
    conclusao: 'Conclusão',
    agendamento: 'Agendamento',
    inicio: 'Início',
    cadastro: 'Cadastro'
  };
  const ROTULOS_ESCOPO = {
    all: 'Todos os registros',
    obra: 'Apenas obras',
    interno: 'Apenas serviços internos'
  };

  const formatarMoeda = valor =>
    (Number(valor) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function escapar(valor) {
    return escaparAtributo(valor === undefined || valor === null ? '' : valor);
  }

  function isoValida(valor) {
    if (!valor || typeof valor !== 'string') return false;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
    const partes = valor.split('-');
    const data = new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
    return (
      data.getFullYear() === Number(partes[0]) &&
      data.getMonth() === Number(partes[1]) - 1 &&
      data.getDate() === Number(partes[2])
    );
  }

  function dataParaISO(data) {
    return (
      data.getFullYear() + '-' + String(data.getMonth() + 1).padStart(2, '0') + '-' + String(data.getDate()).padStart(2, '0')
    );
  }

  function isoParaData(iso) {
    if (!isoValida(iso)) return null;
    const partes = iso.split('-');
    return new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
  }

  function diferencaEmDias(inicioISO, fimISO) {
    const inicio = isoParaData(inicioISO);
    const fim = isoParaData(fimISO);
    if (!inicio || !fim) return null;
    return Math.round((fim.getTime() - inicio.getTime()) / 86400000);
  }

  /* ---------------- Ciclos de faturamento (06 → 05) ---------------- */
  function obterCicloFaturamento(dataReferencia) {
    const ref = dataReferencia instanceof Date ? dataReferencia : new Date();
    const hoje = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
    let inicio;
    let fim;
    if (hoje.getDate() <= 5) {
      inicio = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 6);
      fim = new Date(hoje.getFullYear(), hoje.getMonth(), 5);
    } else {
      inicio = new Date(hoje.getFullYear(), hoje.getMonth(), 6);
      fim = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 5);
    }
    const inicioISO = dataParaISO(inicio);
    const fimISO = dataParaISO(fim);
    return {
      inicio,
      fim,
      inicioISO,
      fimISO,
      rotulo: `06/${String(inicio.getMonth() + 1).padStart(2, '0')}/${inicio.getFullYear()} a 05/${String(
        fim.getMonth() + 1
      ).padStart(2, '0')}/${fim.getFullYear()}`
    };
  }

  function obterCicloPorDeslocamento(deslocamento, dataReferencia) {
    const base = obterCicloFaturamento(dataReferencia);
    const desloc = Number(deslocamento) || 0;
    const inicio = new Date(base.inicio.getFullYear(), base.inicio.getMonth() + desloc, 6);
    const fim = new Date(base.inicio.getFullYear(), base.inicio.getMonth() + desloc + 1, 5);
    return {
      inicio,
      fim,
      inicioISO: dataParaISO(inicio),
      fimISO: dataParaISO(fim),
      rotulo: `06/${String(inicio.getMonth() + 1).padStart(2, '0')}/${inicio.getFullYear()} a 05/${String(
        fim.getMonth() + 1
      ).padStart(2, '0')}/${fim.getFullYear()}`
    };
  }

  function listarCiclosFaturamento(quantidade) {
    const total = Number(quantidade) || 12;
    const lista = [];
    for (let i = 0; i < total; i++) {
      const ciclo = obterCicloPorDeslocamento(-i);
      lista.push({ valor: ciclo.inicioISO + '|' + ciclo.fimISO, rotulo: ciclo.rotulo, ciclo });
    }
    return lista;
  }

  function resolverPeriodoFaturamento(periodo, inicioISO, fimISO, dataReferencia) {
    if (periodo === 'livre') {
      const rotulo =
        isoValida(inicioISO) && isoValida(fimISO)
          ? `${formatarParaDDMMAAAA(inicioISO)} a ${formatarParaDDMMAAAA(fimISO)}`
          : 'Período livre';
      return { inicioISO: inicioISO || '', fimISO: fimISO || '', rotulo };
    }
    let deslocamento = 0;
    if (periodo === 'anterior') deslocamento = -1;
    else if (periodo === 'proximo') deslocamento = 1;
    const ciclo = obterCicloPorDeslocamento(deslocamento, dataReferencia);
    return { inicioISO: ciclo.inicioISO, fimISO: ciclo.fimISO, rotulo: ciclo.rotulo };
  }

  /* ---------------- Data-base de cada registro ---------------- */
  /* Tarefas de tipo 'instalacao' concluídas — cada uma soma R$ 100,00.
     O cadastro do cliente não precisa de status próprio: o faturamento olha
     diretamente as tarefas de instalação movidas para a coluna Concluída. */
  function tarefasInstalacaoConcluidasDe(cliente) {
    if (!cliente || !Array.isArray(cliente.tasks)) return [];
    if (typeof Modelo !== 'undefined' && Modelo && typeof Modelo.tarefasInstalacaoConcluidas === 'function') {
      return Modelo.tarefasInstalacaoConcluidas(cliente);
    }
    return cliente.tasks.filter(
      t => t && String(t.text || '').trim() && String(t.type || '').toLowerCase() === 'instalacao' && t.kanbanStatus === 'concluida'
    );
  }

  function statusDoCadastro(cliente) {
    if (!cliente) return 'ociosa';
    if (typeof Modelo !== 'undefined' && Modelo && typeof Modelo.obterStatusPorTarefas === 'function') {
      return Modelo.obterStatusPorTarefas(cliente);
    }
    return cliente.installationStatus || 'ociosa';
  }

  /* Data de conclusão da instalação: a mais recente das tarefas de instalação
     concluídas; se o cadastro é legado (sem esse tipo de tarefa), usa a data
     do próprio cadastro. */
  function dataConclusaoDe(cliente) {
    if (!cliente) return '';
    const tarefas = tarefasInstalacaoConcluidasDe(cliente);
    if (tarefas.length) {
      const datas = tarefas.map(t => t.completionDate || '').filter(Boolean).sort();
      return datas.length ? datas[datas.length - 1] : '';
    }
    if (cliente.installationStatus === 'concluida') return cliente.completionDate || '';
    return '';
  }

  function obterDataBaseRegistro(cliente, baseData) {
    switch (baseData) {
      case 'agendamento':
        return cliente.scheduledDate || '';
      case 'inicio':
        return cliente.startDate || '';
      case 'cadastro':
        return cliente.registrationDate || '';
      case 'conclusao':
      default:
        return dataConclusaoDe(cliente);
    }
  }

  /* ---------------- Resumo / filtragem compartilhada ---------------- */
  function calcularResumoFaturamento(configuracao) {
    const cfg = Object.assign(
      {
        periodo: 'atual',
        inicioISO: '',
        fimISO: '',
        baseData: 'conclusao',
        escopo: 'all',
        status: 'all',
        cliente: '',
        local: '',
        classificacao: '',
        somenteUrgentes: false,
        observacoes: 'todos',
        dataReferencia: null
      },
      configuracao || {}
    );

    const periodo = resolverPeriodoFaturamento(cfg.periodo, cfg.inicioISO, cfg.fimISO, cfg.dataReferencia);
    const baseData = ROTULOS_BASE_DATA[cfg.baseData] ? cfg.baseData : 'conclusao';
    const referenciaISO = dataParaISO(
      cfg.dataReferencia instanceof Date ? cfg.dataReferencia : new Date()
    );
    const periodoContemReferencia =
      !!periodo.inicioISO && !!periodo.fimISO &&
      referenciaISO >= periodo.inicioISO && referenciaISO <= periodo.fimISO;
    const termoCliente = normalizarTexto(cfg.cliente);
    const termoLocal = normalizarTexto(cfg.local);
    const termoClassificacao = normalizarTexto(cfg.classificacao);

    const passaFiltros = cliente => {
      const tipo = cliente.recordType || 'obra';
      if (cfg.escopo !== 'all' && tipo !== cfg.escopo) return false;
      if (cfg.status !== 'all' && statusDoCadastro(cliente) !== cfg.status) return false;
      if (termoCliente) {
        const alvo = normalizarTexto(
          [cliente.name, cliente.code, cliente.cpf, cliente.phone, cliente.email].filter(Boolean).join(' ')
        );
        if (!alvo.includes(termoCliente)) return false;
      }
      if (termoLocal) {
        const alvo = normalizarTexto(
          [cliente.building, cliente.address, cliente.postalCode, cliente.reference].filter(Boolean).join(' ')
        );
        if (!alvo.includes(termoLocal)) return false;
      }
      if (termoClassificacao && normalizarTexto(cliente.classification) !== termoClassificacao) return false;
      if (cfg.somenteUrgentes && !cliente.isUrgent) return false;
      const temObservacoes = Array.isArray(cliente.observations) && cliente.observations.length > 0;
      if (cfg.observacoes === 'com' && !temObservacoes) return false;
      if (cfg.observacoes === 'sem' && temObservacoes) return false;
      return true;
    };

    /* Tarefas de instalação concluídas (uma linha por tarefa) que entram no
       período. Cadastros sem esse tipo de tarefa e marcados como concluídos
       (legado) continuam contando uma vez pela data do cadastro. */
    const tarefasQueContam = [];
    (Array.isArray(estado.dadosClientes) ? estado.dadosClientes : []).forEach(cliente => {
      if (!passaFiltros(cliente)) return;
      if ((cliente.recordType || 'obra') !== 'obra') return;
      const tarefas = tarefasInstalacaoConcluidasDe(cliente);
      if (tarefas.length) {
        tarefas.forEach(tarefa => {
          const data = tarefa.completionDate || '';
          const dentro = data
            ? data >= periodo.inicioISO && data <= periodo.fimISO
            : periodoContemReferencia;
          if (dentro) tarefasQueContam.push({ cliente, tarefa, data });
        });
        return;
      }
      if (cliente.installationStatus === 'concluida') {
        const data = cliente.completionDate || '';
        const dentro = data
          ? data >= periodo.inicioISO && data <= periodo.fimISO
          : periodoContemReferencia;
        if (dentro) tarefasQueContam.push({ cliente, tarefa: null, data });
      }
    });

    const clientesQueContam = new Set(tarefasQueContam.map(item => item.cliente));

    /* Registros listados: para base 'conclusao', os cadastros com tarefa de
       instalação concluída no período; nas demais bases, o filtro por data do
       cadastro como antes. */
    const registros = [];
    (Array.isArray(estado.dadosClientes) ? estado.dadosClientes : []).forEach(cliente => {
      if (!passaFiltros(cliente)) return;
      if (baseData === 'conclusao') {
        if (clientesQueContam.has(cliente)) registros.push(cliente);
        return;
      }
      const dataBaseISO = obterDataBaseRegistro(cliente, baseData);
      if (!dataBaseISO) return;
      if (dataBaseISO < periodo.inicioISO || dataBaseISO > periodo.fimISO) return;
      registros.push(cliente);
    });

    const porStatus = {};
    const porClassificacao = {};
    const porLocal = {};
    const porMes = {};
    const porTipo = { obra: 0, interno: 0 };
    const meses = [];

    const rotuloMes = iso => {
      if (!iso) return 'Sem data';
      const partes = iso.split('-');
      const data = new Date(Number(partes[0]), Number(partes[1]) - 1, 1);
      return data.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    };

    const inicioM = isoParaData(periodo.inicioISO);
    const fimM = isoParaData(periodo.fimISO);
    if (inicioM && fimM) {
      const ponteiro = new Date(inicioM.getFullYear(), inicioM.getMonth(), 1);
      while (ponteiro <= fimM) {
        const chave = dataParaISO(ponteiro).slice(0, 7);
        porMes[chave] = { rotulo: rotuloMes(chave + '-01'), registros: 0, quantidade: 0, valorVariavel: 0 };
        meses.push(chave);
        ponteiro.setMonth(ponteiro.getMonth() + 1);
      }
    }

    registros.forEach(cliente => {
      const status = statusDoCadastro(cliente);
      porStatus[status] = (porStatus[status] || 0) + 1;
      const classificacao = cliente.classification || (cliente.recordType === 'interno' ? 'Serviço Interno' : 'Obra');
      porClassificacao[classificacao] = (porClassificacao[classificacao] || 0) + 1;
      const local = cliente.building || cliente.address || 'Não informado';
      porLocal[local] = (porLocal[local] || 0) + 1;
      porTipo[cliente.recordType === 'interno' ? 'interno' : 'obra']++;
      const chaveMes = obterDataBaseRegistro(cliente, baseData).slice(0, 7);
      if (chaveMes && porMes[chaveMes]) porMes[chaveMes].registros++;
    });

    tarefasQueContam.forEach(item => {
      const chave = String(item.data || '').slice(0, 7);
      if (chave && porMes[chave]) {
        porMes[chave].quantidade++;
        porMes[chave].valorVariavel += VALOR_POR_CONCLUSAO;
      }
    });

    const concluidas = tarefasQueContam.length;
    const valorVariavel = concluidas * VALOR_POR_CONCLUSAO;
    const total = VALOR_FIXO + valorVariavel;

    /* ---- Conferência: explica o que entrou ou ficou de fora ---- */
    const escopoOk = cliente =>
      cfg.escopo === 'all' || (cliente.recordType ? cliente.recordType : 'obra') === cfg.escopo;
    const baseConferencia = (Array.isArray(estado.dadosClientes) ? estado.dadosClientes : []).filter(escopoOk);

    const semData = [];
    const foraDoPeriodo = [];
    baseConferencia.forEach(cliente => {
      if ((cliente.recordType || 'obra') !== 'obra') return;
      tarefasInstalacaoConcluidasDe(cliente).forEach(tarefa => {
        if (!tarefa.completionDate) semData.push({ cliente, tarefa });
        else if (tarefa.completionDate < periodo.inicioISO || tarefa.completionDate > periodo.fimISO) {
          foraDoPeriodo.push({ cliente, tarefa });
        }
      });
    });

    const conferencia = {
      concluidasNoPeriodo: concluidas,
      semData: {
        quantidade: semData.filter(() => periodoContemReferencia).length,
        totalEncontrado: semData.length,
        contabilizadasNoCiclo: periodoContemReferencia,
        registros: semData.map(item => item.cliente)
      },
      tarefasSemInstalacao: {
        quantidade: 0,
        itens: []
      },
      foraDoPeriodo: {
        quantidade: foraDoPeriodo.length,
        registros: foraDoPeriodo.map(item => item.cliente)
      }
    };

    return {
      periodo,
      baseData,
      registros,
      registrosQueContam: registros.filter(c => clientesQueContam.has(c)),
      tarefasQueContam,
      concluidas,
      valorFixo: VALOR_FIXO,
      valorVariavel,
      total,
      porStatus,
      porClassificacao,
      porLocal,
      porMes,
      meses,
      porTipo,
      conferencia,
      rotuloBaseData: ROTULOS_BASE_DATA[baseData],
      rotuloEscopo: ROTULOS_ESCOPO[cfg.escopo] || ROTULOS_ESCOPO.all
    };
  }

  /* ---------------- Descrição legível dos filtros ---------------- */
  function descreverFiltrosFaturamento(filtros, resumo) {
    const lista = [];
    lista.push(`Período: ${resumo.periodo.rotulo}`);
    lista.push(`Data-base: ${resumo.rotuloBaseData}`);
    lista.push(`Escopo: ${resumo.rotuloEscopo}`);
    lista.push(
      `Status: ${filtros.status === 'all' ? 'Todos' : ROTULOS_STATUS[filtros.status] || filtros.status}`
    );
    if (filtros.cliente) lista.push(`Cliente: "${filtros.cliente}"`);
    if (filtros.local) lista.push(`Local: "${filtros.local}"`);
    if (filtros.classificacao) lista.push(`Classificação: "${filtros.classificacao}"`);
    if (filtros.somenteUrgentes) lista.push('Somente urgentes');
    if (filtros.observacoes !== 'todos') lista.push(filtros.observacoes === 'com' ? 'Com observações' : 'Sem observações');
    return lista;
  }

  /* ---------------- Ordenação e agrupamento ---------------- */
  function ordenarRegistrosFaturamento(registros, ordenacao, baseData) {
    const lista = registros.slice();
    const dataDe = cliente => obterDataBaseRegistro(cliente, baseData);
    if (ordenacao === 'nome') {
      lista.sort((a, b) => normalizarTexto(a.name).localeCompare(normalizarTexto(b.name)));
    } else if (ordenacao === 'local') {
      lista.sort((a, b) =>
        normalizarTexto(a.building || a.address).localeCompare(normalizarTexto(b.building || b.address))
      );
    } else {
      /* Ordenação padrão do relatório: data de conclusão crescente; registros
         sem conclusão vão para o fim. A data-base do período só é usada como
         alternativa quando o registro ainda não foi concluído. */
      const dataOrdenacao = cliente => dataConclusaoDe(cliente) || dataDe(cliente);
      lista.sort((a, b) => {
        const da = dataOrdenacao(a);
        const db = dataOrdenacao(b);
        if (!da && !db) return normalizarTexto(a.name).localeCompare(normalizarTexto(b.name));
        if (!da) return 1;
        if (!db) return -1;
        return da.localeCompare(db) || normalizarTexto(a.name).localeCompare(normalizarTexto(b.name));
      });
    }
    return lista;
  }

  function agruparRegistrosFaturamento(registros) {
    const grupos = new Map();
    registros.forEach(cliente => {
      /* Agrupamento somente por cadastro: o cadastro já reúne local, endereço
         e contato. Agrupar também pelo local duplicava o mesmo cliente quando
         havia mais de um endereço. */
      const chave = String(cliente.id || normalizarTexto(cliente.name));
      if (!grupos.has(chave)) {
        grupos.set(chave, { nome: cliente.name || 'Sem nome', registros: [] });
      }
      grupos.get(chave).registros.push(cliente);
    });
    return Array.from(grupos.values()).sort((a, b) =>
      normalizarTexto(a.nome).localeCompare(normalizarTexto(b.nome))
    );
  }

  /* ---------------- HTML do relatório ---------------- */
  const ICONE_TAREFA_OK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.2 8.4l3.1 3.1 6.5-7.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICONE_TAREFA_PENDENTE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.2v5.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="12.2" r="1.25" fill="currentColor"/></svg>';

  function htmlTarefasFaturamento(cliente) {
    const tarefas = Array.isArray(cliente.tasks) ? cliente.tasks : [];
    if (tarefas.length === 0) return '';
    const itens = tarefas
      .filter(t => t && (t.text || '').trim())
      .map(t => {
        const concluida = t.status === 'completed' || t.kanbanStatus === 'concluida';
        const urgente = !!(t.isUrgent || cliente.isUrgent);
        const urgenteConcluida = urgente && concluida;
        const data = t.completionDate ? ` — ${formatarParaDDMMAAAA(t.completionDate)}` : '';
        return `<li class="fat-task ${concluida ? 'fat-task-ok' : 'fat-task-pend'}${urgente && !concluida ? ' fat-task-urgent' : ''}${urgenteConcluida ? ' fat-task-done-urgent' : ''}">
          <span class="fat-task-ico ${concluida ? 'fat-task-ico-ok' : 'fat-task-ico-pend'}" title="${concluida ? 'Concluída' : 'Pendente'}">${concluida ? ICONE_TAREFA_OK : ICONE_TAREFA_PENDENTE}</span>
          <span class="fat-task-txt">${escapar(t.text)} <span class="fat-mini">[${concluida ? 'concluída' : 'pendente'}${data}]</span>${urgente ? ` <span class="${urgenteConcluida ? 'fat-task-done-urgent-tag' : 'fat-task-urgent-tag'}">URGENTE</span>` : ''}</span>
        </li>`;
      })
      .join('');
    if (!itens) return '';
    return `<div class="fat-sub"><span class="fat-sub-label">Atividades (${tarefas.length})</span><ul class="fat-ul fat-tasks">${itens}</ul></div>`;
  }

  function htmlObservacoesFaturamento(cliente) {
    const observacoes = Array.isArray(cliente.observations) ? cliente.observations : [];
    if (observacoes.length === 0) return '';
    const itens = observacoes
      .filter(o => o && (o.text || '').trim())
      .map(o => {
        const data = o.date ? `${formatarParaDDMMAAAA(o.date)}${o.time ? ' ' + escapar(o.time) : ''} — ` : '';
        return `<li class="fat-li">${data}${escapar(o.text)}</li>`;
      })
      .join('');
    if (!itens) return '';
    return `<div class="fat-sub"><span class="fat-sub-label">Observações</span><ul class="fat-ul">${itens}</ul></div>`;
  }

  /* Layout em FICHA (bloco por registro): textos longos de atividades e
     observações ficam em largura total, sem colunas estreitas quebrando
     palavra a cada letra. Modelo de extrato/ficha usado em relatórios
     financeiros e de auditoria. */
  function htmlBlocoRegistroFaturamento(cliente, filtros, resumo) {
    const tipo = cliente.recordType === 'interno' ? 'Serviço interno' : 'Obra';
    const classificacao = cliente.classification || tipo;
    const statusChave = statusDoCadastro(cliente);
    const status = ROTULOS_STATUS[statusChave] || statusChave || '—';
    const contou = resumo.registrosQueContam.indexOf(cliente) !== -1;
    const conclusaoEfetiva = dataConclusaoDe(cliente);
    const dias = diferencaEmDias(cliente.startDate, conclusaoEfetiva);

    const contato = [];
    if (cliente.cpf) contato.push('CPF ' + escapar(cliente.cpf));
    if (cliente.phone) contato.push(escapar(cliente.phone));
    if (cliente.email) contato.push(escapar(cliente.email));

    const localLinhas = [];
    localLinhas.push(escapar(cliente.building || cliente.address || 'Local não informado'));
    if (cliente.address && cliente.address !== cliente.building) localLinhas.push(escapar(cliente.address));
    if (cliente.postalCode) localLinhas.push('CEP ' + escapar(cliente.postalCode));
    if (cliente.reference) localLinhas.push('Ref.: ' + escapar(cliente.reference));

    const datas = [
      ['Cadastro', cliente.registrationDate],
      ['Agendado', cliente.scheduledDate],
      ['Prazo', cliente.deadlineDate],
      ['Início', cliente.startDate],
      ['Conclusão', conclusaoEfetiva]
    ]
      .filter(([, data]) => data)
      .map(([rotulo, data]) => `<span class="fat-rec-date"><b>${rotulo}</b> ${formatarParaDDMMAAAA(data)}</span>`)
      .join('');

    let textos = '';
    if (filtros.incluirTarefas) textos += htmlTarefasFaturamento(cliente);
    if (filtros.incluirObservacoes) textos += htmlObservacoesFaturamento(cliente);

    return `
      <article class="fat-rec${contou ? ' fat-rec-conta' : ''}${cliente.isUrgent ? ' fat-rec-urgent' : ''}">
        <header class="fat-rec-head">
          <span class="fat-rec-code">${escapar(cliente.code || '—')}</span>
          <strong class="fat-rec-name">${escapar(cliente.name || 'Sem nome')}</strong>
          ${cliente.isUrgent ? '<span class="fat-urgent">URGENTE</span>' : ''}
          <span class="fat-badge fat-badge-${escapar(statusChave)}">${escapar(status)}</span>
          ${dias === null ? '' : `<span class="fat-rec-days">${dias} dia(s)</span>`}
        </header>
        <div class="fat-rec-meta">
          <div class="fat-rec-meta-item">
            <span class="fat-rec-meta-lbl">Local / endereço</span>
            <div>${localLinhas.join('<br>')}</div>
          </div>
          <div class="fat-rec-meta-item">
            <span class="fat-rec-meta-lbl">Classificação</span>
            <div>${escapar(tipo)} · ${escapar(classificacao)}</div>
            ${filtros.incluirContato && contato.length ? `<div class="fat-mini">${contato.join(' · ')}</div>` : ''}
          </div>
          <div class="fat-rec-meta-item fat-rec-meta-datas">
            <span class="fat-rec-meta-lbl">Datas</span>
            <div class="fat-rec-dates">${datas || '<span class="fat-mini">—</span>'}</div>
          </div>
        </div>
        ${textos ? `<div class="fat-rec-texts">${textos}</div>` : ''}
      </article>`;
  }

  /* ---------------- Conferência do relatório ---------------- */
  function htmlConfLista(itens, montarLinha, limite) {
    const lista = itens.slice(0, limite || 12);
    if (!lista.length) return '<p class="fat-mini fat-conf-vazio">Nenhum caso.</p>';
    const linhas = lista.map(montarLinha).join('');
    const resto = itens.length > lista.length
      ? `<tr><td colspan="3" class="fat-mini">+${itens.length - lista.length} caso(s) — abra o relatório completo/CSV para ver todos.</td></tr>`
      : '';
    return `<table class="fat-table fat-conf-table"><tbody>${linhas}${resto}</tbody></table>`;
  }

  function htmlBotaoAbrirCadastro(cliente) {
    if (!cliente) return '';
    return `<button type="button" class="fat-conf-link no-print" onclick="abrirTelaGerenciamento('${escaparAtributo(
      cliente.id || ''
    )}')" title="Abrir o cadastro">Abrir cadastro</button>`;
  }

  function htmlConferenciaFaturamento(resumo) {
    const conf = resumo.conferencia;
    if (!conf) return '';

    const cartao = (rotulo, quantidade, detalhe, classe) => `
      <div class="fat-conf-card ${classe || ''}">
        <span class="fat-conf-num">${quantidade}</span>
        <span class="fat-conf-lbl">${escapar(rotulo)}</span>
        <span class="fat-conf-det">${escapar(detalhe)}</span>
      </div>`;

    const linhasSemData = htmlConfLista(conf.semData.registros, cliente =>
      `<tr>
        <td class="fat-cod"><strong>${escapar(cliente.code || '—')}</strong></td>
        <td class="fat-strong">${escapar(cliente.name || 'Sem nome')}</td>
        <td class="fat-center">${htmlBotaoAbrirCadastro(cliente)}</td>
      </tr>`
    );

    const linhasFora = htmlConfLista(conf.foraDoPeriodo.registros, cliente =>
      `<tr>
        <td class="fat-cod"><strong>${escapar(cliente.code || '—')}</strong></td>
        <td class="fat-strong">${escapar(cliente.name || 'Sem nome')} <span class="fat-mini">conclusão ${
          dataConclusaoDe(cliente) ? formatarParaDDMMAAAA(dataConclusaoDe(cliente)) : '—'
        }</span></td>
        <td class="fat-center">${htmlBotaoAbrirCadastro(cliente)}</td>
      </tr>`
    );

    const avisoSemData = conf.semData.contabilizadasNoCiclo
      ? 'contabilizadas no ciclo corrente (regra de legado mantida)'
      : 'NÃO contabilizadas neste período (não é o ciclo corrente)';

    return `
      <div class="fat-block fat-conf">
        <h2 class="fat-h2">CONFERÊNCIA DO FATURAMENTO</h2>
        <p class="fat-mini">Cada tarefa do tipo <strong>Instalação</strong> movida para a coluna Concluída soma R$ 100,00 no período em que foi concluída. A regra do ciclo 06 → 05 não foi alterada.</p>
        <div class="fat-conf-grid">
          ${cartao('Instalações concluídas no período', conf.concluidasNoPeriodo, 'entraram no valor variável', 'fat-conf-ok')}
          ${cartao('Concluídas sem data', conf.semData.quantidade, avisoSemData, 'fat-conf-warn')}
          ${cartao('Instalações concluídas fora do período', conf.foraDoPeriodo.quantidade, 'conclusão em outro ciclo', 'fat-conf-muted')}
        </div>

        <div class="fat-conf-secao">
          <h3 class="fat-conf-h3">Concluídas sem data de conclusão (${conf.semData.totalEncontrado})</h3>
          ${linhasSemData}
        </div>

        <div class="fat-conf-secao">
          <h3 class="fat-conf-h3">Instalações concluídas fora do período (${conf.foraDoPeriodo.quantidade})</h3>
          ${linhasFora}
        </div>
      </div>`;
  }

  function montarHtmlRelatorioFaturamento(resumo, filtros, meta) {
    const emissao = new Date();
    const dataEmissao = emissao.toLocaleDateString('pt-BR');
    const horaEmissao = emissao.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    const ordenados = ordenarRegistrosFaturamento(resumo.registros, filtros.ordenacao, resumo.baseData);

    let corpoTabela = '';
    if (resumo.registros.length === 0) {
      corpoTabela = `
        <div class="fat-empty">
          Nenhum registro encontrado para os filtros selecionados. Ajuste o período ou os filtros e gere novamente.
        </div>`;
    } else if (filtros.agrupar) {
      corpoTabela = agruparRegistrosFaturamento(ordenados)
        .map(
          grupo => `
          <div class="fat-group">
            <div class="fat-group-head">
              <strong>${escapar(grupo.nome)}</strong>
              <span>${grupo.registros.length} registro(s)</span>
            </div>
            <div class="fat-rec-list">
              ${grupo.registros.map(c => htmlBlocoRegistroFaturamento(c, filtros, resumo)).join('')}
            </div>
          </div>`
        )
        .join('');
    } else {
      corpoTabela = `
        <div class="fat-rec-list">
          ${ordenados.map(c => htmlBlocoRegistroFaturamento(c, filtros, resumo)).join('')}
        </div>`;
    }

    return `
      <div class="fat-report">
        <div class="fat-header">
          <div>
            <h1 class="fat-title">RELATÓRIO DE FATURAMENTO</h1>
            <p class="fat-subtitle">Jean Marcel — Engenheiro Eletricista</p>
          </div>
          <div class="fat-emissao">
            <p><strong>Emissão</strong> ${escapar(dataEmissao)} · ${escapar(horaEmissao)}</p>
            <p><strong>Registros</strong> ${resumo.registros.length}</p>
          </div>
        </div>

        <div class="fat-summary">
          <div class="fat-summary-box">
            <span class="fat-summary-label">Valor fixo</span>
            <span class="fat-summary-value">R$ ${formatarMoeda(resumo.valorFixo)}</span>
          </div>
          <div class="fat-summary-box">
            <span class="fat-summary-label">Instalações concluídas</span>
            <span class="fat-summary-value">${resumo.concluidas}</span>
          </div>
          <div class="fat-summary-box">
            <span class="fat-summary-label">Valor variável</span>
            <span class="fat-summary-value">R$ ${formatarMoeda(resumo.valorVariavel)}</span>
          </div>
          <div class="fat-summary-box fat-summary-total">
            <span class="fat-summary-label">Total a receber</span>
            <span class="fat-summary-value">R$ ${formatarMoeda(resumo.total)}</span>
          </div>
        </div>

        <div class="fat-filters">
          <span class="fat-filters-label">Parâmetros</span>
          <span class="fat-filter-item">Período: ${escapar(resumo.periodo.rotulo)}</span>
          <span class="fat-filter-item">Base: ${escapar(resumo.rotuloBaseData)}</span>
          <span class="fat-filter-item">Escopo: ${escapar(resumo.rotuloEscopo)}</span>
        </div>

        ${htmlConferenciaFaturamento(resumo)}

        <h2 class="fat-h2 fat-h2-section">Detalhamento dos registros</h2>
        ${corpoTabela}

        <div class="fat-footer">
          <div class="fat-signs">
            <div class="fat-sign">
              <div class="fat-sign-line"></div>
              <span>Jean Marcel — Engenheiro Eletricista · CREA-AL 021480154-3</span>
            </div>
            <div class="fat-sign">
              <div class="fat-sign-line"></div>
              <span>Conferido por / Data</span>
            </div>
          </div>
          <p class="fat-conferencia">
            Documento de conferência gerado em ${escapar(dataEmissao)} às ${escapar(horaEmissao)}.
            ${meta && meta.observacao ? escapar(meta.observacao) : ''}
          </p>
        </div>
      </div>
    `;
  }

  /* ---------------- Modal de configuração ---------------- */
  function garantirModalFaturamento() {
    if (document.getElementById('modal-faturamento-relatorio')) return;
    const raiz = document.getElementById('modals-root') || document.body;

    raiz.insertAdjacentHTML(
      'beforeend',
      `
      <div id="modal-faturamento-relatorio" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print">
        <div class="bg-white rounded-xl max-w-2xl w-full p-6 shadow-xl space-y-4 border border-zinc-200 max-h-[92vh] overflow-y-auto">
          <div class="flex items-center justify-between border-b border-zinc-200 pb-3">
            <h3 class="font-bold text-base text-zinc-900 flex items-center">
              <i class="fa-solid fa-file-invoice-dollar text-zinc-400 mr-2"></i> Relatório de Faturamento
            </h3>
            <button type="button" onclick="fecharModalRelatorioFaturamento()" class="text-zinc-400 hover:text-zinc-700 p-1"><i class="fa-solid fa-xmark text-lg"></i></button>
          </div>

          <div class="space-y-4 text-sm">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Período</label>
                <select id="fat-periodo" onchange="alternarPeriodoFaturamento()" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
                  <option value="atual">Ciclo atual (06 → 05)</option>
                  <option value="anterior">Ciclo anterior (06 → 05)</option>
                  <option value="ciclo">Escolher ciclo (06 → 05)</option>
                  <option value="livre">Intervalo livre (De / Até)</option>
                </select>
              </div>
              <div id="fat-ciclo-wrap" class="hidden">
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Ciclo</label>
                <select id="fat-ciclo" onchange="atualizarPreviaFaturamento()" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60"></select>
              </div>
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Data-base do período</label>
                <select id="fat-base-data" onchange="atualizarPreviaFaturamento()" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/60">
                  <option value="conclusao">Data de conclusão (padrão)</option>
                  <option value="agendamento">Data de agendamento</option>
                  <option value="inicio">Data de início</option>
                  <option value="cadastro">Data de cadastro</option>
                </select>
              </div>
            </div>

            <div id="fat-livre-wrap" class="grid grid-cols-2 gap-3 hidden">
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">De</label>
                <input type="date" id="fat-data-inicio" onchange="atualizarPreviaFaturamento()" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
              </div>
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Até</label>
                <input type="date" id="fat-data-fim" onchange="atualizarPreviaFaturamento()" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Escopo</label>
                <select id="fat-escopo" onchange="atualizarPreviaFaturamento()" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
                  <option value="all">Todos os registros</option>
                  <option value="obra">Apenas obras</option>
                  <option value="interno">Apenas serviços internos</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Status</label>
                <select id="fat-status" onchange="atualizarPreviaFaturamento()" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
                  <option value="all">Todos os status</option>
                  <option value="concluida">Concluída</option>
                  <option value="andamento">Em andamento</option>
                  <option value="agendada">Agendada</option>
                  <option value="ociosa">Ociosa</option>
                  <option value="cancelada">Cancelada</option>
                </select>
              </div>
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Cliente (nome / código / CPF)</label>
                <input type="text" id="fat-cliente" oninput="atualizarPreviaFaturamento()" placeholder="Deixe vazio para todos" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
              </div>
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Local / edifício / bairro / CEP</label>
                <input type="text" id="fat-local" oninput="atualizarPreviaFaturamento()" placeholder="Deixe vazio para todos" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
              </div>
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Classificação</label>
                <select id="fat-classificacao" onchange="atualizarPreviaFaturamento()" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50"></select>
              </div>
              <div>
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Observações</label>
                <select id="fat-observacoes" onchange="atualizarPreviaFaturamento()" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-zinc-50">
                  <option value="todos">Com e sem observações</option>
                  <option value="com">Somente com observações</option>
                  <option value="sem">Somente sem observações</option>
                </select>
              </div>
            </div>

            <label class="flex items-center space-x-2 cursor-pointer p-2 bg-zinc-50 rounded-lg border border-zinc-200">
              <input type="checkbox" id="fat-urgentes" onchange="atualizarPreviaFaturamento()" class="w-4 h-4 accent-rose-600 rounded">
              <span class="text-sm font-bold text-rose-800">Somente registros urgentes</span>
            </label>

            <div class="p-3 bg-zinc-50 rounded-lg border border-zinc-200 space-y-2">
              <span class="block text-xs font-bold text-zinc-700 uppercase">Conteúdo e organização</span>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <label class="flex items-center space-x-2 cursor-pointer"><input type="checkbox" id="fat-inc-tarefas" checked onchange="atualizarPreviaFaturamento()" class="w-4 h-4 accent-brand rounded"><span class="text-sm text-zinc-700">Incluir tarefas</span></label>
                <label class="flex items-center space-x-2 cursor-pointer"><input type="checkbox" id="fat-inc-obs" checked onchange="atualizarPreviaFaturamento()" class="w-4 h-4 accent-brand rounded"><span class="text-sm text-zinc-700">Incluir observações</span></label>
                <label class="flex items-center space-x-2 cursor-pointer"><input type="checkbox" id="fat-inc-contato" checked onchange="atualizarPreviaFaturamento()" class="w-4 h-4 accent-brand rounded"><span class="text-sm text-zinc-700">Dados de contato / endereço</span></label>
                <label class="flex items-center space-x-2 cursor-pointer"><input type="checkbox" id="fat-agrupar" onchange="atualizarPreviaFaturamento()" class="w-4 h-4 accent-brand rounded"><span class="text-sm text-zinc-700">Agrupar por cadastro</span></label>
              </div>
              <div class="pt-1">
                <label class="block text-xs font-bold text-zinc-700 uppercase mb-1">Ordenar por</label>
                <select id="fat-ordenacao" onchange="atualizarPreviaFaturamento()" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white">
                  <option value="data">Data (cronológica)</option>
                  <option value="nome">Nome do cliente</option>
                  <option value="local">Local / edifício</option>
                </select>
              </div>
            </div>

            <div id="fat-previa" class="rounded-lg border border-zinc-200 bg-zinc-900 text-white px-4 py-3 text-xs leading-relaxed"></div>
          </div>

          <div class="flex flex-wrap justify-end gap-2 pt-3 border-t border-zinc-200">
            <button type="button" onclick="fecharModalRelatorioFaturamento()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg transition-all">Cancelar</button>
            <button type="button" onclick="exportarCSVFaturamento()" class="bg-white border border-zinc-300 hover:bg-zinc-50 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg transition-all flex items-center">
              <i class="fa-solid fa-file-csv mr-2"></i> Exportar CSV
            </button>
            <button type="button" onclick="gerarRelatorioFaturamento()" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-5 py-2 rounded-lg shadow-sm transition-all flex items-center">
              <i class="fa-solid fa-print mr-2"></i> Imprimir / Salvar PDF
            </button>
          </div>
        </div>
      </div>
      `
    );

    const seletorCiclo = document.getElementById('fat-ciclo');
    if (seletorCiclo) {
      seletorCiclo.innerHTML = listarCiclosFaturamento(14)
        .map((item, indice) => `<option value="${item.valor}"${indice === 0 ? ' selected' : ''}>${escapar(item.rotulo)}</option>`)
        .join('');
    }

    const seletorClassificacao = document.getElementById('fat-classificacao');
    if (seletorClassificacao) {
      const valores = new Set();
      (estado.dadosClientes || []).forEach(cliente => {
        if (cliente.classification) valores.add(cliente.classification);
      });
      seletorClassificacao.innerHTML =
        '<option value="">Todas as classificações</option>' +
        Array.from(valores)
          .sort((a, b) => normalizarTexto(a).localeCompare(normalizarTexto(b)))
          .map(valor => `<option value="${escapar(valor)}">${escapar(valor)}</option>`)
          .join('');
    }
  }

  function alternarPeriodoFaturamento() {
    const periodo = (document.getElementById('fat-periodo') || {}).value || 'atual';
    const wrapCiclo = document.getElementById('fat-ciclo-wrap');
    const wrapLivre = document.getElementById('fat-livre-wrap');
    if (wrapCiclo) wrapCiclo.classList.toggle('hidden', periodo !== 'ciclo');
    if (wrapLivre) wrapLivre.classList.toggle('hidden', periodo !== 'livre');
    atualizarPreviaFaturamento();
  }

  function lerFiltrosFaturamento() {
    const valor = id => {
      const elemento = document.getElementById(id);
      return elemento ? elemento.value : '';
    };
    const marcado = id => {
      const elemento = document.getElementById(id);
      return !!(elemento && elemento.checked);
    };
    return {
      periodo: valor('fat-periodo') || 'atual',
      cicloValor: valor('fat-ciclo'),
      inicioISO: valor('fat-data-inicio'),
      fimISO: valor('fat-data-fim'),
      baseData: valor('fat-base-data') || 'conclusao',
      escopo: valor('fat-escopo') || 'all',
      status: valor('fat-status') || 'all',
      cliente: valor('fat-cliente').trim(),
      local: valor('fat-local').trim(),
      classificacao: valor('fat-classificacao'),
      somenteUrgentes: marcado('fat-urgentes'),
      observacoes: valor('fat-observacoes') || 'todos',
      incluirTarefas: marcado('fat-inc-tarefas'),
      incluirObservacoes: marcado('fat-inc-obs'),
      incluirContato: marcado('fat-inc-contato'),
      agrupar: marcado('fat-agrupar'),
      ordenacao: valor('fat-ordenacao') || 'data'
    };
  }

  function configuracaoResumoApartirDeFiltros(filtros) {
    let periodo = filtros.periodo;
    let inicioISO = filtros.inicioISO;
    let fimISO = filtros.fimISO;
    if (periodo === 'ciclo' && filtros.cicloValor) {
      const partes = filtros.cicloValor.split('|');
      periodo = 'livre';
      inicioISO = partes[0];
      fimISO = partes[1];
    }
    return {
      periodo,
      inicioISO,
      fimISO,
      baseData: filtros.baseData,
      escopo: filtros.escopo,
      status: filtros.status,
      cliente: filtros.cliente,
      local: filtros.local,
      classificacao: filtros.classificacao,
      somenteUrgentes: filtros.somenteUrgentes,
      observacoes: filtros.observacoes
    };
  }

  function atualizarPreviaFaturamento() {
    const alvo = document.getElementById('fat-previa');
    if (!alvo) return;
    const filtros = lerFiltrosFaturamento();
    const resumo = calcularResumoFaturamento(configuracaoResumoApartirDeFiltros(filtros));
    alvo.innerHTML = `
      <strong>Prévia:</strong> ${resumo.registros.length} registro(s) no período ·
      ${resumo.concluidas} instalação(ões) concluída(s) no variável<br>
      Fixo R$ ${formatarMoeda(resumo.valorFixo)} + variável R$ ${formatarMoeda(resumo.valorVariavel)} =
      <strong>R$ ${formatarMoeda(resumo.total)}</strong><br>
      <span class="text-zinc-400">${escapar(resumo.periodo.rotulo)} · base ${escapar(resumo.rotuloBaseData)}</span>

    `;
  }

  function abrirModalRelatorioFaturamento() {
    garantirModalFaturamento();
    const modal = document.getElementById('modal-faturamento-relatorio');
    if (!modal) return;

    /* Fecha o dropdown do card para o modal não nascer sobre ele. */
    const cartaoFinanceiro = document.getElementById('private-financial-card');
    if (cartaoFinanceiro) cartaoFinanceiro.classList.add('hidden');

    const cicloAtual = obterCicloFaturamento();
    const inicio = document.getElementById('fat-data-inicio');
    const fim = document.getElementById('fat-data-fim');
    if (inicio && !inicio.value) inicio.value = cicloAtual.inicioISO;
    if (fim && !fim.value) fim.value = cicloAtual.fimISO;

    const seletorCiclo = document.getElementById('fat-ciclo');
    if (seletorCiclo && !seletorCiclo.options.length) {
      seletorCiclo.innerHTML = listarCiclosFaturamento(14)
        .map((item, indice) => `<option value="${item.valor}"${indice === 0 ? ' selected' : ''}>${escapar(item.rotulo)}</option>`)
        .join('');
    }

    modal.classList.remove('hidden');
    alternarPeriodoFaturamento();
  }

  function fecharModalRelatorioFaturamento() {
    const modal = document.getElementById('modal-faturamento-relatorio');
    if (modal) modal.classList.add('hidden');
  }

  function gerarRelatorioFaturamento() {
    const filtros = lerFiltrosFaturamento();

    if (filtros.periodo === 'livre') {
      if (!isoValida(filtros.inicioISO) || !isoValida(filtros.fimISO)) {
        alert('Informe um intervalo de datas válido (De e Até).');
        return;
      }
      if (filtros.inicioISO > filtros.fimISO) {
        alert('A data inicial não pode ser posterior à data final.');
        return;
      }
    }

    const resumo = calcularResumoFaturamento(configuracaoResumoApartirDeFiltros(filtros));
    const html = montarHtmlRelatorioFaturamento(resumo, filtros, null);

    const conteudoImpressao = document.getElementById('print-executive-content');
    if (!conteudoImpressao) {
      alert('Área de impressão indisponível nesta página.');
      return;
    }
    conteudoImpressao.innerHTML = html;
    fecharModalRelatorioFaturamento();
    window.print();
  }

  /* ---------------- Exportação CSV ---------------- */
  function celulaCSV(valor) {
    return '"' + String(valor === undefined || valor === null ? '' : valor).replace(/"/g, '""') + '"';
  }

  function exportarCSVFaturamento() {
    const filtros = lerFiltrosFaturamento();

    if (filtros.periodo === 'livre') {
      if (!isoValida(filtros.inicioISO) || !isoValida(filtros.fimISO) || filtros.inicioISO > filtros.fimISO) {
        alert('Informe um intervalo de datas válido (De e Até) antes de exportar.');
        return;
      }
    }

    const resumo = calcularResumoFaturamento(configuracaoResumoApartirDeFiltros(filtros));
    const ordenados = ordenarRegistrosFaturamento(resumo.registros, filtros.ordenacao, resumo.baseData);

    const cabecalho = [
      'Codigo', 'Cliente', 'CPF', 'Telefone', 'Email', 'Local/Edificio', 'Endereco', 'CEP', 'Referencia',
      'Tipo', 'Classificacao', 'Status', 'Urgente', 'Cadastro', 'Agendado', 'Prazo', 'Inicio', 'Conclusao',
      'Dias', 'Entrou no variavel', 'Tarefas', 'Observacoes'
    ];

    const linhas = ordenados.map(cliente => {
      const tipo = cliente.recordType === 'interno' ? 'Servico interno' : 'Obra';
      const tarefas = (cliente.tasks || []).map(t => `${t.text || ''} [${t.status === 'completed' ? 'concluida' : 'pendente'}]`).join(' | ');
      const observacoes = (cliente.observations || []).map(o => `${o.date || ''} ${o.text || ''}`.trim()).join(' | ');
      return [
        cliente.code, cliente.name, cliente.cpf, cliente.phone, cliente.email,
        cliente.building, cliente.address, cliente.postalCode, cliente.reference,
        tipo, cliente.classification || tipo, ROTULOS_STATUS[statusDoCadastro(cliente)] || statusDoCadastro(cliente),
        cliente.isUrgent ? 'SIM' : 'NAO', cliente.registrationDate, cliente.scheduledDate, cliente.deadlineDate,
        cliente.startDate, dataConclusaoDe(cliente),
        diferencaEmDias(cliente.startDate, dataConclusaoDe(cliente)) === null ? '' : diferencaEmDias(cliente.startDate, dataConclusaoDe(cliente)),
        resumo.registrosQueContam.indexOf(cliente) !== -1 ? 'SIM' : 'NAO', tarefas, observacoes
      ].map(celulaCSV).join(';');
    });

    const resumoLinhas = [
      '',
      celulaCSV('RESUMO FINANCEIRO'),
      celulaCSV('Periodo') + ';' + celulaCSV(resumo.periodo.rotulo),
      celulaCSV('Instalacoes concluidas') + ';' + celulaCSV(resumo.concluidas),
      celulaCSV('Valor fixo') + ';' + celulaCSV(resumo.valorFixo.toFixed(2)),
      celulaCSV('Valor variavel') + ';' + celulaCSV(resumo.valorVariavel.toFixed(2)),
      celulaCSV('Total previsto') + ';' + celulaCSV(resumo.total.toFixed(2))
    ];

    const csv = [cabecalho.map(celulaCSV).join(';'), ...linhas, ...resumoLinhas].join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `faturamento_${resumo.periodo.inicioISO}_a_${resumo.periodo.fimISO}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  return {
    abrirModalRelatorioFaturamento,
    alternarPeriodoFaturamento,
    atualizarPreviaFaturamento,
    calcularResumoFaturamento,
    exportarCSVFaturamento,
    fecharModalRelatorioFaturamento,
    gerarRelatorioFaturamento,
    listarCiclosFaturamento,
    montarHtmlRelatorioFaturamento,
    obterCicloFaturamento,
    obterCicloPorDeslocamento
  };
})());
