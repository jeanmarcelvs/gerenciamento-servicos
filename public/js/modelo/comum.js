/* =====================================================================
 * js/modelo/comum.js
 * Configuração, estado e utilidades
 * ---------------------------------------------------------------------
 * Constantes do domínio e da persistência, estado único da aplicação (Estado) e
 * utilidades de texto/data (Util). É a base consumida por todas as camadas.
 * ===================================================================== */

/* ---------------- Constantes: persistência, domínio e parâmetros ---------------- */
const Constantes = {
  /* Versão desta build — aparece no console ao abrir a aplicação. */
  VERSAO_DA_APP: '3.13.0',
    /* ---- Persistência (nunca renomear sem migração) ---- */
    CHAVE_PRINCIPAL: 'simple_electric_tasks_v3',
    CHAVES_ANTIGAS: ['simple_electric_tasks_v2', 'simple_electric_tasks'],
    CHAVE_DA_VERSAO: 'simple_electric_tasks_schema',
    CHAVE_DE_SEGURANCA: 'simple_electric_tasks_v3_safety',
    CHAVE_CORROMPIDA: 'simple_electric_tasks_v3_corrupt',

    /* Versão do esquema de dados. Incrementar SEMPRE que a estrutura mudar:
       normalizarCliente/normalizarTarefa fazem a migração dos dados antigos. */
    VERSAO_DOS_DADOS: 6,

    /* ---- Custo médio por camadas ---- */
    CUSTO_MEDIO_VALIDADE_DIAS: 180, // camada mais antiga perde peso no cálculo

    /* ---- Autorização de registros retroativos ---- */
    SENHA_RETROATIVA: '18192320',
    TOLERANCIA_IMEDIATA_MIN: 5, // até 5 min antes de "agora" ainda conta como registro imediato

    /* ---- Campos de data por tipo de entidade (ordem cronológica) ---- */
    CAMPOS_DE_DATA_DA_TAREFA: [
      'scheduledDate', 'scheduledTime', 'scheduledAtDate', 'scheduledAtTime',
      'deadlineDate', 'deadlineTime',
      'inProgressDate', 'inProgressTime', 'startDate', 'startTime', 'completionDate', 'completionTime'
    ],
    CAMPOS_DE_DATA_DO_REGISTRO: [
      'scheduledDate', 'scheduledTime', 'scheduledAtDate', 'scheduledAtTime',
      'deadlineDate', 'deadlineTime',
      'startDate', 'startTime', 'completionDate', 'completionTime', 'cancellationDate', 'cancellationTime'
    ],

    /* ---- Tipos de tarefa (lista única de verdade) ----
       O cadastro (cliente/obra/serviço interno) é apenas o AGRUPADOR. Quem se
       move no Kanban/Gantt é sempre a TAREFA, e cada tarefa tem um tipo.
       `type` é a chave persistida; `label`, `icon`, `chip` e `gantt` são
       apresentação. Itens antigos sem tipo viram 'geral' na migração. */
    TIPOS_DE_TAREFA: [
      { key: 'instalacao', label: 'Instalação', icon: 'fa-house-chimney', chip: 'bg-blue-50 text-blue-800 border-blue-200', gantt: 'g-type-instalacao', cor: '#2563eb' },
      { key: 'art', label: 'Emissão de ART', icon: 'fa-file-signature', chip: 'bg-cyan-50 text-cyan-800 border-cyan-200', gantt: 'g-type-art', cor: '#0891b2' },
      { key: 'manutencao', label: 'Manutenção', icon: 'fa-screwdriver-wrench', chip: 'bg-amber-50 text-amber-900 border-amber-300', gantt: 'g-type-manutencao', cor: '#d97706' },
      { key: 'correcao', label: 'Correção', icon: 'fa-wrench', chip: 'bg-rose-50 text-rose-800 border-rose-200', gantt: 'g-type-correcao', cor: '#e11d48' },
      { key: 'compras', label: 'Compras', icon: 'fa-cart-shopping', chip: 'bg-emerald-50 text-emerald-800 border-emerald-200', gantt: 'g-type-compras', cor: '#059669' },
      { key: 'vistoria', label: 'Vistoria/Medição', icon: 'fa-ruler-combined', chip: 'bg-slate-50 text-slate-800 border-slate-300', gantt: 'g-type-vistoria', cor: '#64748b' },
      { key: 'outros', label: 'Outros', icon: 'fa-ellipsis', chip: 'bg-zinc-100 text-zinc-700 border-zinc-300', gantt: 'g-type-outros', cor: '#71717a' },
      { key: 'geral', label: 'Geral', icon: 'fa-list-check', chip: 'bg-zinc-100 text-zinc-700 border-zinc-300', gantt: 'g-type-geral', cor: '#52525b' }
    ],

    /* ---- Etapas ---- */
    SITUACOES_DA_TAREFA: ['ociosa', 'agendada', 'andamento', 'concluida'],
    ORDEM_DAS_SITUACOES: { ociosa: 1, agendada: 2, andamento: 3, concluida: 4 },

    /* Pares data/hora por etapa, usados para recuperar horas ausentes de dados antigos. */
    PARES_DE_DATA_E_HORA: [
      ['scheduledAtDate', 'scheduledAtTime', 'agendada'],
      ['inProgressDate', 'inProgressTime', 'andamento'],
      ['startDate', 'startTime', 'andamento'],
      ['completionDate', 'completionTime', 'concluida'],
      ['cancellationDate', 'cancellationTime', 'cancelada']
    ],

    MESES_CURTOS: ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'],

    /* ---- Kanban: raias (por tipo de registro) ---- */
    RAIAS_DE_TAREFAS: [
      { type: 'obra', title: 'Instalações Externas — Tarefas de Clientes', icon: 'fa-building', accent: 'text-zinc-800' },
      { type: 'interno', title: 'Grupo Cycosa Motors — Tarefas Internas', icon: 'fa-screwdriver-wrench', accent: 'text-zinc-800' }
    ],
    RAIAS_DE_REGISTROS: [
      { type: 'obra', title: 'Instalações Externas (Obras de Clientes)', icon: 'fa-building', accent: 'text-zinc-800' },
      { type: 'interno', title: 'Serviços e Tarefas Internas', icon: 'fa-screwdriver-wrench', accent: 'text-zinc-800' }
    ],

    /* ---- Kanban: colunas ---- */
    COLUNAS_DE_TAREFAS: [
      { key: 'ociosa', icon: 'fa-inbox', color: 'amber', label: 'Ociosas' },
      { key: 'agendada', icon: 'fa-calendar-check', color: 'slate', label: 'Agendadas' },
      { key: 'andamento', icon: 'fa-bolt', color: 'blue', label: 'Em Andamento' },
      { key: 'concluida', icon: 'fa-circle-check', color: 'emerald', label: 'Concluídas' }
    ],
    COLUNAS_DE_REGISTROS: [
      { key: 'ociosa', icon: 'fa-inbox', color: 'amber', label: { obra: 'A Agendar', interno: 'A Fazer' } },
      { key: 'agendada', icon: 'fa-calendar-check', color: 'slate', label: { obra: 'Agendadas', interno: 'Programadas' } },
      { key: 'andamento', icon: 'fa-bolt', color: 'blue', label: { obra: 'Em Andamento', interno: 'Em Execução' } },
      { key: 'concluida', icon: 'fa-circle-check', color: 'emerald', label: { obra: 'Concluídas', interno: 'Feitas' } }
    ],

    LIMITE_CONCLUIDAS_TAREFAS: 8,
    LIMITE_CONCLUIDAS_REGISTROS: 6,

    /* ---- Gantt ---- */
    NIVEIS_DE_ZOOM: {
      semana: { days: 14, dw: 56, label: 'Semanas' },
      mes: { days: 42, dw: 28, label: 'Mês' },
      trimestre: { days: 120, dw: 12, label: 'Trimestre' }
    },
    LARGURA_DA_COLUNA_ESQUERDA: 360,
    ALTURA_DO_CABECALHO: 52,
    DIAS_DA_SEMANA: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
};

