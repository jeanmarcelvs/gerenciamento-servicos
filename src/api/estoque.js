/* =====================================================================
 * src/api/estoque.js
 * CRUD do estoque (materiais, movimentações, fornecedores, unidades,
 * categorias) e leitura no formato do localStorage.
 * ---------------------------------------------------------------------
 * Chave de origem: `estoque_materiais_wallbox_db`.
 * Movimentações são HISTÓRICO: não aceitam PUT nem DELETE.
 * ===================================================================== */

import {
  HttpError, json, semConteudo, metodoNaoPermitido, preflight, lerJson, tratarErros,
  texto, numero, inteiro, opcao, lista, jsonTexto, lerJsonTexto
} from '../lib/http.js';
import {
  todos, buscar, executar, lote, stmtUpsert, novoId, agoraISO
} from '../lib/db.js';

export const TIPOS_MOVIMENTACAO = ['ENTRADA', 'SAIDA', 'AJUSTE', 'CADASTRO', 'EXCLUSAO'];

const CAMPOS_CONHECIDOS_MATERIAL = new Set([
  'id', 'desc', 'categoria', 'un', 'precoUnitario', 'qtdEstoque', 'qtdMinima',
  'descricaoOriginal', 'descricoesOriginais', 'conversoes',
  'cicloCusto', 'cicloFechadoEm', 'precoAnterior', 'custoMedioEm'
]);
const CAMPOS_CONHECIDOS_MOV = new Set([
  'id', 'data', 'materialId', 'desc', 'tipo', 'qtd', 'saldoAnterior', 'saldoNovo',
  'un', 'valorUnitario', 'grupoId', 'origem', 'obs',
  'tipoOriginal', 'reclassificadoEm', 'reclassificadoMotivo'
]);
const CAMPOS_CONHECIDOS_FORNECEDOR = new Set([
  'id', 'nome', 'documento', 'nomeFantasia', 'email', 'telefone', 'municipio', 'uf',
  'criadoEm', 'atualizadoEm'
]);
const CAMPOS_CONHECIDOS_PRECO = new Set([
  'id', 'fornecedorId', 'fornecedor', 'materialId', 'codigo', 'descricaoFornecedor',
  'unFornecedor', 'preco', 'quantidade', 'data', 'documentoId', 'documentoNumero', 'origem', 'criadoEm'
]);
const CAMPOS_CONHECIDOS_CODIGO = new Set([
  'id', 'fornecedorId', 'materialId', 'codigo', 'descricaoFornecedor', 'unFornecedor',
  'ultimoPreco', 'atualizadoEm'
]);

function extras(entrada, conhecidos) {
  const extra = {};
  if (!entrada || typeof entrada !== 'object') return extra;
  Object.keys(entrada).forEach((chave) => {
    if (!conhecidos.has(chave)) extra[chave] = entrada[chave];
  });
  return extra;
}

/** Detecta violação de FK (D1 devolve mensagem "FOREIGN KEY constraint failed"). */
export function ehErroDeChaveEstrangeira(erro) {
  const msg = String((erro && erro.message) || erro || '');
  return msg.includes('FOREIGN KEY constraint failed') || msg.includes('SQLITE_CONSTRAINT');
}

/* ---------------- Linha → objeto do app ---------------- */
function linhaParaMaterial(linha) {
  const extra = lerJsonTexto(linha.extra_json, {});
  return {
    ...extra,
    id: Number(linha.id),
    desc: linha.desc || '',
    categoria: linha.categoria || 'Outros',
    un: linha.un || 'UN',
    precoUnitario: Number(linha.preco_unitario) || 0,
    qtdEstoque: Number(linha.qtd_estoque) || 0,
    qtdMinima: Number(linha.qtd_minima) || 0,
    descricaoOriginal: linha.descricao_original || '',
    descricoesOriginais: lerJsonTexto(linha.descricoes_originais_json, []),
    conversoes: lerJsonTexto(linha.conversoes_json, []),
    cicloCusto: Math.max(1, Number(linha.ciclo_custo) || 1),
    cicloFechadoEm: linha.ciclo_fechado_em || '',
    precoAnterior: Number(linha.preco_anterior) || 0,
    custoMedioEm: linha.custo_medio_em || ''
  };
}

function linhaParaMovimentacao(linha) {
  return {
    id: Number(linha.id),
    data: linha.data || '',
    materialId: linha.material_id === null ? 0 : Number(linha.material_id),
    desc: linha.desc || '',
    tipo: linha.tipo || 'AJUSTE',
    qtd: Number(linha.qtd) || 0,
    saldoAnterior: Number(linha.saldo_anterior) || 0,
    saldoNovo: Number(linha.saldo_novo) || 0,
    un: linha.un || '',
    valorUnitario: Number(linha.valor_unitario) || 0,
    grupoId: linha.grupo_id || '',
    origem: lerJsonTexto(linha.origem_json, null),
    obs: linha.obs || '',
    tipoOriginal: linha.tipo_original || '',
    reclassificadoEm: linha.reclassificado_em || '',
    reclassificadoMotivo: linha.reclassificado_motivo || ''
  };
}

