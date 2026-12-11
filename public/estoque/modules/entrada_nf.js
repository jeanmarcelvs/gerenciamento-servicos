/* ============================================================
 * MÓDULO: ENTRADA POR NOTA FISCAL
 * Leitura de XML NF-e, PDF/DANFE, imagem (OCR) e CSV/TXT.
 * O motor de vínculo usa várias comparações em redundância e NUNCA
 * movimenta estoque antes da conferência/confirmação do usuário.
 * ============================================================ */

const NotaFiscalEstado = {
    arquivo: null,
    meta: {},
    linhas: [],
    textoBruto: '',
    processando: false,
    commitado: false,
    resultado: null,
    novoItemIndice: null,
    descricaoIndice: null,
    unidadeIndice: null,
    scripts: {}
};

const NF_UNIDADES = ['UN', 'UND', 'UNID', 'UNIDADE', 'PC', 'PÇ', 'PECA', 'PEÇA', 'PCT', 'PACOTE', 'CX', 'CAIXA', 'MT', 'M', 'METRO', 'M2', 'M3', 'KG', 'RL', 'ROLO', 'L', 'LT', 'PAR'];

function initModule_entrada_nf() {
    NotaFiscalEstado.resultado = null;
    NotaFiscalEstado.commitado = false;
    nfComboInstalarListenersGlobais();
    renderizarNotaFiscal();
}

function refresh_entrada_nf() {
    renderizarNotaFiscal();
}

/* ------------------------------------------------------------
 * Helpers gerais
 * ------------------------------------------------------------ */
function nfEl(id) { return document.getElementById(id); }

function nfMostrarProgresso(mensagem, percentual = null, erro = false) {
    const caixa = nfEl('nfProgress');
    if (!caixa) return;
    caixa.style.display = 'block';
    const barra = percentual == null ? '' :
        `<div class="nf-progress-bar"><span style="width:${Math.max(0, Math.min(100, percentual))}%"></span></div>`;
    caixa.innerHTML = `<div style="${erro ? 'color:#b91c1c;font-weight:700;' : ''}">${Util.esc(mensagem)}</div>${barra}`;
}

function nfLimparProgresso() {
    const caixa = nfEl('nfProgress');
    if (caixa) { caixa.style.display = 'none'; caixa.innerHTML = ''; }
}

function nfNumero(valor) {
    if (valor == null) return 0;
    if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
    let texto = String(valor).trim().replace(/\s/g, '').replace(/R\$/g, '');
    if (!texto) return 0;
    if (texto.includes(',') && texto.includes('.')) {
        texto = texto.replace(/\./g, '').replace(',', '.');
    } else if (texto.includes(',')) {
        texto = texto.replace(',', '.');
    }
    const n = parseFloat(texto);
    return Number.isFinite(n) ? n : 0;
}

function nfArredondar(n) { return Math.round((Number(n) || 0) * 1000) / 1000; }

/* ---------- Descrições originais (rastreabilidade do documento) ---------- */
function nfOrigemDocumento(nota) {
    const valor = String((nota && (nota.origem || nota.tipoDocumento)) || '').toLowerCase();
    if (valor.includes('orc') || valor.includes('proposta')) return 'orcamento';
    if (valor.includes('pedido')) return 'pedido';
    if (valor.includes('manual')) return 'manual_revisado';
    if (valor.includes('nota') || valor.includes('nf')) return 'nota_fiscal';
    return 'documento';
}

function nfDocumentoIdDaLinha(linha) {
    const nota = (linha && linha.notaMeta) || NotaFiscalEstado.meta || {};
    return String(nota.chave || nota.numero || nota.arquivo || '').trim();
}

function nfDadosDescricaoOriginal(linha, materialId) {
    if (!linha) return null;
    const nota = linha.notaMeta || NotaFiscalEstado.meta || {};
    const texto = String(linha.desc || linha.descricaoDocumento || linha.descOriginal || '').replace(/\s+/g, ' ').trim();
    if (!texto || !(parseInt(materialId) > 0)) return null;
    const revisado = linha.descricaoRevisada === true;
    return {
        materialId: parseInt(materialId),
        texto,
        textoReconhecido: String(linha.textoReconhecido || linha.descricaoDocumento || linha.desc || '').replace(/\s+/g, ' ').trim(),
        origem: revisado ? 'manual_revisado' : nfOrigemDocumento(nota),
        codigo: String(linha.codigo || '').trim(),
        documentoId: nfDocumentoIdDaLinha(linha),
        documentoNumero: String(nota.numero || '').trim(),
        data: String(nota.dataEmissao || '').trim(),
        fornecedorId: String(nota.fornecedorId || '').trim(),
        fornecedor: String(nota.fornecedor || '').trim(),
        linhaBruta: linha.linhaBruta || '',
        revisado,
        revisadoEm: revisado ? (linha.revisadoEm || '') : ''
    };
}

/* Mantém a descrição em memória na linha da conciliação. NADA é gravado no
 * localStorage aqui: somente o commit (EstoqueDB.importarNotaFiscal) grava
 * no histórico. Escolher, confirmar sugestão, ignorar ou revisar não altera
 * o banco. */
function nfMarcarDescricaoParaHistorico(linha, materialId) {
    if (!linha) return null;
    const dados = nfDadosDescricaoOriginal(linha, materialId != null ? materialId : linha.materialId);
    if (!dados) return null;
    if (linha.descricaoConfiavel === false && !linha.descricaoRevisada) {
        linha.descricaoParaHistorico = null;
        return null;
    }
    linha.descricaoParaHistorico = dados;
    return dados;
}

function nfHistoricoDescricoes(material) {
    if (!material) return [];
    const normalizar = typeof EstoqueDB.normalizarDescricoesOriginais === 'function'
        ? EstoqueDB.normalizarDescricoesOriginais(material)
        : (Array.isArray(material.descricoesOriginais) ? material.descricoesOriginais : []);
    return normalizar;
}

function nfHtmlDescricoesOriginais(material) {
    if (!material) return '';
    const historico = nfHistoricoDescricoes(material);
    const ultima = material.descricaoOriginal || (historico.length ? historico[historico.length - 1].texto : '');
    if (!ultima) return '';
    const origemRotulo = { nota_fiscal: 'NF', orcamento: 'Orçamento', pedido: 'Pedido', documento: 'Documento', manual: 'Manual', manual_revisado: 'Revisado' };
    const detalhes = historico.map(r => {
        const partes = [
            origemRotulo[r.origem] || r.origem || '',
            r.codigo ? 'Cód. ' + r.codigo : '',
            r.documentoNumero ? 'Nº ' + r.documentoNumero : '',
            r.fornecedor || '',
            r.data || ''
        ].filter(Boolean).join(' · ');
        const suspeita = !avaliarDescricaoOriginal(r.texto).confiavel;
        const revisada = r.revisado === true || r.origem === 'manual_revisado';
        return `<div>${suspeita ? '⚠ ' : ''}${Util.esc(r.texto)}${revisada ? ' <small class="nf-tag-revisada">revisada</small>' : ''}${partes ? `<small> — ${Util.esc(partes)}</small>` : ''}${suspeita ? ' <small>(não validada)</small>' : ''}</div>`;
    }).join('');
    const titulo = historico.map(r => `${r.texto}${r.fornecedor ? ' (' + r.fornecedor + ')' : ''}`).join('\n');
    return `<div class="nf-desc-original" title="${Util.esc(titulo || ultima)}">
        <span><strong>Descrição da nota:</strong> ${Util.esc(ultima)}</span>
        ${historico.length > 1 ? `<details><summary>${historico.length} descrições de nota de entrada</summary>${detalhes}</details>` : ''}
    </div>`;
}

function nfNormalizarTexto(texto) {
    return String(texto || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9,.\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/* Stopwords: conectivos, unidades genéricas e rótulos de documento. Não
 * identificam o produto e por isso não entram na contagem de "tokens reais"
 * (>= 3 é o mínimo para a regra de contenção da nota). */
const NF_STOPWORDS = new Set([
    'de', 'da', 'do', 'das', 'dos', 'e', 'com', 'para', 'por', 'em', 'no', 'na', 'nos', 'nas', 'a', 'o', 'as', 'os',
    'un', 'und', 'unid', 'unidade', 'peca', 'pca', 'pc', 'tipo', 'modelo', 'cor', 'pct', 'pacote',
    'cx', 'caixa', 'kit', 'ref', 'cod', 'codigo', 'material', 'produto'
]);

/* Dicionário pequeno e explícito de abreviações/grafias equivalentes comuns
 * em nota de entrada da construção civil. A chave é o token já sem acento e
 * em minúsculas; o valor é a forma canônica usada na comparação. Mantenha
 * aqui apenas equivalências seguras (não agrupe produtos diferentes). */
const NF_SINONIMOS = {
    paraf: 'parafuso', parafusos: 'parafuso',
    sext: 'sextavado', sextavada: 'sextavado', sextavadas: 'sextavado', sextavados: 'sextavado',
    pc: 'peca', pca: 'peca', pecas: 'peca',
    cx: 'caixa', caixas: 'caixa', pct: 'pacote', pacotes: 'pacote',
    und: 'unidade', unid: 'unidade', un: 'unidade',
    pol: 'polegada', pols: 'polegada', polegadas: 'polegada',
    milimetro: 'mm', milimetros: 'mm', centimetro: 'cm', centimetros: 'cm',
    metros: 'metro', litros: 'litro', lts: 'litro', lt: 'litro', kgs: 'kg',
    gr: 'g', grama: 'g', gramas: 'g',
    galvanizada: 'galvanizado', galvanizadas: 'galvanizado', galvanizados: 'galvanizado',
    inox: 'inoxidavel', flex: 'flexivel',
    acrilicas: 'acrilica', acrilicos: 'acrilico', esmaltes: 'esmalte',
    tintas: 'tinta', tubos: 'tubo', cabos: 'cabo', conexoes: 'conexao',
    luvas: 'luva', adaptadores: 'adaptador', registros: 'registro', joelhos: 'joelho',
    reducoes: 'reducao', flanges: 'flange', arruelas: 'arruela', porcas: 'porca',
    buchas: 'bucha', botoes: 'botao', chapas: 'chapa', barras: 'barra',
    cantoneiras: 'cantoneira', telhas: 'telha', tijolos: 'tijolo', blocos: 'bloco',
    argamassas: 'argamassa', rejuntes: 'rejunte', vedantes: 'vedante', adesivos: 'adesivo',
    silicones: 'silicone', pinceis: 'pincel', rolos: 'rolo', discos: 'disco',
    brocas: 'broca', serras: 'serra', lixas: 'lixa', fitas: 'fita',
    abracadeiras: 'abracadeira', conectores: 'conector', terminais: 'terminal',
    disjuntores: 'disjuntor', quadros: 'quadro', eletrodutos: 'eletroduto',
    corrugados: 'corrugado', conduites: 'conduite', luminarias: 'luminaria',
    lampadas: 'lampada', reatores: 'reator', tomadas: 'tomada',
    interruptores: 'interruptor', plugues: 'plugue'
};

/* Singular simples (plural em "s") — suficiente para descrições de material
 * e não depende de dicionário externo. */
function nfSingular(token) {
    if (!token || token.length <= 4) return token;
    if (token.endsWith('s') && !token.endsWith('ss') && !token.endsWith('us')) return token.slice(0, -1);
    return token;
}

/* Uniformiza o token numérico com unidade para que "2,5mm²" e "2,5mm"
 * sejam a mesma palavra na comparação textual (as unidades são comparadas
 * de forma estruturada em nfCompararAtributos). */
function nfCanonizarTokenNumerico(token) {
    const m = token.match(/^(\d+(?:[.,]\d+)?)(mm2|cm2|m2|m3|mm|cm|m|kg|ml|lt|l|pol|w|v|a)$/);
    if (!m) return token;
    const unidade = { mm2: 'mm', cm2: 'cm', lt: 'l' }[m[2]] || m[2];
    return m[1] + unidade;
}

/* Token relevante: sem acento, sem stopword, sem número puro; sinônimos e
 * singular aplicados. É a base de toda comparação textual. */
function nfTokenRelevante(token) {
    const t = String(token || '').toLowerCase().replace(/^[,.;:]+|[,.;:]+$/g, '');
    if (!t || t.length < 2) return '';
    if (NF_STOPWORDS.has(t)) return '';
    if (/^\d+([.,]\d+)?$/.test(t)) return '';
    const canonico = NF_SINONIMOS[t] || t;
    return nfCanonizarTokenNumerico(nfSingular(canonico));
}

function nfTokensRelevantes(texto) {
    const vistos = new Set();
    const saida = [];
    nfNormalizarTexto(texto).split(' ').forEach(bruto => {
        const token = nfTokenRelevante(bruto);
        if (!token || vistos.has(token)) return;
        vistos.add(token);
        saida.push(token);
    });
    return saida;
}

/* nfTokens() mantém a assinatura antiga, agora devolvendo tokens relevantes
 * (sinônimos, singular e stopwords aplicados). */
function nfTokens(texto) {
    return nfTokensRelevantes(texto);
}

function nfLevenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let anterior = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
        const atual = [i];
        for (let j = 1; j <= n; j++) {
            atual[j] = Math.min(
                anterior[j] + 1,
                atual[j - 1] + 1,
                anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
            );
        }
        anterior = atual;
    }
    return anterior[n];
}

function nfJaroWinkler(a, b) {
    if (a === b) return 1;
    const m = a.length, n = b.length;
    if (!m || !n) return 0;
    const alcance = Math.max(0, Math.floor(Math.max(m, n) / 2) - 1);
    const aMatch = new Array(m).fill(false);
    const bMatch = new Array(n).fill(false);
    let matches = 0;
    for (let i = 0; i < m; i++) {
        const ini = Math.max(0, i - alcance);
        const fim = Math.min(n - 1, i + alcance);
        for (let j = ini; j <= fim; j++) {
            if (bMatch[j] || a[i] !== b[j]) continue;
            aMatch[i] = bMatch[j] = true;
            matches++;
            break;
        }
    }
    if (!matches) return 0;
    let transposicoes = 0;
    let k = 0;
    for (let i = 0; i < m; i++) {
        if (!aMatch[i]) continue;
        while (!bMatch[k]) k++;
        if (a[i] !== b[k]) transposicoes++;
        k++;
    }
    const jaro = (matches / m + matches / n + (matches - transposicoes / 2) / matches) / 3;
    let prefixo = 0;
    while (prefixo < 4 && a[prefixo] === b[prefixo]) prefixo++;
    return jaro + prefixo * 0.1 * (1 - jaro);
}

function nfDice(a, b) {
    const A = new Set(a);
    const B = new Set(b);
    if (!A.size || !B.size) return 0;
    let inter = 0;
    A.forEach(v => { if (B.has(v)) inter++; });
    return (2 * inter) / (A.size + B.size);
}

function nfTrigramas(texto) {
    const limpo = ` ${nfNormalizarTexto(texto)} `;
    const set = [];
    for (let i = 0; i < limpo.length - 2; i++) set.push(limpo.slice(i, i + 3));
    return set;
}

function nfContencao(a, b) {
    const A = new Set(a);
    const B = new Set(b);
    if (!A.size || !B.size) return 0;
    let inter = 0;
    A.forEach(v => { if (B.has(v)) inter++; });
    return inter / Math.min(A.size, B.size);
}

function nfFamiliaUnidade(un) {
    if (window.EstoqueDB && typeof EstoqueDB.familiaUnidade === 'function') {
        return EstoqueDB.familiaUnidade(un);
    }
    const u = String(un || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (['UN', 'UND', 'UNID', 'UNIDADE', 'PC', 'PÇ', 'PECA', 'PEÇA', 'PAR'].includes(u)) return 'UN';
    if (['MT', 'M', 'METRO', 'M2', 'M3'].includes(u)) return 'MT';
    if (['CX', 'CAIXA'].includes(u)) return 'CX';
    if (['PCT', 'PACOTE'].includes(u)) return 'PCT';
    if (['RL', 'ROLO'].includes(u)) return 'RL';
    if (['LT', 'L', 'LITRO', 'ML', 'MILILITRO'].includes(u)) return 'LT';
    if (['KG', 'G', 'GR', 'GRAMA', 'QUILO', 'QUILOGRAMA'].includes(u)) return 'KG';
    return u;
}

/* ------------------------------------------------------------
 * Atributos numéricos com unidade (especificações)
 * Converte as medidas para uma base comum por tipo, permitindo comparar
 * "3/4" com "19mm", "15L" com "15 litros" e "2,5mm²" com "2,5mm":
 *   comprimento/diâmetro -> mm (mm, cm, m, polegada e fração)
 *   volume              -> ml (l, lt, litro, ml, m³)
 *   massa               -> g  (kg, g, grama)
 *   área                -> m²
 * Frações (3/4, 1/2) são polegadas por convenção da construção civil.
 * ------------------------------------------------------------ */
const NF_ATRIBUTOS_UNIDADES = {
    mm: ['comprimento', 1], milimetro: ['comprimento', 1], milimetros: ['comprimento', 1], mm2: ['comprimento', 1],
    cm: ['comprimento', 10], cm2: ['comprimento', 10], centimetro: ['comprimento', 10], centimetros: ['comprimento', 10],
    m: ['comprimento', 1000], metro: ['comprimento', 1000], metros: ['comprimento', 1000],
    m2: ['area', 1], m3: ['volume', 1000000],
    pol: ['comprimento', 25.4], polegada: ['comprimento', 25.4], polegadas: ['comprimento', 25.4],
    l: ['volume', 1000], lt: ['volume', 1000], litro: ['volume', 1000], litros: ['volume', 1000], ml: ['volume', 1],
    kg: ['massa', 1000], kgs: ['massa', 1000], g: ['massa', 1], gr: ['massa', 1], grama: ['massa', 1], gramas: ['massa', 1],
    w: ['potencia', 1], kw: ['potencia', 1000], v: ['tensao', 1], a: ['corrente', 1]
};

function nfValorAtributo(bruto) {
    let texto = String(bruto == null ? '' : bruto).trim();
    if (texto.includes(',')) texto = texto.replace(/\./g, '').replace(',', '.');
    const n = parseFloat(texto);
    return Number.isFinite(n) ? n : null;
}

function nfExtrairAtributos(texto) {
    const base = String(texto || '')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[\u00d7]/g, 'x');
    // "de 4 a 32mm" é faixa, não 4 ampères.
    let trabalho = base.replace(/(\d+(?:[.,]\d+)?)\s*a\s*(?=\d)/g, '$1 ');
    const attrs = [];
    const adicionar = (tipo, valorBase, rotulo) => {
        if (valorBase == null || !Number.isFinite(valorBase) || valorBase <= 0) return;
        attrs.push({ tipo, valor: Math.round(valorBase * 1000) / 1000, rotulo });
    };
    const consumir = (re, tratar) => {
        trabalho = trabalho.replace(re, (...args) => {
            tratar(args);
            return ' ';
        });
    };

    // 1) frações antes de qualquer número solto: "3/4" = 0,75 polegada
    consumir(/(\d+)\s*\/\s*(\d+)\s*(?:"|(?:pol|polegadas?|polegada)\b)?/g, args => {
        const numerador = Number(args[1]);
        const denominador = Number(args[2]);
        if (!numerador || !denominador) return;
        adicionar('comprimento', (numerador / denominador) * 25.4, args[1] + '/' + args[2]);
    });

    // 2) dimensões "35x12cm", "2,5x200mm"
    consumir(/(?<![\d/.,])(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)\s*(mm2?|cm2?|m3|m2|kg|ml|pol|polegadas?|polegada|mm|cm|metros?|metro|m|lt|litros?|litro|l|gramas?|grama|gr|g|kw|w|v|a)\b/g, args => {
        const un = NF_ATRIBUTOS_UNIDADES[args[3]];
        if (!un) return;
        [args[1], args[2]].forEach(n => {
            const v = nfValorAtributo(n);
            adicionar(un[0], v == null ? null : v * un[1], n + ' ' + String(args[3]).toUpperCase());
        });
    });

    // 3) número + unidade
    consumir(/(\d+(?:[.,]\d+)?)\s*("|(?:mm2?|cm2?|m3|m2|kg|ml|pol|polegadas?|polegada|mm|cm|metros?|metro|m|lt|litros?|litro|l|gramas?|grama|gr|g|kw|w|v|a)\b)/g, args => {
        const chave = args[2] === '"' ? 'pol' : args[2];
        const un = NF_ATRIBUTOS_UNIDADES[chave];
        if (!un) return;
        const v = nfValorAtributo(args[1]);
        adicionar(un[0], v == null ? null : v * un[1], args[1] + ' ' + String(args[2]).toUpperCase());
    });

    return attrs;
}

function nfAtributosCompativeis(a, b) {
    if (a === b) return true;
    const maior = Math.max(Math.abs(a), Math.abs(b));
    const tolerancia = Math.max(0.01, maior * 0.02);
    return Math.abs(a - b) <= tolerancia;
}

/* Compara os atributos por tipo. Veto apenas quando há divergência MÚTUA:
 * existe valor na nota ausente no cadastro E valor no cadastro ausente na
 * nota. Assim um rolo de 100m no cadastro não invalida um cabo de 2,5mm.
 * Retorna { similaridade 0..1, conflitos[] }. */
function nfCompararAtributos(attrsA, attrsB) {
    const tipos = new Set([...attrsA.map(a => a.tipo), ...attrsB.map(b => b.tipo)]);
    if (!tipos.size) return { similaridade: 0.5, conflitos: [] };
    let soma = 0;
    let total = 0;
    const conflitos = [];
    tipos.forEach(tipo => {
        const A = attrsA.filter(a => a.tipo === tipo);
        const B = attrsB.filter(b => b.tipo === tipo);
        total++;
        if (!A.length || !B.length) {
            // Só um lado informou a medida: neutro (não confirma nem veta).
            soma += 0.5;
            return;
        }
        const sobraA = A.filter(a => !B.some(b => nfAtributosCompativeis(a.valor, b.valor)));
        const sobraB = B.filter(b => !A.some(a => nfAtributosCompativeis(a.valor, b.valor)));
        if (sobraA.length && sobraB.length) {
            soma += 0;
            const rotular = lado => lado.map(x => x.rotulo).join(' / ');
            conflitos.push(`${tipo}: nota ${rotular(sobraA)} × cadastro ${rotular(sobraB)}`);
        } else if (!sobraA.length && !sobraB.length) {
            soma += 1;
        } else {
            // Um lado tem medida extra (comum em cadastro com embalagem/marca).
            soma += 0.75;
        }
    });
    return { similaridade: soma / total, conflitos };
}

/* Pesos da comparação (somam 1,00). Justificativa:
 *  - tokens (0,30) é o sinal mais confiável de "qual produto é";
 *  - especificações (0,15) validam medida/diâmetro/volume;
 *  - forma do texto (lev+jw+trigramas = 0,32) tolera OCR/abreviação;
 *  - contenção (0,10) ajuda nota curta contra cadastro detalhado;
 *  - unidade (0,08) e preço (0,05) só desempatam: preço nunca compensa
 *    descrição fraca nem gera vínculo sozinho. */
const NF_PESOS_COMPARACAO = {
    lev: 0.12,
    jw: 0.10,
    tokens: 0.30,
    trigramas: 0.10,
    contencao: 0.10,
    espec: 0.15,
    unidade: 0.08,
    preco: 0.05
};

/* Preço 0..1. Abaixo de 30% de razão há penalidade real (não neutro). */
function nfPontuarPreco(valorNota, valorMaterial) {
    const a = Number(valorNota) || 0;
    const b = Number(valorMaterial) || 0;
    if (!(a > 0 && b > 0)) return 0.5;
    const razao = Math.min(a, b) / Math.max(a, b);
    if (razao >= 0.8) return 1;
    if (razao >= 0.55) return 0.65;
    if (razao >= 0.3) return 0.35;
    return 0;
}

/* Aplica os vetos ao score final. Especificação divergente limita a 0,35 e
 * unidade incompatível limita a 0,40 — nenhum dos dois permite auto-vínculo
 * nem sugestão forte. */