/* ---------------- Estado único da aplicação ---------------- */
const Estado = {
    /* ---- Dados persistidos ---- */
    dadosClientes: [],

    /* ---- Navegação e registro ativo ---- */
    abaAnteriorAtiva: 'overview',
    idClienteAtivo: null,
    idClienteLinhaTempoSelecionado: null,

    /* ---- Filtros da lista geral ---- */
    filtroStatusAtual: 'all',
    filtrarApenasTarefasPendentes: false,

    /* ---- Relatório ---- */
    abaRelatorioAtiva: 'cycles',

    /* ---- Persistência: controle de aviso de falha de gravação ---- */
    avisoFalhaGravacaoExibido: false,

    /* ---- Kanban ---- */
    visualizacaoKanban: 'tarefas', // quadro único orientado a tarefas (modo legado mantido na API)
    filtroTipoKanban: 'all',
    filtroTipoTarefaKanban: 'all',
    buscaKanban: '',
    apenasAtrasadasKanban: false,
    raiasRecolhidasKanban: {},
    /* Coluna Concluídas: visível por padrão, porém compacta (mostra só as mais
       recentes até LIMITE_CONCLUIDAS_TAREFAS). O usuário pode expandir por
       raia — nada é descartado sem um botão explícito "Ver todas". */
    mostrarConcluidasKanban: true,
    concluidasKanbanExpandidas: {}, // { obra: true, interno: false }
    idArrasteKanban: null,
    arrasteTarefa: null,

    /* ---- Gantt ---- */
    zoomGantt: 'mes',
    ancoraGantt: null,
    tipoGantt: 'all',
    exibirConcluidasGantt: true,
    registrosRecolhidosGantt: {},

    /* ---- Modais / operações em andamento ---- */
    movimentacaoPendente: null, // confirmação de recuo/reagendamento em aberto
    edicaoDatas: null, // contexto do modal de alteração retroativa de datas
    alvoNotasFase: null, // { clienteId, tarefaId } do modal de observações
    idNotaFaseEmEdicao: null,

    /* ---- Estoque: contexto do modal e filtros do relatório ---- */
    estoqueContexto: null, // { clienteId, tarefaId }
    estoqueLinhas: [], // itens ainda não confirmados no modal
    estoqueAjustesParaLimpar: [], // ids de AJUSTE/CADASTRO selecionados para limpeza
    estoqueFiltrosRelatorio: {
      de: '', ate: '', tipo: '', destino: '', origem: '', clienteId: '', tarefaId: '',
      fornecedor: '', categoria: '', materialId: '', termo: '',
      incluirContagens: true, apenasContagens: false, agruparPor: 'cliente'
    },
    estoquePainelFiltrosAberto: false,
    reclassificacaoEstoque: null
};