function linhaParaFornecedor(linha) {
  const extra = lerJsonTexto(linha.extra_json, {});
  return {
    ...extra,
    id: linha.id,
    nome: linha.nome || '',
    documento: linha.documento || '',
    nomeFantasia: linha.nome_fantasia || '',
    email: linha.email || '',
    telefone: linha.telefone || '',
    municipio: linha.municipio || '',
    uf: linha.uf || '',
    criadoEm: linha.criado_em || '',
    atualizadoEm: linha.atualizado_em || ''
  };
}

function linhaParaPreco(linha) {
  const extra = lerJsonTexto(linha.extra_json, {});
  return {
    ...extra,
    id: linha.id,
    fornecedorId: linha.fornecedor_id,
    fornecedor: linha.fornecedor_nome || '',
    materialId: Number(linha.material_id),
    codigo: linha.codigo || '',
    descricaoFornecedor: linha.descricao_fornecedor || '',
    unFornecedor: linha.un_fornecedor || '',
    preco: Number(linha.preco) || 0,
    quantidade: Number(linha.quantidade) || 0,
    data: linha.data || '',
    documentoId: linha.documento_id || '',
    documentoNumero: linha.documento_numero || '',
    origem: linha.origem || '',
    criadoEm: linha.criado_em || ''
  };
}

function linhaParaCodigo(linha) {
  return {
    id: linha.id,
    fornecedorId: linha.fornecedor_id,
    materialId: Number(linha.material_id),
    codigo: linha.codigo || '',
    descricaoFornecedor: linha.descricao_fornecedor || '',
    unFornecedor: linha.un_fornecedor || '',
    ultimoPreco: Number(linha.ultimo_preco) || 0,
    atualizadoEm: linha.atualizado_em || ''
  };
}

/* ---------------- Objeto do app → linha ---------------- */
export function camposDoMaterial(entrada, id) {
  const e = entrada || {};
  return {
    id,
    desc: texto(e.desc, 'desc', { obrigatorio: true, max: 300 }),
    categoria: texto(e.categoria, 'categoria', { max: 80, padrao: 'Outros' }) || 'Outros',
    un: (texto(e.un, 'un', { max: 10, padrao: 'UN' }) || 'UN').toUpperCase(),
    preco_unitario: numero(e.precoUnitario, 'precoUnitario', { padrao: 0, min: 0 }),
    qtd_estoque: numero(e.qtdEstoque, 'qtdEstoque', { padrao: 0, min: 0 }),
    qtd_minima: numero(e.qtdMinima, 'qtdMinima', { padrao: 0, min: 0 }),
    descricao_original: texto(e.descricaoOriginal, 'descricaoOriginal', { max: 1000 }),
    descricoes_originais_json: jsonTexto(lista(e.descricoesOriginais, 'descricoesOriginais'), '[]'),
    conversoes_json: jsonTexto(lista(e.conversoes, 'conversoes'), '[]'),
    ciclo_custo: Math.max(1, parseInt(e.cicloCusto, 10) || 1),
    ciclo_fechado_em: texto(e.cicloFechadoEm, 'cicloFechadoEm', { max: 40 }),
    preco_anterior: numero(e.precoAnterior, 'precoAnterior', { padrao: 0, min: 0 }),
    custo_medio_em: texto(e.custoMedioEm, 'custoMedioEm', { max: 40 }),
    extra_json: jsonTexto(extras(e, CAMPOS_CONHECIDOS_MATERIAL), '{}'),
    updated_at: agoraISO()
  };
}

export function camposDaMovimentacao(entrada, id = null) {
  const e = entrada || {};
  const linha = {
    data: texto(e.data, 'data', { max: 40 }) || agoraISO(),
    material_id: e.materialId === undefined || e.materialId === null || e.materialId === ''
      ? null
      : inteiro(e.materialId, 'materialId', { min: 1 }),
    desc: texto(e.desc, 'desc', { max: 300 }),
    tipo: opcao(e.tipo, 'tipo', TIPOS_MOVIMENTACAO, 'AJUSTE'),
    qtd: numero(e.qtd, 'qtd', { padrao: 0 }),
    saldo_anterior: numero(e.saldoAnterior, 'saldoAnterior', { padrao: 0 }),
    saldo_novo: numero(e.saldoNovo, 'saldoNovo', { padrao: 0 }),
    un: (texto(e.un, 'un', { max: 10 }) || '').toUpperCase(),
    valor_unitario: numero(e.valorUnitario, 'valorUnitario', { padrao: 0, min: 0 }),
    grupo_id: texto(e.grupoId, 'grupoId', { max: 80 }),
    origem_json: jsonTexto(e.origem === undefined ? null : e.origem, 'null'),
    obs: texto(e.obs, 'obs', { max: 2000 }),
    tipo_original: texto(e.tipoOriginal, 'tipoOriginal', { max: 20 }),
    reclassificado_em: texto(e.reclassificadoEm, 'reclassificadoEm', { max: 40 }),
    reclassificado_motivo: texto(e.reclassificadoMotivo, 'reclassificadoMotivo', { max: 500 })
  };
  if (id !== null) linha.id = id;
  return linha;
}