function nfScoreComVetos(score, vetos) {
    let limite = 1;
    (vetos || []).forEach(veto => {
        if (veto.tipo === 'especificacao') limite = Math.min(limite, 0.35);
        if (veto.tipo === 'unidade') limite = Math.min(limite, 0.40);
    });
    return Math.max(0, Math.min(limite, nfArredondar(score)));
}

function nfScoreItem(linha, material) {
    const a = nfNormalizarTexto(linha && linha.desc);
    const b = nfNormalizarTexto(material && material.desc);
    const motivos = [];
    const vetos = [];
    if (!a || !b) return { score: 0, motivos: ['descrição ausente'], vetos };

    const unA = nfFamiliaUnidade(linha.un);
    const unB = nfFamiliaUnidade(material.un);
    const unidadeCompat = !unA || !unB ? null : unA === unB;
    if (unidadeCompat === false) {
        vetos.push({ tipo: 'unidade', texto: `unidade incompatível: nota ${linha.un} × cadastro ${material.un}` });
    }

    const attrsA = nfExtrairAtributos(linha.desc);
    const attrsB = nfExtrairAtributos(material.desc);
    const comparacao = nfCompararAtributos(attrsA, attrsB);
    if (comparacao.conflitos.length) {
        vetos.push({ tipo: 'especificacao', texto: 'especificação divergente — ' + comparacao.conflitos.join('; ') });
    }

    if (a === b) {
        if (vetos.length) {
            return { score: nfScoreComVetos(0.99, vetos), motivos: ['descrição idêntica', ...vetos.map(v => v.texto)], vetos };
        }
        return { score: 1, motivos: ['descrição idêntica'], vetos: [] };
    }

    const maxLen = Math.max(a.length, b.length, 1);
    const lev = 1 - (nfLevenshtein(a, b) / maxLen);
    const jw = nfJaroWinkler(a, b);
    const tokA = nfTokensRelevantes(linha.desc);
    const tokB = nfTokensRelevantes(material.desc);
    const diceTok = nfDice(tokA, tokB);
    const diceTri = nfDice(nfTrigramas(a), nfTrigramas(b));
    const cont = nfContencao(tokA, tokB);
    // Sem medida em nenhum dos lados, a especificação é neutra (0,5) e não
    // pode dar vantagem arbitrária a um candidato.
    const espec = (attrsA.length || attrsB.length) ? comparacao.similaridade : 0.5;
    const unidade = unidadeCompat === null ? 0.5 : (unidadeCompat ? 1 : 0);
    const preco = nfPontuarPreco(linha.valorUnitario, material.precoUnitario);
    const pesos = NF_PESOS_COMPARACAO;

    let score = (lev * pesos.lev)
        + (jw * pesos.jw)
        + (diceTok * pesos.tokens)
        + (diceTri * pesos.trigramas)
        + (cont * pesos.contencao)
        + (espec * pesos.espec)
        + (unidade * pesos.unidade)
        + (preco * pesos.preco);

    // A nota pode ser o núcleo do cadastro (marca/embalagem a mais). Só eleva
    // com >= 3 tokens REAIS da nota, sem veto e com unidade compatível.
    const tokensB = new Set(tokB);
    const notaContida = tokA.length >= 3 && tokA.every(t => tokensB.has(t));
    let elevado = false;
    if (notaContida && !vetos.length) {
        const teto = 0.93 - Math.min(0.03, Math.max(0, tokB.length - tokA.length) * 0.005);
        if (score < teto) {
            score = teto;
            elevado = true;
        }
    }

    // Uma descrição com um único token real ("PARAFUSO", "TUBO", "TINTA")
    // não identifica produto: limita a confiança para não sugerir qualquer
    // item da mesma família. Fica abaixo do limiar de sugestão (0,60).
    if (tokA.length <= 1 && tokB.length > tokA.length) {
        score = Math.min(score, 0.55);
    }

    if (!vetos.length) {
        if (lev > 0.75) motivos.push('descrição muito parecida');
        else if (jw > 0.75) motivos.push('sequência de caracteres parecida');
        if (diceTok > 0.55) motivos.push('palavras em comum');
        if (diceTri > 0.5) motivos.push('estrutura textual próxima');
        if (espec > 0.8 && attrsA.length) motivos.push('medidas/especificações coincidem');
        if (unidadeCompat === true) motivos.push('unidade compatível');
        if (preco > 0.65 && Number(linha.valorUnitario) > 0 && Number(material.precoUnitario) > 0) motivos.push('preço compatível');
        if (elevado) motivos.push('descrição da nota contida no cadastro');
    } else {
        vetos.forEach(veto => motivos.push(veto.texto));
        motivos.push('vínculo bloqueado por incompatibilidade');
    }

    return { score: nfScoreComVetos(score, vetos), motivos, vetos };
}

/* ------------------------------------------------------------
 * Leitura de arquivos
 * ------------------------------------------------------------ */
function abrirSeletorNotaFiscal() {
    const input = nfEl('nfFile');
    if (input) input.click();
}

function arrastarSobreNotaFiscal(evento) {
    evento.preventDefault();
    evento.currentTarget.classList.add('nf-drop-over');
}
function sairArrasteNotaFiscal(evento) {
    evento.currentTarget.classList.remove('nf-drop-over');
}
function soltarArquivoNotaFiscal(evento) {
    evento.preventDefault();
    evento.currentTarget.classList.remove('nf-drop-over');
    const arquivos = evento.dataTransfer && evento.dataTransfer.files ? Array.from(evento.dataTransfer.files) : [];
    if (arquivos.length) processarArquivosNotaFiscal(arquivos);
}

async function lidarArquivoNotaFiscal(evento) {
    const input = evento.target;
    const arquivos = input.files ? Array.from(input.files) : [];
    input.value = '';
    if (arquivos.length) await processarArquivosNotaFiscal(arquivos);
}

function nfLerTexto(arquivo) {
    return new Promise((resolve, reject) => {
        const leitor = new FileReader();
        leitor.onload = () => resolve(String(leitor.result || ''));
        leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
        leitor.readAsText(arquivo, 'utf-8');
    });
}

function nfLerBuffer(arquivo) {
    return new Promise((resolve, reject) => {
        const leitor = new FileReader();
        leitor.onload = () => resolve(leitor.result);
        leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
        leitor.readAsArrayBuffer(arquivo);
    });
}

async function nfCarregarScript(id, urls, verificador) {
    if (verificador()) return;
    if (NotaFiscalEstado.scripts[id]) return NotaFiscalEstado.scripts[id];
    NotaFiscalEstado.scripts[id] = (async () => {
        let ultimoErro = null;
        for (const url of urls) {
            try {
                await new Promise((resolve, reject) => {
                    const script = document.createElement('script');
                    script.src = url;
                    script.async = true;
                    script.onload = resolve;
                    script.onerror = () => reject(new Error('Falha ao carregar ' + url));
                    document.head.appendChild(script);
                });
                if (verificador()) return;
            } catch (e) {
                ultimoErro = e;
            }
        }
        throw ultimoErro || new Error('Biblioteca indisponível.');
    })();
    return NotaFiscalEstado.scripts[id];
}

async function nfCarregarPdfJs() {
    await nfCarregarScript('pdfjs', [
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
        'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js'
    ], () => !!window.pdfjsLib);
    if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }
}

async function nfCarregarTesseract() {
    await nfCarregarScript('tesseract', [
        'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
        'https://unpkg.com/tesseract.js@5/dist/tesseract.min.js'
    ], () => !!window.Tesseract);
}

async function nfOcr(entrada, rotulo = 'lendo imagem') {
    await nfCarregarTesseract();
    if (!window.Tesseract) throw new Error('OCR indisponível neste navegador/rede.');
    nfMostrarProgresso(`Carregando OCR e processando ${rotulo}...`, 12);
    const worker = await window.Tesseract.createWorker('por', 1, {
        logger: m => {
            if (m && m.status === 'recognizing text') {
                nfMostrarProgresso(`OCR: ${rotulo} (${Math.round((m.progress || 0) * 100)}%)`, 12 + (m.progress || 0) * 80);
            }
        }
    });
    try {
        const resultado = await worker.recognize(entrada);
        return (resultado && resultado.data && resultado.data.text) || '';
    } finally {
        try { await worker.terminate(); } catch (_) {}
    }
}

async function nfProcessarPdf(arquivo) {
    await nfCarregarPdfJs();
    const buffer = await nfLerBuffer(arquivo);
    const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
    const partes = [];
    for (let numero = 1; numero <= pdf.numPages; numero++) {
        nfMostrarProgresso(`Lendo PDF: página ${numero} de ${pdf.numPages}...`, 10 + (numero / pdf.numPages) * 55);
        const pagina = await pdf.getPage(numero);
        const conteudo = await pagina.getTextContent();
        const itens = (conteudo.items || []).filter(i => i && String(i.str || '').trim());
        const grupos = new Map();
        itens.forEach(item => {
            const y = Math.round((item.transform && item.transform[5] ? item.transform[5] : 0) / 3) * 3;
            if (!grupos.has(y)) grupos.set(y, []);
            grupos.get(y).push(item);
        });
        const linhas = [...grupos.entries()]
            .sort((a, b) => b[0] - a[0])
            .map(([, lista]) => lista
                .sort((a, b) => (a.transform && a.transform[4] ? a.transform[4] : 0) - (b.transform && b.transform[4] ? b.transform[4] : 0))
                .map(i => String(i.str || '').trim())
                .join(' ')
                .replace(/\s+/g, ' ')
                .trim())
            .filter(Boolean);

        let textoPagina = linhas.join('\n');
        if (textoPagina.replace(/\s/g, '').length < 40) {
            const viewport = pagina.getViewport({ scale: 2 });
            const canvas = document.createElement('canvas');
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            await pagina.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
            textoPagina = await nfOcr(canvas, `página ${numero}`);
        }
        partes.push(textoPagina);
    }
    return partes.join('\n');
}

function nfExtrairMetaTexto(texto) {
    const meta = {};
    const chave = (texto.match(/\b\d{44}\b/) || [])[0];
    if (chave) meta.chave = chave;
    const documento = texto.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/);
    if (documento) meta.documento = documento[0].replace(/[^\d]/g, '');
    const numero = texto.match(/(?:NF-?E?|NOTA\s+FISCAL|OR[CÇ]AMENTO|PROPOSTA|PEDIDO(?:\s+DE\s+COMPRA)?)\s*(?:N[ºO°.]*)?\s*(\d{1,9})/i);
    if (numero) meta.numero = numero[1];
    const emissao = texto.match(/(?:DATA\s+DE\s+EMISS[ÃA]O|EMISS[ÃA]O)[^\d]*(\d{2}[\/.-]\d{2}[\/.-]\d{4})/i);
    if (emissao) meta.dataEmissao = emissao[1];
    const fornecedor = texto.match(/(?:RECEBEMOS\s+DE|EMITENTE|FORNECEDOR)\s*[:\-]?\s*([^\n]{3,80})/i);
    if (fornecedor) meta.fornecedor = fornecedor[1].trim();
    const total = texto.match(/(?:VALOR\s+TOTAL(?:\s+(?:DA\s+NOTA|GERAL|DO\s+OR[CÇ]AMENTO))?|TOTAL\s+GERAL|TOTAL\s+DO\s+OR[CÇ]AMENTO)[^\d]*([\d.,]+)/i);
    if (total) meta.totalDocumento = nfNumero(total[1]);
    // Origem do documento: a NF-e tem prioridade; orçamentos/propostas e pedidos
    // são registrados separadamente para o histórico de descrições originais.
    meta.origem = nfDetectarTipoDocumento(texto);
    meta.tipoDocumento = meta.origem;
    return meta;
}

/* ------------------------------------------------------------
 * Extração de linhas de itens (texto/PDF/OCR/CSV)
 * ------------------------------------------------------------ */
