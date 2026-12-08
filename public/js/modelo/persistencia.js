/* =====================================================================
 * js/modelo/persistencia.js
 * Persistência (CRUD no localStorage)
 * ---------------------------------------------------------------------
 * Único ponto de gravação e leitura do navegador: carregar, salvar, backup
 * JSON, cópia de segurança, recuperação de dados corrompidos e falha de quota.
 * ===================================================================== */
const Armazenamento = (() => {
  'use strict';
  const {
    CHAVES_ANTIGAS, CHAVE_CORROMPIDA, CHAVE_DA_VERSAO, CHAVE_DE_SEGURANCA, CHAVE_PRINCIPAL,
    VERSAO_DOS_DADOS
  } = Constantes;
  const { atribuirCodigosMinimalistas, extrairListaDoBackup, garantirOrdemPrioridade } = Modelo;
  const estado = Estado;

const gerenciadorArmazenamento = {
  obterItem(chave) {
    try {
      return window.localStorage.getItem(chave);
    } catch (erro) {
      console.warn('Falha ao ler do localStorage:', erro);
      return null;
    }
  },
  salvarItem(chave, valor) {
    try {
      window.localStorage.setItem(chave, valor);
      return true;
    } catch (erro) {
      console.error('Falha ao gravar no localStorage:', erro);
      return false;
    }
  },
  removerItem(chave) {
    try {
      window.localStorage.removeItem(chave);
      return true;
    } catch (erro) {
      console.warn('Falha ao remover do localStorage:', erro);
      return false;
    }
  }
};

function carregarDadosArmazenados() {
  let bruto = null;
  try {
    bruto = gerenciadorArmazenamento.obterItem(CHAVE_PRINCIPAL);
  } catch (_) {}

  if (bruto) {
    try {
      return { lista: extrairListaDoBackup(JSON.parse(bruto)), origem: 'principal' };
    } catch (erro) {
      // Dado corrompido: guarda uma cópia para recuperação antes de qualquer nova gravação
      console.error('Dados principais corrompidos no localStorage:', erro);
      gerenciadorArmazenamento.salvarItem(CHAVE_CORROMPIDA, bruto);
      alert('Os dados salvos neste navegador estão ilegíveis. Uma cópia foi preservada e a aplicação tentará usar uma cópia anterior, se houver.');
    }
  }

  for (const chave of [CHAVE_DE_SEGURANCA, ...CHAVES_ANTIGAS]) {
    const salvo = gerenciadorArmazenamento.obterItem(chave);
    if (!salvo) continue;
    try {
      const lista = extrairListaDoBackup(JSON.parse(salvo));
      if (lista.length > 0) return { lista, origem: chave };
    } catch (erro) {
      console.warn('Chave ignorada (ilegível):', chave, erro);
    }
  }
  return { lista: [], origem: 'vazio' };
}

function salvarEstado(opcoes) {
  const opts = opcoes || {};
  atribuirCodigosMinimalistas();
  garantirOrdemPrioridade();

  /* TRAVA ANTI-ZERAMENTO ---------------------------------------------
   * Gravar uma lista vazia por cima de um cache com registros só é legítimo
   * quando o usuário apagou de fato (ou quando a origem é explícita).
   * Na inicialização — e em qualquer estado vazio acidental (cache limpo,
   * armazenamento bloqueado, bootstrap atrasado) — não sobrescreve nada. */
  if (opts.origem === 'inicializacao' && !estado.dadosClientes.length) {
    let existentes = null;
    try { existentes = gerenciadorArmazenamento.obterItem(CHAVE_PRINCIPAL); } catch (_) {}
    let quantidade = 0;
    if (existentes) {
      try {
        const analisado = JSON.parse(existentes);
        quantidade = Array.isArray(analisado) ? analisado.length : 0;
      } catch (_) { quantidade = 0; }
    }
    if (quantidade > 0) {
      console.warn('[Persistência] Gravação de estado vazio bloqueada na inicialização: o cache tem ' +
        quantidade + ' cadastro(s). Nada foi sobrescrito.');
      return false;
    }
    return false;
  }

  const gravou = gerenciadorArmazenamento.salvarItem(CHAVE_PRINCIPAL, JSON.stringify(estado.dadosClientes));
  if (gravou) {
    gerenciadorArmazenamento.salvarItem(CHAVE_DA_VERSAO, String(VERSAO_DOS_DADOS));
    estado.avisoFalhaGravacaoExibido = false;
    /* Virada para o D1: o cache já está gravado (síncrono); a fila de
       sincronização recebe apenas o que mudou desde o último envio.
       Nunca bloqueia o retorno e nunca dispara durante o bootstrap. */
    try {
      if (typeof window !== 'undefined' && window.Sincronizacao) {
        window.Sincronizacao.agendarClientes(estado.dadosClientes);
      }
    } catch (erro) {
      console.warn('Falha ao agendar sincronização dos cadastros:', erro);
    }
  } else if (!estado.avisoFalhaGravacaoExibido && opts.origem !== 'inicializacao') {
    estado.avisoFalhaGravacaoExibido = true;
    alert('ATENÇÃO: não foi possível salvar os dados neste navegador (armazenamento cheio ou bloqueado). Exporte um backup agora (botão de download) para não perder alterações.');
  }
  return gravou;
}

  return {
    carregarDadosArmazenados,
    gerenciadorArmazenamento,
    salvarEstado,
  };
})();