export function camposDoFornecedor(entrada, id) {
  const e = entrada || {};
  const agora = agoraISO();
  return {
    id,
    nome: texto(e.nome, 'nome', { obrigatorio: true, max: 200 }),
    documento: texto(e.documento, 'documento', { max: 30 }),
    nome_fantasia: texto(e.nomeFantasia, 'nomeFantasia', { max: 200 }),
    email: texto(e.email, 'email', { max: 160 }),
    telefone: texto(e.telefone, 'telefone', { max: 60 }),
    municipio: texto(e.municipio, 'municipio', { max: 120 }),
    uf: (texto(e.uf, 'uf', { max: 2 }) || '').toUpperCase(),
    extra_json: jsonTexto(extras(e, CAMPOS_CONHECIDOS_FORNECEDOR), '{}'),
    criado_em: texto(e.criadoEm, 'criadoEm', { max: 40 }) || agora,
    atualizado_em: agora
  };
}

function linhaParaCamada(linha) {
  return {
    id: linha.id,
    materialId: Number(linha.material_id),
    ciclo: Math.max(1, Number(linha.ciclo) || 1),
    fornecedorId: linha.fornecedor_id || '',
    fornecedorNome: linha.fornecedor_nome || '',
    quantidade: Number(linha.quantidade) || 0,
    quantidadeRestante: Number(linha.quantidade_restante) || 0,
    precoUnitario: Number(linha.preco_unitario) || 0,
    data: linha.data || '',
    documento: linha.documento || '',
    descricaoOriginal: linha.descricao_original || '',
    criadoEm: linha.criado_em || '',
    encerradaEm: linha.encerrada_em || ''
  };
}

export function camposDaCamada(entrada, id) {
  const e = entrada || {};
  return {
    id,
    material_id: inteiro(e.materialId, 'materialId', { min: 1 }),
    ciclo: Math.max(1, parseInt(e.ciclo, 10) || 1),
    fornecedor_id: texto(e.fornecedorId, 'fornecedorId', { max: 80 }),
    fornecedor_nome: texto(e.fornecedorNome, 'fornecedorNome', { max: 200 }),
    quantidade: numero(e.quantidade, 'quantidade', { padrao: 0, min: 0 }),
    quantidade_restante: numero(e.quantidadeRestante, 'quantidadeRestante', { padrao: 0, min: 0 }),
    preco_unitario: numero(e.precoUnitario, 'precoUnitario', { padrao: 0, min: 0 }),
    data: texto(e.data, 'data', { max: 40 }),
    documento: texto(e.documento, 'documento', { max: 120 }),
    descricao_original: texto(e.descricaoOriginal, 'descricaoOriginal', { max: 300 }),
    criado_em: texto(e.criadoEm, 'criadoEm', { max: 40 }) || agoraISO(),
    encerrada_em: texto(e.encerradaEm, 'encerradaEm', { max: 40 })
  };
}

/* ---------------- Leitura no formato do localStorage ---------------- */
export async function carregarEstoque(db) {
  const [materiais, movimentacoes, categorias, unidades, fornecedores, precos, codigos, itens, alocacoes, metas, camadas] =
    await Promise.all([
      todos(db, 'SELECT * FROM estoque_materiais ORDER BY id ASC'),
      todos(db, 'SELECT * FROM estoque_movimentacoes ORDER BY id ASC'),
      todos(db, 'SELECT nome FROM estoque_categorias ORDER BY nome COLLATE NOCASE ASC'),
      todos(db, 'SELECT sigla, nome FROM estoque_unidades ORDER BY sigla ASC'),
      todos(db, 'SELECT * FROM estoque_fornecedores ORDER BY nome COLLATE NOCASE ASC'),
      todos(db, 'SELECT * FROM estoque_precos_fornecedor ORDER BY criado_em ASC, id ASC'),
      todos(db, 'SELECT * FROM estoque_codigos_fornecedor ORDER BY atualizado_em ASC, id ASC'),
      todos(db, 'SELECT * FROM estoque_cotacao_itens ORDER BY rowid ASC'),
      todos(db, 'SELECT material_id, fornecedor_id FROM estoque_cotacao_alocacoes ORDER BY rowid ASC'),
      todos(db, "SELECT chave, valor FROM meta WHERE chave LIKE 'cotacao.%' OR chave = 'estoque.dataAtualizacao'"),
      todos(db, 'SELECT * FROM estoque_camadas_custo ORDER BY material_id ASC, data ASC, id ASC')
    ]);

  const meta = {};
  metas.forEach((linha) => { meta[linha.chave] = linha.valor; });

  return {
    schemaVersion: '1.7.0',
    dataAtualizacao: meta['estoque.dataAtualizacao'] || '',
    materiais: materiais.map(linhaParaMaterial),
    movimentacoes: movimentacoes.map(linhaParaMovimentacao),
    categorias: categorias.map((linha) => linha.nome),
    unidades: unidades.map((linha) => ({ sigla: linha.sigla, nome: linha.nome })),
    fornecedores: fornecedores.map(linhaParaFornecedor),
    precosFornecedor: precos.map(linhaParaPreco),
    codigosFornecedor: codigos.map(linhaParaCodigo),
    camadasCusto: camadas.map(linhaParaCamada),
    camadasCustoVersao: 1,
    cotacao: {
      numero: meta['cotacao.numero'] || '',
      fornecedor: meta['cotacao.fornecedor'] || '',
      contato: meta['cotacao.contato'] || '',
      necessidade: meta['cotacao.necessidade'] || '',
      obs: meta['cotacao.obs'] || '',
      contador: Number(meta['cotacao.contador']) || 0,
      itens: itens.map((linha) => ({
        chave: linha.chave,
        materialId: linha.material_id === null ? null : Number(linha.material_id),
        desc: linha.desc || '',
        descOriginal: linha.desc_original || '',
        categoria: linha.categoria || '',
        un: linha.un || 'UN',
        qtd: Number(linha.qtd) || 0
      })),
      alocacoes: alocacoes.map((linha) => ({
        materialId: Number(linha.material_id),
        fornecedorId: linha.fornecedor_id
      }))
    }
  };
}

