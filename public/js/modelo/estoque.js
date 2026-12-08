/* =====================================================================
 * js/modelo/estoque.js
 * Integração com o módulo de Estoque (estoque/js/db.js)
 * ---------------------------------------------------------------------
 * O módulo de estoque continua sendo uma aplicação isolada (iframe), com o
 * próprio localStorage e as próprias regras. Este arquivo é a única ponte:
 * lê a mesma base, registra movimentações com ORIGEM (atividade/instalação)
 * e prepara os totais do relatório. Não altera nenhuma chave existente.
 * ===================================================================== */
const EstoqueIntegracao = (() => {
  'use strict';
  const CHAVE_DO_ESTOQUE = 'estoque_materiais_wallbox_db';

  const ROTULOS_TIPO = {
    ENTRADA: 'Entrada',
    SAIDA: 'Saída',
    AJUSTE: 'Ajuste',
    CADASTRO: 'Cadastro',
    EXCLUSAO: 'Exclusão'
  };

  const CLASSES_TIPO = {
    ENTRADA: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    SAIDA: 'bg-rose-50 text-rose-800 border-rose-200',
    AJUSTE: 'bg-amber-50 text-amber-900 border-amber-300',
    CADASTRO: 'bg-blue-50 text-blue-800 border-blue-200',
    EXCLUSAO: 'bg-zinc-100 text-zinc-700 border-zinc-300'
  };

  let cache = { assinatura: '', movimentos: null, materiais: null, indice: null };

  function obterEstoqueDB() {
    return (typeof window !== 'undefined' && window.EstoqueDB) ? window.EstoqueDB : null;
  }

  function arredondar(valor) {
    const db = obterEstoqueDB();
    if (db && typeof db.arredondar === 'function') return db.arredondar(valor);
    return Math.round((Number(valor) || 0) * 1000) / 1000;
  }

  function baseVazia() {
    return {
      schemaVersion: '', dataAtualizacao: '', materiais: [], movimentacoes: [],
      categorias: [], unidades: [], cotacao: { itens: [], contador: 0 }
    };
  }

  /** Garante que a base exista mesmo se o usuário nunca abriu a aba Estoque. */
  function garantirBase() {
    const db = obterEstoqueDB();
    if (!db) return;
    let existe = false;
    try { existe = window.localStorage.getItem(CHAVE_DO_ESTOQUE) !== null; } catch (_) {}
    if (existe) return;
    const inicial = window.ESTOQUE_INICIAL || null;
    const base = inicial ? db.normalizar(inicial) : db.obterEstruturaBase();
    db.salvar(base);
  }

  function obterBase() {
    garantirBase();
    const db = obterEstoqueDB();
    return db ? db.carregar() : baseVazia();
  }

  function invalidarCache() {
    cache = { assinatura: '', movimentos: null, materiais: null, indice: null };
  }

  function obterDados() {
    const db = obterBase();
    const assinatura = String(db.dataAtualizacao || '') + '|' + (db.movimentacoes || []).length + '|' + (db.materiais || []).length;
    if (cache.assinatura !== assinatura || !cache.movimentos) {
      cache.assinatura = assinatura;
      cache.movimentos = Array.isArray(db.movimentacoes) ? db.movimentacoes : [];
      cache.materiais = Array.isArray(db.materiais) ? db.materiais : [];
      cache.indice = null;
    }
    return { db, materiais: cache.materiais, movimentos: cache.movimentos };
  }

  function obterIndice() {
    const { materiais, movimentos } = obterDados();
    if (cache.indice) return cache.indice;
    const porId = new Map(materiais.map(m => [m.id, m]));
    const porChaveOrigem = new Map();
    movimentos.forEach(mov => {
      const origem = mov.origem;
      if (!origem) return;
      const chaves = [];
      if (origem.clienteId) chaves.push('c:' + origem.clienteId);
      if (origem.tarefaId) chaves.push('t:' + origem.tarefaId);
      chaves.forEach(chave => {
        const atual = porChaveOrigem.get(chave) || [];
        atual.push(mov);
        porChaveOrigem.set(chave, atual);
      });
    });
    cache.indice = { porId, porChaveOrigem };
    return cache.indice;
  }

  /* ---------------- Materiais ---------------- */
  function listarMateriais() {
    const { materiais } = obterDados();
    return [...materiais].sort((a, b) => a.desc.localeCompare(b.desc, 'pt-BR'));
  }

  function obterMaterial(id) {
    const { porId } = obterIndice();
    return porId.get(parseInt(id, 10)) || null;
  }

  function valorUnitarioDoMovimento(mov, porId) {
    const doMovimento = Number(mov.valorUnitario);
    if (Number.isFinite(doMovimento) && doMovimento > 0) return doMovimento;
    const material = porId.get(mov.materialId);
    return material ? Number(material.precoUnitario) || 0 : 0;
  }

  function variacaoDoMovimento(mov) {
    return arredondar((Number(mov.saldoNovo) || 0) - (Number(mov.saldoAnterior) || 0));
  }

  function valorDoMovimento(mov, porId) {
    return arredondar(Math.abs(variacaoDoMovimento(mov)) * valorUnitarioDoMovimento(mov, porId));
  }

  function classificacaoDoMovimento(mov) {
    if (mov.origem && mov.origem.tipo === 'nota') return 'nota';
    const tipo = mov.origem && mov.origem.registroTipo;
    if (tipo === 'interno') return 'interno';
    if (tipo === 'obra') return 'externo';
    return 'semVinculo';
  }

  /* Entrada sem vínculo = contagem de material existente (não é compra/consumo).
     Regra central do relatório: por padrão ela não entra nos totais. */
  function ehEntradaSemVinculo(mov) {
    if (!mov || String(mov.tipo || '').toUpperCase() !== 'ENTRADA') return false;
    const origem = mov.origem;
    if (!origem) return true;
    if (origem.tipo === 'nota') return false;
    return !origem.clienteId && !origem.tarefaId;
  }

  function rotuloOrigem(mov) {
    const origem = mov.origem;
    if (!origem) return 'Sem vínculo';
    if (origem.rotulo) return origem.rotulo;
    if (origem.tarefaTexto) return origem.tarefaTexto;
    if (origem.clienteNome) return origem.clienteNome;
    return 'Vinculado';
  }

  /* ---------------- Movimentação a partir do cartão ---------------- */
  function criarOrigem(cliente, tarefa) {
    if (!cliente) return null;
    const registroTipo = cliente.recordType === 'interno' ? 'interno' : 'obra';
    const tipo = tarefa ? 'atividade' : 'instalacao';
    const rotulo = tarefa
      ? `${cliente.code || ''} · ${tarefa.text || 'Atividade'}`
      : `${cliente.code || ''} · ${cliente.name || 'Instalação'}`;
    return {
      tipo,
      registroTipo,
      clienteId: cliente.id || '',
      clienteCode: cliente.code || '',
      clienteNome: cliente.name || '',
      tarefaId: tarefa ? tarefa.id : '',
      tarefaCode: tarefa ? tarefa.code || '' : '',
      tarefaTexto: tarefa ? tarefa.text || '' : '',
      tarefaTipo: tarefa && typeof Modelo !== 'undefined' ? Modelo.normalizarTipoTarefa(tarefa.type) : tarefa ? 'geral' : '',
      rotulo
    };
  }

  function movimentarParaContexto(itens, tipo, observacao, cliente, tarefa) {
    const db = obterEstoqueDB();
    if (!db) return { ok: false, erro: 'Módulo de estoque não carregado.' };
    const origem = criarOrigem(cliente, tarefa);
    const resultado = db.movimentarVarios(itens, tipo, observacao, origem);
    if (resultado.ok) invalidarCache();
    return resultado;
  }

  function excluirAjustes(ids, senha, justificativa) {
    const db = obterEstoqueDB();
    if (!db) return { ok: false, erro: 'Módulo de estoque não carregado.' };
    const resultado = db.excluirMovimentacoes(ids, senha, justificativa);
    if (resultado.ok) invalidarCache();
    return resultado;
  }

  /* ---------------- Consultas por atividade/instalação ---------------- */
  function movimentosDoContexto(clienteId, tarefaId) {
    const { porChaveOrigem } = obterIndice();
    if (tarefaId) return [...(porChaveOrigem.get('t:' + tarefaId) || [])];
    return [...(porChaveOrigem.get('c:' + clienteId) || [])];
  }

  /** Histórico do registro + todas as atividades dele, para a tela de gerenciamento. */
  function movimentosDoRegistroCompleto(cliente) {
    if (!cliente) return [];
    const { movimentos } = obterDados();
    const idsTarefas = new Set((cliente.tasks || []).map(t => t.id));
    return movimentos
      .filter(mov => mov.origem && (
        mov.origem.clienteId === cliente.id || idsTarefas.has(mov.origem.tarefaId)
      ))
      .sort((a, b) => String(b.data).localeCompare(String(a.data)));
  }

  function contarMovimentosDoContexto(clienteId, tarefaId) {
    return movimentosDoContexto(clienteId, tarefaId).length;
  }

  function resumirMovimentos(movimentos) {
    const { porId } = obterIndice();
    const resumo = {
      lancamentos: movimentos.length,
      itens: 0,
      quantidade: 0,
      valor: 0,
      entradas: { qtd: 0, valor: 0, lancamentos: 0 },
      saidas: { qtd: 0, valor: 0, lancamentos: 0 },
      ajustes: { qtd: 0, valor: 0, lancamentos: 0 },
      outros: { qtd: 0, valor: 0, lancamentos: 0 },
      interno: { qtd: 0, valor: 0, lancamentos: 0 },
      externo: { qtd: 0, valor: 0, lancamentos: 0 },
      semVinculo: { qtd: 0, valor: 0, lancamentos: 0 },
      nota: { qtd: 0, valor: 0, lancamentos: 0 },
      internoTotal: { qtd: 0, valor: 0, lancamentos: 0 },
      externoTotal: { qtd: 0, valor: 0, lancamentos: 0 },
      semVinculoTotal: { qtd: 0, valor: 0, lancamentos: 0 },
      notaTotal: { qtd: 0, valor: 0, lancamentos: 0 }
    };
    const itens = new Set();

    movimentos.forEach(mov => {
      const variacao = Math.abs(variacaoDoMovimento(mov));
      const valor = valorDoMovimento(mov, porId);
      itens.add(mov.materialId);
      resumo.quantidade += variacao;
      resumo.valor += valor;

      const grupo = mov.tipo === 'ENTRADA' ? resumo.entradas
        : mov.tipo === 'SAIDA' ? resumo.saidas
        : mov.tipo === 'AJUSTE' ? resumo.ajustes
        : resumo.outros;
      grupo.qtd += variacao;
      grupo.valor += valor;
      grupo.lancamentos += 1;

      // Saídas por natureza do serviço = materiais aplicados/consumidos.
      const classe = classificacaoDoMovimento(mov);
      resumo[classe + 'Total'].qtd += variacao;
      resumo[classe + 'Total'].valor += valor;
      resumo[classe + 'Total'].lancamentos += 1;
      if (mov.tipo === 'SAIDA') {
        resumo[classe].qtd += variacao;
        resumo[classe].valor += valor;
        resumo[classe].lancamentos += 1;
      }
    });

    resumo.itens = itens.size;
    ['quantidade', 'valor'].forEach(campo => {
      resumo[campo] = arredondar(resumo[campo]);
      ['entradas', 'saidas', 'ajustes', 'outros', 'interno', 'externo', 'semVinculo', 'nota', 'internoTotal', 'externoTotal', 'semVinculoTotal', 'notaTotal'].forEach(grupo => {
        resumo[grupo][campo] = arredondar(resumo[grupo][campo]);
      });
    });
    return resumo;
  }

  /* ---------------- Relatório ---------------- */
  function dataLocalISO(iso) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function filtrarMovimentos(filtros = {}) {
    const { db, materiais, movimentos } = obterDados();
    const { porId } = obterIndice();
    const termo = Util.normalizarTexto(filtros.termo || '');
    const tipo = filtros.tipo || '';
    const origem = filtros.origem || '';
    const categoria = filtros.categoria || '';
    const materialId = filtros.materialId ? parseInt(filtros.materialId, 10) : null;
    const incluirContagens = filtros.incluirContagens === true || filtros.contagens === 'incluir';
    const apenasContagens = filtros.apenasContagens === true;

    const base = movimentos.filter(mov => {
      if (tipo && mov.tipo !== tipo) return false;
      if (materialId && mov.materialId !== materialId) return false;
      const material = porId.get(mov.materialId);
      if (categoria && (!material || material.categoria !== categoria)) return false;
      if (origem && classificacaoDoMovimento(mov) !== origem) return false;

      const dia = dataLocalISO(mov.data);
      if (filtros.de && dia < filtros.de) return false;
      if (filtros.ate && dia > filtros.ate) return false;

      if (termo) {
        const origemTexto = mov.origem
          ? [mov.origem.rotulo, mov.origem.clienteNome, mov.origem.clienteCode, mov.origem.tarefaTexto, mov.origem.tarefaCode, mov.origem.numero, mov.origem.fornecedor, mov.origem.chave].join(' ')
          : '';
        const alvo = Util.normalizarTexto(`${mov.desc} ${mov.obs} ${origemTexto}`);
        if (!alvo.includes(termo)) return false;
      }
      return true;
    }).sort((a, b) => String(b.data).localeCompare(String(a.data)));

    const contagens = base.filter(ehEntradaSemVinculo);
    const listaResumo = incluirContagens ? base : base.filter(mov => !ehEntradaSemVinculo(mov));
    const listaDetalhe = apenasContagens ? contagens : listaResumo;

    return {
      db, materiais, porId,
      lista: listaResumo,
      listaDetalhe,
      listaBase: base,
      contagens,
      incluirContagens,
      apenasContagens
    };
  }

  function agruparPor(movimentos, chaveDe) {
    const mapa = new Map();
    const { porId } = obterIndice();
    movimentos.forEach(mov => {
      const chave = chaveDe(mov);
      if (!chave) return;
      const atual = mapa.get(chave.id) || { ...chave, qtd: 0, valor: 0, lancamentos: 0, itens: new Set() };
      atual.qtd += Math.abs(variacaoDoMovimento(mov));
      atual.valor += valorDoMovimento(mov, porId);
      atual.lancamentos += 1;
      atual.itens.add(mov.materialId);
      mapa.set(chave.id, atual);
    });
    return [...mapa.values()]
      .map(item => ({
        ...item,
        qtd: arredondar(item.qtd),
        valor: arredondar(item.valor),
        itens: item.itens.size
      }))
      .sort((a, b) => b.valor - a.valor || b.qtd - a.qtd);
  }

  function agruparPorAtividade(movimentos) {
    return agruparPor(movimentos, mov => {
      if (mov.origem && mov.origem.tipo === 'nota') {
        return {
          id: 'nf:' + (mov.origem.chave || mov.origem.rotulo || mov.grupoId || 'nota'),
          rotulo: mov.origem.rotulo || 'Entrada por nota fiscal',
          detalhe: 'Origem: nota fiscal de entrada',
          classe: 'nota'
        };
      }
      if (!mov.origem || (!mov.origem.clienteId && !mov.origem.tarefaId)) {
        return { id: 'sem-vinculo', rotulo: 'Sem vínculo (movimentação avulsa)', detalhe: 'Lançado direto no módulo de estoque', classe: 'semVinculo' };
      }
      const classe = classificacaoDoMovimento(mov);
      const detalhe = mov.origem.tipo === 'atividade'
        ? `${mov.origem.clienteCode || ''} ${mov.origem.clienteNome || ''}`.trim()
        : 'Instalação / registro';
      return {
        id: (mov.origem.clienteId || '') + '|' + (mov.origem.tarefaId || ''),
        rotulo: rotuloOrigem(mov),
        detalhe,
        classe,
        clienteId: mov.origem.clienteId || '',
        tarefaId: mov.origem.tarefaId || ''
      };
    });
  }

  function agruparPorMaterial(movimentos) {
    const { porId } = obterIndice();
    return agruparPor(movimentos, mov => {
      const material = porId.get(mov.materialId);
      return {
        id: String(mov.materialId),
        rotulo: mov.desc || (material ? material.desc : 'Material removido'),
        detalhe: material ? `${material.categoria} · ${material.un}` : 'Material não cadastrado',
        un: material ? material.un : ''
      };
    });
  }

  function gerarRelatorio(filtros = {}) {
    const dados = filtrarMovimentos(filtros);
    const estoqueAtual = valorDoEstoqueAtual();
    return {
      ...dados,
      resumo: resumirMovimentos(dados.lista),
      contagensResumo: resumirMovimentos(dados.contagens),
      porAtividade: agruparPorAtividade(dados.lista),
      porMaterial: agruparPorMaterial(dados.lista),
      estoqueAtual
    };
  }

  /** Valor do estoque atual pela quantidade e preço unitário vigentes. */
  function valorDoEstoqueAtual() {
    const { materiais } = obterDados();
    const total = materiais.reduce((soma, material) => {
      return soma + (Number(material.qtdEstoque) || 0) * (Number(material.precoUnitario) || 0);
    }, 0);
    return {
      itens: materiais.length,
      quantidade: arredondar(materiais.reduce((soma, material) => soma + (Number(material.qtdEstoque) || 0), 0)),
      valor: arredondar(total)
    };
  }

  function listarCategorias() {
    const { materiais } = obterDados();
    return [...new Set(materiais.map(m => m.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }

  function limparCache() { invalidarCache(); }

  return {
    CHAVE_DO_ESTOQUE,
    ROTULOS_TIPO,
    CLASSES_TIPO,
    agruparPorAtividade,
    agruparPorMaterial,
    classificacaoDoMovimento,
    contarMovimentosDoContexto,
    criarOrigem,
    ehEntradaSemVinculo,
    dataLocalISO,
    excluirAjustes,
    filtrarMovimentos,
    gerarRelatorio,
    garantirBase,
    limparCache,
    listarCategorias,
    listarMateriais,
    movimentarParaContexto,
    movimentosDoContexto,
    movimentosDoRegistroCompleto,
    obterBase,
    obterMaterial,
    resumirMovimentos,
    rotuloOrigem,
    valorDoMovimento,
    valorDoEstoqueAtual,
    valorUnitarioDoMovimento,
    variacaoDoMovimento,
  };
})();