/* ---------------- Utilidades de texto e data ---------------- */
const Util = (() => {
  'use strict';

function normalizarTexto(texto) {
  if (!texto) return '';
  return texto
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function escaparAtributo(valor) {
  if (!valor) return '';
  return valor
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function obterDataHojeISO() {
  const agora = new Date();
  return (
    agora.getFullYear() +
    '-' +
    String(agora.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(agora.getDate()).padStart(2, '0')
  );
}

function obterHoraAgoraHHMM() {
  const agora = new Date();
  return String(agora.getHours()).padStart(2, '0') + ':' + String(agora.getMinutes()).padStart(2, '0');
}

function formatarParaDDMMAAAA(dataStr) {
  if (!dataStr) return 'N/I';
  const partes = dataStr.split('-');
  if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
  return dataStr;
}

function formatarDataInteligente(dataStr, horaStr) {
  if (!dataStr) return 'N/I';
  const dataFormatada = formatarParaDDMMAAAA(dataStr);
  const sufixoHora = horaStr ? ` às ${horaStr}` : '';
  const partes = dataStr.split('-');
  if (partes.length !== 3) return dataFormatada + sufixoHora;

  const dataAlvo = new Date(parseInt(partes[0], 10), parseInt(partes[1], 10) - 1, parseInt(partes[2], 10));
  if (isNaN(dataAlvo.getTime())) return dataFormatada + sufixoHora;

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const diferencaDias = Math.round((dataAlvo.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));

  if (diferencaDias === 0) return `Hoje (${dataFormatada})${sufixoHora}`;
  if (diferencaDias === -1) return `Ontem (${dataFormatada})${sufixoHora}`;
  if (diferencaDias === 1) return `Amanhã (${dataFormatada})${sufixoHora}`;
  if (diferencaDias >= 2 && diferencaDias <= 6) {
    const diasSemana = [
      'Domingo',
      'Segunda-feira',
      'Terça-feira',
      'Quarta-feira',
      'Quinta-feira',
      'Sexta-feira',
      'Sábado'
    ];
    return `${diasSemana[dataAlvo.getDay()]} (${dataFormatada})${sufixoHora}`;
  }
  return `${dataFormatada}${sufixoHora}`;
}

function obterClassesCorData(dataStr) {
  if (!dataStr) {
    return {
      bg: 'bg-zinc-100',
      text: 'text-zinc-600',
      border: 'border-zinc-200',
      accent: '#d4d4d8',
      icon: '<i class="fa-solid fa-clock text-zinc-500"></i>'
    };
  }
  const partes = dataStr.split('-');
  if (partes.length !== 3) {
    return {
      bg: 'bg-zinc-100',
      text: 'text-zinc-600',
      border: 'border-zinc-200',
      accent: '#d4d4d8',
      icon: '<i class="fa-solid fa-calendar text-zinc-400"></i>'
    };
  }

  const dataAlvo = new Date(parseInt(partes[0], 10), parseInt(partes[1], 10) - 1, parseInt(partes[2], 10));
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const diferencaDias = Math.round((dataAlvo.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));

  if (diferencaDias < 0) {
    return {
      bg: 'bg-rose-50',
      text: 'text-rose-800',
      border: 'border-rose-300',
      accent: '#e11d48',
      icon: '<i class="fa-solid fa-triangle-exclamation text-rose-600"></i>'
    };
  }
  if (diferencaDias === 0) {
    return {
      bg: 'bg-amber-50',
      text: 'text-amber-900',
      border: 'border-amber-300',
      accent: '#d97706',
      icon: '<i class="fa-solid fa-bolt text-amber-600"></i>'
    };
  }
  if (diferencaDias >= 1 && diferencaDias <= 7) {
    return {
      bg: 'bg-zinc-100',
      text: 'text-zinc-600',
      border: 'border-zinc-200',
      accent: '#d4d4d8',
      icon: '<i class="fa-solid fa-calendar-day text-zinc-500"></i>'
    };
  }
  return {
    bg: 'bg-zinc-100',
    text: 'text-zinc-600',
    border: 'border-zinc-200',
    accent: '#d4d4d8',
    icon: '<i class="fa-solid fa-calendar text-[#404040]"></i>'
  };
}

function compararMomentos(dataA, horaA, dataB, horaB) {
  if (dataA !== dataB) return dataA < dataB ? -1 : 1;
  if (!horaA || !horaB) return 0;
  return horaA < horaB ? -1 : horaA > horaB ? 1 : 0;
}

function minutosDesde(data, hora) {
  return (Date.now() - new Date(data + 'T' + (hora || '00:00') + ':00').getTime()) / 60000;
}

function formatarMomentoCurto(data, hora) {
  return formatarParaDDMMAAAA(data) + (hora ? ' às ' + hora : '');
}

function formatarMoeda(valor) {
  return 'R$ ' + (Number(valor) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatarNumero(valor) {
  return (Number(valor) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}

  return {
    compararMomentos,
    escaparAtributo,
    formatarDataInteligente,
    formatarMoeda,
    formatarMomentoCurto,
    formatarNumero,
    formatarParaDDMMAAAA,
    minutosDesde,
    normalizarTexto,
    obterClassesCorData,
    obterDataHojeISO,
    obterHoraAgoraHHMM,
  };
})();
