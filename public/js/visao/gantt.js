/* =====================================================================
 * js/visao/gantt.js
 * Visão — Gantt
 * ---------------------------------------------------------------------
 * Escala temporal, cabeçalho, barras, marcos, linha do dia atual e itens sem data.
 * ===================================================================== */
Object.assign(Visao, (() => {
  'use strict';
  const {
    ALTURA_DO_CABECALHO, DIAS_DA_SEMANA, LARGURA_DA_COLUNA_ESQUERDA, MESES_CURTOS, NIVEIS_DE_ZOOM,
    RAIAS_DE_TAREFAS, TIPOS_DE_TAREFA
  } = Constantes;
  const { escaparAtributo, formatarParaDDMMAAAA, obterDataHojeISO } = Util;
  const { obterTipoTarefa, registroEstaAtrasado, tarefaEstaAtrasada } = Modelo;
  const estado = Estado;

/* A coluna fixa de tarefas encolhe no celular para sobrar área do gráfico.
   O valor é usado também no cálculo da linha de hoje e da largura interna. */
function larguraColunaGantt() {
  try {
    if (window.matchMedia && window.matchMedia('(max-width: 640px)').matches) return 132;
  } catch (_) {}
  return LARGURA_DA_COLUNA_ESQUERDA;
}

function indiceDoDia(dataStr) {
  if (!dataStr) return null;
  const partes = dataStr.split('-');
  if (partes.length !== 3) return null;
  const valor = Math.floor(Date.UTC(+partes[0], +partes[1] - 1, +partes[2]) / 86400000);
  return isNaN(valor) ? null : valor;
}

function dataDoIndice(indice) {
  return new Date(indice * 86400000).toISOString().split('T')[0];
}

function diaCurto(indice) {
  return formatarParaDDMMAAAA(dataDoIndice(indice)).slice(0, 5);
}

function diaCompleto(indice) {
  return formatarParaDDMMAAAA(dataDoIndice(indice));
}

function intervaloTarefaGantt(tarefa) {
  const hoje = indiceDoDia(obterDataHojeISO());
  const agendada = indiceDoDia(tarefa.scheduledDate);
  const inicio = indiceDoDia(tarefa.inProgressDate || tarefa.startDate);
  const conclusao = indiceDoDia(tarefa.completionDate);
  let s = inicio;
  let e;
  if (tarefa.kanbanStatus === 'concluida') e = conclusao !== null ? conclusao : agendada !== null ? agendada : inicio;
  else e = agendada;
  if (s === null && e === null) return null;
  if (e === null) e = tarefa.kanbanStatus === 'andamento' ? Math.max(s, hoje) : s;
  if (s === null) s = e;
  if (e < s) e = s;
  return { s, e };
}

function intervaloRegistroGantt(cliente, intervalosTarefas) {
  const hoje = indiceDoDia(obterDataHojeISO());
  const agendada = indiceDoDia(cliente.scheduledDate);
  const inicio = indiceDoDia(cliente.startDate);
  const conclusao = indiceDoDia(cliente.completionDate);
  let s = inicio !== null ? inicio : agendada;
  let e;
  if (cliente.installationStatus === 'concluida') e = conclusao !== null ? conclusao : agendada !== null ? agendada : s;
  else e = agendada;
  if (s !== null && e === null) e = cliente.installationStatus === 'andamento' ? Math.max(s, hoje) : s;
  if (s === null && e !== null) s = e;
  if (s === null) {
    const validos = intervalosTarefas.filter(Boolean);
    if (!validos.length) return null;
    return { s: Math.min(...validos.map(x => x.s)), e: Math.max(...validos.map(x => x.e)), derived: true };
  }
  if (e < s) e = s;
  return { s, e };
}

function intervaloVisivelGantt(intervalo, concluido, inicioJanela, fimJanela) {
  if (!intervalo) return false;
  if (intervalo.e >= inicioJanela && intervalo.s <= fimJanela) return true;
  return !concluido;
}

function redefinirAncoraGantt() {
  const zoom = NIVEIS_DE_ZOOM[estado.zoomGantt];
  estado.ancoraGantt = indiceDoDia(obterDataHojeISO()) - Math.round(zoom.days * 0.2);
}

function definirZoomGantt(novoZoom) {
  estado.zoomGantt = novoZoom;
  redefinirAncoraGantt();
  renderizarGantt();
}

function deslocarGantt(direcao) {
  estado.ancoraGantt += direcao * Math.round(NIVEIS_DE_ZOOM[estado.zoomGantt].days / 2);
  renderizarGantt();
}

function irParaHojeGantt() {
  redefinirAncoraGantt();
  renderizarGantt();
}

function definirTipoGantt(tipo) {
  estado.tipoGantt = tipo;
  renderizarGantt();
}

function alternarConcluidasGantt() {
  estado.exibirConcluidasGantt = !estado.exibirConcluidasGantt;
  renderizarGantt();
}

function alternarRegistroGantt(id) {
  estado.registrosRecolhidosGantt[id] = !estado.registrosRecolhidosGantt[id];
  renderizarGantt();
}

function htmlBarraDoGantt(intervalo, inicioJanela, fimJanela, larguraDia, classeCor, titulo, clienteId, progresso, tarefaId = '') {
  // Abre já no item relacionado: a tarefa quando a barra é de tarefa.
  const clique = `onclick="abrirTelaGerenciamento('${clienteId}', '${tarefaId || ''}')"`;
  if (intervalo.e < inicioJanela) {
    return `<div class="g-edge g-edge-l ${classeCor}" ${clique} title="${titulo}">◂ ${diaCurto(intervalo.e)}</div>`;
  }
  if (intervalo.s > fimJanela) {
    return `<div class="g-edge g-edge-r ${classeCor}" ${clique} title="${titulo}">${diaCurto(intervalo.s)} ▸</div>`;
  }
  const s = Math.max(intervalo.s, inicioJanela);
  const e = Math.min(intervalo.e, fimJanela);
  const esquerda = (s - inicioJanela) * larguraDia;
  if (intervalo.s === intervalo.e) {
    return `<div class="g-diamond ${classeCor}" style="left:${
      esquerda + larguraDia / 2 - 8
    }px" ${clique} title="${titulo}"></div>`;
  }
  const largura = (e - s + 1) * larguraDia - 2;
  const corte = (intervalo.s < inicioJanela ? ' g-clip-l' : '') + (intervalo.e > fimJanela ? ' g-clip-r' : '');
  const rotulo = largura >= 96 ? `${diaCurto(intervalo.s)} → ${diaCurto(intervalo.e)}` : '';
  const barraProgresso = progresso > 0 ? `<span class="g-prog" style="width:${progresso}%"></span>` : '';
  return `<div class="g-bar ${classeCor}${corte}" style="left:${
    esquerda + 1
  }px;width:${largura}px" ${clique} title="${titulo}">${barraProgresso}<span class="g-bar-txt">${rotulo}</span></div>`;
}

function htmlCabecalhoDoGantt(inicioJanela, quantidadeDias, larguraDia, indiceHoje) {
  let meses = '';
  let dias = '';
  let inicioSegmento = 0;
  let chaveSegmento = null;
  const fecharSegmento = fim => {
    if (chaveSegmento === null) return;
    const largura = (fim - inicioSegmento) * larguraDia;
    const dataObj = new Date((inicioJanela + inicioSegmento) * 86400000);
    const rotulo =
      largura >= 70
        ? `${MESES_CURTOS[dataObj.getUTCMonth()]}/${dataObj.getUTCFullYear()}`
        : MESES_CURTOS[dataObj.getUTCMonth()];
    meses += `<div class="g-month" style="width:${largura}px">${rotulo}</div>`;
  };
  for (let i = 0; i < quantidadeDias; i++) {
    const dataObj = new Date((inicioJanela + i) * 86400000);
    const chave = dataObj.getUTCFullYear() * 12 + dataObj.getUTCMonth();
    if (chave !== chaveSegmento) {
      fecharSegmento(i);
      inicioSegmento = i;
      chaveSegmento = chave;
    }
    const diaSemana = dataObj.getUTCDay();
    const diaMes = dataObj.getUTCDate();
    const ehHoje = inicioJanela + i === indiceHoje;
    let rotulo = '';
    if (larguraDia >= 40) rotulo = `<span class="text-[9px] block leading-none">${DIAS_DA_SEMANA[diaSemana]}</span>${diaMes}`;
    else if (larguraDia >= 22) rotulo = String(diaMes);
    else if (diaSemana === 1 || diaMes === 1) rotulo = String(diaMes);
    dias += `<div class="g-day ${diaSemana === 0 || diaSemana === 6 ? 'g-day-we' : ''} ${
      ehHoje ? 'g-day-today' : ''
    }" style="width:${larguraDia}px">${rotulo}</div>`;
  }
  fecharSegmento(quantidadeDias);
  return `<div class="g-head">
    <div class="g-left g-head-left" title="Clique em um item para abrir o registro">Registro / Tarefa</div>
    <div class="g-track-head" style="width:${quantidadeDias * larguraDia}px"><div class="flex" style="height:22px">${meses}</div><div class="flex" style="height:30px">${dias}</div></div>
  </div>`;
}

function renderizarGantt() {
  const grafico = document.getElementById('gantt-chart');
  if (!grafico) return;
  if (estado.ancoraGantt === null) redefinirAncoraGantt();
  const zoom = NIVEIS_DE_ZOOM[estado.zoomGantt];
  const larguraDia = zoom.dw;
  const quantidadeDias = zoom.days;
  const inicioJanela = estado.ancoraGantt;
  const fimJanela = inicioJanela + quantidadeDias - 1;
  const indiceHoje = indiceDoDia(obterDataHojeISO());
  const larguraTrilha = quantidadeDias * larguraDia;

  let atrasadas = 0;
  let proximos7Dias = 0;
  let emAndamento = 0;
  let semDataCount = 0;

  estado.dadosClientes.forEach(cliente => {
    if (cliente.installationStatus === 'cancelada') return;
    (cliente.tasks || []).forEach(tarefa => {
      if (!tarefa.text || tarefa.kanbanStatus === 'concluida') return;
      if (tarefaEstaAtrasada(tarefa)) atrasadas++;
      const dataAgendada = indiceDoDia(tarefa.scheduledDate);
      if (dataAgendada !== null && dataAgendada >= indiceHoje && dataAgendada <= indiceHoje + 7) proximos7Dias++;
      if (tarefa.kanbanStatus === 'andamento') emAndamento++;
      if (!intervaloTarefaGantt(tarefa)) semDataCount++;
    });
  });

  const resumo = document.getElementById('gantt-summary');
  if (resumo) {
    const cartao = (rotulo, valor, corNumero, corPonto) =>
      `<div class="kpi cursor-default"><span class="kpi-label"><i class="kpi-dot ${corPonto}"></i>${rotulo}</span><span class="kpi-value ${corNumero}">${valor}</span></div>`;
    resumo.innerHTML =
      cartao(
        'Tarefas atrasadas',
        atrasadas,
        atrasadas ? 'text-rose-600' : 'text-zinc-900',
        atrasadas ? 'bg-rose-500' : 'bg-zinc-300'
      ) +
      cartao('Vencem em 7 dias', proximos7Dias, proximos7Dias ? 'text-amber-600' : 'text-zinc-900', 'bg-amber-500') +
      cartao('Em andamento', emAndamento, 'text-blue-600', 'bg-blue-500') +
      cartao('Abertas sem data', semDataCount, 'text-zinc-900', 'bg-zinc-300');
  }

  const barraFerramentas = document.getElementById('gantt-toolbar');
  if (barraFerramentas) {
    /* Contador e legenda do filtro de concluídas: deixa explícito o que está
       visível/oculto e que as barras concluídas ficam atenuadas. */
    const totalConcluidasGantt = estado.dadosClientes.reduce((soma, cliente) => {
      if (cliente.installationStatus === 'cancelada') return soma;
      const tarefas = (cliente.tasks || []).filter(t => t && String(t.text || '').trim());
      const concluidas = tarefas.filter(t => t.kanbanStatus === 'concluida').length;
      const semTarefasConcluida = !tarefas.length && cliente.installationStatus === 'concluida';
      return soma + concluidas + (semTarefasConcluida ? 1 : 0);
    }, 0);
    const botaoZoom = chave =>
      `<button onclick="definirZoomGantt('${chave}')" class="kb-seg ${
        estado.zoomGantt === chave ? 'kb-seg-on' : ''
      }">${NIVEIS_DE_ZOOM[chave].label}</button>`;
    const chip = (valor, rotulo, icone) =>
      `<button onclick="definirTipoGantt('${valor}')" class="kb-filter ${
        estado.tipoGantt === valor ? 'kb-filter-on' : ''
      }"><i class="fa-solid ${icone} mr-1.5"></i>${rotulo}</button>`;
    barraFerramentas.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <div class="kb-segmented">${botaoZoom('semana')}${botaoZoom('mes')}${botaoZoom('trimestre')}</div>
        <div class="flex items-center gap-1">
          <button onclick="deslocarGantt(-1)" class="kb-filter" title="Voltar no tempo"><i class="fa-solid fa-chevron-left"></i></button>
          <button onclick="irParaHojeGantt()" class="kb-filter">Hoje</button>
          <button onclick="deslocarGantt(1)" class="kb-filter" title="Avançar no tempo"><i class="fa-solid fa-chevron-right"></i></button>
        </div>
        <span class="text-xs font-mono text-zinc-500">${diaCompleto(inicioJanela)} – ${diaCompleto(
      fimJanela
    )}</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        ${chip('all', 'Tudo', 'fa-layer-group')}
        ${chip('obra', 'Instalações Externas', 'fa-building')}
        ${chip('interno', 'Cycosa Motors', 'fa-screwdriver-wrench')}
        <button onclick="alternarConcluidasGantt()" class="kb-filter ${
          estado.exibirConcluidasGantt ? '' : 'kb-filter-on'
        }" title="Exibe/oculta tarefas e instalações concluídas (barras em cinza tracejado)"><i class="fa-solid ${
          estado.exibirConcluidasGantt ? 'fa-eye' : 'fa-eye-slash'
        } mr-1.5"></i>Concluídas (${totalConcluidasGantt})${
          estado.exibirConcluidasGantt ? '' : ' · ocultas'
        }</button>
      </div>
      <div class="flex flex-wrap items-center gap-2 w-full pt-1">
        <span class="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Cor por tipo de tarefa:</span>
        ${TIPOS_DE_TAREFA.map(
          item =>
            `<span class="inline-flex items-center gap-1 text-[10px] text-zinc-600"><span class="g-dot" style="background:${item.cor}"></span>${escaparAtributo(
              item.label
            )}</span>`
        ).join('')}
        <span class="inline-flex items-center gap-1 text-[10px] text-zinc-600"><span class="g-dot g-dot-concluida"></span>Concluídas (cinza tracejado)${
          estado.exibirConcluidasGantt ? '' : ' — ocultas'
        }</span>
      </div>`;
  }

  let htmlLinhas = '';
  const itensSemData = [];
  RAIAS_DE_TAREFAS.forEach(raia => {
    if (estado.tipoGantt !== 'all' && estado.tipoGantt !== raia.type) return;
    const registros = estado.dadosClientes.filter(
      c => (c.recordType === 'interno' ? 'interno' : 'obra') === raia.type && c.installationStatus !== 'cancelada'
    );
    const blocos = [];
    registros.forEach(cliente => {
      const todasComTexto = (cliente.tasks || []).filter(t => t && t.text && t.text.trim());
      const tarefas = todasComTexto.filter(
        t => estado.exibirConcluidasGantt || t.kanbanStatus !== 'concluida'
      );
      const comIntervalo = tarefas.map(tarefa => ({ tarefa, intervalo: intervaloTarefaGantt(tarefa) }));
      comIntervalo.forEach(item => {
        if (!item.intervalo && item.tarefa.kanbanStatus !== 'concluida') {
          itensSemData.push({ cliente, tarefa: item.tarefa });
        }
      }); blocoTarefas: {
        const tarefasVisiveis = comIntervalo
          .filter(item =>
            intervaloVisivelGantt(item.intervalo, item.tarefa.kanbanStatus === 'concluida', inicioJanela, fimJanela)
          )
          .sort((a, b) => a.intervalo.s - b.intervalo.s || a.intervalo.e - b.intervalo.e);

        if (tarefasVisiveis.length) {
          blocos.push({
            cliente,
            tarefasVisiveis,
            chave: tarefasVisiveis[0].intervalo.s,
            total: tarefas.length,
            concluidas: tarefas.filter(t => t.kanbanStatus === 'concluida').length
          });
          break blocoTarefas;
        }

        /* Sem nenhuma barra de tarefa na janela: o cadastro ainda precisa
           aparecer. Concluídas respeitam o toggle; as demais viram uma barra
           de INSTALAÇÃO (intervalo do registro ou marcação "sem data"). */
        const instalacaoConcluida = cliente.installationStatus === 'concluida';
        if (instalacaoConcluida && !estado.exibirConcluidasGantt) break blocoTarefas;
        let intervalo = intervaloRegistroGantt(cliente, comIntervalo.map(item => item.intervalo));
        let semData = false;
        if (!intervalo) {
          intervalo = { s: inicioJanela, e: inicioJanela };
          semData = true;
        }
        blocos.push({
          cliente,
          tarefasVisiveis: [],
          instalacao: { intervalo, semData },
          chave: semData ? inicioJanela - 1 : intervalo.s,
          total: todasComTexto.length,
          concluidas: todasComTexto.filter(t => t.kanbanStatus === 'concluida').length
        });
      }
    });
    blocos.sort((a, b) => a.chave - b.chave);

    htmlLinhas += `<div class="g-row g-lane"><div class="g-left g-lane-left ${raia.accent}"><i class="fa-solid ${raia.icon}"></i><span class="truncate">${raia.title}</span></div><div class="g-track" style="width:${larguraTrilha}px"></div></div>`;
    if (!blocos.length) {
      htmlLinhas += `<div class="g-row"><div class="g-left text-xs italic text-zinc-400">Nada nesta janela</div><div class="g-track" style="width:${larguraTrilha}px"></div></div>`;
    }
    blocos.forEach(bloco => {
      const cliente = bloco.cliente;
      const recolhido = !!estado.registrosRecolhidosGantt[cliente.id];
      const statusRegistro = cliente.installationStatus || 'ociosa';
      const percentual = bloco.total ? Math.round((bloco.concluidas / bloco.total) * 100) : 0;
      const titulo = escaparAtributo(
        `${cliente.code} - ${cliente.name} · ${statusRegistro}` +
          (cliente.isUrgent ? ' · URGENTE' : '') +
          (bloco.total ? ` · ${bloco.concluidas}/${bloco.total} tarefas` : '')
      );
      /* Linha-resumo do grupo: NÃO é uma barra de cronograma do cliente. */
      htmlLinhas += `<div class="g-row g-rec">
        <div class="g-left">
          <button onclick="alternarRegistroGantt('${cliente.id}')" class="g-chev"><i class="fa-solid ${
            recolhido ? 'fa-chevron-right' : 'fa-chevron-down'
          }"></i></button>
          <div class="min-w-0 cursor-pointer" title="${escaparAtributo(
            `${cliente.code || ''} — ${cliente.name || ''}${(cliente.building || cliente.address) ? ' · ' + (cliente.building || cliente.address) : ''}`
          )}" onclick="abrirTelaGerenciamento('${cliente.id}')">
            <div class="font-bold text-[13px] text-zinc-900 truncate"><span class="font-mono text-[10px] bg-zinc-100 border border-zinc-200 px-1 rounded mr-1">${
              cliente.code || ''
            }</span>${cliente.isUrgent ? '<span class="text-rose-600 font-extrabold mr-1">⚠️</span>' : ''}${escaparAtributo(
        cliente.name
      )}</div>
            <div class="text-[10px] text-zinc-500 truncate">${escaparAtributo(cliente.building || cliente.address || '—')}${
        bloco.total
          ? ` · ${bloco.concluidas}/${bloco.total} tarefas · ${percentual}%`
          : ' · sem tarefas cadastradas'
      } · <span class="font-semibold">${statusRegistro}</span></div>
          </div>
        </div>
        <div class="g-track" style="width:${larguraTrilha}px;background-size:${larguraDia}px 100%"></div>
      </div>`;
      if (!recolhido) {
        /* Barra de INSTALAÇÃO: usada quando o cadastro não tem nenhuma barra
           de tarefa visível (sem tarefas ou todas sem data/fora da janela). */
        if (bloco.instalacao) {
          const { intervalo, semData } = bloco.instalacao;
          const concluida = statusRegistro === 'concluida';
          const tituloInstalacao = escaparAtributo(
            `${cliente.code || ''} - ${cliente.name || ''} · Instalação · ${statusRegistro}` +
              (semData ? ' · SEM DATA' : ` · ${diaCompleto(intervalo.s)}${
                intervalo.s !== intervalo.e ? ' → ' + diaCompleto(intervalo.e) : ''
              }`) +
              (cliente.isUrgent ? ' · URGENTE' : '')
          );
          const rotuloTarefas = bloco.total ? `${bloco.concluidas}/${bloco.total} tarefas` : 'sem tarefas';
          htmlLinhas += `<div class="g-row g-task g-inst">
            <div class="g-left g-task-left g-inst-left" title="${escaparAtributo(
              `Instalação — ${cliente.code || ''} — ${cliente.name || ''} (${rotuloTarefas})`
            )}" onclick="abrirTelaGerenciamento('${cliente.id}')"><span class="g-dot g-inst-dot"></span><span class="g-type-label g-inst-label"><i class="fa-solid fa-house-chimney"></i> Instalação</span><span class="g-inst-tag">${rotuloTarefas}</span><span class="g-task-texto text-xs text-zinc-700">${escaparAtributo(
              cliente.name || ''
            )}</span></div>
            <div class="g-track" style="width:${larguraTrilha}px;background-size:${larguraDia}px 100%">${
              semData
                ? `<div class="g-bar g-inst-bar g-inst-bar-sem-data" style="left:1px;width:${Math.min(
                    larguraTrilha - 2,
                    Math.max(larguraDia * 2, 110)
                  )}px" onclick="abrirTelaGerenciamento('${cliente.id}')" title="${tituloInstalacao}"><span class="g-bar-txt">Instalação · sem data</span></div>`
                : htmlBarraDoGantt(
                    intervalo,
                    inicioJanela,
                    fimJanela,
                    larguraDia,
                    `g-inst-bar${concluida ? ' g-concluida' : ''}`,
                    tituloInstalacao,
                    cliente.id,
                    0,
                    ''
                  )
            }</div>
          </div>`;
        }
        bloco.tarefasVisiveis.forEach(({ tarefa, intervalo }) => {
          const tipo = obterTipoTarefa(tarefa.type);
          const classeTipo = tipo.gantt;
          const atrasada = tarefaEstaAtrasada(tarefa);
          const tituloTarefa = escaparAtributo(
            `${tipo.label} · ${tarefa.code} - ${tarefa.text} · ${tarefa.kanbanStatus}` +
              ` · ${diaCompleto(intervalo.s)}${
                intervalo.s !== intervalo.e ? ' → ' + diaCompleto(intervalo.e) : ''
              }` +
              (atrasada ? ' · ATRASADA' : '') +
              (cliente.isUrgent ? ' · URGENTE' : '')
          );
          htmlLinhas += `<div class="g-row g-task">
            <div class="g-left g-task-left" title="${escaparAtributo(
              `${tipo.label} — ${tarefa.code || ''} — ${tarefa.text || ''}`
            )}" onclick="abrirTelaGerenciamento('${cliente.id}', '${
            tarefa.id
          }')"><span class="g-dot ${classeTipo}"></span><span class="g-type-label" style="color:${tipo.cor}"><i class="fa-solid ${
            tipo.icon
          }"></i> ${escaparAtributo(tipo.label)}</span><span class="font-mono text-[9px] bg-zinc-100 border border-zinc-200 px-1 rounded text-zinc-600 shrink-0">${
            tarefa.code || ''
          }</span><span class="g-task-texto text-xs ${
            tarefa.kanbanStatus === 'concluida' ? 'line-through text-zinc-400' : 'text-zinc-700'
          }">${escaparAtributo(tarefa.text)}</span></div>
            <div class="g-track" style="width:${larguraTrilha}px;background-size:${larguraDia}px 100%">${htmlBarraDoGantt(
            intervalo,
            inicioJanela,
            fimJanela,
            larguraDia,
            `${classeTipo}${tarefa.kanbanStatus === 'concluida' ? ' g-concluida' : ''}`,
            tituloTarefa,
            cliente.id,
            0,
            tarefa.id
          )}</div>
          </div>`;
        });
      }
    });
  });

  let finsDeSemana = '';
  for (let i = 0; i < quantidadeDias; i++) {
    const diaSemana = new Date((inicioJanela + i) * 86400000).getUTCDay();
    if (diaSemana === 0 || diaSemana === 6) {
      finsDeSemana += `<div class="g-we" style="left:${i * larguraDia}px;width:${larguraDia}px"></div>`;
    }
  }
  const larguraEsquerda = larguraColunaGantt();
  const linhaHoje =
    indiceHoje >= inicioJanela && indiceHoje <= fimJanela
      ? `<div class="g-today" style="left:${
          larguraEsquerda + (indiceHoje - inicioJanela) * larguraDia + Math.floor(larguraDia / 2)
        }px;top:${ALTURA_DO_CABECALHO}px"></div>`
      : '';

  grafico.innerHTML = `<div class="gantt-inner" style="width:${larguraEsquerda + larguraTrilha}px">
    ${htmlCabecalhoDoGantt(inicioJanela, quantidadeDias, larguraDia, indiceHoje)}
    <div class="g-we-layer" style="left:${larguraEsquerda}px;top:${ALTURA_DO_CABECALHO}px;width:${larguraTrilha}px">${finsDeSemana}</div>
    ${linhaHoje}
    ${htmlLinhas || '<div class="p-8 text-center text-sm text-zinc-400 italic">Nenhum item para exibir.</div>'}
  </div>`;

  const containerSemData = document.getElementById('gantt-nodate');
  if (containerSemData) {
    if (!itensSemData.length) {
      containerSemData.innerHTML = '';
    } else {
      const chips = itensSemData
        .slice(0, 30)
        .map(
          item =>
            `<button onclick="abrirTelaGerenciamento('${item.cliente.id}', '${
              item.tarefa ? item.tarefa.id : ''
            }')" class="g-nd-chip"><i class="fa-solid ${
              item.cliente.recordType === 'interno' ? 'fa-gears' : 'fa-building'
            } mr-1.5 text-zinc-400"></i><span class="font-mono text-[9px] bg-zinc-100 px-1 rounded mr-1">${
              item.tarefa ? item.tarefa.code : item.cliente.code
            }</span><strong>${escaparAtributo(item.tarefa ? item.tarefa.text : item.cliente.name)}</strong>${
              item.tarefa
                ? '<span class="text-zinc-400"> · ' + escaparAtributo(item.cliente.name) + '</span>'
                : '<span class="text-zinc-400"> · registro sem tarefas</span>'
            }</button>`
        )
        .join('');
      containerSemData.innerHTML = `<div class="bg-white border border-zinc-200 rounded-xl p-4 space-y-2">
        <h4 class="text-xs font-bold uppercase tracking-wider text-zinc-600"><i class="fa-regular fa-calendar mr-1.5 text-zinc-400"></i> Sem data definida (${
          itensSemData.length
        }) — não aparecem no gráfico até receberem uma data</h4>
        <div class="flex flex-wrap gap-2">${chips}${
        itensSemData.length > 30 ? `<span class="text-xs text-zinc-400 self-center">+ ${itensSemData.length - 30}</span>` : ''
      }</div>
      </div>`;
    }
  }
}

  /* Ao girar o celular, a largura da coluna fixa muda: redesenha o gráfico. */
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    let temporizadorGantt = null;
    window.addEventListener('resize', () => {
      clearTimeout(temporizadorGantt);
      temporizadorGantt = setTimeout(() => {
        const alvo = document.getElementById && document.getElementById('gantt-chart');
        const aba = document.getElementById && document.getElementById('tab-content-gantt');
        if (alvo && aba && !aba.classList.contains('hidden')) renderizarGantt();
      }, 180);
    });
  }

  return {
    alternarConcluidasGantt,
    alternarRegistroGantt,
    dataDoIndice,
    definirTipoGantt,
    definirZoomGantt,
    deslocarGantt,
    diaCompleto,
    diaCurto,
    htmlBarraDoGantt,
    htmlCabecalhoDoGantt,
    larguraColunaGantt,
    indiceDoDia,
    intervaloRegistroGantt,
    intervaloTarefaGantt,
    intervaloVisivelGantt,
    irParaHojeGantt,
    redefinirAncoraGantt,
    renderizarGantt,
  };
})());