/* ---------------- Materiais ---------------- */
export function listarMateriais(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);
    const linhas = await todos(env.DB, 'SELECT * FROM estoque_materiais ORDER BY id ASC');
    const materiais = linhas.map(linhaParaMaterial);
    return json({ materiais, total: materiais.length });
  });
}

export function criarMaterial(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);

    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com os dados do material.');
    }

    let id = corpo.id === undefined || corpo.id === null || corpo.id === '' ? 0 : inteiro(corpo.id, 'id', { min: 1 });
    if (id > 0) {
      const existente = await buscar(env.DB, 'SELECT id FROM estoque_materiais WHERE id = ?', [id]);
      if (existente) throw new HttpError(409, `Já existe um material com o id ${id}.`);
    } else {
      const linha = await buscar(env.DB, 'SELECT COALESCE(MAX(id), 0) + 1 AS proximo FROM estoque_materiais');
      id = Number(linha && linha.proximo) || 1;
    }

    const campos = camposDoMaterial(corpo, id);
    const statements = [stmtUpsert(env.DB, 'estoque_materiais', campos, ['id'])];
    if (campos.qtd_estoque > 0) {
      statements.push(env.DB.prepare(
        `INSERT INTO estoque_movimentacoes
           (data, material_id, desc, tipo, qtd, saldo_anterior, saldo_novo, un, valor_unitario, grupo_id, origem_json, obs)
         VALUES (?, ?, ?, 'CADASTRO', ?, 0, ?, ?, ?, '', 'null', ?)`
      ).bind(
        agoraISO(), id, campos.desc, campos.qtd_estoque, campos.qtd_estoque, campos.un,
        campos.preco_unitario, 'Cadastro inicial do material via API'
      ));
    }
    try {
      await lote(env.DB, statements);
    } catch (erro) {
      if (ehErroDeChaveEstrangeira(erro)) {
        throw new HttpError(400, 'Categoria ou unidade informada não está cadastrada.');
      }
      throw erro;
    }
    const linha = await buscar(env.DB, 'SELECT * FROM estoque_materiais WHERE id = ?', [id]);
    return json(linhaParaMaterial(linha), 201);
  });
}

export function obterMaterial(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const linha = await buscar(env.DB, 'SELECT * FROM estoque_materiais WHERE id = ?', [id]);
    if (!linha) throw new HttpError(404, 'Material não encontrado.');
    return json(linhaParaMaterial(linha));
  });
}

export function atualizarMaterial(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'PUT') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);

    const atual = await buscar(env.DB, 'SELECT * FROM estoque_materiais WHERE id = ?', [id]);
    if (!atual) throw new HttpError(404, 'Material não encontrado.');

    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com os dados do material.');
    }

    const campos = camposDoMaterial({ ...linhaParaMaterial(atual), ...corpo }, Number(id));
    campos.id = Number(id);
    const statements = [stmtUpsert(env.DB, 'estoque_materiais', campos, ['id'])];

    const saldoAnterior = Number(atual.qtd_estoque) || 0;
    if (campos.qtd_estoque !== saldoAnterior) {
      statements.push(env.DB.prepare(
        `INSERT INTO estoque_movimentacoes
           (data, material_id, desc, tipo, qtd, saldo_anterior, saldo_novo, un, valor_unitario, grupo_id, origem_json, obs)
         VALUES (?, ?, ?, 'AJUSTE', ?, ?, ?, ?, ?, '', 'null', ?)`
      ).bind(
        agoraISO(), Number(id), campos.desc, campos.qtd_estoque - saldoAnterior, saldoAnterior,
        campos.qtd_estoque, campos.un, campos.preco_unitario, 'Ajuste de saldo via API'
      ));
    }

    try {
      await lote(env.DB, statements);
    } catch (erro) {
      if (ehErroDeChaveEstrangeira(erro)) {
        throw new HttpError(400, 'Categoria ou unidade informada não está cadastrada.');
      }
      throw erro;
    }
    const linha = await buscar(env.DB, 'SELECT * FROM estoque_materiais WHERE id = ?', [id]);
    return json(linhaParaMaterial(linha));
  });
}

