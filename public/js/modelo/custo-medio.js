/* =====================================================================
 * js/modelo/custo-medio.js
 * MODELO ÚNICO do custo médio por camadas (compartilhado)
 * ---------------------------------------------------------------------
 * Regra decidida pelo usuário (não alterar sem pedir):
 *   1. Cada ENTRADA por nota fiscal cria uma CAMADA de custo com
 *      material, fornecedor, quantidade recebida, preço unitário, data,
 *      documento/NF, descrição original e quantidade RESTANTE.
 *   2. Custo médio do item = Σ(preço × quantidade restante) /
 *      Σ(quantidade restante). Camada consumida tem peso zero
 *      automaticamente (quantidadeRestante = 0).
 *   3. Quando o saldo chega a zero o ciclo fecha. Entradas seguintes
 *      abrem um novo ciclo e as camadas antigas não influenciam mais.
 *   4. Camada com mais de N dias (padrão 180, configurável em
 *      Constantes.CUSTO_MEDIO_VALIDADE_DIAS) tem peso zero, mas fica no
 *      histórico.
 *   5. Saídas consomem FIFO (mais antiga primeiro). AJUSTE/EXCLUSAO que
 *      zera o saldo fecha o ciclo e zera as camadas remanescentes.
 *      AJUSTE que aumenta saldo sem nota cria camada sem fornecedor ao
 *      preço de referência (custo médio atual).
 *
 * O módulo é puro: recebe o objeto `db` (ou listas) e devolve o novo
 * estado. Quem persiste é o EstoqueDB (localStorage) / a API (D1).
 * Usado por: public/estoque/js/db.js (módulo de estoque), visão e
 * controlador do Quadro de Obras.
 * ===================================================================== */