function nfUnidadeNaLinha(linha) {
    const re = new RegExp(`\\b(${NF_UNIDADES.map(u => u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi');
    // Usa a ÚLTIMA unidade da linha: descrições podem conter palavras como
    // "CAIXA", "METRO" etc. antes da coluna real de unidade.
    const ocorrencias = [...String(linha || '').matchAll(re)];
    const m = ocorrencias[ocorrencias.length - 1];
    return m ? { unidade: m[0].toUpperCase(), indice: m.index, tamanho: m[0].length } : null;
}

function nfExtrairNumeros(texto) {
    const re = /-?\d{1,3}(?:\.\d{3})*,\d{2,4}|-?\d+(?:[.,]\d+)?/g;
    return [...String(texto || '').matchAll(re)].map(m => m[0]);
}

function nfLimparDescricao(texto) {
    let desc = String(texto || '')
        .replace(/\s+/g, ' ')
        // Remove item/código numérico do início (inclusive quando vêm em sequência).
        .replace(/^(?:[\d.\-/]+\s+)+/, '')
        .replace(/\s+\d{6,}\s*$/g, '')
        .replace(/\s+\d{3,4}\s*$/g, '')
        .trim();
    desc = desc.replace(/^[-–—:;,.]+|[-–—:;,.]+$/g, '').trim();
    return desc;
}

function nfLinhaSemUnidadeAvancada(texto) {
    const tokens = String(texto || '').match(/\S+/g) || [];
    if (tokens.length < 4) return null;
    let inicio = 0;
    let codigo = '';
    if (/^\d{1,5}$/.test(tokens[0])) {
        inicio = 1;
        if (inicio < tokens.length && /^\d{1,12}$/.test(tokens[inicio])) {
            codigo = tokens[inicio];
            inicio++;
        }
    }
    let fimDescricao = -1;
    for (let i = tokens.length - 1; i >= inicio; i--) {
        if (/[A-Za-zÀ-ÿ]/.test(tokens[i])) { fimDescricao = i; break; }
    }
    if (fimDescricao < inicio) return null;
    const sufixo = tokens.slice(fimDescricao + 1);
    if (!sufixo.length) return null;

    const numeros = [];
    sufixo.forEach(t => {
        if (/%$/.test(t)) return;
        if (/^-?\d{1,3}(?:\.\d{3})*,\d{2,4}$|^-?\d+(?:[.,]\d+)?$/.test(t)) {
            numeros.push({ texto: t, valor: nfNumero(t) });
        }
    });
    if (numeros.length < 2) return null;

    // O primeiro número após a descrição costuma ser a quantidade; códigos
    // fiscais (CFOP 5102/6102) e NCM de 8 dígitos são descartados como qtd.
    let quantidade = 0;
    let indiceQtd = -1;
    for (let i = 0; i < numeros.length - 1; i++) {
        const n = numeros[i];
        const bruto = n.texto.replace(/[.,]/g, '');
        if (/^\d{4}$/.test(bruto) && /^[567]/.test(bruto)) continue; // CFOP
        if (/^\d{8}$/.test(bruto)) continue; // NCM
        if (n.valor > 0 && n.valor < 1000000) { quantidade = n.valor; indiceQtd = i; break; }
    }
    if (!(quantidade > 0)) return null;

    // Total: último valor monetário (com vírgula/ponto decimal) ou último número.
    let total = 0;
    let indiceTotal = -1;
    for (let i = numeros.length - 1; i > indiceQtd; i--) {
        const bruto = numeros[i].texto;
        if (/,|\.[0-9]{2}$/.test(bruto)) { total = numeros[i].valor; indiceTotal = i; break; }
    }
    if (!(total > 0)) return null;

    // Valor unitário: se houver dois valores monetários antes do total, usa o
    // primeiro; senão deriva do total ÷ quantidade.
    let valorUnitario = 0;
    const monetarios = numeros.slice(indiceQtd + 1, indiceTotal).filter(n => /,|\.[0-9]{2}$/.test(n.texto));
    if (monetarios.length >= 1 && monetarios[0].valor > 0) valorUnitario = monetarios[0].valor;
    if (!valorUnitario) valorUnitario = total / quantidade;

    const descricao = nfLimparDescricao(tokens.slice(inicio, fimDescricao + 1).join(' '));
    if (!descricao || descricao.length < 3) return null;
    const totalCalculado = quantidade * valorUnitario;
    return {
        desc: descricao,
        qtd: nfArredondar(quantidade),
        un: '',
        valorUnitario: nfArredondar(valorUnitario),
        total: nfArredondar(total),
        codigo,
        inconsistente: total > 0 && Math.abs(totalCalculado - total) > Math.max(0.05, total * 0.12),
        bruto: texto
    };
}

function nfLinhaParaItem(linha, acumulado = '') {
    const texto = `${acumulado} ${linha}`.replace(/\s+/g, ' ').trim();
    const unInfo = nfUnidadeNaLinha(texto);
    let descricao = '';
    let quantidade = 0;
    let valorUnitario = 0;
    let total = 0;
    let unidade = unInfo ? unInfo.unidade : '';
    let numerosAntes = [];
    let numerosDepois = [];

    if (unInfo) {
        const antes = texto.slice(0, unInfo.indice).trim();
        const depois = texto.slice(unInfo.indice + unInfo.tamanho).trim();
        numerosAntes = nfExtrairNumeros(antes).map(nfNumero);
        numerosDepois = nfExtrairNumeros(depois).map(nfNumero).filter(Number.isFinite);

        // Formatos comuns:
        //   DESCRIÇÃO  UN  10  5,00  50,00   (qtd, preço, total)
        //   DESCRIÇÃO  100  MT  1,80  180,00 (qtd antes da unidade)
        //   DESCRIÇÃO  UN  5,00  50,00       (preço, total)
        if (numerosDepois.length >= 3) {
            quantidade = numerosDepois[0];
            valorUnitario = numerosDepois[1];
            total = numerosDepois[numerosDepois.length - 1];
            descricao = nfLimparDescricao(antes);
        } else if (numerosDepois.length === 2) {
            if (numerosAntes.length) {
                quantidade = numerosAntes[numerosAntes.length - 1];
                valorUnitario = numerosDepois[0];
                total = numerosDepois[1];
                descricao = nfLimparDescricao(nfRemoverUltimoNumero(antes));
            } else {
                quantidade = numerosDepois[0];
                total = numerosDepois[1];
                valorUnitario = quantidade ? total / quantidade : 0;
                descricao = nfLimparDescricao(antes);
            }
        } else if (numerosDepois.length === 1 && numerosAntes.length >= 2) {
            const qtd = numerosAntes[numerosAntes.length - 2];
            const preco = numerosAntes[numerosAntes.length - 1];
            const totalLido = numerosDepois[0];
            if (qtd > 0 && preco > 0 && Math.abs(qtd * preco - totalLido) <= Math.max(0.05, totalLido * 0.12)) {
                quantidade = qtd;
                valorUnitario = preco;
                total = totalLido;
                descricao = nfLimparDescricao(nfRemoverUltimosNumeros(antes, 2));
            }
        }
    } else {
        // Orçamentos/DANFEs sem coluna de unidade: usa a estrutura
        // item + código + descrição + quantidade + códigos fiscais + total.
        const avancado = nfLinhaSemUnidadeAvancada(texto);
        if (avancado) return avancado;

        // Fallback final: usa os 3 últimos números e só aceita se o total
        // for compatível com quantidade × preço.
        const numsTexto = nfExtrairNumeros(texto);
        if (numsTexto.length >= 3) {
            const numeros = numsTexto.map(nfNumero);
            const q = numeros[numeros.length - 3];
            const p = numeros[numeros.length - 2];
            const t = numeros[numeros.length - 1];
            if (q > 0 && p >= 0 && t > 0 && Math.abs(q * p - t) <= Math.max(0.05, t * 0.10)) {
                quantidade = q;
                valorUnitario = p;
                total = t;
                const pos = texto.lastIndexOf(numsTexto[numsTexto.length - 3]);
                descricao = nfLimparDescricao(texto.slice(0, pos));
            }
        }
    }

    if (!descricao || descricao.length < 3 || !(quantidade > 0)) return null;
    if (!valorUnitario && total && quantidade) valorUnitario = total / quantidade;
    // Se quantidade × preço divergir muito do total lido, mantém os dados para
    // revisão humana, mas sinaliza a inconsistência no objeto.
    const totalCalculado = quantidade * valorUnitario;
    const inconsistente = total > 0 && Math.abs(totalCalculado - total) > Math.max(0.05, total * 0.12);
    return {
        desc: descricao,
        qtd: nfArredondar(quantidade),
        un: unidade || '',
        valorUnitario: nfArredondar(valorUnitario),
        total: nfArredondar(total || totalCalculado),
        codigo: '',
        inconsistente,
        bruto: texto
    };
}

function nfRemoverUltimoNumero(texto) {
    const re = /-?\d{1,3}(?:\.\d{3})*,\d{2,4}|-?\d+(?:[.,]\d+)?/g;
    let ultimo = null;
    let m;
    while ((m = re.exec(texto))) ultimo = m;
    return ultimo ? (texto.slice(0, ultimo.index) + ' ' + texto.slice(ultimo.index + ultimo[0].length)).trim() : texto;
}

function nfRemoverUltimosNumeros(texto, quantidade) {
    let resultado = texto;
    for (let i = 0; i < quantidade; i++) resultado = nfRemoverUltimoNumero(resultado);
    return resultado;
}

/* ============================================================
 * CAMADA NOVA DE EXTRAÇÃO DE ITENS (pedidos, orçamentos e DANFE)
 * ------------------------------------------------------------
 * Isola a região de itens, reconhece cabeçalhos/colunas e devolve
 * descrição limpa + quantidades/valores + rastreabilidade da linha bruta.
 * ============================================================ */

function nfDetectarTipoDocumento(texto) {
    const up = String(texto || '').toUpperCase();
    if (/DANFE|DOCUMENTO AUXILIAR|NOTA\s+FISCAL|NF-?E|CHAVE\s+DE\s+ACESSO/.test(up) || /\b\d{44}\b/.test(up)) return 'nota_fiscal';
    if (/PEDIDO\s*(?:DE\s*COMPRA)?|ORDEM\s*DE\s*COMPRA/.test(up)) return 'pedido';
    if (/OR[CÇ]AMENTO|PROPOSTA|COTA[CÇ][AÃ]O/.test(up)) return 'orcamento';
    return 'documento';
}

function nfPrepararLinhaDocumento(linha) {
    let l = String(linha || '').replace(/\u00a0/g, ' ').replace(/[\u200b-\u200d]/g, '').trim();
    if (!l) return '';
    if (l.includes('\t')) return l.split('\t').map(p => p.replace(/\s+/g, ' ').trim()).join('\t').replace(/^\t+|\t+$/g, '');
    if (l.includes('|')) return l.replace(/\s*\|\s*/g, ' | ').trim();
    return l.replace(/\s+/g, ' ').trim();
}

function nfPrepararLinhasDocumento(texto) {
    let t = String(texto || '')
        .replace(/\r\n?/g, '\n')
        .replace(/\u00a0/g, ' ')
        .replace(/[\u200b-\u200d]/g, '');
    // Recompõe palavras hifenizadas no fim da linha (comum em PDF/OCR).
    t = t.replace(/[ \t]*-[ \t]*\n[ \t]*([a-zà-ÿ])/g, '$1');
    return t.split('\n')
        .map(nfPrepararLinhaDocumento)
        .filter(l => l && l.replace(/[-–—|.\s]/g, '').length > 1);
}

function nfDetectarSeparadorLinha(linha) {
    if ((String(linha).match(/\|/g) || []).length >= 1) return '|';
    if (String(linha).includes('\t')) return '\t';
    if ((String(linha).match(/;/g) || []).length >= 2) return ';';
    return null;
}

function nfSepararColunas(linha, separador) {
    let partes;
    if (separador === '\t') partes = String(linha).split(/\t+/);
    else if (separador === '|') partes = String(linha).split(/\s*\|\s*/);
    else partes = String(linha).split(/\s*;\s*/);
    partes = partes.map(p => String(p || '').replace(/^"|"$/g, '').trim());
    while (partes.length && !partes[0]) partes.shift();
    while (partes.length && !partes[partes.length - 1]) partes.pop();
    return partes;
}

function nfLinhaCabecalhoColunas(linha) {
    const up = nfNormalizarTexto(linha).toUpperCase();
    const temDesc = /(DESCRICAO|DESCRICAO DO PRODUTO|PRODUTO|DISCRIMINACAO|ESPECIFICACAO)/.test(up);
    const temQtd = /(QTD|QTDE|QUANTIDADE)/.test(up);
    const temValor = /(VALOR|PRECO|UNITARIO|TOTAL|VL\.?\s*UNIT)/.test(up);
    return temDesc && (temQtd || temValor);
}

function nfMapearColunasCabecalho(linha) {
    const separador = nfDetectarSeparadorLinha(linha);
    const partes = separador ? nfSepararColunas(linha, separador) : [linha];
    const cols = partes.map(p => nfNormalizarTexto(p));
    const achar = termos => cols.findIndex(c => termos.some(t => c === t || c.includes(t)));
    const semSeparador = !separador;
    const texto = cols[0] || '';
    const iDesc = semSeparador ? (/(descricao|produto|discriminacao|especificacao)/.test(texto) ? 0 : -1) : achar(['descricao', 'descricao do produto', 'produto', 'discriminacao', 'especificacao']);
    const iQtd = semSeparador ? (/(qtd|qtde|quantidade)/.test(texto) ? 0 : -1) : achar(['qtd', 'qtde', 'quantidade']);
    const iUn = semSeparador ? -1 : cols.findIndex(c => /^(un|und|unid|unidade|medida|un\.)$/.test(c));
    const iPreco = semSeparador ? (/(valor\s*unit|vl\.?\s*unit|vlr\s*unit|preco\s*unit|unitario)/.test(texto) ? 0 : -1) : achar(['valor unit', 'vl unit', 'vlr unit', 'preco unit', 'unitario']);
    const iTotal = semSeparador ? (/(valor\s*total|vl\.?\s*total|\btotal\b|\bsubtotal\b)/.test(texto) ? 0 : -1) : achar(['valor total', 'vl total', 'total']);
    const iCodigo = semSeparador ? (/(codigo|\bcod\b|\bitem\b)/.test(texto) ? 0 : -1) : achar(['codigo', 'cod', 'item']);
    const iDesconto = semSeparador ? (/(desconto|abatimento)/.test(texto) ? 0 : -1) : achar(['desconto', 'abatimento']);
    const iBase = semSeparador ? (/(base\s*de\s*calculo|\bbc\b|base\s*icms)/.test(texto) ? 0 : -1) : cols.findIndex(c => /(base|\bbc\b)/.test(c) && !/total/.test(c));
    const iAliq = semSeparador ? (/(aliquota|\baliq\b|\bicms\s*%)/.test(texto) ? 0 : -1) : achar(['aliquota', 'aliq']);
    const iTributo = semSeparador ? (/(vl\s*icms|valor\s*icms|\bicms\b|\bipi\b|\bpis\b|\bcofins\b)/.test(texto) ? 0 : -1) : achar(['vl icms', 'valor icms', 'icms', 'ipi', 'pis', 'cofins', 'tributo']);
    const temUnidade = semSeparador ? /(^|\s)(un|und|unid|unidade|medida)(\s|$)/.test(texto) : iUn >= 0;
    const papeis = cols.map((c, idx) => {
        if (idx === iDesc) return 'descricao';
        if (idx === iQtd) return 'quantidade';
        if (idx === iUn) return 'unidade';
        if (idx === iDesconto) return 'desconto';
        if (idx === iBase) return 'base';
        if (idx === iAliq) return 'aliquota';
        if (idx === iTributo) return 'tributo';
        if (idx === iPreco) return 'preco';
        if (idx === iTotal) return 'total';
        if (idx === iCodigo) return 'codigo';
        if (/total/.test(c)) return 'total';
        if (/unit|preco/.test(c)) return 'preco';
        if (/(icms|ipi|pis|cofins)/.test(c)) return 'tributo';
        return 'outro';
    });
    return {
        separador,
        partes,
        colunas: cols,
        papeis,
        iDesc, iQtd, iUn, iPreco, iTotal, iCodigo,
        iDesconto, iBase, iAliq, iTributo,
        temUnidade,
        temPreco: iPreco >= 0 || iTotal >= 0,
        temTotal: papeis.includes('total'),
        temDesconto: iDesconto >= 0,
        temTributo: papeis.some(p => ['tributo', 'base', 'aliquota'].includes(p)),
        qtdColunas: partes.length
    };
}

function nfLinhaFimRegiao(linha) {
    const up = nfNormalizarTexto(linha).toUpperCase();
    return /^(SUBTOTAL|TOTAL|VALOR\s+TOTAL|TOTAL\s+GERAL|DESCONTO|FRETE|BASE\s+DE\s+CALCULO|OBSERVA|CONDICOES\s+DE\s+PAGAMENTO|PAGAMENTO|ASSINATURA|TRANSPORTE|TRANSPORTADORA|DADOS\s+DO\s+TRANSPORTE|INFORMACOES\s+COMPLEMENTARES|DESTINATARIO|REMETENTE|RECEBEMOS|CHAVE\s+DE\s+ACESSO|PROTOCOLO)/.test(up);
}

function nfLinhaRuido(linha) {
    const up = nfNormalizarTexto(linha).toUpperCase();
    if (!up) return true;
    if (/^(DANFE|DOCUMENTO AUXILIAR|NOTA\s+FISCAL|NF-?E|OR[CÇ]AMENTO|PEDIDO|PROPOSTA|COTA[CÇ][AÃ]O|DADOS\s+DOS\s+PRODUTOS|DESTINAT|FORNECEDOR|CLIENTE|EMITENTE|REMETENTE|TRANSPORTADOR|TRANSPORTE|CONDICOES|PAGAMENTO|OBSERVA|CHAVE\s+DE\s+ACESSO|PROTOCOLO|NATUREZA|BASE\s+DE\s+CALCULO|VALOR\s+TOTAL|SUBTOTAL|TOTAL|DESCONTO|FRETE|PESO|ESPECIE|MARCA|INSCRICAO|TELEFONE|EMAIL|ENDERECO|MUNICIPIO|CEP|CNPJ|CPF|DATA|VALIDADE|RAZAO\s+SOCIAL|ASSINATURA)/.test(up)) return true;
    if (/(CNPJ|CPF|CEP|TELEFONE|FONE|E-?MAIL|@|RUA\s|AVENIDA|AV\.\s|TRAVESSA|RODOVIA|ALAMEDA|PRACA|BAIRRO|INSCRICAO\s+ESTADUAL|RAZAO\s+SOCIAL|\bLTDA\b)/.test(up)) return true;
    if (/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(up)) return true;
    if (/^R?\$?\s*-?\d{1,3}(?:\.\d{3})*(?:,\d{2,4})?$/.test(up)) return true;
    if (/^[\d\s.,/()-]+$/.test(up)) return true;
    return false;
}

function nfLimparDescricaoDocumento(texto) {
    let d = nfLimparDescricao(texto)
        .replace(/[|¦]/g, ' ')
        .replace(/^"+|"+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    d = d.replace(/^(?:ITEM|PRODUTO|DESCRICAO|DESCRIÇÃO)\s*[:\-]?\s*/i, '');
    return d.replace(/^[-–—:;,.]+|[-–—:;,.]+$/g, '').trim();
}

function nfAvaliarDescricaoLocal(texto) {
    const limpo = nfLimparDescricaoDocumento(texto);
    const up = nfNormalizarTexto(limpo).toUpperCase();
    const motivos = [];
    if (limpo.length < 3) motivos.push('descrição vazia ou curta demais');
    if (/(CNPJ|CPF|CEP|TELEFONE|EMAIL|ENDERECO|DESTINATARIO|FORNECEDOR|OR[CÇ]AMENTO|PEDIDO|DANFE|NOTA\s+FISCAL|DESCRICAO|QUANTIDADE|QTD|VALOR\s+TOTAL|SUBTOTAL|TOTAL)/.test(up)) motivos.push('contém rótulo de cabeçalho/coluna');
    if (/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b|\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/.test(limpo)) motivos.push('contém CNPJ/CPF');
    if (/\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/.test(limpo)) motivos.push('contém data');
    if (/R\$/.test(limpo) || !/[A-Za-zÀ-ÿ]{2,}/.test(limpo)) motivos.push('valor monetário isolado ou maioria numérica');
    return { confiavel: motivos.length === 0, motivos, textoLimpo: limpo };
}

function avaliarDescricaoOriginal(texto) {
    if (typeof EstoqueDB !== 'undefined' && EstoqueDB && typeof EstoqueDB.avaliarDescricaoOriginal === 'function') {
        return EstoqueDB.avaliarDescricaoOriginal(texto);
    }
    return nfAvaliarDescricaoLocal(texto);
}

/* ============================================================
 * MOTOR DE PREÇO UNITÁRIO
 * ------------------------------------------------------------
 * Classifica cada número por papel provável, monta combinações
 * (quantidade, unitário, total) e só aceita a que fecha
 * aritmeticamente. Tributos e alíquotas nunca viram preço.
 * ============================================================ */

function nfValorTokenNumerico(raw) {
    let s = String(raw || '').replace(/R\$/g, '').replace(/%/g, '').trim();
    if (!s) return 0;
    if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
    else if (s.includes(',')) s = s.replace(',', '.');
    else if (/^-?\d{1,3}(?:\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : 0;
}

function nfTokenizarNumeros(texto) {
    const s = String(texto || '');
    const re = /(?:R\$\s*)?-?\d{1,3}(?:\.\d{3})*(?:,\d{2,4})%?|-?\d+(?:[.,]\d+)?%?/g;
    const tokens = [];
    let m;
    while ((m = re.exec(s)) !== null) {
        const raw = m[0];
        const inicio = m.index;
        const fim = inicio + raw.length;
        if (/[A-Za-zÀ-ÿ]/.test(s[fim] || '')) continue;
        if (inicio > 0 && /[A-Za-zÀ-ÿ]/.test(s[inicio - 1] || '') && !/^R\$/.test(raw)) continue;
        const valor = nfValorTokenNumerico(raw);
        if (!Number.isFinite(valor)) continue;
        const limpo = raw.replace(/R\$/g, '').replace(/%/g, '').trim();
        let casas = 0;
        if (limpo.includes(',')) casas = (limpo.split(',')[1] || '').length;
        else if (/\.\d{1,2}$/.test(limpo) && !/^-?\d{1,3}(?:\.\d{3})+$/.test(limpo)) casas = limpo.split('.').pop().length;
        const digitos = limpo.replace(/[^\d]/g, '');
        const pct = /%/.test(raw) || /^\s*%/.test(s.slice(fim, fim + 3));
        const antes = s.slice(Math.max(0, inicio - 35), inicio).toUpperCase();
        const depois = s.slice(fim, fim + 18).toUpperCase();
        const contexto = `${antes} ${depois}`;
        let papel = 'numero';
        if (pct || /\b(ALIQ|ALIQUOTA)\b/.test(contexto)) papel = 'aliquota';
        else if (/\b(DESCONTO|ABATIMENTO)\b/.test(contexto)) papel = 'desconto';
        else if (/\b(BC|BASE)\b/.test(contexto) && !/\bTOTAL\b/.test(contexto)) papel = 'base';
        else if (/\b(ICMS|IPI|PIS|COFINS|TRIB|TRIBUTO)\b/.test(contexto) && !/\b(UNIT|PRECO)\b/.test(contexto)) papel = 'tributo';
        else if (digitos.length >= 6 && casas === 0) papel = 'codigo';
        else if (casas === 2) papel = 'monetario';
        else if (casas === 0 && valor >= 0 && valor <= 100) papel = 'quantidade_ou_aliquota';
        tokens.push({ raw, valor, inicio, fim, casas, digitos, pct, papel, ordem: tokens.length });
    }
    return tokens;
}

function nfTokensDeColunas(partes, header) {
    const tokens = [];
    partes.forEach((parte, indice) => {
        const lista = nfTokenizarNumeros(parte);
        if (!lista.length) return;
        const token = lista[0];
        const papel = header && header.papeis ? header.papeis[indice] : null;
        if (papel && papel !== 'outro') token.papel = papel;
        token.coluna = indice;
        tokens.push(token);
    });
    return tokens;
}

function nfFechaAritmetica(qtd, unitario, total, desconto = 0) {
    if (!(qtd > 0) || !(unitario > 0) || !(total > 0)) return { ok: false, diff: Infinity, tolerancia: 0 };
    const bruto = qtd * unitario;
    const diff = Math.abs(bruto - desconto - total);
    const tolerancia = 0.02 + 0.01 * Math.max(Math.abs(total), Math.abs(bruto));
    return { ok: diff <= tolerancia, diff, tolerancia };
}

function nfPapelProibidoPreco(token) {
    return !!token && ['codigo', 'tributo', 'base', 'aliquota', 'desconto', 'descricao', 'unidade'].includes(token.papel);
}

function nfResolverPrecoItem(item, texto, header, tokensFornecidos) {
    if (!item) return null;
    if (item.semPreco) {
        return {
            ...item,
            valorUnitario: 0,
            total: 0,
            valorTotal: 0,
            precisaRevisao: true,
            motivoPreco: 'preco_ausente',
            confiancaPreco: 0.1,
            confiancaTotal: 0.1,
            motivosPreco: ['preço ausente no documento; informe o valor unitário']
        };
    }
    const tokens = (tokensFornecidos && tokensFornecidos.length)
        ? tokensFornecidos.slice()
        : nfTokenizarNumeros(texto);
    const monetaarios = tokens.filter(t => !['codigo', 'aliquota', 'base', 'tributo', 'desconto', 'descricao', 'unidade'].includes(t.papel));
    const qtdAtual = Number(item.qtd) || 0;
    const unitAtual = Number(item.valorUnitario) || 0;
    const totalAtual = Number(item.total) || 0;
    const atual = (qtdAtual > 0 && unitAtual > 0 && totalAtual > 0) ? nfFechaAritmetica(qtdAtual, unitAtual, totalAtual) : { ok: false };

    // Sem nenhum número monetário suficiente: mantém quantidade e sinaliza preço ausente.
    if (tokens.length < 2 || monetaarios.length < 2) {
        return {
            ...item,
            valorUnitario: unitAtual > 0 ? unitAtual : 0,
            total: totalAtual > 0 ? totalAtual : 0,
            valorTotal: totalAtual > 0 ? totalAtual : 0,
            precisaRevisao: true,
            motivoPreco: 'preco_ausente',
            confiancaPreco: 0.1,
            confiancaTotal: totalAtual > 0 ? 0.4 : 0.1,
            motivosPreco: ['preço ausente no documento; informe o valor unitário']
        };
    }

    let melhor = null;
    let segundo = null;
    const motivosRejeitados = [];
    const dinheiro = monetaarios.filter(t => t.valor > 0);

    for (let i = 0; i < dinheiro.length; i++) {
        const q = dinheiro[i];
        if (['preco', 'total', 'descricao', 'unidade'].includes(q.papel)) continue;
        for (let j = 0; j < dinheiro.length; j++) {
            if (j === i) continue;
            const u = dinheiro[j];
            if (nfPapelProibidoPreco(u)) continue;
            for (let k = 0; k < dinheiro.length; k++) {
                if (k === i || k === j) continue;
                const t = dinheiro[k];
                if (nfPapelProibidoPreco(t)) continue;
                if (!(q.valor > 0) || !(u.valor > 0) || !(t.valor > 0)) continue;
                let desconto = 0;
                let tokenDesconto = null;
                let valida = nfFechaAritmetica(q.valor, u.valor, t.valor);
                if (!valida.ok) {
                    const candidatosDesconto = tokens.filter(d =>
                        d !== q && d !== u && d !== t && d.valor > 0 &&
                        (d.papel === 'desconto' || (header && header.temDesconto && !nfPapelProibidoPreco(d)))
                    );
                    for (const d of candidatosDesconto) {
                        const teste = nfFechaAritmetica(q.valor, u.valor, t.valor, d.valor);
                        if (teste.ok) { valida = teste; desconto = d.valor; tokenDesconto = d; break; }
                    }
                }
                if (!valida.ok) continue;

                let score = 100 - (valida.diff / Math.max(valida.tolerancia, 0.01)) * 20;
                if (q.papel === 'quantidade' || q.papel === 'quantidade_ou_aliquota') score += 22;
                if (u.papel === 'preco') score += 28;
                if (t.papel === 'total') score += 28;
                if (q.papel === 'monetario') score += 3;
                if (q.valor <= 5 && q.ordem === 0) score -= 8;
                if (u.valor < t.valor) score += 3;
                if (q.casas === 0) score += 2;
                if (u.casas === 2) score += 2;
                if (t.casas === 2) score += 2;
                if (q.inicio < u.inicio && u.inicio < t.inicio) score += 6;
                if (u.ordem === q.ordem + 1) score += 5;
                if (t.ordem === u.ordem + 1) score += 4;
                if (atual.ok && qtdAtual === q.valor && unitAtual === u.valor && totalAtual === t.valor) score += 12;
                if (tokenDesconto) score += 4;
                const candidato = { q, u, t, desconto, tokenDesconto, score, diff: valida.diff, tolerancia: valida.tolerancia };
                if (!melhor || score > melhor.score) { segundo = melhor; melhor = candidato; }
                else if (!segundo || score > segundo.score) { segundo = candidato; }
            }
        }
    }

    if (melhor) {
        const ambiguo = segundo && (melhor.score - segundo.score < 3);
        const q = melhor.q.valor;
        const u = melhor.u.valor;
        const t = melhor.t.valor;
        const motivos = ['quantidade × unitário = total validado'];
        if (melhor.u.papel === 'preco') motivos.push('unitário veio da coluna de preço');
        if (melhor.t.papel === 'total') motivos.push('total veio da coluna de total');
        if (melhor.tokenDesconto) motivos.push('desconto considerado na conferência');
        if (header && header.temTributo) motivos.push('colunas de ICMS/BC/alíquota excluídas dos candidatos a preço');
        else if (tokens.some(t => ['tributo', 'base', 'aliquota'].includes(t.papel))) motivos.push('tokens de tributo/base/alíquota descartados');
        if (ambiguo) motivos.push('mais de uma combinação fechou; confirme o preço');
        return {
            ...item,
            qtd: nfArredondar(q),
            un: item.un || '',
            valorUnitario: nfArredondar(u),
            total: nfArredondar(t),
            valorTotal: nfArredondar(t),
            desconto: melhor.desconto ? nfArredondar(melhor.desconto) : (item.desconto || 0),
            precisaRevisao: !!ambiguo,
            motivoPreco: ambiguo ? 'ambiguidade' : '',
            confiancaPreco: ambiguo ? 0.55 : 0.96,
            confiancaTotal: ambiguo ? 0.6 : 0.96,
            motivosPreco: motivos
        };
    }

    // Nenhuma combinação fechou: nunca inventar unitário nem usar tributo.
    const totalToken = tokens.find(t => t.papel === 'total') ||
        tokens.slice().reverse().find(t => t.casas === 2 && !nfPapelProibidoPreco(t));
    const totalConfiavel = totalToken && totalToken.valor > 0 ? totalToken.valor : (item.total > 0 ? item.total : 0);
    return {
        ...item,
        valorUnitario: null,
        total: totalConfiavel ? nfArredondar(totalConfiavel) : 0,
        valorTotal: totalConfiavel ? nfArredondar(totalConfiavel) : 0,
        precisaRevisao: true,
        motivoPreco: 'aritmetica_inconsistente',
        confiancaPreco: 0.05,
        confiancaTotal: totalConfiavel ? 0.45 : 0.1,
        motivosPreco: [
            'aritmética inconsistente (qtd × unitário ≠ total); preço não definido',
            ...(tokens.some(t => ['tributo', 'base', 'aliquota'].includes(t.papel)) ? ['tokens de tributo/base/alíquota descartados'] : [])
        ]
    };
}

function nfFinalizarItemDocumento(item, linhaBruta, tipoDocumento) {
    if (!item) return null;
    const descricao = nfLimparDescricaoDocumento(item.desc || item.descricao || '');
    if (!descricao || descricao.length < 3 || !(Number(item.qtd) > 0)) return null;
    const avaliacao = avaliarDescricaoOriginal(descricao);
    const valorUnitario = item.valorUnitario == null ? null : nfArredondar(item.valorUnitario);
    const total = item.total == null
        ? (item.valorTotal == null ? 0 : nfArredondar(item.valorTotal))
        : nfArredondar(item.total);
    const semPreco = valorUnitario == null || !(valorUnitario > 0);
    const totalCalculado = valorUnitario != null ? item.qtd * valorUnitario : 0;
    const desconto = Math.max(0, Number(item.desconto) || 0);
    const inconsistente = total > 0 && valorUnitario != null && valorUnitario > 0 &&
        Math.abs(totalCalculado - desconto - total) > (0.02 + 0.01 * Math.max(total, totalCalculado));
    const motivosExtracao = [...avaliacao.motivos];
    if (avaliacao.confiavel && !semPreco) motivosExtracao.push('quantidade e valor reconhecidos');
    else if (avaliacao.confiavel) motivosExtracao.push('quantidade reconhecida; preço ausente ou não validado');
    const confianca = avaliacao.confiavel ? (semPreco ? 0.62 : (inconsistente ? 0.7 : 0.92)) : 0.1;
    const confiancaDescricao = avaliacao.confiavel ? 0.95 : 0.1;
    const confiancaQuantidade = item.qtd > 0 ? (Number.isInteger(item.qtd) ? 0.95 : 0.8) : 0;
    const confiancaPreco = item.confiancaPreco != null ? item.confiancaPreco : (valorUnitario > 0 ? 0.9 : 0.1);
    const confiancaTotal = item.confiancaTotal != null ? item.confiancaTotal : (total > 0 ? 0.85 : 0.1);
    const precisaRevisao = item.precisaRevisao === true || valorUnitario == null || inconsistente;
    const base = {
        desc: descricao,
        descricaoDocumento: descricao,
        qtd: nfArredondar(item.qtd),
        quantidade: nfArredondar(item.qtd),
        un: String(item.un || '').toUpperCase(),
        unidade: String(item.un || '').toUpperCase(),
        valorUnitario,
        valorTotal: total,
        total,
        desconto: nfArredondar(desconto),
        codigo: String(item.codigo || ''),
        linhaBruta: String(linhaBruta || '').replace(/\s+/g, ' ').trim().slice(0, 500),
        bruto: String(linhaBruta || '').replace(/\s+/g, ' ').trim().slice(0, 500),
        inconsistente,
        precisaRevisao,
        motivoPreco: item.motivoPreco || (precisaRevisao ? 'revisao_necessaria' : ''),
        confiancaDescricao,
        confiancaQuantidade,
        confiancaPreco,
        confiancaTotal,
        motivosPreco: Array.isArray(item.motivosPreco) ? item.motivosPreco : [],
        descOriginal: descricao,
        descricaoConfiavel: avaliacao.confiavel,
        motivosDescricao: avaliacao.motivos,
        confianca,
        motivos: motivosExtracao,
        tipoDocumento
    };
    return base;
}

function nfItemDelimitado(linha, header) {
    if (!header || !header.separador) return null;
    let partes = nfSepararColunas(linha, header.separador);
    if (!partes.length) return null;
    if (partes.length > header.qtdColunas && /^\d{1,5}$/.test(partes[0])) partes = partes.slice(1);
    if (partes.length < Math.min(2, header.qtdColunas)) return null;
    const valor = i => (i >= 0 && i < partes.length ? partes[i] : '');
    const descRaw = valor(header.iDesc) || partes[0] || '';
    if (!descRaw || nfLinhaRuido(descRaw) || nfLinhaCabecalhoColunas(descRaw)) return null;
    const qtd = header.iQtd >= 0 ? nfNumero(valor(header.iQtd)) : (header.iTotal >= 0 ? nfNumero(valor(header.iTotal)) : 0);
    if (!(qtd > 0)) return null;
    const preco = header.iPreco >= 0 ? nfNumero(valor(header.iPreco)) : 0;
    let total = header.iTotal >= 0 ? nfNumero(valor(header.iTotal)) : 0;
    if (!total && preco) total = qtd * preco;
    const item = {
        desc: descRaw,
        qtd,
        un: header.iUn >= 0 ? valor(header.iUn) : '',
        valorUnitario: preco || (total ? total / qtd : 0),
        total,
        semPreco: !header.temPreco && !header.temTotal,
        codigo: header.iCodigo >= 0 ? valor(header.iCodigo) : ''
    };
    return nfResolverPrecoItem(item, linha, header, nfTokensDeColunas(partes, header));
}

function nfItemSemPreco(texto, temUnidade) {
    let corpo = String(texto || '');
    let un = '';
    const unInfo = temUnidade ? nfUnidadeNaLinha(corpo) : null;
    if (unInfo) {
        un = unInfo.unidade;
        corpo = (corpo.slice(0, unInfo.indice) + ' ' + corpo.slice(unInfo.indice + unInfo.tamanho)).trim();
    }
    const tokens = corpo.match(/\S+/g) || [];
    let idx = -1;
    for (let i = tokens.length - 1; i >= 1; i--) {
        if (/^-?\d{1,3}(?:\.\d{3})*(?:,\d+)?$|^-?\d+(?:[.,]\d+)?$/.test(tokens[i])) { idx = i; break; }
    }
    if (idx < 1) return null;
    const qtd = nfNumero(tokens[idx]);
    if (!(qtd > 0)) return null;
    const desc = nfLimparDescricaoDocumento(tokens.slice(0, idx).join(' '));
    if (!desc || desc.length < 3) return null;
    return { desc, qtd, un, valorUnitario: 0, total: 0, codigo: '', semPreco: true };
}

function nfItemEspacado(linha, header, acumulado) {
    const texto = `${acumulado || ''} ${linha || ''}`.replace(/\s+/g, ' ').trim();
    if (!texto) return null;
    let item = null;
    if (header) {
        if (!header.temPreco && !header.temTotal) item = nfItemSemPreco(texto, header.temUnidade);
        else if (!header.temUnidade) item = nfLinhaSemUnidadeAvancada(texto) || nfLinhaParaItem(texto);
        else item = nfLinhaParaItem(texto);
    } else {
        item = nfLinhaParaItem(texto) || nfLinhaSemUnidadeAvancada(texto);
    }
    return item ? nfResolverPrecoItem(item, texto, header) : null;
}

/**
 * Extrai itens de texto não estruturado (PDF/OCR/TXT/CSV).
 * Retorna { tipoDocumento, itens } com descrição limpa e linha bruta.
 */
function extrairItensDocumento(texto) {
    const tipoDocumento = nfDetectarTipoDocumento(texto);
    const linhas = nfPrepararLinhasDocumento(texto);
    let header = null;
    let headerIndice = -1;

    for (let i = 0; i < linhas.length; i++) {
        if (!nfLinhaCabecalhoColunas(linhas[i])) continue;
        const mapa = nfMapearColunasCabecalho(linhas[i]);
        if (mapa.iDesc >= 0 && (mapa.iQtd >= 0 || mapa.iTotal >= 0)) {
            header = mapa;
            headerIndice = i;
            break;
        }
    }

    // CSV tradicional com vírgulas é delegado ao parser CSV antigo, que já
    // trata vírgula decimal e aspas sem confundir com colunas alinhadas.
    if (headerIndice >= 0 && !(header && header.separador) && (linhas[headerIndice].match(/,/g) || []).length >= 2) {
        return { tipoDocumento, itens: [] };
    }

    const inicio = headerIndice >= 0 ? headerIndice + 1 : 0;
    let fim = linhas.length;
    for (let i = inicio; i < linhas.length; i++) {
        if (nfLinhaFimRegiao(linhas[i])) { fim = i; break; }
    }

    const itens = [];
    let acumulado = '';
    for (let i = inicio; i < fim; i++) {
        const linha = linhas[i];
        if (!linha) { acumulado = ''; continue; }
        if (nfLinhaCabecalhoColunas(linha)) { acumulado = ''; continue; }
        if (nfLinhaRuido(linha)) { acumulado = ''; continue; }

        let item = null;
        if (header && header.separador) {
            item = nfItemDelimitado(linha, header);
        }
        if (!item) item = nfItemEspacado(linha, header, acumulado);
        if (item) {
            const bruto = acumulado ? `${acumulado} ${linha}` : linha;
            const finalizado = nfFinalizarItemDocumento(item, bruto, tipoDocumento);
            if (finalizado) {
                itens.push(finalizado);
                acumulado = '';
                continue;
            }
        }

        const numeros = nfExtrairNumeros(linha).length;
        const temDinheiro = /R\$|\d{1,3}(?:\.\d{3})*,\d{2,4}/.test(linha);
        const pareceTexto = /[A-Za-zÀ-ÿ]{2,}/.test(linha);
        if (pareceTexto && (numeros <= 2 || !temDinheiro) && !nfLinhaRuido(linha) && !nfLinhaFimRegiao(linha)) {
            acumulado = `${acumulado} ${linha}`.trim().slice(0, 320);
        } else {
            acumulado = '';
        }
    }

    return { tipoDocumento, itens };
}

const NFExtra = {
    detectarTipoDocumento: nfDetectarTipoDocumento,
    normalizarLinhas: nfPrepararLinhasDocumento,
    analisarCabecalhoColunas: nfMapearColunasCabecalho,
    extrairItensDocumento,
    avaliarDescricaoOriginal
};
if (typeof window !== 'undefined') window.NFExtra = NFExtra;
if (typeof module !== 'undefined' && module.exports) module.exports = NFExtra;


function nfParseCsvNota(texto) {
    const linhas = texto.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
    if (!linhas.length) return [];
    const separador = linhas[0].includes(';') ? ';' : linhas[0].includes('\t') ? '\t' : ',';
    if (separador === ',' && !linhas[0].toLowerCase().includes('descri')) return [];
    const cabecalho = linhas[0].split(separador).map(c => nfNormalizarTexto(c));
    const idx = nomes => cabecalho.findIndex(c => nomes.some(n => c.includes(n)));
    const iDesc = idx(['descricao', 'produto', 'item']);
    const iQtd = idx(['quantidade', 'qtd']);
    const iUn = idx(['unidade', 'un', 'medida']);
    const iPreco = idx(['valor unitario', 'preco unitario', 'vlr unit', 'unitario']);
    const iTotal = idx(['valor total', 'total']);
    if (iDesc < 0 || iQtd < 0) return [];
    return linhas.slice(1).map(linha => {
        const cols = linha.split(separador).map(c => c.replace(/^"|"$/g, '').trim());
        const desc = cols[iDesc] || '';
        const qtd = nfNumero(cols[iQtd]);
        if (!desc || qtd <= 0) return null;
        const preco = iPreco >= 0 ? nfNumero(cols[iPreco]) : 0;
        const total = iTotal >= 0 ? nfNumero(cols[iTotal]) : qtd * preco;
        return {
            desc, qtd: nfArredondar(qtd), un: iUn >= 0 ? String(cols[iUn] || '').toUpperCase() : '',
            valorUnitario: nfArredondar(preco || (qtd ? total / qtd : 0)), total: nfArredondar(total), codigo: '', bruto: linha
        };
    }).filter(Boolean);
}

function nfParseTexto(texto) {
    const extraido = extrairItensDocumento(texto);
    if (extraido.itens.length) return extraido.itens;
    // Fallback para CSV simples que não tenha cabeçalho reconhecível.
    const csv = nfParseCsvNota(texto);
    return csv.map(c => ({
        ...c,
        descricaoDocumento: c.desc,
        descOriginal: c.desc,
        linhaBruta: c.bruto,
        descricaoConfiavel: avaliarDescricaoOriginal(c.desc).confiavel,
        motivosDescricao: avaliarDescricaoOriginal(c.desc).motivos,
        confianca: 0.8,
        motivos: ['linha CSV reconhecida'],
        tipoDocumento: nfDetectarTipoDocumento(texto)
    }));
}

/* ------------------------------------------------------------
 * XML NF-e
 * ------------------------------------------------------------ */
function nfParseXml(texto) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(texto, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error('XML inválido ou corrompido.');

    const byLocal = (raiz, nome) => [...raiz.getElementsByTagNameNS('*', nome)];
    const primeiro = (raiz, nome) => byLocal(raiz, nome)[0] || null;
    const textoDe = (raiz, nome) => {
        const el = raiz ? primeiro(raiz, nome) : null;
        return el ? String(el.textContent || '').trim() : '';
    };
    const inf = primeiro(doc, 'infNFe') || doc.documentElement;
    const ide = primeiro(inf, 'ide') || inf;
    const emit = primeiro(inf, 'emit') || inf;
    const enderEmit = primeiro(emit, 'enderEmit') || emit;
    const total = primeiro(inf, 'total') || inf;
    const dets = byLocal(inf, 'det');
    const meta = {
        numero: textoDe(ide, 'nNF'),
        chave: (inf.getAttribute && inf.getAttribute('Id') || '').replace(/\D/g, '') || textoDe(inf, 'chNFe'),
        dataEmissao: textoDe(ide, 'dhEmissao') || textoDe(ide, 'dEmissao'),
        origem: 'nota_fiscal',
        tipoDocumento: 'nota_fiscal',
        fornecedor: textoDe(emit, 'xNome'),
        documento: textoDe(emit, 'CNPJ') || textoDe(emit, 'CPF'),
        nomeFantasia: textoDe(emit, 'xFant'),
        municipio: textoDe(enderEmit, 'xMun'),
        uf: textoDe(enderEmit, 'UF'),
        telefone: textoDe(enderEmit, 'fone'),
        totalDocumento: nfNumero(textoDe(total, 'vNF') || textoDe(total, 'vProd'))
    };

    const itens = [];
    dets.forEach(det => {
        const prod = primeiro(det, 'prod');
        if (!prod) return;
        const desc = textoDe(prod, 'xProd');
        const qtd = nfNumero(textoDe(prod, 'qCom'));
        if (!desc || qtd <= 0) return;
        itens.push({
            desc,
            qtd: nfArredondar(qtd),
            un: textoDe(prod, 'uCom').toUpperCase(),
            valorUnitario: nfArredondar(nfNumero(textoDe(prod, 'vUnCom'))),
            total: nfArredondar(nfNumero(textoDe(prod, 'vProd')) || qtd * nfNumero(textoDe(prod, 'vUnCom'))),
            codigo: textoDe(prod, 'cProd'),
            ean: textoDe(prod, 'cEAN') || textoDe(prod, 'cEANTrib'),
            ncm: textoDe(prod, 'NCM'),
            bruto: desc
        });
    });

    if (!itens.length) throw new Error('O XML não contém itens de produto reconhecíveis (det/prod).');
    return { meta, itens };
}

/* ------------------------------------------------------------
 * Processamento principal
 * ------------------------------------------------------------ */
async function extrairDadosNotaFiscal(arquivo) {
    if (arquivo.size > 30 * 1024 * 1024) throw new Error('Arquivo muito grande (máximo 30 MB).');
    const nome = String(arquivo.name || '').toLowerCase();
    const tipo = String(arquivo.type || '').toLowerCase();
    let extraido;

    if (nome.endsWith('.xml') || tipo.includes('xml')) {
        const texto = await nfLerTexto(arquivo);
        extraido = nfParseXml(texto);
        extraido.textoBruto = texto;
    } else if (nome.endsWith('.pdf') || tipo.includes('pdf')) {
        const texto = await nfProcessarPdf(arquivo);
        const metaTexto = nfExtrairMetaTexto(texto);
        extraido = { meta: metaTexto, itens: nfParseTexto(texto), textoBruto: texto };
    } else if (tipo.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(nome)) {
        const texto = await nfOcr(arquivo, 'nota fiscal');
        const metaTexto = nfExtrairMetaTexto(texto);
        extraido = { meta: metaTexto, itens: nfParseTexto(texto), textoBruto: texto };
    } else if (/\.(csv|txt)$/i.test(nome) || tipo.includes('text')) {
        const texto = await nfLerTexto(arquivo);
        const metaTexto = nfExtrairMetaTexto(texto);
        extraido = { meta: metaTexto, itens: nfParseTexto(texto), textoBruto: texto };
    } else {
        throw new Error('Formato não reconhecido. Use XML, PDF, imagem, CSV ou TXT.');
    }

    if (!extraido || !extraido.itens || !extraido.itens.length) {
        throw new Error('Nenhum item de produto foi identificado. Para imagem/PDF, tente um arquivo mais nítido ou o XML da NF-e.');
    }
    extraido.meta = Object.assign({ arquivo: arquivo.name }, extraido.meta || {});
    // Sugestões iniciais (CNPJ já cadastrado e nome provável do arquivo).
    // Ficam visíveis na conferência e podem ser corrigidas antes da gravação.
    nfSugerirMetaDoArquivo(extraido.meta, arquivo.name);
    const fornecedorExistente = EstoqueDB.encontrarFornecedor({
        nome: extraido.meta.fornecedor,
        documento: extraido.meta.documento
    });
    if (fornecedorExistente) {
        extraido.meta.fornecedorId = fornecedorExistente.id;
        extraido.meta.fornecedor = fornecedorExistente.nome;
        extraido.meta.documento = fornecedorExistente.documento;
    }
    return extraido;
}

async function processarNotaFiscal(arquivo) {
    return processarArquivosNotaFiscal([arquivo]);
}

async function processarArquivosNotaFiscal(arquivos) {
    if (NotaFiscalEstado.processando) return;
    const listaArquivos = Array.from(arquivos || []).filter(Boolean);
    if (!listaArquivos.length) return;

    NotaFiscalEstado.processando = true;
    NotaFiscalEstado.arquivo = listaArquivos[0];
    NotaFiscalEstado.resultado = null;
    NotaFiscalEstado.commitado = false;
    NotaFiscalEstado.linhas = [];
    NotaFiscalEstado.meta = { arquivo: listaArquivos.map(a => a.name).join(', ') };
    NotaFiscalEstado.textoBruto = '';
    renderizarNotaFiscal();

    const arquivosOk = [];
    const erros = [];
    const itensCombinados = [];

    try {
        for (let i = 0; i < listaArquivos.length; i++) {
            const arquivo = listaArquivos[i];
            nfMostrarProgresso(`Lendo arquivo ${i + 1} de ${listaArquivos.length}: ${arquivo.name}`, 5 + (i / listaArquivos.length) * 75);
            try {
                const extraido = await extrairDadosNotaFiscal(arquivo);
                arquivosOk.push({ arquivo, meta: extraido.meta });
                extraido.itens.forEach(item => {
                    itensCombinados.push(Object.assign({}, item, { notaMeta: extraido.meta }));
                });
                NotaFiscalEstado.textoBruto += `\n\n--- ${arquivo.name} ---\n${extraido.textoBruto || ''}`;
            } catch (erro) {
                console.error('Falha ao ler arquivo da nota:', arquivo.name, erro);
                erros.push(`${arquivo.name}: ${erro.message}`);
            }
        }

        if (!itensCombinados.length) {
            throw new Error(erros.join(' | ') || 'Nenhum item identificado nos arquivos.');
        }

        const fornecedores = [...new Set(arquivosOk.map(a => a.meta.fornecedorId || a.meta.fornecedor || '').filter(Boolean))];
        const mesmoFornecedor = fornecedores.length <= 1;
        const numeros = arquivosOk.map(a => a.meta.numero).filter(Boolean);
        const chaves = arquivosOk.map(a => a.meta.chave).filter(Boolean);
        const totalDocumento = arquivosOk.reduce((soma, a) => soma + (Number(a.meta.totalDocumento) || 0), 0);
        const primeiro = arquivosOk[0] ? arquivosOk[0].meta : {};
        NotaFiscalEstado.meta = {
            arquivo: arquivosOk.map(a => a.arquivo.name).join(', '),
            arquivos: arquivosOk.map(a => a.arquivo.name),
            notas: arquivosOk.map(a => a.meta),
            fornecedor: mesmoFornecedor ? primeiro.fornecedor : 'Múltiplos fornecedores',
            fornecedorId: mesmoFornecedor ? primeiro.fornecedorId : '',
            documento: mesmoFornecedor ? primeiro.documento : '',
            numero: numeros.length === 1 ? numeros[0] : (numeros.length ? `${numeros.length} documentos` : ''),
            chave: chaves.length === 1 ? chaves[0] : '',
            dataEmissao: arquivosOk.length === 1 ? primeiro.dataEmissao : '',
            totalDocumento
        };

        NotaFiscalEstado.linhas = itensCombinados.map((item, indice) => ({
            indice,
            desc: item.desc,
            descricaoDocumento: item.descricaoDocumento || item.desc,
            descOriginal: item.descOriginal || item.desc,
            // Texto exatamente como reconhecido no documento. Nunca é sobrescrito
            // pela revisão humana; a revisão fica em `desc`.
            textoReconhecido: item.descricaoDocumento || item.descOriginal || item.desc,
            revisadoEm: '',
            linhaBruta: item.linhaBruta || item.bruto || '',
            descricaoConfiavel: item.descricaoConfiavel !== false,
            descricaoRevisada: false,
            motivosDescricao: Array.isArray(item.motivosDescricao) ? item.motivosDescricao : [],
            confiancaExtracao: item.confianca != null ? item.confianca : (item.descricaoConfiavel === false ? 0.1 : 0.85),
            confiancaDescricao: item.confiancaDescricao != null ? item.confiancaDescricao : (item.descricaoConfiavel === false ? 0.1 : 0.95),
            confiancaQuantidade: item.confiancaQuantidade != null ? item.confiancaQuantidade : 0.9,
            confiancaPreco: item.confiancaPreco != null ? item.confiancaPreco : (item.valorUnitario != null && item.valorUnitario > 0 ? 0.9 : 0.1),
            confiancaTotal: item.confiancaTotal != null ? item.confiancaTotal : (item.total > 0 ? 0.85 : 0.1),
            precisaRevisao: item.precisaRevisao === true || item.valorUnitario == null,
            motivoPreco: item.motivoPreco || '',
            motivosPreco: Array.isArray(item.motivosPreco) ? item.motivosPreco : [],
            motivosExtracao: Array.isArray(item.motivos) ? item.motivos : [],
            tipoDocumento: item.tipoDocumento || '',
            codigo: item.codigo || '',
            qtd: nfArredondar(item.qtd),
            un: item.un || '',
            valorUnitario: nfArredondar(item.valorUnitario),
            total: nfArredondar(item.total || item.qtd * item.valorUnitario),
            inconsistente: !!item.inconsistente,
            materialId: null,
            status: 'novo',
            classificacao: 'sem_correspondencia',
            score: 0,
            motivos: [],
            candidatos: [],
            ignorado: false,
            descVinculo: '',
            notaMeta: item.notaMeta || primeiro
        }));

        nfMostrarProgresso('Comparando itens das notas com o estoque...', 90);
        calcularVinculosNotaFiscal();
        const avisoErros = erros.length ? ` (${erros.length} arquivo(s) com falha: ${erros.join(' | ')})` : '';
        nfMostrarProgresso(`Leitura concluída: ${NotaFiscalEstado.linhas.length} item(ns) de ${arquivosOk.length} arquivo(s).${avisoErros}`, 100);
        if (erros.length) Util.toast('Alguns arquivos não puderam ser lidos: ' + erros.join(' | '), 'aviso');
        setTimeout(nfLimparProgresso, 1800);
        renderizarNotaFiscal();
    } catch (erro) {
        console.error('Falha ao processar nota fiscal:', erro);
        nfMostrarProgresso('Falha na leitura: ' + erro.message, null, true);
        Util.toast('Não foi possível ler a nota: ' + erro.message, 'erro');
        NotaFiscalEstado.linhas = [];
        renderizarNotaFiscal();
    } finally {
        NotaFiscalEstado.processando = false;
    }
}

function calcularVinculosNotaFiscal() {
    const db = EstoqueDB.carregar();
    const materiais = db.materiais || [];
    const todosCodigos = db.codigosFornecedor || [];

    NotaFiscalEstado.linhas.forEach(linha => {
        if (linha.status === 'manual') return;
        // Gate duro: descrição não validada nunca é pré-selecionada.
        if (linha.descricaoConfiavel === false && !linha.descricaoRevisada) {
            linha.materialId = null;
            linha.status = 'revisao';
            linha.classificacao = 'revisao';
            linha.score = 0;
            linha.descVinculo = '';
            linha.candidatos = [];
            linha.motivos = ['descrição não confiável: revise o texto do item'];
            linha.motivosExtracao = linha.motivosDescricao && linha.motivosDescricao.length
                ? linha.motivosDescricao
                : linha.motivos;
            return;
        }
        const nota = linha.notaMeta || NotaFiscalEstado.meta || {};
        const fornecedorId = nota.fornecedorId || '';
        const codigos = todosCodigos.filter(c => c.fornecedorId === fornecedorId);
        const porMaterial = new Map();
        codigos.forEach(c => {
            const atual = porMaterial.get(c.materialId) || [];
            atual.push(c);
            porMaterial.set(c.materialId, atual);
        });

        // 1) Código do fornecedor já conhecido é a chave mais forte — mas os
        //    vetos de especificação/unidade valem também para ele. Um código
        //    mal cadastrado não pode auto-vincular item incompatível.
        if (fornecedorId && linha.codigo) {
            const materialPorCodigo = codigos.find(c => String(c.codigo).trim().toLowerCase() === String(linha.codigo).trim().toLowerCase());
            const material = materialPorCodigo ? materiais.find(m => m.id === materialPorCodigo.materialId) : null;
            if (material) {
                const avaliacao = nfScoreItem(linha, material);
                const bloqueado = avaliacao.vetos.length > 0;
                linha.materialId = material.id;
                linha.status = bloqueado ? 'sugestao' : 'auto';
                linha.classificacao = bloqueado ? 'sugestao' : 'confirmado';
                linha.score = bloqueado ? nfScoreComVetos(avaliacao.score, avaliacao.vetos) : 1;
                linha.descVinculo = material.desc;
                linha.motivos = bloqueado
                    ? ['código do fornecedor confere, mas ' + avaliacao.vetos.map(v => v.texto).join('; ')]
                    : ['código do fornecedor já cadastrado'];
                linha.candidatos = [{ materialId: material.id, desc: material.desc, un: material.un, estoque: material.qtdEstoque, preco: material.precoUnitario, score: linha.score, motivos: linha.motivos, vetos: avaliacao.vetos }];
                nfMarcarDescricaoParaHistorico(linha, material.id);
                return;
            }
        }

        const candidatos = materiais.map(material => {
            // `base` guarda os vetos da comparação original: histórico e
            // descrição de fornecedor não podem ressuscitar item incompatível.
            const base = nfScoreItem(linha, material);
            let resultado = base;
            const juntarVetos = (vetos) => {
                const mapa = new Map();
                [...base.vetos, ...(vetos || [])].forEach(v => mapa.set(v.tipo + '|' + v.texto, v));
                return [...mapa.values()];
            };
            // 2) Aprende com o código/descrição que o próprio fornecedor usou antes.
            (porMaterial.get(material.id) || []).forEach(registro => {
                if (!registro.descricaoFornecedor) return;
                const alternativo = nfScoreItem({ ...linha, desc: registro.descricaoFornecedor }, material);
                const vetos = juntarVetos(alternativo.vetos);
                const scoreAlt = nfScoreComVetos(alternativo.score, vetos);
                if (scoreAlt > resultado.score) {
                    resultado = { score: scoreAlt, motivos: [...alternativo.motivos, 'descrição usada por este fornecedor'], vetos };
                }
            });
            // 3) Histórico de descrições de nota de entrada do material.
            //    Código + fornecedor coincidindo é a evidência mais forte;
            //    descrição do mesmo fornecedor vale mais que a de outro.
            const historico = Array.isArray(material.descricoesOriginais)
                ? material.descricoesOriginais
                : [];
            historico.forEach(registro => {
                if (!registro || !registro.texto) return;
                const mesmoFornecedor = !!fornecedorId && String(registro.fornecedorId || '') === String(fornecedorId);
                const codigoIgual = !!linha.codigo && !!registro.codigo &&
                    String(linha.codigo).trim().toLowerCase() === String(registro.codigo).trim().toLowerCase();
                if (mesmoFornecedor && codigoIgual) {
                    const vetos = juntarVetos([]);
                    const scoreCodigo = nfScoreComVetos(Math.max(resultado.score, 0.98), vetos);
                    if (scoreCodigo > resultado.score) {
                        resultado = { score: scoreCodigo, motivos: ['código do fornecedor + fornecedor'], vetos };
                    }
                    return;
                }
                const alternativo = nfScoreItem({ ...linha, desc: registro.texto }, material);
                const vetos = juntarVetos(alternativo.vetos);
                const scoreAlt = nfScoreComVetos(alternativo.score, vetos);
                if (!(scoreAlt > resultado.score)) return;
                if (mesmoFornecedor) {
                    resultado = {
                        score: scoreAlt,
                        motivos: [...alternativo.motivos, 'descrição registrada deste fornecedor'],
                        vetos
                    };
                } else if (scoreAlt >= 0.60) {
                    // Outro fornecedor: similaridade menor e teto abaixo do
                    // vínculo automático (nunca confirma sozinho).
                    const scoreMenor = nfScoreComVetos(Math.min(0.84, scoreAlt * 0.88), vetos);
                    if (scoreMenor > resultado.score) {
                        resultado = { score: scoreMenor, motivos: [...alternativo.motivos, 'descrição semelhante de outro fornecedor'], vetos };
                    }
                }
            });
            return { materialId: material.id, desc: material.desc, un: material.un, estoque: material.qtdEstoque, preco: material.precoUnitario, score: resultado.score, motivos: resultado.motivos, vetos: resultado.vetos || [] };
        }).sort((a, b) => b.score - a.score || a.desc.localeCompare(b.desc, 'pt-BR'));

        linha.candidatos = candidatos.slice(0, 5);
        const top = candidatos[0];
        const segundo = candidatos[1];
        linha.score = top ? top.score : 0;
        linha.motivos = top ? top.motivos : [];

        // Limiares: automático exige evidência forte (>= 0,90) e margem clara
        // (>= 0,06) SEM veto; sugestão a partir de 0,60 com margem mínima.
        const semVeto = !!top && (!top.vetos || !top.vetos.length);
        const margem = top && segundo ? top.score - segundo.score : 1;
        if (top && semVeto && top.score >= 0.90 && margem >= 0.06) {
            linha.materialId = top.materialId;
            linha.status = 'auto';
            linha.classificacao = 'confirmado';
            linha.descVinculo = top.desc;
            nfMarcarDescricaoParaHistorico(linha, top.materialId);
        } else if (top && top.score >= 0.60 && margem >= 0.03) {
            linha.materialId = top.materialId;
            linha.status = 'sugestao';
            linha.classificacao = 'sugestao';
            linha.descVinculo = top.desc;
            nfMarcarDescricaoParaHistorico(linha, top.materialId);
        } else {
            linha.materialId = null;
            linha.status = 'novo';
            linha.classificacao = 'sem_correspondencia';
            linha.descVinculo = '';
        }
    });
}

/* ------------------------------------------------------------
 * Renderização
 * ------------------------------------------------------------ */
/* Resumo curto do motivo exibido na linha. Os detalhes técnicos continuam
 * disponíveis em <details> "Detalhes da leitura" — nada é descartado. */
function nfResumoMotivos(linha) {
    if (!linha) return '';
    if (linha.ignorado) return 'Item ignorado';
    if (linha.status === 'auto') return 'Vínculo automático';
    if (linha.status === 'sugestao') return 'Sugestão — confirmar';
    if (linha.status === 'manual') return 'Vínculo manual';
    if (linha.status === 'revisao' || (linha.descricaoConfiavel === false && !linha.descricaoRevisada)) return 'Descrição a revisar';
    if (linha.status === 'novo') return 'Sem correspondência';
    return '';
}

function nfDetalhesLeitura(linha) {
    if (!linha) return '';
    const grupos = [
        ['Vínculo', Array.isArray(linha.motivos) ? linha.motivos : []],
        ['Descrição', Array.isArray(linha.motivosDescricao) ? linha.motivosDescricao : []],
        ['Preço', Array.isArray(linha.motivosPreco) ? linha.motivosPreco : []]
    ].map(([titulo, itens]) => {
        const unicos = [...new Set(itens.filter(Boolean).map(v => String(v)))];
        if (!unicos.length) return '';
        return `<div><strong>${titulo}:</strong> ${Util.esc(unicos.join(' · '))}</div>`;
    }).filter(Boolean).join('');
    if (!grupos) return '';
    return `<details class="nf-detalhes-leitura"><summary>Detalhes da leitura</summary><div class="nf-detalhes-conteudo">${grupos}</div></details>`;
}

/* Diagnóstico visível: os 5 candidatos com score e motivo (inclusive os
 * vetos). Ajuda o usuário a reportar casos em que a sugestão não faz sentido. */
function nfDetalhesCandidatos(linha) {
    const lista = Array.isArray(linha && linha.candidatos) ? linha.candidatos : [];
    if (!lista.length) return '';
    const itens = lista.map((c, i) => {
        const pct = Math.round((Number(c.score) || 0) * 100);
        const vetos = Array.isArray(c.vetos) ? c.vetos.map(v => v.texto || String(v)) : [];
        const motivos = (Array.isArray(c.motivos) ? c.motivos : [])
            .filter(m => m && !vetos.includes(m));
        const bloqueado = vetos.length > 0;
        return `<li class="${bloqueado ? 'nf-cand-bloqueado' : ''}">
            <span class="nf-cand-pos">${i + 1}.</span>
            <span class="nf-cand-desc">${Util.esc(c.desc)}</span>
            <span class="nf-cand-score">${pct}%</span>
            <span class="nf-cand-motivos">${Util.esc(motivos.slice(0, 3).join(' · ') || '—')}${bloqueado ? ` <strong class="nf-cand-veto">${Util.esc(vetos.join(' · '))}</strong>` : ''}</span>
        </li>`;
    }).join('');
    return `<details class="nf-detalhes-leitura nf-candidatos"><summary>Por que este item?</summary><div class="nf-detalhes-conteudo"><ol class="nf-candidatos-lista">${itens}</ol></div></details>`;
}

function nfStatusBadge(linha) {
    if (linha.ignorado) return '<span class="nf-score nf-score-ignorado">Ignorado</span>';
    if (linha.precisaRevisao) return '<span class="nf-score nf-score-revisao">Revisar preço</span>';
    if (linha.status === 'revisao' || (linha.descricaoConfiavel === false && !linha.descricaoRevisada)) return '<span class="nf-score nf-score-revisao">Revisar descrição</span>';
    if (linha.status === 'auto') return `<span class="nf-score nf-score-auto">Confirmado ${Math.round(linha.score * 100)}%</span>`;
    if (linha.status === 'sugestao') return `<span class="nf-score nf-score-sugestao">Sugestão ${Math.round(linha.score * 100)}%</span>`;
    if (linha.status === 'manual') return '<span class="nf-score nf-score-manual">Manual</span>';
    return '<span class="nf-score nf-score-novo">Sem correspondência</span>';
}

/* ------------------------------------------------------------
 * Combobox pesquisável de materiais (sem bibliotecas externas)
 * Filtra por descrição sem acento, #id/id, unidade, categoria e
 * códigos de fornecedor. A gravação continua exclusivamente em
 * selecionarItemNotaFiscal().
 * ------------------------------------------------------------ */
const NF_COMBO_MAX_ALTURA = 280;

function nfNorm(texto) {
    return String(texto == null ? '' : texto)
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

/* Monta uma vez por abertura a lista de materiais com o texto de busca já
 * normalizado (descrição, #id, id, unidade, categoria, códigos e fornecedores). */
function nfComboMontarItens() {
    const db = EstoqueDB.carregar();
    const fornecedores = new Map((db.fornecedores || []).map(f => [String(f.id), f]));
    const codigosPorMaterial = new Map();
    (db.codigosFornecedor || []).forEach(c => {
        if (!c || c.materialId == null) return;
        const chave = String(c.materialId);
        const fornecedor = fornecedores.get(String(c.fornecedorId));
        const registro = {
            codigo: String(c.codigo == null ? '' : c.codigo).trim(),
            fornecedor: String((fornecedor && fornecedor.nome) || c.fornecedorNome || '').trim()
        };
        if (!registro.codigo && !registro.fornecedor) return;
        if (!codigosPorMaterial.has(chave)) codigosPorMaterial.set(chave, []);
        codigosPorMaterial.get(chave).push(registro);
    });

    return (db.materiais || []).map(material => {
        const desc = String(material.desc || '');
        const un = String(material.un || '');
        const categoria = String(material.categoria || '');
        const codigos = codigosPorMaterial.get(String(material.id)) || [];
        const busca = nfNorm([
            desc,
            '#' + material.id,
            String(material.id),
            un,
            categoria,
            ...codigos.map(c => c.codigo),
            ...codigos.map(c => c.fornecedor)
        ].join(' | '));
        return { material, desc, un, categoria, codigos, busca };
    });
}

function nfComboFiltrar(linha, itens) {
    const consulta = nfNorm(NotaFiscalEstado.comboFiltro || '');
    const tokens = consulta ? consulta.split(' ').filter(Boolean) : [];
    const atual = linha && linha.materialId != null ? String(linha.materialId) : null;
    const sugerido = linha && linha.status === 'sugestao' && linha.materialId != null ? String(linha.materialId) : null;

    const resultado = [];
    (itens || []).forEach(item => {
        if (tokens.length && !tokens.every(token => item.busca.includes(token))) return;
        const desc = nfNorm(item.desc);
        // Sem texto: a ordem é pela aderência à linha da nota (prováveis
        // primeiro), nunca alfabética. Com texto: código/#id exato, prefixo,
        // conteúdo e só então similaridade — sempre decrescente.
        let rank;
        if (!consulta) rank = 0;
        else if (consulta === '#' + item.material.id || consulta === String(item.material.id)) rank = 0;
        else if (item.codigos.some(c => c.codigo && nfNorm(c.codigo) === consulta)) rank = 0;
        else if (desc.startsWith(consulta)) rank = 1;
        else if (desc.includes(consulta)) rank = 2;
        else rank = 3;

        // Similaridade só é calculada para o conjunto já filtrado (barato).
        const avaliacao = linha ? nfScoreItem(linha, item.material) : null;
        const ehAtual = atual != null && String(item.material.id) === atual;
        resultado.push({
            item,
            rank,
            atual: ehAtual,
            sugerido: sugerido != null && String(item.material.id) === sugerido,
            score: avaliacao ? avaliacao.score : null,
            motivos: avaliacao ? avaliacao.motivos : [],
            vetos: avaliacao ? avaliacao.vetos : []
        });
    });

    resultado.sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        const sa = a.score == null ? -1 : a.score;
        const sb = b.score == null ? -1 : b.score;
        if (Math.abs(sa - sb) > 0.001) return sb - sa;
        if (a.atual !== b.atual) return a.atual ? -1 : 1;
        return a.item.desc.localeCompare(b.item.desc, 'pt-BR');
    });
    return resultado;
}

/* Selo discreto de aderência (percentual) + motivo de bloqueio. Não esconde
 * nenhum item: o usuário sempre pode escolher manualmente. */
function nfComboSeloAderencia(entrada) {
    if (!entrada || entrada.score == null) return '';
    const pct = Math.round((Number(entrada.score) || 0) * 100);
    const classe = entrada.vetos && entrada.vetos.length
        ? ' nf-combo-aderencia-baixa'
        : pct >= 80 ? ' nf-combo-aderencia-alta' : '';
    return `<span class="nf-combo-aderencia${classe}" title="Aderência calculada à descrição da nota">${pct}%</span>`;
}

function nfComboHtmlOpcao(indice, entrada) {
    const item = entrada.item;
    const material = item.material;
    const classes = ['nf-combo-opcao'];
    const selecionada = entrada.atual && !entrada.sugerido;
    if (selecionada) classes.push('nf-combo-selecionada');
    if (entrada.sugerido) classes.push('nf-combo-sugerida');
    if (entrada.vetos && entrada.vetos.length) classes.push('nf-combo-bloqueada');
    const metaPartes = [
        '#' + material.id,
        item.un || 'sem unidade',
        'Saldo: ' + Util.num(material.qtdEstoque) + ' ' + (item.un || '')
    ];
    if (item.codigos.length) {
        metaPartes.push('Cód.: ' + item.codigos.map(c => c.codigo + (c.fornecedor ? ' (' + c.fornecedor + ')' : '')).join(' · '));
    }
    const rotuloSugestao = entrada.sugerido ? '<span class="nf-combo-tag">sugestão</span>' : '';
    const veto = entrada.vetos && entrada.vetos.length
        ? `<span class="nf-combo-veto">${Util.esc(entrada.vetos.map(v => v.texto).join(' · '))}</span>`
        : '';
    return `<div role="option" id="nfComboOpt-${indice}-${material.id}" class="${classes.join(' ')}" data-id="${material.id}" aria-selected="${selecionada ? 'true' : 'false'}" onclick="nfComboEscolher(${indice}, ${material.id})" title="${Util.esc(item.desc)}">
        <span class="nf-combo-check" aria-hidden="true">${selecionada ? '✓' : ''}</span>
        <span class="nf-combo-conteudo">
            <span class="nf-combo-desc">${Util.esc(item.desc)}${nfComboSeloAderencia(entrada)}</span>
            <span class="nf-combo-meta">${Util.esc(metaPartes.join(' · '))}${rotuloSugestao}</span>
            ${veto}
        </span>
    </div>`;
}

function nfComboRenderLista(indice) {
    const linha = NotaFiscalEstado.linhas[indice];
    const lista = nfEl('nfComboLista-' + indice);
    const contador = nfEl('nfComboContador-' + indice);
    if (!linha || !lista) return;

    if (!NotaFiscalEstado.comboItens) NotaFiscalEstado.comboItens = nfComboMontarItens();
    const total = NotaFiscalEstado.comboItens.length;
    const entradas = nfComboFiltrar(linha, NotaFiscalEstado.comboItens);
    NotaFiscalEstado.comboListaAtual = entradas;

    const temAtual = linha.materialId != null ? String(linha.materialId) : null;
    const opcoes = entradas.map(entrada => nfComboHtmlOpcao(indice, entrada));
    const vazio = entradas.length
        ? ''
        : '<div class="nf-combo-vazio">Nenhum material encontrado para esta busca.</div>';

    lista.innerHTML = `
        <div role="option" id="nfComboOpt-${indice}-nenhum" class="nf-combo-opcao nf-combo-nenhum${temAtual == null ? ' nf-combo-selecionada' : ''}" data-id="" aria-selected="${temAtual == null ? 'true' : 'false'}" onclick="nfComboEscolher(${indice}, '')">
            <span class="nf-combo-check" aria-hidden="true">${temAtual == null ? '✓' : ''}</span>
            <span class="nf-combo-conteudo"><span class="nf-combo-desc">— Nenhum item vinculado —</span></span>
        </div>${opcoes.join('')}${vazio}`;

    if (contador) contador.textContent = `${entradas.length} de ${total} itens`;

    let destaque = entradas.findIndex(entrada => entrada.atual);
    if (destaque < 0) destaque = 0;
    NotaFiscalEstado.comboDestaque = -1;
    nfComboDestacar(indice, destaque, false);
}

function nfComboDestacar(indice, posicao, rolar) {
    const input = nfEl('nfComboBusca-' + indice);
    const lista = nfEl('nfComboLista-' + indice);
    const opcoes = lista ? [...lista.querySelectorAll('.nf-combo-opcao[data-id]:not([data-id=""])')] : [];
    NotaFiscalEstado.comboDestaque = -1;
    opcoes.forEach(el => el.classList.remove('nf-combo-destacada'));
    if (!opcoes.length) {
        if (input) input.removeAttribute('aria-activedescendant');
        return;
    }
    const pos = Math.max(0, Math.min(posicao, opcoes.length - 1));
    NotaFiscalEstado.comboDestaque = pos;
    const alvo = opcoes[pos];
    alvo.classList.add('nf-combo-destacada');
    if (input) input.setAttribute('aria-activedescendant', alvo.id);
    if (rolar && typeof alvo.scrollIntoView === 'function') {
        alvo.scrollIntoView({ block: 'nearest' });
    }
}

/* Painel com position:fixed calculado na abertura para não ser cortado pelo
 * overflow do wrapper da tabela. */
function nfComboPosicionar(indice) {
    const input = nfEl('nfComboBusca-' + indice);
    const painel = nfEl('nfComboPainel-' + indice);
    if (!input || !painel || painel.hidden || typeof input.getBoundingClientRect !== 'function') return;
    const ret = input.getBoundingClientRect();
    const margem = 8;
    const largura = Math.min(Math.max(ret.width, 280), Math.max(220, window.innerWidth - margem * 2));
    let esquerda = ret.left;
    if (esquerda + largura > window.innerWidth - margem) {
        esquerda = Math.max(margem, window.innerWidth - margem - largura);
    }
    const espacoAbaixo = window.innerHeight - ret.bottom - margem;
    const espacoAcima = ret.top - margem;
    const altura = Math.min(NF_COMBO_MAX_ALTURA, Math.max(160, espacoAbaixo));

    painel.style.position = 'fixed';
    painel.style.width = largura + 'px';
    painel.style.left = esquerda + 'px';
    painel.style.maxHeight = Math.min(NF_COMBO_MAX_ALTURA, Math.max(altura, 150)) + 'px';

    if (espacoAbaixo < 180 && espacoAcima > espacoAbaixo) {
        painel.style.top = 'auto';
        painel.style.bottom = (window.innerHeight - ret.top + 4) + 'px';
    } else {
        painel.style.bottom = 'auto';
        painel.style.top = (ret.bottom + 4) + 'px';
    }
}

function nfComboAbrir(indice, comFoco = true) {
    const painel = nfEl('nfComboPainel-' + indice);
    const input = nfEl('nfComboBusca-' + indice);
    if (!painel || !input) return;
    if (NotaFiscalEstado.comboIndice === indice && !painel.hidden) return;
    nfComboFechar();
    NotaFiscalEstado.comboIndice = indice;
    NotaFiscalEstado.comboFiltro = '';
    NotaFiscalEstado.comboItens = NotaFiscalEstado.comboItens || nfComboMontarItens();
    input.value = '';
    painel.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    const botao = document.querySelector('#nfCombo-' + indice + ' .nf-combo-toggle');
    if (botao) botao.setAttribute('aria-expanded', 'true');
    nfComboRenderLista(indice);
    nfComboPosicionar(indice);
    if (comFoco && typeof input.focus === 'function') input.focus();
}

function nfComboFechar() {
    const indice = NotaFiscalEstado.comboIndice;
    if (indice == null) return;
    const painel = nfEl('nfComboPainel-' + indice);
    const input = nfEl('nfComboBusca-' + indice);
    if (painel) painel.hidden = true;
    if (input) {
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
        input.value = '';
    }
    const botao = document.querySelector('#nfCombo-' + indice + ' .nf-combo-toggle');
    if (botao) botao.setAttribute('aria-expanded', 'false');
    NotaFiscalEstado.comboIndice = null;
    NotaFiscalEstado.comboDestaque = -1;
    NotaFiscalEstado.comboListaAtual = [];
    if (indice != null) NotaFiscalEstado.comboItens = null;
}

function nfComboAlternar(indice) {
    const painel = nfEl('nfComboPainel-' + indice);
    if (!painel) return;
    if (NotaFiscalEstado.comboIndice === indice && !painel.hidden) nfComboFechar();
    else nfComboAbrir(indice);
}

function nfComboFiltrarPorTexto(indice, valor) {
    if (NotaFiscalEstado.comboIndice !== indice) nfComboAbrir(indice, false);
    NotaFiscalEstado.comboFiltro = String(valor == null ? '' : valor);
    nfComboRenderLista(indice);
    nfComboPosicionar(indice);
}

function nfComboEscolher(indice, materialId) {
    nfComboFechar();
    selecionarItemNotaFiscal(indice, materialId);
}

function nfComboTecla(evento, indice) {
    if (!evento) return;
    const tecla = evento.key;
    if (tecla === 'Escape') {
        evento.preventDefault();
        evento.stopPropagation();
        nfComboFechar();
        return;
    }
    if (tecla === 'Tab') {
        nfComboFechar();
        return;
    }
    if (tecla === 'ArrowDown' || tecla === 'ArrowUp') {
        evento.preventDefault();
        const total = (NotaFiscalEstado.comboListaAtual || []).length;
        if (!total) return;
        const atual = NotaFiscalEstado.comboDestaque;
        const passo = tecla === 'ArrowDown' ? 1 : -1;
        let proximo = atual < 0 ? (passo > 0 ? 0 : total - 1) : atual + passo;
        if (proximo < 0) proximo = total - 1;
        if (proximo >= total) proximo = 0;
        nfComboDestacar(indice, proximo, true);
        return;
    }
    if (tecla === 'Enter') {
        const lista = NotaFiscalEstado.comboListaAtual || [];
        const entrada = lista[NotaFiscalEstado.comboDestaque];
        if (!entrada) return;
        evento.preventDefault();
        nfComboEscolher(indice, entrada.item.material.id);
    }
}

/* Um único listener global para fechar ao clicar fora e reposicionar o painel
 * durante rolagem/redimensionamento. Não é reinstalado a cada render. */
function nfComboInstalarListenersGlobais() {
    if (typeof window === 'undefined' || window.__nfComboListeners) return;
    window.__nfComboListeners = true;
    document.addEventListener('mousedown', evento => {
        if (NotaFiscalEstado.comboIndice == null) return;
        const alvo = evento.target;
        const combo = alvo && typeof alvo.closest === 'function' ? alvo.closest('.nf-combo') : null;
        if (!combo || Number(combo.getAttribute('data-indice')) !== NotaFiscalEstado.comboIndice) nfComboFechar();
    }, true);
    const reposicionar = () => {
        if (NotaFiscalEstado.comboIndice != null) nfComboPosicionar(NotaFiscalEstado.comboIndice);
    };
    window.addEventListener('resize', reposicionar);
    window.addEventListener('scroll', reposicionar, true);
}

function nfMaterialDaLinha(linha) {
    if (!linha || linha.materialId == null || linha.materialId === '') return null;
    const alvo = String(linha.materialId);
    return EstoqueDB.carregar().materiais.find(m => String(m.id) === alvo) || null;
}

function nfOrigemDoVinculo(linha) {
    if (!linha) return { classe: 'nf-origem-neutra', texto: 'Não encontrado' };
    if (linha.ignorado) return { classe: 'nf-origem-neutra', texto: 'Ignorado' };
    if (linha.status === 'auto') return { classe: 'nf-origem-auto', texto: 'Automático' };
    if (linha.status === 'sugestao') return { classe: 'nf-origem-sugestao', texto: 'Sugestão — confirmar' };
    if (linha.status === 'manual') return { classe: 'nf-origem-manual', texto: 'Manual' };
    if (linha.materialId != null && linha.materialId !== '') return { classe: 'nf-origem-manual', texto: 'Manual' };
    return { classe: 'nf-origem-novo', texto: 'Não encontrado' };
}

function nfBadgeOrigem(linha) {
    const origem = nfOrigemDoVinculo(linha);
    return `<span class="nf-origem ${origem.classe}">${Util.esc(origem.texto)}</span>`;
}

/* Unidade gravada no material existe no cadastro de Unidades de medida? */
function nfUnidadeEstaCadastrada(un) {
    const alvo = String(un == null ? '' : un).trim().toUpperCase();
    if (!alvo) return false;
    try {
        const db = EstoqueDB.carregar();
        return (db.unidades || []).some(u => String(u.sigla || '').trim().toUpperCase() === alvo);
    } catch (_) {
        return false;
    }
}

/* Bloco "Item atual": descrição completa do material escolhido, id, unidade
 * e saldo atual — sempre visível, sem depender do texto do campo de busca.
 * A unidade de movimentação é SEMPRE `material.un`; a unidade da nota aparece
 * apenas como referência do documento e nunca substitui a do cadastro. */
function nfBlocoItemIdentificado(linha) {
    const material = nfMaterialDaLinha(linha);
    if (material) {
        const descricao = String(material.desc || '');
        const unidade = String(material.un || '').trim();
        const unidadeNota = String(linha.un || '').trim();
        const cadastrada = nfUnidadeEstaCadastrada(unidade);
        const notaDiferente = !!unidadeNota && unidadeNota.toUpperCase() !== unidade.toUpperCase();
        return `<div class="nf-item-identificado">
            <div class="nf-item-topo"><span class="nf-item-rotulo">Item atual</span>${nfBadgeOrigem(linha)}${linha.indice != null ? `<button type="button" class="nf-item-corrigir" onclick="nfAbrirCorrecaoUnidade(${linha.indice})" title="Corrigir a unidade de movimentação gravada neste material">Corrigir unidade do cadastro</button><button type="button" class="nf-item-limpar" onclick="nfLimparVinculo(${linha.indice})" title="Remover o vínculo deste item">limpar vínculo</button>` : ''}</div>
            <strong class="nf-item-desc" title="${Util.esc(descricao)}">${Util.esc(descricao)}</strong>
            <span class="nf-item-meta">#${Util.esc(material.id)} · Unidade do cadastro (movimentação): <strong>${Util.esc(unidade || 'sem unidade')}</strong> · Saldo atual: ${Util.num(material.qtdEstoque)} ${Util.esc(unidade)}</span>
            ${notaDiferente ? `<span class="nf-item-meta nf-item-meta-nota">Unidade da nota: <strong>${Util.esc(unidadeNota)}</strong> — usada apenas para calcular a quantidade de entrada.</span>` : ''}
            ${!cadastrada ? `<span class="nf-item-aviso nf-item-aviso-unidade">Unidade ${Util.esc(unidade || '—')} não está cadastrada em Unidades de medida. Corrija pela ação <strong>Corrigir unidade do cadastro</strong>.</span>` : ''}
            ${linha.status === 'sugestao' && !linha.ignorado ? '<span class="nf-item-aviso">A aplicação sugere este item, mas ele ainda não foi vinculado. Use <strong>Confirmar</strong> para assumir a sugestão.</span>' : ''}
            ${nfDetalhesCandidatos(linha)}
        </div>`;
    }

    const candidato = !linha.ignorado && linha.status === 'sugestao' && (linha.candidatos || [])[0];
    if (candidato && candidato.desc) {
        return `<div class="nf-item-identificado nf-item-vazio">
            <div class="nf-item-topo"><span class="nf-item-rotulo">Item atual</span>${nfBadgeOrigem(linha)}</div>
            <strong class="nf-item-desc" title="${Util.esc(candidato.desc)}">${Util.esc(candidato.desc)}</strong>
            <span class="nf-item-meta">${candidato.materialId != null ? '#' + Util.esc(candidato.materialId) + ' · ' : ''}ainda não vinculado ao estoque</span>
            <span class="nf-item-aviso">A aplicação encontrou este candidato, mas não o vinculou. Selecione o item na lista ou use <strong>Confirmar</strong>.</span>
            ${nfDetalhesCandidatos(linha)}
        </div>`;
    }

    return `<div class="nf-item-identificado nf-item-vazio">
        <div class="nf-item-topo"><span class="nf-item-rotulo">Item atual</span>${nfBadgeOrigem(linha)}</div>
        <strong class="nf-item-desc nf-item-nenhum">Nenhum item vinculado</strong>
        <span class="nf-item-meta">Busque pela descrição, código, #id ou fornecedor, cadastre um novo ou ignore a linha.</span>
    </div>`;
}

function nfLimparVinculo(indice) {
    selecionarItemNotaFiscal(indice, '');
}

/* ------------------------------------------------------------
 * Correção inline da unidade de movimentação (material.un)
 * Altera APENAS o campo `un` do material — nunca saldo ou histórico.
 * ------------------------------------------------------------ */
function nfGarantirModalCorrecaoUnidade() {
    let overlay = nfEl('nfModalCorrecaoUnidade');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'nfModalCorrecaoUnidade';
    overlay.className = 'modal-overlay nf-unidade-overlay';
    overlay.style.display = 'none';
    overlay.innerHTML = `
        <div class="modal-content nf-unidade-modal">
            <div class="modal-header">
                <h3>Corrigir unidade do cadastro</h3>
                <button type="button" class="close-modal-btn" onclick="nfFecharCorrecaoUnidade()" aria-label="Fechar">&times;</button>
            </div>
            <form id="nfFormCorrecaoUnidade" onsubmit="nfSalvarCorrecaoUnidade(event)">
                <div class="modal-body">
                    <p class="card-sub" style="margin-top:0;">A unidade do cadastro é a <strong>unidade de movimentação</strong> do estoque. A unidade da nota serve apenas para calcular a quantidade de entrada. Esta correção não altera saldo nem movimentações.</p>
                    <p class="nf-unidade-material" id="nfCorrecaoUnidadeMaterial"></p>
                    <div class="form-group">
                        <label for="nfCorrecaoUnidadeSelect">Unidade do cadastro (movimentação)</label>
                        <select id="nfCorrecaoUnidadeSelect" required></select>
                        <small class="card-sub" id="nfCorrecaoUnidadeAtual" style="margin:4px 0 0;"></small>
                    </div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn-action btn-secondary" onclick="nfFecharCorrecaoUnidade()">Cancelar</button>
                    <button type="submit" class="btn-action">Salvar unidade</button>
                </div>
            </form>
        </div>`;
    document.body.appendChild(overlay);
    return overlay;
}

function nfAbrirCorrecaoUnidade(indice) {
    const linha = NotaFiscalEstado.linhas[indice];
    const material = nfMaterialDaLinha(linha);
    if (!linha || !material) {
        Util.toast('Vincule um item antes de corrigir a unidade do cadastro.', 'erro');
        return;
    }
    NotaFiscalEstado.unidadeIndice = indice;
    const db = EstoqueDB.carregar();
    const unidades = (db.unidades || []).slice().sort((a, b) => String(a.sigla).localeCompare(String(b.sigla), 'pt-BR'));
    const atual = String(material.un || '').trim().toUpperCase();
    const overlay = nfGarantirModalCorrecaoUnidade();
    const sel = overlay.querySelector('#nfCorrecaoUnidadeSelect');
    const existe = unidades.some(u => String(u.sigla || '').toUpperCase() === atual);
    sel.innerHTML = (unidades.length ? '' : '<option value="">Nenhuma unidade cadastrada</option>') +
        unidades.map(u => `<option value="${Util.esc(u.sigla)}">${Util.esc(u.sigla)} (${Util.esc(u.nome)})</option>`).join('') +
        (atual && !existe ? `<option value="${Util.esc(atual)}">${Util.esc(atual)} (não cadastrada)</option>` : '');
    sel.value = atual;
    const alvo = overlay.querySelector('#nfCorrecaoUnidadeMaterial');
    if (alvo) alvo.innerHTML = `#${Util.esc(material.id)} · ${Util.esc(material.desc)}`;
    const nota = String(linha.un || '').trim();
    const ajuda = overlay.querySelector('#nfCorrecaoUnidadeAtual');
    if (ajuda) {
        ajuda.innerHTML = `Unidade gravada hoje: <strong>${Util.esc(atual || 'sem unidade')}</strong>` +
            (nota && nota.toUpperCase() !== atual ? ` · Unidade da nota: <strong>${Util.esc(nota)}</strong> (apenas referência para o cálculo)` : '');
    }
    overlay.style.display = 'flex';
}

function nfFecharCorrecaoUnidade() {
    const overlay = nfEl('nfModalCorrecaoUnidade');
    if (overlay) overlay.style.display = 'none';
    NotaFiscalEstado.unidadeIndice = null;
}

function nfSalvarCorrecaoUnidade(evento) {
    if (evento) evento.preventDefault();
    const indice = NotaFiscalEstado.unidadeIndice;
    const linha = NotaFiscalEstado.linhas[indice];
    const material = nfMaterialDaLinha(linha);
    const overlay = nfEl('nfModalCorrecaoUnidade');
    const sel = overlay && overlay.querySelector('#nfCorrecaoUnidadeSelect');
    if (!linha || !material || !sel) {
        Util.toast('Não foi possível corrigir a unidade: item não encontrado.', 'erro');
        return;
    }
    const nova = String(sel.value || '').trim().toUpperCase();
    if (!nova) {
        Util.toast('Selecione a unidade de movimentação do cadastro.', 'erro');
        return;
    }
    const res = EstoqueDB.alterarUnidadeMaterial(material.id, nova);
    if (!res.ok) {
        Util.toast(res.erro, 'erro');
        return;
    }
    // Reavalia o fator com a nova unidade do cadastro.
    linha.fatorConversao = null;
    linha.fatorOrigem = '';
    nfFecharCorrecaoUnidade();
    renderizarNotaFiscal();
    Util.toast(res.alterado
        ? `Unidade do material #${material.id} alterada de ${res.de || '—'} para ${res.para}. Saldo e movimentações não foram alterados.`
        : `O material #${material.id} já estava com a unidade ${res.para}. Fator recalculado.`);
}

/* Depois de montar o innerHTML da tabela, garante que cada combobox esteja
 * fechado, com o campo de busca limpo e o item atual marcado na lista
 * (comparação sempre por String). */
function nfSincronizarCombos() {
    const tbody = nfEl('nfItens');
    if (!tbody) return;
    tbody.querySelectorAll('.nf-combo').forEach(combo => {
        const indice = Number(combo.getAttribute('data-indice'));
        const linha = NotaFiscalEstado.linhas[indice];
        if (!linha) return;
        const input = combo.querySelector('.nf-combo-busca');
        const painel = combo.querySelector('.nf-combo-painel');
        const botao = combo.querySelector('.nf-combo-toggle');
        if (painel) painel.hidden = true;
        if (input) {
            input.value = '';
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
        }
        if (botao) botao.setAttribute('aria-expanded', 'false');
        combo.classList.toggle('nf-combo-tem-item', linha.materialId != null && linha.materialId !== '');
    });
    if (NotaFiscalEstado.comboIndice != null) {
        nfComboFechar();
    }
}

/* Compatibilidade com o nome antigo. */
function nfSincronizarSelects() {
    nfSincronizarCombos();
}

function nfUnidadeIncompativel(linha) {
    const material = nfMaterialDaLinha(linha);
    if (!material || !linha.un || !material.un) return false;
    return nfFamiliaUnidade(linha.un) !== nfFamiliaUnidade(material.un);
}

/* Resolve o fator de conversão da linha: mesma família = 1, fator informado
 * pelo usuário ou fator cadastrado no material. Retorna o fator (0 = ausente).
 * Quando o fator vem do aprendizado da última entrada, ele é gravado na linha
 * para persistir no re-render e o usuário ainda pode ajustá-lo. */
function nfConversaoDaLinha(linha) {
    const material = nfMaterialDaLinha(linha);
    if (!material) return { incompativel: false, fator: 1, origem: '', material: null };
    if (!nfUnidadeIncompativel(linha)) {
        return { incompativel: false, fator: 1, origem: 'mesma', material };
    }
    let fator = nfNumero(linha.fatorConversao);
    let origem = linha.fatorOrigem || '';
    if (!(fator > 0)) {
        const aprendido = EstoqueDB.obterConversaoMaterial(material.id, linha.un);
        if (Number.isFinite(aprendido) && aprendido > 0) {
            fator = aprendido;
            origem = 'aprendido';
            linha.fatorConversao = fator;
            linha.fatorOrigem = 'aprendido';
        } else {
            fator = 0;
            origem = '';
        }
    }
    return { incompativel: true, fator, origem, material };
}

/* Cálculo local da quantidade convertida (mesma regra de EstoqueDB, com
 * fallback para ambientes de teste sem o módulo completo). */
function nfCalcularQtdEstoque(qtd, fator) {
    if (window.EstoqueDB && typeof EstoqueDB.calcularQuantidadeEstoque === 'function') {
        return EstoqueDB.calcularQuantidadeEstoque(qtd, fator);
    }
    const q = Number(qtd);
    const f = Number(fator);
    if (!Number.isFinite(q) || !Number.isFinite(f) || f <= 0) return 0;
    return Math.round(q * f * 1e6) / 1e6;
}

function nfConversaoPendente(linha) {
    const conv = nfConversaoDaLinha(linha);
    return conv.incompativel && !(conv.fator > 0);
}

function alterarFatorConversaoNotaFiscal(indice, valor) {
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha) return;
    const fator = nfNumero(valor);
    if (!(fator > 0)) {
        linha.fatorConversao = null;
        linha.fatorOrigem = '';
        Util.toast('O fator de quantidade deve ser um número maior que zero.', 'erro');
        renderizarNotaFiscal();
        return;
    }
    linha.fatorConversao = Math.round(fator * 1e6) / 1e6;
    linha.fatorOrigem = 'manual';
    renderizarNotaFiscal();
}