export function removerMaterial(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'DELETE') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    // Movimentações ficam com material_id NULL (histórico preservado).
    const resultado = await executar(env.DB, 'DELETE FROM estoque_materiais WHERE id = ?', [Number(id)]);
    const alteradas = resultado && resultado.meta ? Number(resultado.meta.changes) || 0 : 0;
    if (alteradas === 0) throw new HttpError(404, 'Material não encontrado.');
    return semConteudo();
  });
}

/* ---------------- Movimentações (histórico: GET/POST apenas) ---------------- */
export function listarMovimentacoes(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);

    const url = new URL(request.url);
    const materialId = url.searchParams.get('materialId');
    const tipo = (url.searchParams.get('tipo') || '').toUpperCase();
    const limite = Math.min(Math.max(Number(url.searchParams.get('limite')) || 500, 1), 5000);

    const condicoes = [];
    const params = [];
    if (materialId) { condicoes.push('material_id = ?'); params.push(Number(materialId)); }
    if (tipo) { condicoes.push('tipo = ?'); params.push(tipo); }
    const onde = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
    params.push(limite);

    const linhas = await todos(
      env.DB,
      `SELECT * FROM estoque_movimentacoes ${onde} ORDER BY id DESC LIMIT ?`,
      params
    );
    const movimentacoes = linhas.map(linhaParaMovimentacao);
    return json({ movimentacoes, total: movimentacoes.length });
  });
}