const CustoMedio = (() => {
  'use strict';

  const VALIDADE_PADRAO_DIAS = 180;
  const CASAS = 4;

  function validadeDias() {
    try {
      const n = Number(typeof Constantes !== 'undefined' && Constantes.CUSTO_MEDIO_VALIDADE_DIAS);
      if (Number.isFinite(n) && n > 0) return n;
    } catch (_) {}
    return VALIDADE_PADRAO_DIAS;
  }

  function arredondar(valor, casas = 3) {
    const n = Number(valor);
    if (!Number.isFinite(n)) return 0;
    const fator = Math.pow(10, casas);
    return Math.round((n + Number.EPSILON) * fator) / fator;
  }

  function paraData(valor) {
    if (valor instanceof Date) return isNaN(valor.getTime()) ? null : valor;
    if (!valor) return null;
    const d = new Date(valor);
    return isNaN(d.getTime()) ? null : d;
  }

  function diasDe(valor, referencia) {
    const d = paraData(valor);
    const ref = paraData(referencia) || new Date();
    if (!d) return Infinity;
    return (ref.getTime() - d.getTime()) / 86400000;
  }

  function novoId(prefixo = 'cm') {
    return prefixo + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  /** Normaliza uma camada vinda do localStorage, do D1 ou de um lançamento. */
  function normalizarCamada(camada) {
    if (!camada || typeof camada !== 'object') return null;
    const materialId = parseInt(camada.materialId != null ? camada.materialId : camada.material_id, 10);
    if (!Number.isInteger(materialId) || materialId <= 0) return null;
    const quantidade = Math.max(0, Number(camada.quantidade != null ? camada.quantidade : camada.qtd) || 0);
    const restanteBruto = camada.quantidadeRestante != null
      ? camada.quantidadeRestante
      : (camada.quantidade_restante != null ? camada.quantidade_restante : quantidade);
    const quantidadeRestante = Math.max(0, Math.min(quantidade, Number(restanteBruto) || 0));
    const data = String(camada.data || camada.criadoEm || camada.criado_em || '').slice(0, 40);
    const ciclo = Math.max(1, parseInt(camada.ciclo, 10) || 1);
    return {
      ...camada,
      id: String(camada.id || novoId()),
      materialId,
      ciclo,
      fornecedorId: String(camada.fornecedorId || camada.fornecedor_id || ''),
      fornecedorNome: String(camada.fornecedorNome || camada.fornecedor_nome || camada.fornecedor || '').trim(),
      quantidade: arredondar(quantidade),
      quantidadeRestante: arredondar(quantidadeRestante),
      precoUnitario: Math.max(0, Number(camada.precoUnitario != null ? camada.precoUnitario : camada.preco_unitario) || 0),
      data,
      documento: String(camada.documento || camada.documento_numero || camada.documentoNumero || '').trim().slice(0, 120),
      descricaoOriginal: String(camada.descricaoOriginal || camada.descricao_original || '').replace(/\s+/g, ' ').trim().slice(0, 300),
      criadoEm: String(camada.criadoEm || camada.criado_em || data || new Date().toISOString()).slice(0, 40),
      encerradaEm: String(camada.encerradaEm || camada.encerrada_em || '').slice(0, 40)
    };
  }

  function normalizarLista(lista) {
    return (Array.isArray(lista) ? lista : []).map(normalizarCamada).filter(Boolean);
  }

  function camadasDoMaterial(camadas, materialId) {
    const id = parseInt(materialId, 10);
    return (Array.isArray(camadas) ? camadas : []).filter(c => c.materialId === id);
  }

  function cicloDoMaterial(material) {
    return Math.max(1, parseInt(material && material.cicloCusto, 10) || 1);
  }

  /** Camadas do ciclo atual ainda com saldo (independentemente da validade). */
  function camadasAtivas(camadas, materialId, material) {
    const ciclo = cicloDoMaterial(material);
    return camadasDoMaterial(camadas, materialId)
      .filter(c => c.ciclo === ciclo && c.quantidadeRestante > 0)
      .sort((a, b) => String(a.data || a.criadoEm).localeCompare(String(b.data || b.criadoEm)));
  }

  function camadaVencida(camada, referencia, validade) {
    const dias = validade != null ? validade : validadeDias();
    return diasDe(camada.data || camada.criadoEm, referencia) > dias;
  }

  /**
   * Custo médio ponderado pelas quantidades RESTANTES das camadas válidas
   * do ciclo atual. Retorna null quando não há camadas com saldo.
   * Se todas as camadas do ciclo venceram, usa o preço da mais recente
   * apenas como referência (sem média), mantendo peso zero no cálculo.
   */
  function calcularCustoMedio(camadas, materialId, opcoes = {}) {
    const referencia = opcoes.referencia || new Date();
    const validade = opcoes.validadeDias != null ? opcoes.validadeDias : validadeDias();
    const ativas = camadasAtivas(camadas, materialId, opcoes.material);
    if (!ativas.length) return null;
    const validas = ativas.filter(c => !camadaVencida(c, referencia, validade));
    if (!validas.length) {
      const ultima = ativas[ativas.length - 1];
      return { custo: arredondar(ultima.precoUnitario, CASAS), quantidade: 0, camadas: 0, vencidas: ativas.length, referencia: true };
    }
    let valor = 0;
    let quantidade = 0;
    validas.forEach(c => {
      valor += c.precoUnitario * c.quantidadeRestante;
      quantidade += c.quantidadeRestante;
    });
    if (!(quantidade > 0)) return null;
    return {
      custo: arredondar(valor / quantidade, CASAS),
      quantidade: arredondar(quantidade),
      camadas: validas.length,
      vencidas: ativas.length - validas.length,
      referencia: false
    };
  }

  function custoMedio(camadas, materialId, opcoes = {}) {
    const r = calcularCustoMedio(camadas, materialId, opcoes);
    return r ? r.custo : null;
  }

  /** Consome FIFO as camadas ativas do ciclo. Devolve quanto foi consumido. */
  function consumir(camadas, materialId, quantidade, opcoes = {}) {
    let restante = Math.max(0, Number(quantidade) || 0);
    if (!(restante > 0)) return 0;
    const ativas = camadasAtivas(camadas, materialId, opcoes.material);
    let consumido = 0;
    for (const camada of ativas) {
      if (restante <= 1e-9) break;
      const usar = Math.min(camada.quantidadeRestante, restante);
      camada.quantidadeRestante = arredondar(camada.quantidadeRestante - usar);
      restante = arredondar(restante - usar);
      consumido = arredondar(consumido + usar);
      if (opcoes.data) camada.ultimoConsumoEm = opcoes.data;
    }
    return consumido;
  }

  /** Zera as camadas remanescentes do ciclo atual e marca o ciclo fechado. */
  function fecharCiclo(camadas, material, quando) {
    if (!material) return 0;
    const ciclo = cicloDoMaterial(material);
    let zeradas = 0;
    camadasDoMaterial(camadas, material.id).forEach(c => {
      if (c.ciclo !== ciclo) return;
      if (c.quantidadeRestante > 0) {
        c.quantidadeRestante = 0;
        zeradas += 1;
      }
      if (!c.encerradaEm) c.encerradaEm = quando || new Date().toISOString();
    });
    material.cicloFechadoEm = quando || new Date().toISOString();
    return zeradas;
  }

  /** Abre um novo ciclo quando o anterior foi fechado (saldo zerado). */
  function garantirCicloAberto(material) {
    if (!material) return cicloDoMaterial(material);
    if (material.cicloFechadoEm) {
      material.cicloCusto = cicloDoMaterial(material) + 1;
      material.cicloFechadoEm = '';
    }
    if (!material.cicloCusto) material.cicloCusto = 1;
    return material.cicloCusto;
  }

  /** Cria e adiciona a camada de uma entrada (nota fiscal ou ajuste sem nota). */
  function registrarCamada(camadas, material, dados = {}) {
    if (!material) return null;
    const quantidade = Math.max(0, Number(dados.quantidade) || 0);
    if (!(quantidade > 0)) return null;
    const ciclo = garantirCicloAberto(material);
    const camada = normalizarCamada({
      id: dados.id || novoId(),
      materialId: material.id,
      ciclo,
      fornecedorId: dados.fornecedorId || '',
      fornecedorNome: dados.fornecedorNome || '',
      quantidade,
      quantidadeRestante: dados.quantidadeRestante != null ? dados.quantidadeRestante : quantidade,
      precoUnitario: Math.max(0, Number(dados.precoUnitario) || 0),
      data: dados.data || new Date().toISOString(),
      documento: dados.documento || '',
      descricaoOriginal: dados.descricaoOriginal || '',
      criadoEm: dados.criadoEm || new Date().toISOString()
    });
    camadas.push(camada);
    return camada;
  }

  /**
   * Aplica o efeito de uma movimentação no estado de camadas.
   * `material` é mutado (cicloCusto/cicloFechadoEm).
   * Retorna { acao, consumido }.
   */
  function aplicarMovimento(camadas, material, tipo, quantidade, opcoes = {}) {
    if (!material) return { acao: 'ignorado' };
    const t = String(tipo || '').toUpperCase();
    const qtd = Math.abs(Number(quantidade) || 0);
    if (opcoes.saldoNovo != null && Number(opcoes.saldoNovo) <= 0) {
      fecharCiclo(camadas, material, opcoes.data);
      return { acao: 'ciclo-fechado', consumido: qtd };
    }
    if (t === 'SAIDA') {
      const consumido = consumir(camadas, material.id, qtd, { material, data: opcoes.data });
      return { acao: 'consumido', consumido };
    }
    if (t === 'AJUSTE' || t === 'ENTRADA') {
      const saldoAnterior = Number(opcoes.saldoAnterior) || 0;
      const saldoNovo = opcoes.saldoNovo != null ? Number(opcoes.saldoNovo) : saldoAnterior + qtd;
      if (saldoNovo > saldoAnterior + 1e-9) {
        // Entrada sem nota (AJUSTE) entra como camada sem fornecedor ao
        // preço de referência. Entrada por nota é registrada em separado
        // por registrarCamada() com os dados do fornecedor.
        if (t === 'AJUSTE' || opcoes.semNota) {
          registrarCamada(camadas, material, {
            quantidade: saldoNovo - saldoAnterior,
            precoUnitario: opcoes.precoReferencia != null ? opcoes.precoReferencia : material.precoUnitario,
            data: opcoes.data
          });
        }
        return { acao: 'acrescentado' };
      }
      if (saldoNovo < saldoAnterior - 1e-9) {
        const consumido = consumir(camadas, material.id, saldoAnterior - saldoNovo, { material, data: opcoes.data });
        return { acao: 'consumido', consumido };
      }
    }
    if (t === 'EXCLUSAO') {
      fecharCiclo(camadas, material, opcoes.data);
      return { acao: 'ciclo-fechado' };
    }
    return { acao: 'sem-efeito' };
  }

  /**
   * Reconstrói as camadas a partir do histórico de movimentações.
   * Determinístico e usado uma única vez ao atualizar bases antigas
   * (localStorage) ou ao receber um bootstrap sem camadas.
   * Nunca altera saldos nem movimentações.
   */
  function reconstruir(db) {
    const materiais = Array.isArray(db.materiais) ? db.materiais : [];
    const movimentos = (Array.isArray(db.movimentacoes) ? db.movimentacoes : [])
      .slice()
      .sort((a, b) => String(a.data || '').localeCompare(String(b.data || '')) || (Number(a.id) || 0) - (Number(b.id) || 0));
    const camadas = [];
    const porId = new Map(materiais.map(m => [Number(m.id), m]));

    materiais.forEach(m => {
      m.cicloCusto = Math.max(1, parseInt(m.cicloCusto, 10) || 1);
      m.cicloFechadoEm = m.cicloFechadoEm || '';
    });

    movimentos.forEach(mov => {
      const material = porId.get(Number(mov.materialId));
      if (!material) return;
      const tipo = String(mov.tipo || '').toUpperCase();
      const saldoNovo = Number(mov.saldoNovo) || 0;
      const saldoAnterior = Number(mov.saldoAnterior) || 0;
      const qtd = Math.abs(Number(mov.qtd) || Math.abs(saldoNovo - saldoAnterior));

      if (tipo === 'ENTRADA') {
        const origem = mov.origem || null;
        const deNota = !!(origem && origem.tipo === 'nota');
        registrarCamada(camadas, material, {
          fornecedorId: deNota ? (origem.fornecedorDocumento || origem.fornecedor || '') : '',
          fornecedorNome: deNota ? (origem.fornecedor || '') : '',
          quantidade: qtd,
          precoUnitario: Number(mov.valorUnitario) || Number(material.precoUnitario) || 0,
          data: mov.data,
          documento: deNota ? (origem.numero || origem.chave || '') : '',
          descricaoOriginal: deNota ? (origem.descricaoOriginal || origem.rotulo || '') : ''
        });
        return;
      }

      if (tipo === 'SAIDA') {
        consumir(camadas, material.id, qtd, { material, data: mov.data });
        if (saldoNovo <= 0) fecharCiclo(camadas, material, mov.data);
        return;
      }

      if (tipo === 'AJUSTE' || tipo === 'CADASTRO') {
        if (saldoNovo > saldoAnterior + 1e-9) {
          registrarCamada(camadas, material, {
            quantidade: saldoNovo - saldoAnterior,
            precoUnitario: Number(material.precoUnitario) || Number(mov.valorUnitario) || 0,
            data: mov.data
          });
        } else if (saldoNovo < saldoAnterior - 1e-9) {
          consumir(camadas, material.id, saldoAnterior - saldoNovo, { material, data: mov.data });
        }
        if (saldoNovo <= 0 && (saldoAnterior > 0 || tipo === 'CADASTRO')) fecharCiclo(camadas, material, mov.data);
        return;
      }

      if (tipo === 'EXCLUSAO') {
        fecharCiclo(camadas, material, mov.data);
      }
    });

    // A reconstrução NÃO reescreve o preço do catálogo: bases antigas já
    // tinham um preço praticado e os valores históricos das movimentações
    // não podem mudar. O preço passa a ser recalculado a cada novo
    // lançamento (ver EstoqueDB._recalcularPrecoMaterial).
    return camadas;
  }

  /**
   * Resumo do item para o cadastro e para o relatório:
   * custo médio, último custo, custo de reposição, ciclo e fornecedores.
   */
  function resumoMaterial(camadas, material, opcoes = {}) {
    if (!material) return null;
    const todas = camadasDoMaterial(camadas, material.id)
      .slice()
      .sort((a, b) => String(a.data || a.criadoEm).localeCompare(String(b.data || b.criadoEm)));
    const ativas = camadasAtivas(camadas, material.id, material);
    const calculo = calcularCustoMedio(camadas, material.id, { material, ...opcoes });
    const comFornecedor = todas.filter(c => c.fornecedorNome || c.fornecedorId);
    const ultima = comFornecedor.length ? comFornecedor[comFornecedor.length - 1] : (todas[todas.length - 1] || null);
    const ciclo = cicloDoMaterial(material);

    const grupos = new Map();
    comFornecedor.forEach(c => {
      const chave = c.fornecedorId || c.fornecedorNome.toLowerCase();
      const grupo = grupos.get(chave) || {
        fornecedorId: c.fornecedorId,
        fornecedorNome: c.fornecedorNome || 'Fornecedor',
        quantidade: 0,
        valor: 0,
        qtdRestante: 0,
        ultimoPreco: 0,
        ultimaData: '',
        ultimaNF: '',
        descricoes: new Set()
      };
      grupo.quantidade += c.quantidade;
      grupo.valor += c.quantidade * c.precoUnitario;
      grupo.qtdRestante += c.quantidadeRestante;
      if (String(c.data || '') >= String(grupo.ultimaData || '')) {
        grupo.ultimaData = c.data || '';
        grupo.ultimoPreco = c.precoUnitario;
        grupo.ultimaNF = c.documento || '';
      }
      if (c.descricaoOriginal) grupo.descricoes.add(c.descricaoOriginal);
      grupos.set(chave, grupo);
    });

    const fornecedores = [...grupos.values()].map(g => ({
      fornecedorId: g.fornecedorId,
      fornecedorNome: g.fornecedorNome,
      quantidade: arredondar(g.quantidade),
      quantidadeRestante: arredondar(g.qtdRestante),
      precoMedio: g.quantidade > 0 ? arredondar(g.valor / g.quantidade, CASAS) : 0,
      ultimoPreco: arredondar(g.ultimoPreco, CASAS),
      ultimaData: g.ultimaData,
      ultimaNF: g.ultimaNF,
      descricoes: [...g.descricoes].slice(-5)
    })).sort((a, b) => a.fornecedorNome.localeCompare(b.fornecedorNome, 'pt-BR'));

    return {
      material,
      custoMedio: calculo ? arredondar(calculo.custo, CASAS) : arredondar(material.precoUnitario, CASAS),
      semCamadas: !calculo,
      custoReferencia: !!(calculo && calculo.referencia),
      ultimoCusto: ultima ? arredondar(ultima.precoUnitario, CASAS) : arredondar(material.precoUnitario, CASAS),
      custoReposicao: ultima ? arredondar(ultima.precoUnitario, CASAS) : arredondar(material.precoUnitario, CASAS),
      ciclo,
      cicloFechadoEm: material.cicloFechadoEm || '',
      quantidadeCiclo: calculo ? calculo.quantidade : 0,
      camadas: todas.length,
      camadasAtivas: ativas.length,
      camadasVencidas: calculo ? calculo.vencidas : 0,
      validadeDias: opcoes.validadeDias != null ? opcoes.validadeDias : validadeDias(),
      fornecedores,
      ultimaData: ultima ? ultima.data : '',
      ultimaNF: ultima ? ultima.documento : ''
    };
  }

  // helper defensivo de arredondamento de preço (4 casas)
  function CASOS(valor) { return arredondar(valor, CASAS); }

  /** Resumo dos fornecedores de um item (histórico + pesos atuais). */
  function fornecedoresDoMaterial(camadas, material, opcoes = {}) {
    const resumo = resumoMaterial(camadas, material, opcoes);
    return resumo ? resumo.fornecedores : [];
  }

  /** Converte a camada para o formato snake_case da API D1. */
  function paraD1(camada) {
    return {
      id: camada.id,
      material_id: camada.materialId,
      ciclo: camada.ciclo,
      fornecedor_id: camada.fornecedorId || '',
      fornecedor_nome: camada.fornecedorNome || '',
      quantidade: camada.quantidade,
      quantidade_restante: camada.quantidadeRestante,
      preco_unitario: camada.precoUnitario,
      data: camada.data,
      documento: camada.documento || '',
      descricao_original: camada.descricaoOriginal || '',
      criado_em: camada.criadoEm || '',
      encerrada_em: camada.encerradaEm || ''
    };
  }

  return {
    VALIDADE_PADRAO_DIAS,
    aplicarMovimento,
    arredondar,
    calcularCustoMedio,
    camadaVencida,
    camadasAtivas,
    camadasDoMaterial,
    cicloDoMaterial,
    consumir,
    custoMedio,
    diasDe,
    fecharCiclo,
    fornecedoresDoMaterial,
    garantirCicloAberto,
    normalizarCamada,
    normalizarLista,
    paraD1,
    reconstruir,
    registrarCamada,
    resumoMaterial,
    validadeDias
  };
})();

if (typeof window !== 'undefined') window.CustoMedio = CustoMedio;