/* Unidades oferecidas no campo editável da unidade da nota: as cadastradas em
 * `db.unidades` (sigla) mais as conhecidas do leitor e as já usadas nas linhas.
 * O campo aceita digitação livre, então a lista serve apenas de sugestão. */
function nfUnidadesDisponiveis() {
    let siglas = [];
    try {
        const db = EstoqueDB.carregar();
        siglas = (db.unidades || []).map(u => String(u.sigla || '').toUpperCase());
    } catch (_) {}
    const dasLinhas = (NotaFiscalEstado.linhas || []).map(l => String(l.un || '').toUpperCase());
    return Array.from(new Set(siglas.concat(NF_UNIDADES, dasLinhas).filter(Boolean)));
}

function nfHtmlOpcoesUnidades() {
    return nfUnidadesDisponiveis().map(s => `<option value="${Util.esc(s)}"></option>`).join('');
}

/* Campo editável da unidade lida do documento (coluna “Qtd. / UN”). */
function nfCampoUnidadeNota(linha) {
    const i = linha.indice;
    const un = String(linha.un || '').toUpperCase();
    return `<input type="text" class="nf-un-sel ${un ? '' : 'nf-campo-baixa'}" id="nfUn-${i}"
        list="nfUnidadesNotaLista" value="${Util.esc(un)}" maxlength="6"
        autocomplete="off" spellcheck="false" placeholder="UN"
        title="Unidade lida na nota — pode ser corrigida"
        onchange="alterarUnidadeNotaFiscal(${i}, this.value)">`;
}