export function criarMovimentacao(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);

    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com os dados da movimentação.');
    }

    const idMaterial = inteiro(corpo.materialId, 'materialId', { min: 1 });
    const material = await buscar(env.DB, 'SELECT * FROM estoque_materiais WHERE id = ?', [idMaterial]);
    if (!material) throw new HttpError(404, 'Material não encontrado.');

    const informado = corpo.saldoNovo !== undefined && corpo.saldoNovo !== null && corpo.saldoNovo !== '';
    const tipo = opcao(corpo.tipo, 'tipo', TIPOS_MOVIMENTACAO, 'AJUSTE');
    const qtd = numero(corpo.qtd, 'qtd', { padrao: 0 });
    const saldoAnterior = Number(material.qtd_estoque) || 0;
    let saldoNovo;
    if (informado) {
      saldoNovo = numero(corpo.saldoNovo, 'saldoNovo');
    } else if (tipo === 'ENTRADA') {
      saldoNovo = saldoAnterior + Math.abs(qtd);
    } else if (tipo === 'SAIDA') {
      saldoNovo = saldoAnterior - Math.abs(qtd);
    } else if (tipo === 'CADASTRO' || tipo === 'AJUSTE') {
      saldoNovo = Math.abs(qtd);
    } else {
      saldoNovo = 0;
    }
    if (saldoNovo < 0) throw new HttpError(400, 'O saldo resultante não pode ser negativo.');

    const linha = {
      data: texto(corpo.data, 'data', { max: 40 }) || agoraISO(),
      material_id: idMaterial,
      desc: texto(corpo.desc, 'desc', { max: 300, padrao: material.desc }),
      tipo,
      qtd,
      saldo_anterior: saldoAnterior,
      saldo_novo: saldoNovo,
      un: (texto(corpo.un, 'un', { max: 10, padrao: material.un }) || material.un).toUpperCase(),
      valor_unitario: numero(corpo.valorUnitario, 'valorUnitario', { padrao: 0, min: 0 }),
      grupo_id: texto(corpo.grupoId, 'grupoId', { max: 80 }),
      origem_json: jsonTexto(corpo.origem === undefined ? null : corpo.origem, 'null'),
      obs: texto(corpo.obs, 'obs', { max: 2000 })
    };

    const resultado = await executar(
      env.DB,
      `INSERT INTO estoque_movimentacoes
         (data, material_id, desc, tipo, qtd, saldo_anterior, saldo_novo, un, valor_unitario, grupo_id, origem_json, obs)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [linha.data, linha.material_id, linha.desc, linha.tipo, linha.qtd, linha.saldo_anterior,
        linha.saldo_novo, linha.un, linha.valor_unitario, linha.grupo_id, linha.origem_json, linha.obs]
    );
    await executar(
      env.DB,
      'UPDATE estoque_materiais SET qtd_estoque = ?, updated_at = ? WHERE id = ?',
      [saldoNovo, agoraISO(), idMaterial]
    );

    const id = resultado && resultado.meta ? Number(resultado.meta.last_row_id) || 0 : 0;
    const criada = await buscar(env.DB, 'SELECT * FROM estoque_movimentacoes WHERE id = ?', [id]);
    return json(linhaParaMovimentacao(criada), 201);
  });
}

/* ---------------- Custo médio por camadas ---------------- */
export function listarCamadas(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET']);
    const url = new URL(request.url);
    const materialId = url.searchParams.get('materialId');
    const linhas = materialId
      ? await todos(env.DB, 'SELECT * FROM estoque_camadas_custo WHERE material_id = ? ORDER BY data ASC, id ASC', [inteiro(materialId, 'materialId', { min: 1 })])
      : await todos(env.DB, 'SELECT * FROM estoque_camadas_custo ORDER BY material_id ASC, data ASC, id ASC');
    return json({ camadas: linhas.map(linhaParaCamada), total: linhas.length });
  });
}

/* ---------------- Reclassificação de contagens ---------------- */
/** Entrada sem vínculo = contagem inicial; única candidata a reclassificação. */
export function ehEntradaSemVinculo(mov) {
  if (!mov || String(mov.tipo || '').toUpperCase() !== 'ENTRADA') return false;
  const origem = mov.origem;
  if (!origem) return true;
  if (origem.tipo === 'nota') return false;
  return !origem.clienteId && !origem.tarefaId;
}

function valorDaContagem(mov, material) {
  const unitario = Number(mov.valorUnitario) || (material ? Number(material.preco_unitario) : 0) || 0;
  return Math.abs(Number(mov.qtd) || 0) * unitario;
}

export function listarCandidatasReclassificacao(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET']);
    const linhas = await todos(env.DB, 'SELECT * FROM estoque_movimentacoes ORDER BY id ASC');
    const movimentacoes = linhas.map(linhaParaMovimentacao);
    const candidatas = movimentacoes.filter(ehEntradaSemVinculo);
    const materiais = await todos(env.DB, 'SELECT id, preco_unitario, desc, un FROM estoque_materiais');
    const porId = new Map(materiais.map(m => [Number(m.id), m]));
    const totalAntes = candidatas.reduce((soma, mov) => soma + valorDaContagem(mov, porId.get(Number(mov.materialId))), 0);
    const quantidade = candidatas.reduce((soma, mov) => soma + Math.abs(Number(mov.qtd) || 0), 0);
    return json({
      candidatas,
      total: candidatas.length,
      quantidade: Math.round(quantidade * 1000) / 1000,
      valorAntes: Math.round(totalAntes * 100) / 100,
      valorDepois: 0,
      regra: 'ENTRADA sem nota/instalação/atividade → AJUSTE; quantidade e saldos preservados; AJUSTE não compõe valor financeiro.',
      aviso: 'Prévia somente leitura. Nada é alterado até o POST /reclassificar.'
    });
  });
}

export function reclassificarContagem(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['POST']);
    const corpo = await lerJson(request);
    const motivo = texto(corpo && corpo.motivo, 'motivo', { max: 500 });
    if (!motivo || motivo.trim().length < 5) throw new HttpError(400, 'Informe um motivo com pelo menos 5 caracteres.');
    const movId = inteiro(id, 'id', { min: 1 });
    const linha = await buscar(env.DB, 'SELECT * FROM estoque_movimentacoes WHERE id = ?', [movId]);
    if (!linha) throw new HttpError(404, 'Movimentação não encontrada.');
    const mov = linhaParaMovimentacao(linha);
    if (!ehEntradaSemVinculo(mov)) throw new HttpError(409, 'Somente ENTRADA sem vínculo (contagem) pode ser reclassificada para AJUSTE.');
    if (mov.tipoOriginal) throw new HttpError(409, 'Esta movimentação já foi reclassificada.');
    const agora = agoraISO();
    await executar(
      env.DB,
      `UPDATE estoque_movimentacoes
          SET tipo = 'AJUSTE', tipo_original = 'ENTRADA', reclassificado_em = ?, reclassificado_motivo = ?
        WHERE id = ?`,
      [agora, motivo.trim(), movId]
    );
    const atualizada = await buscar(env.DB, 'SELECT * FROM estoque_movimentacoes WHERE id = ?', [movId]);
    return json({
      ok: true,
      movimentacao: linhaParaMovimentacao(atualizada),
      auditoria: { tipoOriginal: 'ENTRADA', reclassificadoEm: agora, motivo: motivo.trim() }
    });
  });
}

export function desfazerReclassificacaoContagem(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['POST']);
    const corpo = await lerJson(request);
    const motivo = texto(corpo && corpo.motivo, 'motivo', { max: 500 }) || 'Reclassificação desfeita pelo usuário.';
    const movId = inteiro(id, 'id', { min: 1 });
    const linha = await buscar(env.DB, 'SELECT * FROM estoque_movimentacoes WHERE id = ?', [movId]);
    if (!linha) throw new HttpError(404, 'Movimentação não encontrada.');
    const mov = linhaParaMovimentacao(linha);
    if (mov.tipo !== 'AJUSTE' || !mov.tipoOriginal) throw new HttpError(409, 'Este lançamento não é uma contagem reclassificada.');
    await executar(
      env.DB,
      `UPDATE estoque_movimentacoes
          SET tipo = 'ENTRADA', tipo_original = '', reclassificado_em = ?, reclassificado_motivo = ?
        WHERE id = ?`,
      [agoraISO(), 'Reclassificação desfeita: ' + motivo.trim(), movId]
    );
    const atualizada = await buscar(env.DB, 'SELECT * FROM estoque_movimentacoes WHERE id = ?', [movId]);
    return json({ ok: true, movimentacao: linhaParaMovimentacao(atualizada) });
  });
}

/** PUT/DELETE em movimentação é proibido: é histórico imutável. */
export function movimentacaoImutavel(request) {
  return json(
    { erro: 'Movimentações de estoque são histórico e não podem ser alteradas nem excluídas pela API. Registre um novo ajuste.' },
    405,
    { Allow: 'GET, POST' }
  );
}

/* ---------------- Fornecedores ---------------- */
export function listarFornecedores(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);
    const linhas = await todos(env.DB, 'SELECT * FROM estoque_fornecedores ORDER BY nome COLLATE NOCASE ASC');
    return json({ fornecedores: linhas.map(linhaParaFornecedor) });
  });
}

export function criarFornecedor(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);
    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com os dados do fornecedor.');
    }
    const id = corpo.id ? String(corpo.id).trim() : novoId('f_');
    const existente = await buscar(env.DB, 'SELECT id FROM estoque_fornecedores WHERE id = ?', [id]);
    if (existente) throw new HttpError(409, `Já existe um fornecedor com o id "${id}".`);
    await lote(env.DB, [stmtUpsert(env.DB, 'estoque_fornecedores', camposDoFornecedor(corpo, id), ['id'])]);
    const linha = await buscar(env.DB, 'SELECT * FROM estoque_fornecedores WHERE id = ?', [id]);
    return json(linhaParaFornecedor(linha), 201);
  });
}

export function obterFornecedor(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const linha = await buscar(env.DB, 'SELECT * FROM estoque_fornecedores WHERE id = ?', [id]);
    if (!linha) throw new HttpError(404, 'Fornecedor não encontrado.');
    return json(linhaParaFornecedor(linha));
  });
}

export function atualizarFornecedor(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'PUT') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const atual = await buscar(env.DB, 'SELECT * FROM estoque_fornecedores WHERE id = ?', [id]);
    if (!atual) throw new HttpError(404, 'Fornecedor não encontrado.');
    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com os dados do fornecedor.');
    }
    const campos = camposDoFornecedor({ ...linhaParaFornecedor(atual), ...corpo }, id);
    campos.id = id;
    await lote(env.DB, [stmtUpsert(env.DB, 'estoque_fornecedores', campos, ['id'])]);
    const linha = await buscar(env.DB, 'SELECT * FROM estoque_fornecedores WHERE id = ?', [id]);
    return json(linhaParaFornecedor(linha));
  });
}

export function removerFornecedor(request, env, id) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'DELETE') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const resultado = await executar(env.DB, 'DELETE FROM estoque_fornecedores WHERE id = ?', [id]);
    const alteradas = resultado && resultado.meta ? Number(resultado.meta.changes) || 0 : 0;
    if (alteradas === 0) throw new HttpError(404, 'Fornecedor não encontrado.');
    return semConteudo();
  });
}

/* ---------------- Unidades ---------------- */
export function listarUnidades(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);
    const linhas = await todos(env.DB, 'SELECT sigla, nome FROM estoque_unidades ORDER BY sigla ASC');
    return json({ unidades: linhas });
  });
}

export function criarUnidade(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);
    const corpo = await lerJson(request);
    const sigla = (texto(corpo && corpo.sigla, 'sigla', { obrigatorio: true, max: 10 })).toUpperCase();
    const nome = texto(corpo && corpo.nome, 'nome', { max: 60, padrao: sigla }) || sigla;
    const existente = await buscar(env.DB, 'SELECT sigla FROM estoque_unidades WHERE sigla = ?', [sigla]);
    if (existente) throw new HttpError(409, `A unidade "${sigla}" já existe.`);
    await lote(env.DB, [
      env.DB.prepare('INSERT INTO estoque_unidades (sigla, nome) VALUES (?, ?)').bind(sigla, nome)
    ]);
    return json({ sigla, nome }, 201);
  });
}

export function obterUnidade(request, env, sigla) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const linha = await buscar(env.DB, 'SELECT sigla, nome FROM estoque_unidades WHERE sigla = ?', [sigla]);
    if (!linha) throw new HttpError(404, 'Unidade não encontrada.');
    return json(linha);
  });
}

export function atualizarUnidade(request, env, sigla) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'PUT') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const atual = await buscar(env.DB, 'SELECT sigla, nome FROM estoque_unidades WHERE sigla = ?', [sigla]);
    if (!atual) throw new HttpError(404, 'Unidade não encontrada.');
    const corpo = await lerJson(request);
    const novaSigla = (texto(corpo && corpo.sigla, 'sigla', { max: 10, padrao: sigla }) || sigla).toUpperCase();
    const nome = texto(corpo && corpo.nome, 'nome', { max: 60, padrao: atual.nome }) || atual.nome;
    try {
      await lote(env.DB, [
        env.DB.prepare('UPDATE estoque_unidades SET sigla = ?, nome = ? WHERE sigla = ?').bind(novaSigla, nome, sigla)
      ]);
    } catch (erro) {
      if (ehErroDeChaveEstrangeira(erro) || String(erro.message).includes('UNIQUE')) {
        throw new HttpError(409, 'Não foi possível renomear: já existe uma unidade com essa sigla.');
      }
      throw erro;
    }
    return json({ sigla: novaSigla, nome });
  });
}

export function removerUnidade(request, env, sigla) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'DELETE') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    try {
      const resultado = await executar(env.DB, 'DELETE FROM estoque_unidades WHERE sigla = ?', [sigla]);
      const alteradas = resultado && resultado.meta ? Number(resultado.meta.changes) || 0 : 0;
      if (alteradas === 0) throw new HttpError(404, 'Unidade não encontrada.');
      return semConteudo();
    } catch (erro) {
      if (ehErroDeChaveEstrangeira(erro)) {
        throw new HttpError(409, 'Esta unidade está em uso por materiais e não pode ser excluída.');
      }
      throw erro;
    }
  });
}

/* ---------------- Categorias ---------------- */
export function listarCategorias(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);
    const linhas = await todos(env.DB, 'SELECT nome FROM estoque_categorias ORDER BY nome COLLATE NOCASE ASC');
    return json({ categorias: linhas.map((linha) => linha.nome) });
  });
}

export function criarCategoria(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);
    const corpo = await lerJson(request);
    const nome = texto(corpo && (corpo.nome || corpo.categoria), 'nome', { obrigatorio: true, max: 80 });
    const existente = await buscar(
      env.DB,
      'SELECT nome FROM estoque_categorias WHERE nome = ? COLLATE NOCASE',
      [nome]
    );
    if (existente) throw new HttpError(409, `A categoria "${nome}" já existe.`);
    await lote(env.DB, [env.DB.prepare('INSERT INTO estoque_categorias (nome) VALUES (?)').bind(nome)]);
    return json({ nome }, 201);
  });
}

export function obterCategoria(request, env, nome) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const linha = await buscar(env.DB, 'SELECT nome FROM estoque_categorias WHERE nome = ? COLLATE NOCASE', [nome]);
    if (!linha) throw new HttpError(404, 'Categoria não encontrada.');
    return json(linha);
  });
}

export function atualizarCategoria(request, env, nome) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'PUT') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    const atual = await buscar(env.DB, 'SELECT nome FROM estoque_categorias WHERE nome = ? COLLATE NOCASE', [nome]);
    if (!atual) throw new HttpError(404, 'Categoria não encontrada.');
    const corpo = await lerJson(request);
    const novoNome = texto(corpo && (corpo.nome || corpo.categoria), 'nome', { max: 80, padrao: atual.nome }) || atual.nome;
    try {
      await lote(env.DB, [
        env.DB.prepare('UPDATE estoque_categorias SET nome = ? WHERE nome = ?').bind(novoNome, atual.nome)
      ]);
    } catch (erro) {
      if (String(erro.message).includes('UNIQUE') || ehErroDeChaveEstrangeira(erro)) {
        throw new HttpError(409, 'Não foi possível renomear: já existe uma categoria com esse nome.');
      }
      throw erro;
    }
    return json({ nome: novoNome });
  });
}

export function removerCategoria(request, env, nome) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT', 'DELETE']);
    if (request.method !== 'DELETE') return metodoNaoPermitido(['GET', 'PUT', 'DELETE']);
    try {
      const resultado = await executar(env.DB, 'DELETE FROM estoque_categorias WHERE nome = ? COLLATE NOCASE', [nome]);
      const alteradas = resultado && resultado.meta ? Number(resultado.meta.changes) || 0 : 0;
      if (alteradas === 0) throw new HttpError(404, 'Categoria não encontrada.');
      return semConteudo();
    } catch (erro) {
      if (ehErroDeChaveEstrangeira(erro)) {
        throw new HttpError(409, 'Esta categoria está em uso por materiais e não pode ser excluída.');
      }
      throw erro;
    }
  });
}

export { linhaParaMaterial, linhaParaMovimentacao, linhaParaFornecedor };