/* Troca a unidade da nota em uma linha. Mesma família do cadastro => entrada
 * direta (fator 1, origem limpa). Família diferente => o fator antigo não vale
 * mais; `nfConversaoDaLinha` tenta o aprendizado e, sem ele, o campo de fator
 * fica pendente para o usuário informar. */
function alterarUnidadeNotaFiscal(indice, valor) {
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha) return;
    const un = String(valor == null ? '' : valor).toUpperCase().replace(/\s+/g, '').slice(0, 6);
    if (!un) {
        Util.toast('Informe a unidade da nota.', 'erro');
        renderizarNotaFiscal();
        return;
    }
    if (un === String(linha.un || '').toUpperCase()) return;
    linha.un = un;
    const material = nfMaterialDaLinha(linha);
    if (material && nfFamiliaUnidade(un) === nfFamiliaUnidade(material.un)) {
        linha.fatorConversao = 1;
        linha.fatorOrigem = '';
    } else {
        linha.fatorConversao = null;
        linha.fatorOrigem = '';
    }
    const conv = nfConversaoDaLinha(linha);
    renderizarNotaFiscal();
    if (material && conv.incompativel && !(conv.fator > 0)) {
        Util.toast(`Unidade da nota alterada para ${un}. Informe o fator de quantidade (1 ${un} = ? ${material.un}).`, 'erro');
    } else {
        Util.toast(`Unidade da nota alterada para ${un}.`);
    }
}

/* Previsão (informativa) do saldo do item cadastrado depois da entrada. */
function nfPrevisaoSaldo(linha, qtdEntrada) {
    const material = nfMaterialDaLinha(linha);
    const qtd = Number(qtdEntrada);
    if (!material || !Number.isFinite(qtd) || qtd <= 0) return '';
    const atual = Number(material.qtdEstoque) || 0;
    const previsto = Math.round((atual + qtd) * 1e6) / 1e6;
    return `<span class="nf-previsao-saldo">Previsão: saldo ${Util.num(atual)} ${Util.esc(material.un)} → <strong>${Util.num(previsto)} ${Util.esc(material.un)}</strong> após a entrada</span>`;
}

/* Célula "Qtd. de entrada": mostra a quantidade convertida para a unidade do
 * cadastro, os valores originais do documento, a previsão de saldo e, quando
 * necessário, o campo inline do fator de conversão. */
function nfCelulaQuantidadeEntrada(linha) {
    const material = nfMaterialDaLinha(linha);
    if (!material) {
        return '<span style="color:#94a3b8;font-size:11px;">Vincule um item para calcular a entrada</span>';
    }
    const i = linha.indice;
    const qtdDoc = nfNumero(linha.qtd);
    const unDoc = String(linha.un || '').toUpperCase();
    const unEst = String(material.un || '').toUpperCase();
    const precoDoc = nfNumero(linha.valorUnitario);
    const totalDoc = qtdDoc * precoDoc;
    const conv = nfConversaoDaLinha(linha);

    if (!conv.incompativel) {
        return `<div><strong>${Util.num(qtdDoc)} ${Util.esc(unEst)}</strong></div>
            <small class="nf-conv-ref">Documento: ${Util.num(qtdDoc)} ${Util.esc(unDoc || unEst)} · ${Util.moeda(precoDoc)}/${Util.esc(unDoc || unEst)} · Total ${Util.moeda(totalDoc)}</small>
            ${nfPrevisaoSaldo(linha, nfCalcularQtdEstoque(qtdDoc, conv.fator))}`;
    }

    const fator = conv.fator;
    const temFator = fator > 0;
    const qtdConv = temFator ? nfCalcularQtdEstoque(qtdDoc, fator) : null;
    const precoConv = temFator ? precoDoc / fator : null;
    const selo = conv.origem === 'aprendido'
        ? '<span class="nf-conv-selo">fator de quantidade aprendido da última entrada</span>'
        : (conv.origem === 'manual' ? '<span class="nf-conv-selo nf-conv-manual">fator informado</span>' : '');

    return `<div class="nf-conv-linha">${temFator
        ? `<strong>${Util.num(qtdDoc)} ${Util.esc(unDoc)} × ${Util.num(fator)} = ${Util.num(qtdConv)} ${Util.esc(unEst)}</strong>`
        : '<span class="nf-conv-pendente">⚠ Informe o fator para calcular a entrada</span>'}</div>
        <small class="nf-conv-ref">Documento: ${Util.num(qtdDoc)} ${Util.esc(unDoc || unEst)} · ${Util.moeda(precoDoc)}/${Util.esc(unDoc || unEst)} · Total ${Util.moeda(totalDoc)}${temFator ? ` · Custo ${Util.moeda(precoConv)}/${Util.esc(unEst)}` : ''}</small>
        <div class="nf-conv-fator">
            <label for="nfFator-${i}">Fator (1 ${Util.esc(unDoc)} = ? ${Util.esc(unEst)})</label>
            <input type="number" id="nfFator-${i}" class="nf-conv-input ${temFator ? '' : 'nf-campo-baixa'}" step="any" min="0"
                value="${temFator ? fator : ''}" placeholder="ex.: 100"
                onchange="alterarFatorConversaoNotaFiscal(${i}, this.value)" title="Fator de quantidade: quantas unidades do cadastro correspondem a 1 unidade da nota">
            ${selo}
        </div>
        ${temFator ? nfPrevisaoSaldo(linha, qtdConv) : ''}`;
}

/* ------------------------------------------------------------
 * Dados do documento (fornecedor, CNPJ, número, emissão, total)
 * Sugestão automática + edição manual na conferência.
 * ------------------------------------------------------------ */
function nfSomenteDigitosDoc(valor) {
    return String(valor == null ? '' : valor).replace(/\D+/g, '');
}

function nfFormatarDocumento(valor) {
    const d = nfSomenteDigitosDoc(valor);
    if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    return d;
}

/* Nome provável do fornecedor a partir do nome do arquivo.
 * Ex.: "26-11-2026-Orçamento 6010012649 - CYCOSA MOTORS LTDA.pdf"
 *      => "CYCOSA MOTORS LTDA"
 * Descarta data, palavras de documento (orçamento/pedido/NF/DANFE...),
 * números longos (nº do documento) e separadores. */
function nfNomeFornecedorDoArquivo(nomeArquivo) {
    let base = String(nomeArquivo || '').split(/[\\/]/).pop() || '';
    base = base.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();
    base = base.replace(/\b\d{1,2}[-./]\d{1,2}[-./]\d{2,4}\b/g, ' ');
    base = base.replace(/\b\d{4}[-./]\d{1,2}[-./]\d{1,2}\b/g, ' ');
    base = base.replace(/\b(?:or[cç]amento|orcamento|pedido(?:\s+de\s+compra)?|proposta|nota\s+fiscal|danfe|nf-?e|nf|nota)\b/gi, ' ');
    base = base.replace(/\b\d{3,}\b/g, ' ');
    base = base.replace(/[&;\/\\|]/g, ' ');
    base = base.replace(/[^\p{L}\p{N} .'-]/gu, ' ');
    base = base.replace(/[\s.'-]+/g, ' ').trim();
    base = base.replace(/^[.'\-\s]+|[.'\-\s]+$/g, '').trim();
    if (base.length < 3 || !/[\p{L}]/u.test(base)) return '';
    return base.slice(0, 120);
}

function nfBuscarFornecedorSeguro(dados) {
    try {
        if (typeof EstoqueDB !== 'undefined' && EstoqueDB && typeof EstoqueDB.encontrarFornecedor === 'function') {
            return EstoqueDB.encontrarFornecedor(dados || {}) || null;
        }
    } catch (_) {}
    return null;
}

/* Completa nome/documento a partir do cadastro de fornecedores. */
function nfCompletarMetaComCadastro(meta) {
    if (!meta) return meta;
    const doc = nfSomenteDigitosDoc(meta.documento);
    if (doc) meta.documento = doc;
    if (!String(meta.fornecedor || '').trim()) {
        const cadastro = doc
            ? nfBuscarFornecedorSeguro({ documento: doc })
            : nfBuscarFornecedorSeguro({ nome: meta.fornecedor });
        if (cadastro) {
            meta.fornecedor = cadastro.nome || meta.fornecedor || '';
            meta.fornecedorId = cadastro.id || meta.fornecedorId || '';
            if (!meta.documento && cadastro.documento) meta.documento = nfSomenteDigitosDoc(cadastro.documento);
            meta.fornecedorSugerido = 'cadastro';
        }
    }
    return meta;
}

/* Aplica as sugestões iniciais sem apagar o que já foi reconhecido. */
function nfSugerirMetaDoArquivo(meta, nomeArquivo) {
    if (!meta) return meta;
    nfCompletarMetaComCadastro(meta);
    if (!String(meta.fornecedor || '').trim()) {
        const nome = nfNomeFornecedorDoArquivo(nomeArquivo || meta.arquivo || '');
        if (nome) {
            meta.fornecedor = nome;
            meta.fornecedorSugerido = 'arquivo';
        }
    }
    return meta;
}

function nfDataParaInput(valor) {
    const s = String(valor || '').trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^(\d{2})[\/.\-](\d{2})[\/.\-](\d{4})$/);
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    return '';
}

function nfDataISOValida(valor) {
    const s = String(valor || '').trim();
    if (!s) return '';
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const ano = Number(m[1]);
    const mes = Number(m[2]);
    const dia = Number(m[3]);
    const d = new Date(Date.UTC(ano, mes - 1, dia));
    if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
    return s;
}

function nfNotasParaEdicao() {
    const meta = NotaFiscalEstado.meta || {};
    const notas = Array.isArray(meta.notas) ? meta.notas.filter(Boolean) : [];
    if (notas.length) return notas.slice();
    const identidades = [];
    (NotaFiscalEstado.linhas || []).forEach(linha => {
        if (linha && linha.notaMeta && identidades.indexOf(linha.notaMeta) < 0) identidades.push(linha.notaMeta);
    });
    if (identidades.length) return identidades;
    return [{
        arquivo: meta.arquivo || '',
        fornecedor: meta.fornecedor || '',
        documento: meta.documento || '',
        numero: meta.numero || '',
        dataEmissao: meta.dataEmissao || '',
        totalDocumento: meta.totalDocumento,
        chave: meta.chave || ''
    }];
}

/* Mesma consolidação de processarArquivosNotaFiscal (fornecedor único,
 * número único, chave, emissão e soma dos totais). */
function nfReconstruirMetaConsolidado(notas) {
    const lista = (Array.isArray(notas) ? notas : []).filter(Boolean);
    const fornecedores = [...new Set(lista.map(n => n.fornecedorId || n.fornecedor || '').filter(Boolean))];
    const mesmoFornecedor = fornecedores.length <= 1;
    const numeros = lista.map(n => n.numero).filter(Boolean);
    const chaves = lista.map(n => n.chave).filter(Boolean);
    const totalDocumento = lista.reduce((soma, n) => soma + (Number(n.totalDocumento) || 0), 0);
    const primeiro = lista[0] || {};
    return {
        arquivo: lista.map(n => n.arquivo).filter(Boolean).join(', '),
        arquivos: lista.map(n => n.arquivo).filter(Boolean),
        notas: lista,
        fornecedor: mesmoFornecedor ? (primeiro.fornecedor || '') : 'Múltiplos fornecedores',
        fornecedorId: mesmoFornecedor ? (primeiro.fornecedorId || '') : '',
        documento: mesmoFornecedor ? (primeiro.documento || '') : '',
        numero: numeros.length === 1 ? numeros[0] : (numeros.length ? `${numeros.length} documentos` : ''),
        chave: chaves.length === 1 ? chaves[0] : '',
        dataEmissao: lista.length === 1 ? (primeiro.dataEmissao || '') : '',
        totalDocumento
    };
}

function nfCamposFaltandoDocumento(meta) {
    const m = meta || {};
    const faltando = [];
    if (!String(m.fornecedor || '').trim() || String(m.fornecedor).trim() === 'Não identificado') faltando.push('fornecedor');
    if (!String(m.numero || '').trim()) faltando.push('número');
    if (!String(m.dataEmissao || '').trim()) faltando.push('emissão');
    if (!(Number(m.totalDocumento) > 0)) faltando.push('total');
    return faltando;
}

function nfAbrirEdicaoDadosDocumento() {
    if (!NotaFiscalEstado.linhas.length) return;
    nfGarantirModalDadosDocumento();
    const overlay = nfEl('nfModalDadosDocumento');
    const corpo = nfEl('nfDadosCorpo');
    if (!overlay || !corpo) return;
    const notas = nfNotasParaEdicao();
    corpo.innerHTML = notas.map((nota, i) => {
        // Cópia apenas para exibição: nada é gravado até o usuário salvar.
        const exibicao = Object.assign({}, nota);
        nfSugerirMetaDoArquivo(exibicao, nota.arquivo || '');
        const sugFornecedor = !String(nota.fornecedor || '').trim() && String(exibicao.fornecedor || '').trim();
        const sugDocumento = !nfSomenteDigitosDoc(nota.documento) && String(exibicao.documento || '').trim();
        const fonte = exibicao.fornecedorSugerido === 'cadastro'
            ? 'Sugerido pelo cadastro de fornecedores (mesmo CNPJ/CPF). Confira antes de salvar.'
            : 'Sugerido a partir do nome do arquivo. Confira antes de salvar.';
        return `
        <div class="nf-dados-bloco" data-indice="${i}">
            <div class="nf-dados-bloco-topo">
                <strong>${Util.esc(nota.arquivo || `Documento ${i + 1}`)}</strong>
                <span>Arquivo ${i + 1} de ${notas.length}</span>
            </div>
            <div class="nf-dados-grid">
                <label class="nf-dados-campo nf-dados-largo">Fornecedor (nome)
                    <input type="text" id="nfDadosFornecedor-${i}" maxlength="120" value="${Util.esc(exibicao.fornecedor || '')}" class="${sugFornecedor ? 'nf-campo-sugerido' : ''}" placeholder="Nome do fornecedor">
                </label>
                <label class="nf-dados-campo">CNPJ / CPF
                    <input type="text" id="nfDadosDocumento-${i}" inputmode="numeric" maxlength="18" value="${Util.esc(nfFormatarDocumento(exibicao.documento))}" class="${sugDocumento ? 'nf-campo-sugerido' : ''}" placeholder="Somente números ou formatado">
                </label>
                <label class="nf-dados-campo">Nº do documento
                    <input type="text" id="nfDadosNumero-${i}" maxlength="40" value="${Util.esc(exibicao.numero || '')}" placeholder="Ex.: 6010012649">
                </label>
                <label class="nf-dados-campo">Data de emissão
                    <input type="date" id="nfDadosData-${i}" value="${Util.esc(nfDataParaInput(exibicao.dataEmissao))}">
                </label>
                <label class="nf-dados-campo">Total do documento (R$)
                    <input type="number" id="nfDadosTotal-${i}" step="0.01" min="0" value="${exibicao.totalDocumento !== '' && exibicao.totalDocumento != null ? Util.esc(Number(exibicao.totalDocumento) || 0) : ''}" placeholder="0,00">
                </label>
            </div>
            ${sugFornecedor ? `<p class="nf-dados-sugestao">${Util.esc(fonte)}</p>` : ''}
        </div>`;
    }).join('');
    const btnTodos = nfEl('nfDadosAplicarTodos');
    if (btnTodos) btnTodos.style.display = notas.length > 1 ? 'inline-flex' : 'none';
    overlay.style.display = 'flex';
}

function nfGarantirModalDadosDocumento() {
    if (nfEl('nfModalDadosDocumento')) return;
    const overlay = document.createElement('div');
    overlay.id = 'nfModalDadosDocumento';
    overlay.className = 'modal-overlay nf-dados-overlay';
    overlay.style.display = 'none';
    overlay.innerHTML = `
        <div class="modal-content nf-dados-modal">
            <div class="modal-header">
                <h3>Editar dados do documento</h3>
                <button type="button" class="close-modal-btn" onclick="nfFecharEdicaoDadosDocumento()" aria-label="Fechar">&times;</button>
            </div>
            <form id="nfFormDadosDocumento" onsubmit="salvarEdicaoDadosDocumento(event)">
                <div class="modal-body">
                    <p class="card-sub" style="margin-top:0;">Corrija o que a leitura não reconheceu. O que você salvar aqui é o que será usado na conferência e gravado na entrada do estoque.</p>
                    <div id="nfDadosCorpo"></div>
                </div>
                <div class="modal-footer nf-dados-rodape">
                    <button type="button" id="nfDadosAplicarTodos" class="btn-action btn-outline btn-sm" onclick="aplicarFornecedorATodosDocumentos()" style="display:none;">Aplicar fornecedor a todos</button>
                    <span class="nf-dados-rodape-acoes">
                        <button type="button" class="btn-action btn-secondary" onclick="nfFecharEdicaoDadosDocumento()">Cancelar</button>
                        <button type="submit" class="btn-action">Salvar dados do documento</button>
                    </span>
                </div>
            </form>
        </div>`;
    document.body.appendChild(overlay);
}

function nfFecharEdicaoDadosDocumento() {
    const overlay = nfEl('nfModalDadosDocumento');
    if (!overlay) return;
    overlay.style.display = 'none';
    const corpo = nfEl('nfDadosCorpo');
    if (corpo) corpo.innerHTML = '';
}

function nfValorCampo(id) {
    const el = nfEl(id);
    return el ? el.value : '';
}

function aplicarFornecedorATodosDocumentos() {
    const notas = nfNotasParaEdicao();
    if (notas.length < 2) return;
    const fornecedor = nfValorCampo('nfDadosFornecedor-0');
    const documento = nfValorCampo('nfDadosDocumento-0');
    for (let i = 1; i < notas.length; i++) {
        const campoNome = nfEl(`nfDadosFornecedor-${i}`);
        const campoDoc = nfEl(`nfDadosDocumento-${i}`);
        if (campoNome) { campoNome.value = fornecedor; campoNome.classList.remove('nf-campo-sugerido'); }
        if (campoDoc) { campoDoc.value = documento; campoDoc.classList.remove('nf-campo-sugerido'); }
    }
    Util.toast('Fornecedor e documento do primeiro arquivo aplicados aos demais. Salve para confirmar.');
}

/* Núcleo testável: aplica e normaliza os dados editados, atualiza os objetos
 * `meta` de cada arquivo (os mesmos referenciados por `linha.notaMeta`) e
 * reconstrói o meta consolidado. */
function nfAplicarDadosDocumento(entradas) {
    const notas = nfNotasParaEdicao();
    if (!Array.isArray(entradas) || !entradas.length) return { ok: false, erro: 'Nenhum documento para atualizar.' };
    const antigas = notas.slice();
    const normalizadas = [];
    for (let k = 0; k < entradas.length; k++) {
        const entrada = entradas[k] || {};
        const indice = Number(entrada.indice);
        if (!Number.isInteger(indice) || !antigas[indice]) return { ok: false, erro: 'Documento inválido para edição.' };
        const fornecedor = String(entrada.fornecedor == null ? '' : entrada.fornecedor).replace(/\s+/g, ' ').trim().slice(0, 120);
        const documento = nfSomenteDigitosDoc(entrada.documento);
        if (documento && documento.length !== 11 && documento.length !== 14) {
            return { ok: false, erro: `Documento "${nfFormatarDocumento(documento) || documento}" inválido: informe 11 dígitos (CPF) ou 14 dígitos (CNPJ).` };
        }
        const numero = String(entrada.numero == null ? '' : entrada.numero).trim().slice(0, 40);
        const dataBruta = String(entrada.dataEmissao == null ? '' : entrada.dataEmissao).trim();
        const dataEmissao = nfDataISOValida(dataBruta);
        if (dataEmissao === null) return { ok: false, erro: 'Data de emissão inválida. Use uma data no formato AAAA-MM-DD ou deixe em branco.' };
        let total = '';
        const totalBruto = String(entrada.totalDocumento == null ? '' : entrada.totalDocumento).trim();
        if (totalBruto) {
            if (!/\d/.test(totalBruto)) return { ok: false, erro: 'Total do documento inválido: informe um número maior ou igual a zero.' };
            const n = nfNumero(totalBruto);
            if (!Number.isFinite(n) || n < 0) return { ok: false, erro: 'Total do documento inválido: informe um número maior ou igual a zero.' };
            total = nfArredondar(n);
        }
        normalizadas[indice] = { fornecedor, documento, numero, dataEmissao, totalDocumento: total };
    }

    antigas.forEach((nota, i) => {
        const n = normalizadas[i];
        if (!n) return;
        nota.fornecedor = n.fornecedor;
        nota.documento = n.documento;
        nota.numero = n.numero;
        nota.dataEmissao = n.dataEmissao;
        nota.totalDocumento = n.totalDocumento;
        nota.fornecedorSugerido = '';
        if (nota.documento) {
            const cadastro = nfBuscarFornecedorSeguro({ documento: nota.documento });
            if (cadastro) {
                nota.fornecedorId = cadastro.id || '';
                if (!nota.fornecedor) nota.fornecedor = cadastro.nome || '';
            } else {
                nota.fornecedorId = '';
            }
        }
    });

    // Reatribui as linhas aos objetos atualizados (por identidade).
    NotaFiscalEstado.linhas.forEach(linha => {
        if (!linha) return;
        const idx = antigas.indexOf(linha.notaMeta);
        if (idx >= 0) linha.notaMeta = antigas[idx];
        else if (antigas.length === 1) linha.notaMeta = antigas[0];
    });

    const consolidado = nfReconstruirMetaConsolidado(antigas);
    const metaAntigo = NotaFiscalEstado.meta || {};
    NotaFiscalEstado.meta = Object.assign({}, metaAntigo, consolidado);

    return { ok: true, meta: NotaFiscalEstado.meta, notas: antigas };
}

function salvarEdicaoDadosDocumento(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    const notas = nfNotasParaEdicao();
    const entradas = notas.map((nota, i) => ({
        indice: i,
        fornecedor: nfValorCampo(`nfDadosFornecedor-${i}`),
        documento: nfValorCampo(`nfDadosDocumento-${i}`),
        numero: nfValorCampo(`nfDadosNumero-${i}`),
        dataEmissao: nfValorCampo(`nfDadosData-${i}`),
        totalDocumento: nfValorCampo(`nfDadosTotal-${i}`)
    }));
    const resultado = nfAplicarDadosDocumento(entradas);
    if (!resultado.ok) {
        Util.toast(resultado.erro, 'erro');
        return;
    }
    nfFecharEdicaoDadosDocumento();
    renderizarNotaFiscal();
    Util.toast('Dados do documento atualizados. Confira o cabeçalho antes de confirmar a entrada.');
}

/* Prévia do custo médio por camadas ANTES de confirmar a entrada.
 * Considera apenas as camadas válidas do ciclo atual e a quantidade restante;
 * é exatamente a mesma regra aplicada na gravação (CustoMedio). */
function nfHtmlCustoMedioLinha(linha) {
    const material = nfMaterialDaLinha(linha);
    if (!material || !material.id) return '';
    const resumo = typeof EstoqueDB.obterResumoCustoMaterial === 'function'
        ? EstoqueDB.obterResumoCustoMaterial(material.id)
        : null;
    const atual = resumo ? Number(resumo.custoMedio) || 0 : Number(material.precoUnitario) || 0;
    const conv = nfConversaoDaLinha(linha);
    const qtdEntrada = conv.fator > 0 ? nfCalcularQtdEstoque(linha.qtd, conv.fator) : Number(linha.qtd) || 0;
    const precoUnit = conv.fator > 0 ? (Number(linha.valorUnitario) || 0) / conv.fator : (Number(linha.valorUnitario) || 0);
    const qtdBase = resumo && !resumo.semCamadas ? Number(resumo.quantidadeCiclo) || 0 : Number(material.qtdEstoque) || 0;
    if (!(qtdEntrada > 0) || !(precoUnit > 0)) return '<small class="nf-custo-medio nf-custo-pendente"><i class="fa-solid fa-calculator"></i> Custo médio: aguardando quantidade e preço válidos</small>';
    const novo = (atual * qtdBase + precoUnit * qtdEntrada) / (qtdBase + qtdEntrada);
    const seta = novo > atual + 1e-9 ? '↑' : novo < atual - 1e-9 ? '↓' : '→';
    return `<small class="nf-custo-medio"><i class="fa-solid fa-calculator"></i> Custo médio: ${Util.moeda(atual)} <b>${seta}</b> ${Util.moeda(novo)}${resumo && resumo.camadasVencidas ? ` <span title="Camadas acima da validade têm peso zero">· ${resumo.camadasVencidas} vencida(s)</span>` : ''}</small>`;
}

function renderizarNotaFiscal() {
    const resumo = nfEl('nfResumo');
    const wrap = nfEl('nfItensWrap');
    const confirmar = nfEl('nfConfirmar');
    const resultado = nfEl('nfResultado');
    if (!resumo || !wrap || !confirmar) return;

    // A lista de materiais é reconstruída na próxima abertura do combobox.
    NotaFiscalEstado.comboItens = null;

    const linhas = NotaFiscalEstado.linhas;
    const temLinhas = linhas.length > 0;

    if (!temLinhas) {
        resumo.style.display = 'none';
        wrap.style.display = 'none';
        confirmar.style.display = 'none';
        if (resultado) resultado.style.display = 'none';
        if (NotaFiscalEstado.comboIndice != null) nfComboFechar();
        return;
    }

    const meta = NotaFiscalEstado.meta || {};
    const arquivos = meta.arquivos && meta.arquivos.length ? meta.arquivos : (meta.arquivo ? [meta.arquivo] : []);
    resumo.style.display = 'grid';
    const faltando = nfCamposFaltandoDocumento(meta);
    resumo.innerHTML = `
        <div class="nf-resumo-card"><span>Fornecedor</span><strong>${Util.esc(meta.fornecedor || 'Não identificado')}</strong>${meta.documento ? `<small style="color:#64748b;font-size:10px;">${Util.esc(nfFormatarDocumento(meta.documento))}</small>` : ''}</div>
        <div class="nf-resumo-card"><span>Nota / documento</span><strong>${Util.esc(meta.numero || '—')}</strong></div>
        <div class="nf-resumo-card"><span>Emissão</span><strong>${Util.esc(meta.dataEmissao || '—')}</strong></div>
        <div class="nf-resumo-card"><span>Arquivos</span><strong>${arquivos.length} arquivo(s)</strong><small style="color:#64748b;font-size:9px;display:block;overflow-wrap:anywhere;">${Util.esc(arquivos.join(' · '))}</small></div>
        <div class="nf-resumo-card"><span>Chave de acesso</span><strong style="font-family:ui-monospace,monospace;font-size:10px;overflow-wrap:anywhere;">${Util.esc(meta.chave || '—')}</strong></div>
        <div class="nf-resumo-card"><span>Total do documento</span><strong>${meta.totalDocumento ? Util.moeda(meta.totalDocumento) : '—'}</strong></div>
        <div class="nf-resumo-card"><span>Itens lidos</span><strong>${linhas.length}</strong></div>
        <div class="nf-resumo-card"><span>Entrada prevista</span><strong>${Util.moeda(linhas.reduce((s, l) => s + (l.ignorado ? 0 : l.qtd * l.valorUnitario), 0))}</strong></div>
        ${faltando.length ? `<div class="nf-resumo-aviso">⚠ Dados do documento incompletos — confira ou edite (${Util.esc(faltando.join(', '))}).</div>` : ''}
        <div class="nf-resumo-acoes">
            <button type="button" class="btn-action btn-secondary btn-sm" onclick="nfAbrirEdicaoDadosDocumento()">Editar dados do documento</button>
            <span>Fornecedor, CNPJ/CPF, número, emissão e total podem ser corrigidos aqui. O commit grava exatamente estes dados.</span>
        </div>`;

    wrap.style.display = 'block';
    const tbody = nfEl('nfItens');
    tbody.innerHTML = linhas.map(linha => {
        const i = linha.indice;
        const motivos = nfResumoMotivos(linha);
        return `
        <tr class="${linha.ignorado ? 'nf-ignorada' : ''}">
            <td><strong>${i + 1}</strong></td>
            <td><div class="nf-desc">${Util.esc(linha.desc)}
                ${linha.descricaoConfiavel === false && !linha.descricaoRevisada ? '<span class="nf-alerta-desc">⚠ descrição não validada — revise antes de gravar</span>' : ''}
                ${linha.descricaoRevisada ? '<span class="nf-desc-revisada">✎ descrição revisada pelo usuário — o texto reconhecido foi preservado</span>' : ''}
                <small>${linha.codigo ? 'Cód. fornecedor: ' + Util.esc(linha.codigo) : ''}${linha.codigo && linha.un ? ' · ' : ''}${linha.un ? 'Unidade da nota: ' + Util.esc(linha.un) : ''}${((meta.arquivos && meta.arquivos.length > 1) && (linha.notaMeta || {}).fornecedor) ? ' · ' + Util.esc((linha.notaMeta || {}).fornecedor) + ((linha.notaMeta || {}).numero ? ' / NF ' + Util.esc((linha.notaMeta || {}).numero) : '') : ''}</small>
                ${linha.linhaBruta && linha.linhaBruta !== linha.desc ? `<details class="nf-linha-bruta"><summary>Linha bruta do documento</summary><code>${Util.esc(linha.linhaBruta)}</code></details>` : ''}
                ${linha.descricaoRevisada && linha.textoReconhecido && linha.textoReconhecido !== linha.desc ? `<details class="nf-linha-bruta"><summary>Texto reconhecido originalmente</summary><code>${Util.esc(linha.textoReconhecido)}</code></details>` : ''}
            </div></td>
            <td class="text-center"><input type="number" class="nf-qtd ${linha.confiancaQuantidade != null && linha.confiancaQuantidade < 0.6 ? 'nf-campo-baixa' : ''}" step="any" min="0" value="${linha.qtd}" onchange="alterarQtdNotaFiscal(${i}, this.value)" title="Quantidade do documento"> ${nfCampoUnidadeNota(linha)}</td>
            <td class="text-right">
                <input type="number" class="nf-preco ${linha.precisaRevisao || linha.confiancaPreco != null && linha.confiancaPreco < 0.5 ? 'nf-campo-baixa' : ''}" step="0.01" min="0" value="${linha.valorUnitario == null ? '' : linha.valorUnitario}" placeholder="revisar" onchange="alterarValorNotaFiscal(${i}, this.value)" title="Valor unitário validado">
                <small class="nf-total-linha">Total ${linha.total ? Util.moeda(linha.total) : '—'}</small>
                ${nfHtmlCustoMedioLinha(linha)}
                ${linha.inconsistente ? '<span class="nf-motivos" style="color:#b45309;font-weight:700;">⚠ total da linha divergente</span>' : ''}
                ${linha.precisaRevisao ? '<span class="nf-motivos" style="color:#b91c1c;font-weight:700;">⚠ preço precisa de revisão</span>' : ''}
            </td>
            <td class="nf-qtd-entrada">
                ${nfCelulaQuantidadeEntrada(linha)}
            </td>
            <td class="nf-vinculo">
                ${nfBlocoItemIdentificado(linha)}
                <div class="nf-combo" id="nfCombo-${i}" data-indice="${i}">
                    <label class="nf-select-rotulo" id="nfComboRotulo-${i}" for="nfComboBusca-${i}">Buscar item no estoque</label>
                    <div class="nf-combo-barra">
                        <input type="text" class="nf-combo-busca" id="nfComboBusca-${i}" data-indice="${i}"
                            role="combobox" aria-expanded="false" aria-autocomplete="list"
                            aria-controls="nfComboLista-${i}" aria-labelledby="nfComboRotulo-${i}"
                            autocomplete="off" spellcheck="false"
                            placeholder="Buscar por descrição, código, #id ou fornecedor..."
                            onfocus="nfComboAbrir(${i})" oninput="nfComboFiltrarPorTexto(${i}, this.value)"
                            onkeydown="nfComboTecla(event, ${i})">
                        <button type="button" class="nf-combo-toggle" aria-label="Abrir ou fechar a lista de materiais" aria-expanded="false" onclick="nfComboAlternar(${i})">▾</button>
                    </div>
                    <div class="nf-combo-painel" id="nfComboPainel-${i}" hidden>
                        <div class="nf-combo-contador" id="nfComboContador-${i}" aria-live="polite"></div>
                        <div class="nf-combo-lista" id="nfComboLista-${i}" role="listbox" aria-label="Materiais do estoque"></div>
                    </div>
                </div>
                ${nfHtmlDescricoesOriginais(nfMaterialDaLinha(linha))}
                ${motivos ? `<span class="nf-motivos nf-motivos-resumo">${Util.esc(motivos)}</span>` : ''}
                ${nfDetalhesLeitura(linha)}
                ${nfUnidadeIncompativel(linha) ? (nfConversaoPendente(linha)
                    ? `<span class="nf-motivos" style="color:#b45309;font-weight:700;">⚠ Unidade da nota (${Util.esc(linha.un)}) difere do cadastro (${Util.esc((nfMaterialDaLinha(linha) || {}).un || '')}). Informe o fator de quantidade na coluna “Qtd. de entrada” para confirmar.</span>`
                    : `<span class="nf-motivos" style="color:#166534;">✓ Quantidade de entrada calculada: a unidade do cadastro (${Util.esc((nfMaterialDaLinha(linha) || {}).un || '')}) prevalece sobre a unidade do documento (${Util.esc(linha.un)}).</span>`) : ''}
            </td>
            <td class="text-center">${nfStatusBadge(linha)}</td>
            <td class="no-print">
                <div class="nf-actions">
                    ${linha.status === 'sugestao' && !linha.ignorado ? `<button type="button" class="btn-action btn-warning" onclick="confirmarSugestaoNotaFiscal(${i})">Confirmar</button>` : ''}
                    ${!linha.ignorado ? `<button type="button" class="btn-action btn-warning" onclick="revisarDescricaoItemNotaFiscal(${i})">Editar descrição</button>` : ''}
                    ${(!linha.materialId || linha.status === 'novo' || linha.status === 'revisao') && !linha.ignorado ? `<button type="button" class="btn-action btn-outline" onclick="abrirCadastroItemNotaFiscal(${i})">Cadastrar novo</button>` : ''}
                    <button type="button" class="btn-action btn-secondary" onclick="ignorarItemNotaFiscal(${i})">${linha.ignorado ? 'Reativar' : 'Ignorar'}</button>
                </div>
            </td>
        </tr>`;
    }).join('');

    nfSincronizarCombos();

    // Sugestões de unidade (datalist único) para o campo editável de cada linha.
    const listaUnidades = nfEl('nfUnidadesNotaLista');
    if (listaUnidades) listaUnidades.innerHTML = nfHtmlOpcoesUnidades();

    const pendentes = linhas.filter(l => !l.ignorado && (!l.materialId || l.status === 'novo' || l.status === 'sugestao' || l.status === 'revisao' || (l.descricaoConfiavel === false && !l.descricaoRevisada) || l.precisaRevisao || l.valorUnitario == null || !(l.valorUnitario > 0) || nfConversaoPendente(l)));
    const prontos = linhas.filter(l => !l.ignorado && l.materialId && (l.status === 'auto' || l.status === 'manual') && !(l.descricaoConfiavel === false && !l.descricaoRevisada) && !l.precisaRevisao && l.valorUnitario != null && l.valorUnitario > 0 && !nfConversaoPendente(l));
    const ignorados = linhas.filter(l => l.ignorado);
    const total = prontos.reduce((s, l) => s + l.qtd * l.valorUnitario, 0);
    const totalEntradaEstoque = prontos.reduce((s, l) => {
        const conv = nfConversaoDaLinha(l);
        return s + (conv.fator > 0 ? nfCalcularQtdEstoque(l.qtd, conv.fator) : 0);
    }, 0);
    const totalDocumento = Number(meta.totalDocumento) || 0;
    const divergenciaTotal = totalDocumento > 0 && Math.abs(total - totalDocumento) > Math.max(1, totalDocumento * 0.03);

    const resumoItens = nfEl('nfResumoItens');
    if (resumoItens) {
        resumoItens.innerHTML = `
            <span><strong>${prontos.length}</strong> pronto(s) para entrada</span>
            <span><strong>${pendentes.length}</strong> pendente(s) de confirmação/vínculo</span>
            <span><strong>${ignorados.length}</strong> ignorado(s)</span>
            <span>Valor previsto dos itens prontos: <strong>${Util.moeda(total)}</strong></span>
            <span>Qtd. convertida para o cadastro: <strong>${Util.num(totalEntradaEstoque)}</strong></span>
            ${divergenciaTotal ? `<span style="color:#b45309;font-weight:700;">⚠ Soma dos itens (${Util.moeda(total)}) difere do total do documento (${Util.moeda(totalDocumento)}). Confira quantidades e valores.</span>` : ''}`;
    }

    confirmar.style.display = 'flex';
    const botao = nfEl('nfBtnConfirmar');
    const texto = nfEl('nfConfirmarTexto');
    if (botao) {
        botao.disabled = NotaFiscalEstado.processando || NotaFiscalEstado.commitado || pendentes.length > 0 || prontos.length === 0;
        botao.textContent = NotaFiscalEstado.commitado ? 'Entrada já confirmada' : 'Confirmar entrada no estoque';
    }
    if (texto) {
        texto.textContent = pendentes.length
            ? `Existem ${pendentes.length} item(ns) que precisam de confirmação, vínculo ou cadastro antes de movimentar o estoque.`
            : `${prontos.length} item(ns) prontos. Valor total previsto: ${Util.moeda(total)}.` +
              (divergenciaTotal ? ` Atenção: o total do documento é ${Util.moeda(totalDocumento)}. Confira antes de confirmar.` : ' O saldo só será alterado ao confirmar.');
    }

    if (NotaFiscalEstado.resultado) {
        renderizarResultadoNotaFiscal(NotaFiscalEstado.resultado);
    } else if (resultado) {
        resultado.style.display = 'none';
    }
}

/* Tabela do resultado por item. Os saldos anterior/novo vêm dos próprios
 * `movimentos` retornados por `EstoqueDB.importarNotaFiscal` (solução menos
 * invasiva: não é preciso alterar a assinatura pública da importação). */
function nfTabelaResultadoEntrada(movimentos) {
    const lista = Array.isArray(movimentos) ? movimentos : [];
    if (!lista.length) return '';
    return `<div class="nf-resultado-tabela-wrap">
        <table class="nf-resultado-tabela">
            <thead><tr>
                <th>Item</th>
                <th class="text-right">Qtd. lançada</th>
                <th class="text-right">Saldo anterior</th>
                <th class="text-right">Saldo após a entrada</th>
            </tr></thead>
            <tbody>${lista.map(m => {
                const origem = (m && m.origem) || {};
                const detalheConversao = origem.fatorConversao && origem.fatorConversao !== 1
                    ? `<small>Documento: ${Util.num(origem.qtdDocumento)} ${Util.esc(origem.unDocumento || '')} × ${Util.num(origem.fatorConversao)}</small>`
                    : '';
                return `<tr>
                    <td>${Util.esc(m.desc || '')}${detalheConversao}</td>
                    <td class="text-right"><strong>${Util.num(m.qtd)} ${Util.esc(m.un || '')}</strong></td>
                    <td class="text-right">${Util.num(m.saldoAnterior)} ${Util.esc(m.un || '')}</td>
                    <td class="text-right"><strong>${Util.num(m.saldoNovo)} ${Util.esc(m.un || '')}</strong></td>
                </tr>`;
            }).join('')}</tbody>
        </table>
    </div>`;
}

function renderizarResultadoNotaFiscal(resultado) {
    const caixa = nfEl('nfResultado');
    if (!caixa) return;
    caixa.style.display = 'block';
    caixa.innerHTML = `
        <h3>Entrada confirmada</h3>
        <p>${resultado.movimentos.length} item(ns) lançados no estoque. Valor total da entrada: <strong>${Util.moeda(resultado.totalValor)}</strong>.</p>
        <p class="card-sub">Os lançamentos foram gravados no histórico com a origem da nota fiscal. O saldo agora reflete estas entradas.</p>
        ${nfTabelaResultadoEntrada(resultado.movimentos)}
        <div class="nf-resultado-acoes">
            <button type="button" class="btn-action" onclick="AppRouter.navegarPara('historico')">Ver histórico</button>
            <button type="button" class="btn-action btn-secondary" onclick="AppRouter.navegarPara('estoque')">Consultar estoque</button>
            <button type="button" class="btn-action btn-outline" onclick="limparNotaFiscal()">Nova nota</button>
        </div>`;
}

/* ------------------------------------------------------------
 * Ações de vínculo / edição
 * ------------------------------------------------------------ */
function alterarQtdNotaFiscal(indice, valor) {
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha) return;
    const qtd = nfNumero(valor);
    if (!(qtd > 0)) {
        Util.toast('Informe uma quantidade maior que zero.', 'erro');
        renderizarNotaFiscal();
        return;
    }
    linha.qtd = nfArredondar(qtd);
    linha.total = nfArredondar(linha.qtd * linha.valorUnitario);
    linha.inconsistente = false;
    renderizarNotaFiscal();
}

function alterarValorNotaFiscal(indice, valor) {
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha) return;
    const preco = nfNumero(valor);
    if (preco <= 0) {
        Util.toast('Informe um valor unitário maior que zero.', 'erro');
        renderizarNotaFiscal();
        return;
    }
    linha.valorUnitario = nfArredondar(preco);
    linha.total = nfArredondar(linha.qtd * linha.valorUnitario);
    linha.inconsistente = false;
    linha.precisaRevisao = false;
    linha.motivoPreco = 'manual';
    linha.confiancaPreco = 1;
    linha.confiancaTotal = 1;
    linha.motivosPreco = ['valor unitário informado pelo usuário'];
    renderizarNotaFiscal();
}

function selecionarItemNotaFiscal(indice, materialId) {
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha) return;
    if (!materialId) {
        linha.materialId = null;
        linha.status = 'novo';
        linha.score = 0;
        linha.motivos = [];
    } else {
        const material = EstoqueDB.carregar().materiais.find(m => m.id === parseInt(materialId));
        linha.materialId = parseInt(materialId);
        linha.status = 'manual';
        linha.score = 1;
        linha.descVinculo = material ? material.desc : '';
        linha.motivos = ['vínculo escolhido manualmente'];
        nfMarcarDescricaoParaHistorico(linha, linha.materialId);
    }
    // Um novo vínculo pode ter outra unidade: recalcula o fator (cadastro/linha).
    linha.fatorConversao = null;
    linha.fatorOrigem = '';
    renderizarNotaFiscal();
}

function confirmarSugestaoNotaFiscal(indice) {
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha || !linha.materialId) return;
    if (linha.descricaoConfiavel === false && !linha.descricaoRevisada) {
        Util.toast('Revise a descrição do item antes de confirmar; o texto atual não é confiável.', 'erro');
        return;
    }
    linha.status = 'manual';
    linha.classificacao = 'confirmado';
    linha.motivos = ['sugestão confirmada pelo usuário'];
    linha.fatorConversao = null;
    linha.fatorOrigem = '';
    nfMarcarDescricaoParaHistorico(linha, linha.materialId);
    renderizarNotaFiscal();
}

const NF_LIMITE_DESCRICAO = 160;

function revisarDescricaoItemNotaFiscal(indice) {
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha) return;
    NotaFiscalEstado.descricaoIndice = indice;
    const campo = nfEl('nfDescTexto');
    const reconhecido = linha.textoReconhecido || linha.descOriginal || linha.descricaoDocumento || linha.desc || '';
    if (nfEl('nfDescIndice')) nfEl('nfDescIndice').value = String(indice);
    if (nfEl('nfDescReconhecida')) nfEl('nfDescReconhecida').textContent = reconhecido;
    if (campo) {
        campo.value = linha.desc || reconhecido;
        campo.maxLength = NF_LIMITE_DESCRICAO;
    }
    atualizarFeedbackDescricaoNotaFiscal();
    const modal = nfEl('nfModalDescricao');
    if (modal) modal.style.display = 'flex';
    setTimeout(() => campo && campo.focus(), 60);
}

function atualizarFeedbackDescricaoNotaFiscal() {
    const campo = nfEl('nfDescTexto');
    if (!campo) return;
    const linha = NotaFiscalEstado.linhas[NotaFiscalEstado.descricaoIndice];
    const reconhecido = linha ? String(linha.textoReconhecido || '').trim() : '';
    const valor = String(campo.value || '').replace(/\s+/g, ' ').trim();
    const contador = nfEl('nfDescContador');
    if (contador) {
        contador.textContent = `${valor.length}/${NF_LIMITE_DESCRICAO}`;
        contador.classList.toggle('nf-contador-excedido', valor.length > NF_LIMITE_DESCRICAO);
    }
    const feedback = nfEl('nfDescFeedback');
    if (feedback) {
        const avaliacao = avaliarDescricaoOriginal(valor);
        if (!valor) feedback.innerHTML = '<span style="color:#b91c1c;">Informe o texto do produto.</span>';
        else if (valor.length > NF_LIMITE_DESCRICAO) feedback.innerHTML = '<span style="color:#b91c1c;">O texto excede o limite de 160 caracteres.</span>';
        else if (!avaliacao.confiavel) feedback.innerHTML = `<span style="color:#b45309;">Atenção: ${Util.esc(avaliacao.motivos.slice(0, 2).join('; '))}.</span>`;
        else if (reconhecido && valor !== reconhecido) feedback.innerHTML = '<span style="color:#166534;">✎ Texto revisado em relação ao reconhecido no documento. A descrição técnica do catálogo não será alterada.</span>';
        else feedback.innerHTML = '<span style="color:#64748b;">Texto igual ao reconhecido no documento.</span>';
    }
}

function restaurarTextoReconhecidoDescricao() {
    const linha = NotaFiscalEstado.linhas[NotaFiscalEstado.descricaoIndice];
    const campo = nfEl('nfDescTexto');
    if (!linha || !campo) return;
    campo.value = linha.textoReconhecido || linha.descOriginal || linha.desc || '';
    atualizarFeedbackDescricaoNotaFiscal();
    Util.toast('Texto reconhecido restaurado no campo. Clique em “Salvar revisão” para aplicá-lo.');
}

function fecharRevisaoDescricaoNotaFiscal() {
    const modal = nfEl('nfModalDescricao');
    if (modal) modal.style.display = 'none';
    NotaFiscalEstado.descricaoIndice = null;
}

function salvarRevisaoDescricaoNotaFiscal(evento) {
    if (evento) evento.preventDefault();
    const linha = NotaFiscalEstado.linhas[NotaFiscalEstado.descricaoIndice];
    const campo = nfEl('nfDescTexto');
    if (!linha || !campo) return;
    const nova = String(campo.value || '').replace(/\s+/g, ' ').trim();
    if (!nova) { Util.toast('Informe a descrição do item.', 'erro'); return; }
    if (nova.length > NF_LIMITE_DESCRICAO) {
        Util.toast(`A descrição deve ter no máximo ${NF_LIMITE_DESCRICAO} caracteres.`, 'erro');
        return;
    }
    const avaliacao = avaliarDescricaoOriginal(nova);
    if (!avaliacao.confiavel) {
        Util.toast('A descrição ainda contém texto de cabeçalho/coluna ou dados não confiáveis: ' + avaliacao.motivos.slice(0, 2).join('; '), 'erro');
        atualizarFeedbackDescricaoNotaFiscal();
        return;
    }

    const reconhecido = linha.textoReconhecido || linha.descOriginal || linha.descricaoDocumento || '';
    linha.desc = avaliacao.textoLimpo;
    linha.descricaoDocumento = avaliacao.textoLimpo;
    linha.descricaoConfiavel = true;
    linha.descricaoRevisada = true;
    linha.revisadoEm = new Date().toISOString();
    linha.motivosDescricao = ['revisada pelo usuário'];
    // Nunca altera a descrição técnica do catálogo: apenas o texto do documento.
    linha.materialId = null;
    linha.status = 'novo';
    linha.classificacao = 'sem_correspondencia';
    linha.score = 0;
    linha.motivos = ['descrição revisada; reanalisando vínculo'];
    linha.fatorConversao = null;
    linha.fatorOrigem = '';
    fecharRevisaoDescricaoNotaFiscal();
    calcularVinculosNotaFiscal();
    renderizarNotaFiscal();
    Util.toast(reconhecido && avaliacao.textoLimpo !== reconhecido
        ? 'Descrição revisada e registrada com o texto reconhecido preservado. O catálogo não foi alterado.'
        : 'Descrição confirmada. O catálogo não foi alterado.');
}

function ignorarItemNotaFiscal(indice) {
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha) return;
    linha.ignorado = !linha.ignorado;
    renderizarNotaFiscal();
}

function reanalisarNotaFiscal() {
    if (!NotaFiscalEstado.linhas.length) return;
    NotaFiscalEstado.linhas.forEach(linha => {
        if (linha.status !== 'manual') {
            linha.materialId = null;
            linha.status = 'novo';
            linha.score = 0;
            linha.motivos = [];
        }
    });
    calcularVinculosNotaFiscal();
    renderizarNotaFiscal();
    Util.toast('Itens reanalisados. Vínculos manuais foram preservados.');
}

function limparNotaFiscal() {
    NotaFiscalEstado.arquivo = null;
    NotaFiscalEstado.meta = {};
    NotaFiscalEstado.linhas = [];
    NotaFiscalEstado.resultado = null;
    NotaFiscalEstado.commitado = false;
    NotaFiscalEstado.textoBruto = '';
    NotaFiscalEstado.descricaoIndice = null;
    nfLimparProgresso();
    const file = nfEl('nfFile');
    if (file) file.value = '';
    renderizarNotaFiscal();
}

/* ------------------------------------------------------------
 * Cadastro de item novo direto da nota
 * ------------------------------------------------------------ */
function abrirCadastroItemNotaFiscal(indice) {
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha) return;
    const db = EstoqueDB.carregar();
    NotaFiscalEstado.novoItemIndice = indice;

    const selCat = nfEl('nfNovoCategoria');
    const selUn = nfEl('nfNovoUnidade');
    selCat.innerHTML = db.categorias.map(c => `<option value="${Util.esc(c)}">${Util.esc(c)}</option>`).join('');
    selUn.innerHTML = db.unidades.map(u => `<option value="${Util.esc(u.sigla)}">${Util.esc(u.sigla)} (${Util.esc(u.nome)})</option>`).join('');

    nfEl('nfNovoDesc').value = linha.desc;
    const campoOriginal = nfEl('nfNovoDescOriginal');
    if (campoOriginal) campoOriginal.value = linha.descOriginal || linha.desc || '';
    nfEl('nfNovoPreco').value = linha.valorUnitario || '';
    nfEl('nfNovoMinimo').value = 0;
    const unLinha = nfFamiliaUnidade(linha.un);
    const unExistente = db.unidades.find(u => nfFamiliaUnidade(u.sigla) === unLinha);
    if (unExistente) selUn.value = unExistente.sigla;
    nfEl('nfModalNovoItem').style.display = 'flex';
    setTimeout(() => nfEl('nfNovoDesc').focus(), 50);
}

function fecharCadastroItemNotaFiscal() {
    const modal = nfEl('nfModalNovoItem');
    if (modal) modal.style.display = 'none';
    NotaFiscalEstado.novoItemIndice = null;
}

function salvarNovoItemNotaFiscal(evento) {
    evento.preventDefault();
    const indice = NotaFiscalEstado.novoItemIndice;
    const linha = NotaFiscalEstado.linhas[indice];
    if (!linha) return;

    const desc = nfEl('nfNovoDesc').value.trim();
    if (EstoqueDB.existeDescricao(desc)) {
        if (!confirm(`Já existe um material com a descrição "${desc}". Cadastrar mesmo assim?`)) return;
    }
    const res = EstoqueDB.salvarMaterial({
        desc,
        categoria: nfEl('nfNovoCategoria').value,
        un: nfEl('nfNovoUnidade').value,
        precoUnitario: nfNumero(nfEl('nfNovoPreco').value),
        qtdMinima: nfNumero(nfEl('nfNovoMinimo').value)
    });
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }

    linha.materialId = res.id;
    linha.status = 'manual';
    linha.classificacao = 'confirmado';
    linha.score = 1;
    linha.descricaoConfiavel = true;
    linha.descricaoRevisada = true;
    linha.descVinculo = desc;
    linha.motivos = ['material cadastrado a partir da nota'];
    linha.fatorConversao = null;
    linha.fatorOrigem = '';
    // O histórico só é gravado no commit da entrada; aqui fica apenas em memória.
    nfMarcarDescricaoParaHistorico(linha, res.id);
    fecharCadastroItemNotaFiscal();
    renderizarNotaFiscal();
    Util.toast(`Material #${res.id} cadastrado e vinculado. A entrada ocorre ao confirmar a nota.`);
}

/* ------------------------------------------------------------
 * Confirmação segura da entrada
 * ------------------------------------------------------------ */
function confirmarEntradaNotaFiscal() {
    const linhas = NotaFiscalEstado.linhas;
    const pendentes = linhas.filter(l => !l.ignorado && (!l.materialId || l.status === 'novo' || l.status === 'sugestao' || l.status === 'revisao'));
    if (!linhas.length || pendentes.length) {
        Util.toast('Ainda há itens pendentes de confirmação, vínculo, revisão ou cadastro.', 'erro');
        return;
    }
    const naoRevisadas = linhas.filter(l => !l.ignorado && l.descricaoConfiavel === false && !l.descricaoRevisada);
    if (naoRevisadas.length) {
        Util.toast(`Há ${naoRevisadas.length} item(ns) com descrição não validada. Clique em "Editar descrição" antes de confirmar.`, 'erro');
        return;
    }
    const precosPendentes = linhas.filter(l => !l.ignorado && (
        l.valorUnitario == null || !(l.valorUnitario > 0) || l.precisaRevisao ||
        (l.confiancaPreco != null && l.confiancaPreco < 0.5)
    ));
    if (precosPendentes.length) {
        Util.toast(`Há ${precosPendentes.length} item(ns) com valor unitário ausente, ambíguo ou inconsistente. Preencha/confirme o preço antes de dar entrada.`, 'erro');
        return;
    }
    const prontos = linhas.filter(l => !l.ignorado && l.materialId && (l.status === 'auto' || l.status === 'manual'));
    if (!prontos.length) { Util.toast('Nenhum item pronto para entrada.', 'erro'); return; }

    const conversoesPendentes = prontos.filter(nfConversaoPendente);
    if (conversoesPendentes.length) {
        Util.toast(`Há ${conversoesPendentes.length} item(ns) com unidade do documento diferente do cadastro e sem fator de quantidade válido. Informe o fator na coluna “Qtd. de entrada” antes de confirmar.`, 'erro');
        return;
    }

    const total = prontos.reduce((s, l) => s + l.qtd * l.valorUnitario, 0);
    const totalEstoque = prontos.reduce((s, l) => {
        const conv = nfConversaoDaLinha(l);
        return s + (conv.fator > 0 ? nfCalcularQtdEstoque(l.qtd, conv.fator) : 0);
    }, 0);
    // Resumo por item com a previsão de saldo (leitura do saldo atual antes do commit).
    const resumoItens = prontos.map(l => {
        const conv = nfConversaoDaLinha(l);
        const material = nfMaterialDaLinha(l);
        const qtdEnt = conv.fator > 0 ? nfCalcularQtdEstoque(l.qtd, conv.fator) : 0;
        const atual = material ? (Number(material.qtdEstoque) || 0) : 0;
        const previsto = Math.round((atual + qtdEnt) * 1e6) / 1e6;
        return `• ${material ? material.desc : '#' + l.materialId}: +${Util.num(qtdEnt)} ${material ? material.un : ''} (saldo ${Util.num(atual)} → ${Util.num(previsto)} ${material ? material.un : ''})`;
    }).join('\n');
    if (!confirm(`Confirmar a entrada de ${prontos.length} item(ns) no estoque?\n\nValor total do documento: ${Util.moeda(total)}\nQuantidade convertida para o cadastro: ${Util.num(totalEstoque)}\n\nSaldo previsto por item (previsão, confirmada somente após gravar):\n${resumoItens}\n\nEsta ação altera os saldos e não deve ser repetida.`)) return;

    const res = EstoqueDB.importarNotaFiscal(
        prontos.map(l => {
            const conv = nfConversaoDaLinha(l);
            return {
                materialId: l.materialId,
                qtdDocumento: l.qtd,
                unDocumento: l.un,
                precoDocumento: l.valorUnitario,
                fatorConversao: conv.fator > 0 ? conv.fator : 1,
                // Fator digitado/ajustado na conciliação: aprendido no commit.
                fatorInformado: (conv.incompativel && conv.fator > 0 && conv.origem === 'manual') ? conv.fator : null,
                // Mantidos por compatibilidade; a importação converte os valores.
                qtd: l.qtd, valorUnitario: l.valorUnitario,
                codigo: l.codigo, un: l.un, descNota: l.desc,
                textoReconhecido: l.textoReconhecido || '',
                linhaBruta: l.linhaBruta || '', descricaoConfiavel: l.descricaoConfiavel !== false,
                descricaoRevisada: l.descricaoRevisada === true, revisadoEm: l.revisadoEm || '',
                notaMeta: l.notaMeta
            };
        }),
        Object.assign({}, NotaFiscalEstado.meta, { totalDocumento: total })
    );
    if (!res.ok) { Util.toast(res.erro, 'erro'); return; }

    NotaFiscalEstado.resultado = res;
    NotaFiscalEstado.commitado = true;
    renderizarNotaFiscal();
    renderizarResultadoNotaFiscal(res);
    Util.toast(`Entrada confirmada: ${res.movimentos.length} item(ns), total ${Util.moeda(res.totalValor)}.`);
    try {
        if (window.parent && window.parent !== window) {
            window.parent.postMessage({ tipo: 'estoque-atualizado', origem: 'estoque' }, '*');
        }
    } catch (_) {}
}
