/**
 * DB MANAGER — GERENCIADOR CENTRALIZADO DE LOCALSTORAGE
 * Unifica e sincroniza as operações de leitura, gravação e migração.
 */

const STORAGE_KEY = "estoque_materiais_wallbox_db";
const CURRENT_SCHEMA_VERSION = "1.7.0";
// Arquivo usado SOMENTE na primeira abertura (quando o navegador ainda não tem dados salvos)
const ARQUIVO_CARGA_INICIAL = "data/estoque_inicial.json";

// Usado APENAS ao migrar bases antigas (<= 1.1.0) que ainda não têm cadastro de categorias/unidades:
// preserva as opções que existiam antes. Depois da migração, tudo passa a viver no localStorage.
const MIGRACAO_LEGADA = {
    categorias: ["Infraestrutura", "Cabos", "Proteção", "Fixação", "Ferramental", "Aterramento", "Consumíveis", "Outros"],
    unidades: [
        { sigla: "UN", nome: "Unidade" }, { sigla: "MT", nome: "Metro" }, { sigla: "PC", nome: "Peça" },
        { sigla: "PCT", nome: "Pacote" }, { sigla: "CX", nome: "Caixa" }, { sigla: "RL", nome: "Rolo" }
    ]
};

const TIPOS_MOV = {
    ENTRADA:  { rotulo: "Entrada",  classe: "badge-ok" },
    SAIDA:    { rotulo: "Saída",    classe: "badge-empty" },
    AJUSTE:   { rotulo: "Ajuste",   classe: "badge-alert" },
    CADASTRO: { rotulo: "Cadastro", classe: "badge-info" },
    EXCLUSAO: { rotulo: "Exclusão", classe: "badge-neutral" }
};
const LIMITE_HISTORICO = 5000;
const LIMITE_PRECOS_FORNECEDOR = 10000;
// Conversões de unidade por material (schema 1.5.0): 1 un do documento = fator x un do cadastro.
const LIMITE_CONVERSOES_MATERIAL = 20;
const PRECISAO_CONVERSAO = 1e6;

window.EstoqueDB = {
    itemParaEdicao: null,

    obterEstruturaBase() {
        return {
            schemaVersion: CURRENT_SCHEMA_VERSION,
            dataAtualizacao: new Date().toISOString(),
            materiais: [],
            movimentacoes: [],
            exclusoes: [],
            importacoesNF: [],
            fornecedores: [],
            codigosFornecedor: [],
            // Histórico aditivo de preços por fornecedor+material (schema 1.4.0).
            // Mantém o último preço praticado em cada documento, sem alterar
            // o preço unitário do catálogo.
            precosFornecedor: [],
            /* Camadas de custo (v7): uma por entrada com fornecedor/nota.
               Cada camada guarda a quantidade restante e o ciclo. */
            camadasCusto: [],
            camadasCustoVersao: 1,
            categorias: [],
            unidades: [],
            cotacao: this.cotacaoBase()
        };
    },

    /* ---------- Lista de cotação (rascunho persistente) ---------- */
    cotacaoBase() {
        return {
            numero: '',
            fornecedor: '',
            contato: '',
            necessidade: '',
            obs: '',
            itens: [],
            contador: 0,
            // Alocação item → fornecedor usada para gerar listas separadas.
            // Aditivo: rascunhos antigos sem este campo continuam válidos.
            alocacoes: []
        };
    },

    normalizarCotacao(cot) {
        const base = this.cotacaoBase();
        if (!cot || typeof cot !== 'object') return base;

        const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : 0; };
        const usados = new Set();

        const itens = (Array.isArray(cot.itens) ? cot.itens : [])
            .filter(i => i && typeof i === 'object')
            .map((i, idx) => {
                const materialId = parseInt(i.materialId);
                const idValido = Number.isInteger(materialId) && materialId > 0 ? materialId : null;
                let chave = String(i.chave || (idValido ? 'm' + idValido : '')).trim().replace(/[^0-9a-zA-Z_-]/g, '');
                if (!chave || usados.has(chave)) chave = (idValido ? 'm' + idValido : 'x' + (idx + 1));
                let n = 2;
                while (usados.has(chave)) chave = chave.replace(/-\d+$/, '') + '-' + (n++);
                usados.add(chave);

                return {
                    ...i,
                    chave,
                    materialId: idValido,
                    desc: String(i.desc || '').trim().slice(0, 220),
                    descOriginal: String(i.descOriginal || i.descricaoOriginal || '').replace(/\s+/g, ' ').trim().slice(0, 220),
                    categoria: String(i.categoria || '').trim().slice(0, 60),
                    un: String(i.un || 'UN').trim().toUpperCase().slice(0, 6) || 'UN',
                    qtd: Math.round(num(i.qtd) * 1000) / 1000
                };
            })
            .filter(i => i.desc);

        return {
            numero: String(cot.numero || '').trim().slice(0, 40),
            fornecedor: String(cot.fornecedor || '').trim().slice(0, 120),
            contato: String(cot.contato || '').trim().slice(0, 120),
            necessidade: String(cot.necessidade || '').trim(),
            obs: String(cot.obs || '').trim().slice(0, 800),
            itens,
            contador: Math.max(0, parseInt(cot.contador) || 0),
            alocacoes: (Array.isArray(cot.alocacoes) ? cot.alocacoes : [])
                .filter(a => a && typeof a === 'object')
                .map(a => ({
                    materialId: parseInt(a.materialId),
                    fornecedorId: String(a.fornecedorId || '').trim()
                }))
                .filter(a => Number.isInteger(a.materialId) && a.materialId > 0 && a.fornecedorId)
                .slice(-500)
        };
    },

    arredondar(n) {
        return Math.round((Number(n) || 0) * 1000) / 1000;
    },

    /* ---------- Conversões de unidade (schema 1.5.0) ----------
     * Recurso aditivo: cada material pode guardar pares unidade -> fator
     * (ex.: 1 CX = 100 UN). Materiais sem o campo continuam válidos.
     */
    familiaUnidade(un) {
        const u = String(un == null ? '' : un).toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!u) return '';
        if (['UN', 'UND', 'UNID', 'UNIDADE', 'PC', 'PECA', 'PAR'].includes(u)) return 'UN';
        if (['MT', 'M', 'METRO', 'M2', 'M3'].includes(u)) return 'MT';
        if (['CX', 'CAIXA'].includes(u)) return 'CX';
        if (['PCT', 'PACOTE'].includes(u)) return 'PCT';
        if (['RL', 'ROLO'].includes(u)) return 'RL';
        if (['LT', 'L', 'LITRO'].includes(u)) return 'LT';
        return u;
    },

    normalizarConversoes(valor) {
        const lista = (Array.isArray(valor) ? valor : [])
            .filter(c => c && typeof c === 'object')
            .map(c => {
                const un = String(c.un != null ? c.un : c.unidade).replace(/\s+/g, '').toUpperCase().slice(0, 6);
                const bruto = c.fator != null ? c.fator : c.factor;
                const n = Number(bruto);
                const fator = Number.isFinite(n) && n > 0 ? Math.round(n * PRECISAO_CONVERSAO) / PRECISAO_CONVERSAO : 0;
                return { ...c, un, fator };
            })
            .filter(c => c.un && c.fator > 0);
        // Uma entrada por unidade (a última definição prevalece), limite de 20.
        const porUnidade = new Map();
        lista.forEach(c => porUnidade.set(c.un, c));
        return Array.from(porUnidade.values()).slice(-LIMITE_CONVERSOES_MATERIAL);
    },

    /* Helper puro: quantidade de estoque = quantidade do documento x fator. */
    calcularQuantidadeEstoque(qtd, fator) {
        const q = Number(qtd);
        const f = Number(fator);
        if (!Number.isFinite(q) || !Number.isFinite(f) || f <= 0) return 0;
        return Math.round(q * f * PRECISAO_CONVERSAO) / PRECISAO_CONVERSAO;
    },

    /* Fator cadastrado para converter a unidade do documento na unidade do
     * material. Retorna 1 para a mesma unidade/família, o fator cadastrado ou
     * null quando não há conversão conhecida. */
    obterConversaoMaterial(materialId, unDocumento) {
        const id = parseInt(materialId);
        if (!Number.isInteger(id) || id <= 0) return null;
        const db = this.carregar();
        const material = (db.materiais || []).find(m => m.id === id);
        if (!material) return null;
        return this._resolverFatorConversao(material, unDocumento, null);
    },

    _resolverFatorConversao(material, unDocumento, fatorInformado) {
        if (!material) return null;
        const unDoc = String(unDocumento == null ? '' : unDocumento).replace(/\s+/g, '').toUpperCase().slice(0, 6);
        const unMat = String(material.un == null ? '' : material.un).replace(/\s+/g, '').toUpperCase().slice(0, 6);
        const informado = Number(fatorInformado);
        if (Number.isFinite(informado) && informado > 0) {
            return Math.round(informado * PRECISAO_CONVERSAO) / PRECISAO_CONVERSAO;
        }
        if (!unDoc || !unMat) return 1;
        if (unDoc === unMat) return 1;
        if (this.familiaUnidade(unDoc) === this.familiaUnidade(unMat)) return 1;
        const conv = this.normalizarConversoes(material.conversoes).find(c => c.un === unDoc);
        return conv ? conv.fator : null;
    },

    _salvarConversaoNoDb(db, materialId, un, fator) {
        const id = parseInt(materialId);
        const material = (db.materiais || []).find(m => m.id === id);
        if (!material) return { ok: false, erro: 'Material não encontrado.' };
        const unNormalizada = String(un == null ? '' : un).replace(/\s+/g, '').toUpperCase().slice(0, 6);
        const n = Number(fator);
        const f = Number.isFinite(n) && n > 0 ? Math.round(n * PRECISAO_CONVERSAO) / PRECISAO_CONVERSAO : 0;
        if (!unNormalizada) return { ok: false, erro: 'Informe a unidade do documento.' };
        if (!(f > 0)) return { ok: false, erro: 'O fator de conversão deve ser maior que zero.' };
        const conversoes = this.normalizarConversoes(material.conversoes);
        const idx = conversoes.findIndex(c => c.un === unNormalizada);
        const registro = idx >= 0
            ? { ...conversoes[idx], un: unNormalizada, fator: f }
            : { un: unNormalizada, fator: f };
        if (idx >= 0) conversoes[idx] = registro;
        else conversoes.push(registro);
        material.conversoes = this.normalizarConversoes(conversoes);
        return { ok: true, materialId: id, conversao: registro, conversoes: material.conversoes };
    },

    salvarConversaoMaterial(materialId, un, fator) {
        const db = this.carregar();
        const res = this._salvarConversaoNoDb(db, materialId, un, fator);
        if (!res.ok) return res;
        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return res;
    },

    /* ---------- Descrições originais vindas de documentos ----------
     * Recurso aditivo (schema 1.3.0): cada material pode guardar o texto
     * exatamente como veio do fornecedor/NF, sem substituir a descrição
     * normalizada do catálogo. Registros antigos continuam válidos.
     */
    _limparDescricaoOriginal(valor) {
        return String(valor ?? '').replace(/\s+/g, ' ').trim();
    },

    /** Texto normalizado para comparação/deduplicação: sem acento, espaços
     * colapsados e maiúsculas. Não altera o texto exibido. */
    _normalizarTextoDescricao(valor) {
        return this._limparDescricaoOriginal(valor)
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .toUpperCase();
    },

    _hashDescricao(chave) {
        let h = 0;
        const texto = String(chave || '');
        for (let i = 0; i < texto.length; i++) h = ((h * 31) + texto.charCodeAt(i)) | 0;
        return 'do_' + (h >>> 0).toString(36);
    },

    /**
     * Chave estável de deduplicação: material + fornecedor (id ou nome
     * normalizado) + texto normalizado. Ignora origem/documento de propósito:
     * a mesma descrição do mesmo fornecedor é uma só, mesmo vinda de manual,
     * orçamento ou nota.
     */
    _chaveDedupeDescricao(registro, materialId = '') {
        if (!registro) return '';
        const nome = this._normalizarNomeFornecedor(registro.fornecedor || '');
        const fornecedor = nome
            ? 'nome:' + nome
            : (registro.fornecedorId ? 'id:' + String(registro.fornecedorId).trim() : 'sem');
        return [
            String(materialId || registro.materialId || ''),
            fornecedor,
            this._normalizarTextoDescricao(registro.texto || registro.descricao || registro.desc)
        ].join('|');
    },

    _normalizarOrigemDescricao(origem) {
        const o = String(origem || '').trim().toLowerCase();
        if (o === 'orcamento' || o === 'orçamento' || o === 'proposta') return 'orcamento';
        if (o === 'pedido' || o === 'pedido_compra' || o === 'pedido-de-compra') return 'pedido';
        if (o === 'manual' || o === 'cadastro') return 'manual';
        if (o === 'manual_revisado' || o === 'revisado') return 'manual_revisado';
        if (o === 'documento') return 'documento';
        return 'nota_fiscal';
    },

    /**
     * Validador central da descrição original. Reprovamos texto que claramente
     * veio de cabeçalho, coluna, rodapé, dados fiscais ou valores monetários.
     * Retorna { confiavel, motivos, textoLimpo }.
     */
    avaliarDescricaoOriginal(texto) {
        const bruto = String(texto ?? '');
        const limpo = this._limparDescricaoOriginal(bruto).replace(/[|¦]/g, ' ').replace(/\s+/g, ' ').trim();
        const motivos = [];
        if (!limpo || limpo.length < 3) motivos.push('descrição vazia ou curta demais');
        if (limpo.length > 160) motivos.push('texto longo demais para uma descrição de produto');
        if (/[\t|¦]/.test(bruto)) motivos.push('contém separador de tabela (tab/pipe)');

        const semAcento = limpo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
        const rotulos = [
            'DESCRICAO', 'DESCRICAO DO PRODUTO', 'PRODUTO', 'DISCRIMINACAO',
            'QTD', 'QUANTIDADE', 'UNIDADE', 'UN', 'VALOR UNITARIO', 'VL UNIT',
            'PRECO UNITARIO', 'VALOR TOTAL', 'TOTAL', 'SUBTOTAL', 'CNPJ', 'CPF',
            'CEP', 'TELEFONE', 'FONE', 'EMAIL', 'ENDERECO', 'DESTINATARIO',
            'FORNECEDOR', 'CLIENTE', 'ORCAMENTO', 'PEDIDO', 'PROPOSTA', 'DANFE',
            'NOTA FISCAL', 'CONDICOES DE PAGAMENTO', 'PAGAMENTO', 'OBSERVACOES',
            'CHAVE DE ACESSO', 'PROTOCOLO', 'BASE DE CALCULO', 'FRETE', 'DESCONTO',
            'TRANSPORTE', 'TRANSPORTADORA', 'INSCRICAO ESTADUAL'
        ];
        const encontrados = rotulos.filter(r => new RegExp('(^|\\s)' + r.replace(/\s+/g, '\\s+') + '($|\\s)').test(semAcento));
        if (encontrados.length) motivos.push('contém rótulo de coluna/cabeçalho: ' + encontrados.slice(0, 3).join(', '));

        if (/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/.test(bruto) || /\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/.test(bruto)) motivos.push('contém CNPJ/CPF');
        if (/\b\d{5}-?\d{3}\b/.test(bruto)) motivos.push('contém CEP');
        if (/\(?\d{2}\)?\s?\d{4,5}[-\s]?\d{4}/.test(bruto)) motivos.push('contém telefone');
        if (/[\w.+-]+@[\w.-]+\.\w+/.test(bruto)) motivos.push('contém e-mail');
        if (/\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b/.test(bruto)) motivos.push('contém data');

        const tokens = limpo.split(/\s+/).filter(Boolean);
        const numericos = tokens.filter(t => /^R?\$?\s*-?\d{1,3}(?:\.\d{3})*(?:,\d{2,4})?$|^-?\d+(?:[.,]\d+)?%?$/.test(t));
        const alfabeticos = tokens.filter(t => /[A-Za-zÀ-ÿ]{2,}/.test(t));
        if (!alfabeticos.length) motivos.push('não contém palavras de produto (maioria numérica)');
        if (numericos.length >= 3 && alfabeticos.length <= 1) motivos.push('maioria numérica');
        if (tokens.length >= 4 && numericos.length / tokens.length > 0.6 && alfabeticos.length <= 2) motivos.push('maioria numérica');
        if (/R\$/.test(bruto) && alfabeticos.length < 3) motivos.push('valor monetário isolado');
        if (limpo.length > 120 && !/[,;:()\/-]/.test(limpo)) motivos.push('texto longo sem pontuação de produto');

        // Repetição de tokens de cabeçalho (ex.: DESCRICAO QTD DESCRICAO TOTAL).
        const repeticoes = {};
        tokens.map(t => t.toUpperCase()).forEach(t => { repeticoes[t] = (repeticoes[t] || 0) + 1; });
        if (Object.values(repeticoes).some(n => n >= 3)) motivos.push('repetição de tokens de cabeçalho');

        return { confiavel: motivos.length === 0, motivos: [...new Set(motivos)], textoLimpo: limpo };
    },

    _normalizarRegistroDescricaoOriginal(registro, materialId = '') {
        if (!registro || typeof registro !== 'object') return null;
        const texto = this._limparDescricaoOriginal(registro.texto ?? registro.descricao ?? registro.desc);
        if (!texto) return null;
        const textoReconhecido = this._limparDescricaoOriginal(
            registro.textoReconhecido ?? registro.descricaoReconhecida ?? registro.textoOriginalDoc ?? texto
        );
        const data = String(registro.data || '').trim();
        const revisado = registro.revisado === true || this._normalizarOrigemDescricao(registro.origem) === 'manual_revisado';
        const revisadoEm = revisado
            ? ((registro.revisadoEm && !isNaN(new Date(registro.revisadoEm))) ? registro.revisadoEm : String(registro.criadoEm || '') || new Date().toISOString())
            : '';
        // Preserva campos desconhecidos de registros antigos/futuros (nunca descarta).
        const normalizado = {
            ...registro,
            texto,
            textoReconhecido: textoReconhecido || texto,
            origem: this._normalizarOrigemDescricao(registro.origem),
            // Código do item no fornecedor (schema 1.6.0). Aditivo.
            codigo: String(registro.codigo ?? registro.codigoFornecedor ?? '').trim().slice(0, 80),
            documentoId: String(registro.documentoId || registro.chave || '').trim().slice(0, 120),
            documentoNumero: String(registro.documentoNumero || registro.numero || '').trim().slice(0, 60),
            data: data.slice(0, 30),
            fornecedorId: String(registro.fornecedorId || '').trim(),
            fornecedor: String(registro.fornecedor || '').trim().slice(0, 160),
            linhaBruta: String(registro.linhaBruta || '').replace(/\s+/g, ' ').trim().slice(0, 500),
            confiavel: registro.confiavel !== false,
            revisado,
            revisadoEm,
            criadoEm: (registro.criadoEm && !isNaN(new Date(registro.criadoEm)))
                ? registro.criadoEm
                : new Date().toISOString()
        };
        const chave = this._chaveDedupeDescricao(normalizado, materialId);
        normalizado.id = String(registro.id || this._hashDescricao(chave));
        return normalizado;
    },

    /** Mescla dois registros deduplicados. `base` é o mais recente e prevalece;
     * o outro só completa metadados vazios e revisões, sem perder o texto. */
    _mesclarRegistrosDescricao(base, outro) {
        if (!outro) return base;
        const preencher = (campo) => {
            if ((base[campo] == null || base[campo] === '') && outro[campo] != null) base[campo] = outro[campo];
        };
        ['codigo', 'fornecedorId', 'fornecedor', 'documentoId', 'documentoNumero', 'data', 'linhaBruta'].forEach(preencher);
        if (!base.textoReconhecido && outro.textoReconhecido) base.textoReconhecido = outro.textoReconhecido;
        if (outro.revisado === true) {
            base.revisado = true;
            if (!base.revisadoEm || String(outro.revisadoEm || '') > String(base.revisadoEm)) base.revisadoEm = outro.revisadoEm || base.revisadoEm;
        }
        const revisoes = [
            ...(Array.isArray(outro.revisoes) ? outro.revisoes : []),
            ...(Array.isArray(base.revisoes) ? base.revisoes : [])
        ];
        if (revisoes.length) base.revisoes = revisoes.slice(-30);
        if (outro.primeiroEm && (!base.primeiroEm || String(outro.primeiroEm) < String(base.primeiroEm))) base.primeiroEm = outro.primeiroEm;
        return base;
    },

    _chaveRegistroDescricaoOriginal(registro) {
        return [
            this._normalizarOrigemDescricao(registro.origem),
            String(registro.documentoId || '').trim().toLowerCase(),
            String(registro.documentoNumero || '').trim().toLowerCase(),
            this._limparDescricaoOriginal(registro.textoReconhecido || registro.texto).toLowerCase()
        ].join('|');
    },

    /**
     * Chave de documento + texto reconhecido (sem a origem). Usada para que a
     * revisão atualize o mesmo registro já criado pela leitura automática,
     * em vez de criar um duplicado.
     */
    _chaveDocumentoTextoDescricao(registro) {
        return [
            String(registro.documentoId || '').trim().toLowerCase(),
            String(registro.documentoNumero || '').trim().toLowerCase(),
            this._limparDescricaoOriginal(registro.textoReconhecido || registro.texto).toLowerCase()
        ].join('|');
    },

    /**
     * Normaliza o histórico de descrições de nota de entrada, deduplicando por
     * material + fornecedor + texto normalizado (sem acento/maiúsculas).
     * O registro mais recente prevalece e recebe os metadados dos anteriores.
     * Preenche fornecedorId apenas quando o nome casa exatamente com
     * fornecedores[] (nunca inventa vínculo).
     */
    normalizarDescricoesOriginais(item, db = null) {
        const mapa = new Map();
        const fornecedores = db && Array.isArray(db.fornecedores) ? db.fornecedores : [];
        const materialId = item && item.id ? item.id : (item && item.materialId) || '';
        const acharFornecedor = registro => {
            if (registro.fornecedorId) return registro.fornecedorId;
            const nome = this._normalizarNomeFornecedor(registro.fornecedor);
            if (!nome) return '';
            const encontrado = fornecedores.find(f => this._normalizarNomeFornecedor(f.nome) === nome);
            return encontrado ? encontrado.id : '';
        };
        const adicionar = registro => {
            const normalizado = this._normalizarRegistroDescricaoOriginal(registro, materialId);
            if (!normalizado) return;
            if (!normalizado.fornecedorId) normalizado.fornecedorId = acharFornecedor(normalizado);
            if (!normalizado.fornecedor && normalizado.fornecedorId) {
                const fornecedor = fornecedores.find(f => String(f.id) === String(normalizado.fornecedorId));
                if (fornecedor) normalizado.fornecedor = fornecedor.nome;
            }
            normalizado.id = String(registro.id || this._hashDescricao(this._chaveDedupeDescricao(normalizado, materialId)));
            if (!normalizado.primeiroEm) normalizado.primeiroEm = normalizado.criadoEm;
            const chave = this._chaveDedupeDescricao(normalizado, materialId);
            const existente = mapa.get(chave);
            if (!existente) {
                mapa.set(chave, normalizado);
                return;
            }
            const normalizadoEhMaisRecente = String(normalizado.criadoEm || '') >= String(existente.criadoEm || '');
            mapa.set(chave, normalizadoEhMaisRecente
                ? this._mesclarRegistrosDescricao(normalizado, existente)
                : this._mesclarRegistrosDescricao(existente, normalizado));
        };
        (item && Array.isArray(item.descricoesOriginais) ? item.descricoesOriginais : []).forEach(adicionar);
        if (!mapa.size && item && item.descricaoOriginal) {
            adicionar({
                texto: item.descricaoOriginal,
                origem: item.origemDescricao || 'manual',
                documentoId: item.documentoId || '',
                documentoNumero: item.documentoNumero || '',
                data: item.dataDocumento || '',
                fornecedor: item.fornecedorDescricao || ''
            });
        }
        return [...mapa.values()]
            .sort((a, b) => String(a.criadoEm || '').localeCompare(String(b.criadoEm || '')))
            .slice(-200);
    },

    /**
     * Registra (ou reaproveita) uma descrição de nota de entrada em um material
     * já existente. Deduplica por material + fornecedor + texto normalizado.
     * Não grava no localStorage; o chamador decide quando salvar.
     */
    _registrarDescricaoOriginalNoDb(db, materialId, dados = {}) {
        const item = (db.materiais || []).find(m => m.id === parseInt(materialId));
        if (!item) return { adicionado: false, registro: null };
        const registro = this._normalizarRegistroDescricaoOriginal(dados, item.id);
        if (!registro) return { adicionado: false, registro: null };
        const revisado = dados.revisado === true || registro.origem === 'manual_revisado';
        const avaliacao = this.avaliarDescricaoOriginal(registro.texto);
        if (!revisado && !avaliacao.confiavel) {
            return { adicionado: false, registro: null, rejeitado: true, motivos: avaliacao.motivos };
        }
        // Sempre normaliza antes de comparar: garante id estável e nome do
        // fornecedor coerente entre registros antigos e novos.
        item.descricoesOriginais = this.normalizarDescricoesOriginais(item, db);
        if (!registro.fornecedor && registro.fornecedorId) {
            const fornecedor = (db.fornecedores || []).find(f => String(f.id) === String(registro.fornecedorId));
            if (fornecedor) registro.fornecedor = fornecedor.nome;
        }
        const chave = this._chaveDedupeDescricao(registro, item.id);
        const existente = item.descricoesOriginais.find(r =>
            String(r.id || '') === String(registro.id) ||
            this._chaveDedupeDescricao(r, item.id) === chave
        );
        if (existente) {
            // Mesmo material + fornecedor + texto: atualiza metadados sem criar
            // duplicata. A revisão preserva o histórico append-only interno.
            const textoAnterior = existente.texto;
            if (revisado && textoAnterior !== registro.texto) {
                if (!Array.isArray(existente.revisoes)) existente.revisoes = [];
                existente.revisoes.push({
                    texto: textoAnterior,
                    origem: existente.origem,
                    revisadoEm: existente.revisadoEm || existente.criadoEm || '',
                    registradoEm: new Date().toISOString()
                });
                if (existente.revisoes.length > 20) existente.revisoes.splice(0, existente.revisoes.length - 20);
            }
            // O registro mais recente prevalece nos metadados do documento.
            if (String(registro.criadoEm || '') >= String(existente.criadoEm || '')) {
                ['codigo', 'documentoId', 'documentoNumero', 'data', 'fornecedorId', 'fornecedor', 'linhaBruta'].forEach(campo => {
                    if (registro[campo]) existente[campo] = registro[campo];
                });
                existente.criadoEm = registro.criadoEm;
                if (!existente.primeiroEm) existente.primeiroEm = registro.criadoEm;
            } else {
                this._mesclarRegistrosDescricao(existente, registro);
            }
            if (revisado) {
                existente.texto = registro.texto;
                existente.origem = registro.origem;
                existente.revisado = true;
                existente.revisadoEm = registro.revisadoEm || new Date().toISOString();
                if (!existente.textoReconhecido) existente.textoReconhecido = registro.textoReconhecido || registro.texto;
            }
            // O registro existente continua sendo o mesmo id estável.
            item.descricaoOriginal = existente.texto;
            return { adicionado: false, atualizado: true, registro: existente };
        }
        item.descricoesOriginais.push(registro);
        if (item.descricoesOriginais.length > 200) {
            item.descricoesOriginais.splice(0, item.descricoesOriginais.length - 200);
        }
        item.descricaoOriginal = registro.texto;
        return { adicionado: true, registro };
    },

    /**
     * Registra descrições de nota de entrada em lote (uma única gravação).
     * lista: [{ materialId, texto, origem, documentoId, documentoNumero, data, fornecedor }]
     */
    registrarDescricoesOriginais(lista) {
        const registros = (Array.isArray(lista) ? lista : [])
            .filter(r => r && parseInt(r.materialId) > 0 && this._limparDescricaoOriginal(r.texto || r.descricao));
        if (!registros.length) return { ok: true, adicionadas: 0 };
        const db = this.carregar();
        let adicionadas = 0;
        let atualizadas = 0;
        const rejeitadas = [];
        registros.forEach(r => {
            const res = this._registrarDescricaoOriginalNoDb(db, r.materialId, r);
            if (res.adicionado) adicionadas++;
            else if (res.atualizado) atualizadas++;
            else if (res.rejeitado) rejeitadas.push({ materialId: parseInt(r.materialId), texto: String(r.texto || ''), motivos: res.motivos || [] });
        });
        if (!adicionadas && !atualizadas) return { ok: true, adicionadas: 0, atualizadas: 0, rejeitadas };
        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar as descrições de nota de entrada.', adicionadas: 0, atualizadas: 0, rejeitadas };
        return { ok: true, adicionadas, atualizadas, rejeitadas };
    },

    obterDescricoesOriginais(materialId) {
        const db = this.carregar();
        const item = (db.materiais || []).find(m => m.id === parseInt(materialId));
        return item ? this.normalizarDescricoesOriginais(item, db) : [];
    },

    /**
     * Remove manualmente uma descrição de nota de entrada do histórico do
     * material. Localiza pelo `id` estável gerado na normalização ou pela
     * chave composta (material|fornecedor|texto) — nunca por posição.
     * Não altera saldo nem movimentações.
     */
    removerDescricaoOriginal(materialId, chaveOuId) {
        const id = parseInt(materialId);
        if (!Number.isInteger(id) || id <= 0) return { ok: false, erro: 'Material inválido.' };
        const alvo = String(chaveOuId == null ? '' : chaveOuId).trim();
        if (!alvo) return { ok: false, erro: 'Informe a descrição a remover.' };
        const db = this.carregar();
        const item = (db.materiais || []).find(m => m.id === id);
        if (!item) return { ok: false, erro: 'Material não encontrado.' };
        const lista = this.normalizarDescricoesOriginais(item, db);
        const indice = lista.findIndex(r =>
            String(r.id || '') === alvo ||
            this._chaveDedupeDescricao(r, item.id) === alvo
        );
        if (indice < 0) return { ok: false, erro: 'Descrição não encontrada no histórico deste material.' };
        const removido = lista.splice(indice, 1)[0];
        item.descricoesOriginais = lista;
        item.descricaoOriginal = lista.length ? lista[lista.length - 1].texto : '';
        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return { ok: true, removido, restantes: lista.length };
    },

    /**
     * Agrupa as descrições originais de um material por fornecedor.
     * Retorna [{ fornecedorId, fornecedor, registros: [...] }].
     * Registros sem fornecedor identificado ficam no grupo "Sem fornecedor".
     */
    obterDescricoesOriginaisPorFornecedor(materialId) {
        const db = this.carregar();
        const item = (db.materiais || []).find(m => m.id === parseInt(materialId));
        if (!item) return [];
        const registros = this.normalizarDescricoesOriginais(item, db);
        const mapa = new Map();
        registros.forEach(r => {
            const fornecedor = (db.fornecedores || []).find(f => f.id === r.fornecedorId);
            const chave = r.fornecedorId || ('nome:' + this._normalizarNomeFornecedor(r.fornecedor || ''));
            if (!mapa.has(chave)) {
                mapa.set(chave, {
                    fornecedorId: r.fornecedorId || '',
                    fornecedor: (fornecedor && fornecedor.nome) || r.fornecedor || 'Sem fornecedor identificado',
                    registros: []
                });
            }
            mapa.get(chave).registros.push(r);
        });
        return [...mapa.values()]
            .map(g => ({ ...g, registros: g.registros.sort((a, b) => String(a.criadoEm).localeCompare(String(b.criadoEm))) }))
            .sort((a, b) => a.fornecedor.localeCompare(b.fornecedor, 'pt-BR'));
    },

    /* ---------- Histórico de preços por fornecedor (schema 1.4.0) ---------- */
    _normalizarPrecoFornecedor(registro) {
        if (!registro || typeof registro !== 'object') return null;
        const lerNumero = (valor) => {
            if (typeof valor === 'number') return valor;
            let texto = String(valor ?? '').trim().replace(/\s/g, '').replace(/R\$/g, '');
            if (!texto) return NaN;
            if (texto.includes(',') && texto.includes('.')) texto = texto.replace(/\./g, '').replace(',', '.');
            else if (texto.includes(',')) texto = texto.replace(',', '.');
            const n = parseFloat(texto);
            return Number.isFinite(n) ? n : NaN;
        };
        const preco = lerNumero(registro.preco ?? registro.valorUnitario ?? registro.ultimoPreco);
        const materialId = parseInt(registro.materialId);
        const fornecedorId = String(registro.fornecedorId || '').trim();
        if (!Number.isFinite(preco) || preco < 0) return null;
        if (!Number.isInteger(materialId) || materialId <= 0 || !fornecedorId) return null;
        const data = String(registro.data || '').trim().slice(0, 30);
        return {
            ...registro,
            id: String(registro.id || 'pr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6)),
            fornecedorId,
            fornecedor: String(registro.fornecedor || '').trim().slice(0, 160),
            materialId,
            codigo: String(registro.codigo || '').trim().slice(0, 80),
            descricaoFornecedor: String(registro.descricaoFornecedor || '').replace(/\s+/g, ' ').trim().slice(0, 200),
            unFornecedor: String(registro.unFornecedor || '').trim().toUpperCase().slice(0, 8),
            preco: Math.round(preco * 10000) / 10000,
            // Quantidade comprada (unidade de estoque). Usada no histórico
            // por fornecedor e no custo médio por camadas.
            quantidade: Math.max(0, lerNumero(registro.quantidade ?? registro.qtde) || 0),
            data,
            documentoId: String(registro.documentoId || '').trim().slice(0, 120),
            documentoNumero: String(registro.documentoNumero || '').trim().slice(0, 60),
            origem: this._normalizarOrigemDescricao(registro.origem),
            criadoEm: (registro.criadoEm && !isNaN(new Date(registro.criadoEm)))
                ? registro.criadoEm
                : new Date().toISOString()
        };
    },

    /** Normaliza e limita o histórico de preços, preservando os mais recentes. */
    normalizarPrecosFornecedor(lista) {
        const normalizados = (Array.isArray(lista) ? lista : [])
            .map(r => this._normalizarPrecoFornecedor(r))
            .filter(Boolean);
        return normalizados.slice(-LIMITE_PRECOS_FORNECEDOR);
    },

    _chavePrecoFornecedor(registro) {
        return [
            registro.fornecedorId,
            registro.materialId,
            String(registro.codigo || '').toLowerCase(),
            String(registro.preco),
            String(registro.documentoId || '').toLowerCase(),
            String(registro.documentoNumero || '').toLowerCase(),
            String(registro.data || ''),
            String(registro.quantidade || 0)
        ].join('|');
    },

    /**
     * Registra um preço praticado por um fornecedor para um material.
     * Idempotente: o mesmo documento/preço não é gravado duas vezes.
     * Não salva no localStorage; o chamador decide quando salvar.
     */
    _registrarPrecoFornecedorNoDb(db, dados = {}) {
        if (!db || !Array.isArray(db.precosFornecedor)) db.precosFornecedor = [];
        const registro = this._normalizarPrecoFornecedor(dados);
        if (!registro) return null;
        if (!(db.fornecedores || []).some(f => f.id === registro.fornecedorId)) return null;
        if (!(db.materiais || []).some(m => m.id === registro.materialId)) return null;
        const chave = this._chavePrecoFornecedor(registro);
        const existente = db.precosFornecedor.find(r => this._chavePrecoFornecedor(r) === chave);
        if (existente) return existente;
        db.precosFornecedor.push(registro);
        if (db.precosFornecedor.length > LIMITE_PRECOS_FORNECEDOR) {
            db.precosFornecedor.splice(0, db.precosFornecedor.length - LIMITE_PRECOS_FORNECEDOR);
        }
        return registro;
    },

    /* ---------------- Custo médio por camadas (v7) ----------------
     * A regra completa vive em js/modelo/custo-medio.js (CustoMedio).
     * Aqui só persistimos o estado no objeto db e recalculamos o preço
     * do catálogo. NUNCA alteramos valorUnitario de movimentações passadas.
     */
    _garantirCamadas(db) {
        if (!db || !Array.isArray(db.camadasCusto)) db.camadasCusto = [];
        return db.camadasCusto;
    },

    obterCamadasMaterial(materialId) {
        const db = this.carregar();
        const id = parseInt(materialId);
        return (db.camadasCusto || [])
            .filter(c => Number(c.materialId) === id)
            .sort((a, b) => String(a.data || a.criadoEm).localeCompare(String(b.data || b.criadoEm)));
    },

    /** Custo médio ponderado pelas quantidades restantes das camadas válidas. */
    custoMedioPonderado(materialId) {
        const db = this.carregar();
        const material = (db.materiais || []).find(m => m.id === parseInt(materialId));
        if (!material) return 0;
        const resultado = typeof CustoMedio !== 'undefined'
            ? CustoMedio.calcularCustoMedio(db.camadasCusto || [], material.id, { material })
            : null;
        return resultado ? resultado.custo : (Number(material.precoUnitario) || 0);
    },

    /** Resumo completo do item para o cadastro (custo, ciclo, fornecedores). */
    obterResumoCustoMaterial(materialId) {
        const db = this.carregar();
        const material = (db.materiais || []).find(m => m.id === parseInt(materialId));
        if (!material || typeof CustoMedio === 'undefined') return null;
        return CustoMedio.resumoMaterial(db.camadasCusto || [], material);
    },

    /** Recalcula o preço do catálogo a partir das camadas e grava auditoria. */
    _recalcularPrecoMaterial(db, materialId, quando) {
        const material = (db.materiais || []).find(m => m.id === parseInt(materialId));
        if (!material || typeof CustoMedio === 'undefined') return null;
        const resultado = CustoMedio.calcularCustoMedio(db.camadasCusto || [], material.id, { material });
        if (!resultado || resultado.referencia) return null;
        const anterior = Number(material.precoUnitario) || 0;
        if (Math.abs(anterior - resultado.custo) > 1e-9) material.precoAnterior = anterior;
        material.precoUnitario = resultado.custo;
        material.custoMedioEm = quando || new Date().toISOString();
        return resultado.custo;
    },

    /** Aplica consumo/entrada de camadas para uma movimentação já validada. */
    _aplicarCamadasMovimento(db, material, tipo, qtd, dados = {}) {
        if (!material || typeof CustoMedio === 'undefined') return;
        const camadas = this._garantirCamadas(db);
        CustoMedio.aplicarMovimento(camadas, material, tipo, qtd, {
            saldoAnterior: dados.saldoAnterior,
            saldoNovo: dados.saldoNovo,
            precoReferencia: Number(material.precoUnitario) || 0,
            // ENTRADA lançada fora da nota fiscal não tem fornecedor/NF:
            // cria camada sem fornecedor ao preço do lançamento.
            semNota: tipo === 'ENTRADA',
            data: dados.data || new Date().toISOString()
        });
        this._recalcularPrecoMaterial(db, material.id, dados.data);
    },

    /** Versão pública: registra e grava um preço de fornecedor. */
    registrarPrecoFornecedor(dados = {}) {
        const db = this.carregar();
        const registro = this._registrarPrecoFornecedorNoDb(db, dados);
        if (!registro) return { ok: false, erro: 'Informe fornecedor, material e preço válido.' };
        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return { ok: true, registro };
    },

    /** Histórico completo de preços de um material, do mais antigo ao mais recente. */
    obterPrecosDoMaterial(materialId) {
        const db = this.carregar();
        const id = parseInt(materialId);
        return (db.precosFornecedor || [])
            .filter(r => r.materialId === id)
            .sort((a, b) => String(a.criadoEm).localeCompare(String(b.criadoEm)));
    },

    /**
     * Último preço de cada fornecedor para um material.
     * Retorna [{ fornecedorId, fornecedor, preco, data, codigo, unFornecedor, ... }].
     */
    obterUltimosPrecosMaterial(materialId) {
        const db = this.carregar();
        const id = parseInt(materialId);
        const mapa = new Map();
        (db.precosFornecedor || []).filter(r => r.materialId === id).forEach(r => {
            const atual = mapa.get(r.fornecedorId);
            if (!atual || String(r.criadoEm) >= String(atual.criadoEm)) mapa.set(r.fornecedorId, r);
        });
        const codigos = db.codigosFornecedor || [];
        return [...mapa.values()]
            .map(r => {
                const fornecedor = (db.fornecedores || []).find(f => f.id === r.fornecedorId);
                const codigo = (codigos.find(c => c.fornecedorId === r.fornecedorId && c.materialId === id) || {}).codigo || r.codigo || '';
                return {
                    ...r,
                    fornecedorNome: fornecedor ? fornecedor.nome : (r.fornecedor || 'Fornecedor'),
                    fornecedorDocumento: fornecedor ? fornecedor.documento : '',
                    codigo: codigo || r.codigo || ''
                };
            })
            .sort((a, b) => a.fornecedorNome.localeCompare(b.fornecedorNome, 'pt-BR'));
    },

    /**
     * Comparativo de preços para os itens de uma cotação.
     * materialIds: array de ids. Retorna um item por material com os últimos
     * preços de cada fornecedor e o menor preço destacado.
     */
    obterComparativoPrecos(materialIds) {
        const db = this.carregar();
        const ids = [...new Set((Array.isArray(materialIds) ? materialIds : []).map(v => parseInt(v)).filter(v => Number.isInteger(v) && v > 0))];
        const materiais = db.materiais || [];
        const precos = db.precosFornecedor || [];
        const codigos = db.codigosFornecedor || [];
        const fornecedoresDb = db.fornecedores || [];
        const idsSet = new Set(ids);

        // Agrupa uma única vez (evita reler o localStorage por material).
        const ultimosPorMaterial = new Map();
        precos.filter(r => idsSet.has(r.materialId)).forEach(r => {
            const mapa = ultimosPorMaterial.get(r.materialId) || new Map();
            const atual = mapa.get(r.fornecedorId);
            if (!atual || String(r.criadoEm) >= String(atual.criadoEm)) mapa.set(r.fornecedorId, r);
            ultimosPorMaterial.set(r.materialId, mapa);
        });

        return ids.map(id => {
            const material = materiais.find(m => m.id === id);
            const mapa = ultimosPorMaterial.get(id) || new Map();
            const fornecedores = [...mapa.values()].map(r => {
                const fornecedor = fornecedoresDb.find(f => f.id === r.fornecedorId);
                const codigo = (codigos.find(c => c.fornecedorId === r.fornecedorId && c.materialId === id) || {}).codigo || r.codigo || '';
                return {
                    ...r,
                    fornecedorNome: fornecedor ? fornecedor.nome : (r.fornecedor || 'Fornecedor'),
                    fornecedorDocumento: fornecedor ? fornecedor.documento : '',
                    codigo: codigo || r.codigo || ''
                };
            }).sort((a, b) => a.fornecedorNome.localeCompare(b.fornecedorNome, 'pt-BR'));
            let menor = null;
            fornecedores.forEach(f => { if (!menor || f.preco < menor.preco) menor = f; });
            return {
                materialId: id,
                desc: material ? material.desc : 'Material removido do cadastro',
                un: material ? material.un : '',
                descricaoOriginal: material ? String(material.descricaoOriginal || '').trim() : '',
                fornecedores,
                menorPreco: menor ? menor.preco : null,
                menorFornecedorId: menor ? menor.fornecedorId : ''
            };
        });
    },

    carregar() {
        let raw = null;
        try {
            raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return this.obterEstruturaBase();
            const parsed = JSON.parse(raw);

            // Caminho rápido: já está na versão atual, não reescreve o storage a cada leitura
            if (parsed && !Array.isArray(parsed) &&
                parsed.schemaVersion === CURRENT_SCHEMA_VERSION &&
                Array.isArray(parsed.materiais) && Array.isArray(parsed.movimentacoes) &&
                Array.isArray(parsed.categorias) && Array.isArray(parsed.unidades) &&
                Array.isArray(parsed.precosFornecedor) &&
                Array.isArray(parsed.camadasCusto) &&
                parsed.cotacao && typeof parsed.cotacao === 'object' && Array.isArray(parsed.cotacao.itens) &&
                Array.isArray(parsed.cotacao.alocacoes)) {
                return parsed;
            }

            // Migração (ex.: 1.0.0 -> 1.1.0, que adicionou o histórico de movimentações)
            const migrado = this.normalizar(parsed);
            this.salvar(migrado);
            return migrado;
        } catch (e) {
            console.error("Erro na integridade do LocalStorage.", e);
            // Preserva os dados ilegíveis antes de recriar a base, para permitir recuperação manual
            try { if (raw) localStorage.setItem(STORAGE_KEY + "_corrompido", raw); } catch (_) {}
            return this.obterEstruturaBase();
        }
    },

    normalizar(db) {
        if (Array.isArray(db)) db = { materiais: db };
        if (!db || typeof db !== 'object') db = this.obterEstruturaBase();

        const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
        const brutos = (Array.isArray(db.materiais) ? db.materiais : []).filter(i => i && typeof i === 'object');

        // IDs únicos: preserva os existentes e gera novos para ausentes/duplicados
        let maxId = 0;
        brutos.forEach(i => { const id = parseInt(i.id); if (id > maxId) maxId = id; });
        const usados = new Set();

        const materiais = brutos.map(item => {
            let id = parseInt(item.id);
            if (!Number.isInteger(id) || id <= 0 || usados.has(id)) id = ++maxId;
            usados.add(id);
            const descricoesOriginais = this.normalizarDescricoesOriginais(item, db);
            return {
                // Preserva campos desconhecidos de bases antigas/futuras.
                ...item,
                id,
                desc: String(item.desc || item.descricao || "Item Sem Nome"),
                categoria: String(item.categoria || "Outros"),
                un: String(item.un || item.unidade || "UN"),
                precoUnitario: Math.max(0, num(item.precoUnitario ?? item.preco)),
                qtdEstoque: Math.max(0, num(item.qtdEstoque ?? item.qtd)),
                qtdMinima: Math.max(0, num(item.qtdMinima)),
                // Campos aditivos e opcionais: preservam o texto do fornecedor/NF
                descricaoOriginal: String(item.descricaoOriginal || (descricoesOriginais.length ? descricoesOriginais[descricoesOriginais.length - 1].texto : '')).trim(),
                descricoesOriginais,
                // Conversões de unidade do documento para a unidade do cadastro
                // (schema 1.5.0, aditivo). Material sem o campo fica com [] .
                conversoes: this.normalizarConversoes(item.conversoes)
            };
        });

        // Fornecedores precisam existir antes de normalizar vínculos de descrição.
        const fornecedores = (Array.isArray(db.fornecedores) ? db.fornecedores : [])
            .filter(f => f && typeof f === 'object')
            .map((f, idx) => ({
                ...f,
                id: String(f.id || 'f_' + (idx + 1)),
                nome: String(f.nome || '').trim(),
                documento: String(f.documento || '').trim(),
                nomeFantasia: String(f.nomeFantasia || '').trim(),
                email: String(f.email || '').trim(),
                telefone: String(f.telefone || '').trim(),
                municipio: String(f.municipio || '').trim(),
                uf: String(f.uf || '').trim().toUpperCase(),
                criadoEm: f.criadoEm || new Date().toISOString(),
                atualizadoEm: f.atualizadoEm || new Date().toISOString()
            }))
            .filter(f => f.nome || f.documento);

        // Com os fornecedores normalizados, completa fornecedorId nas descrições
        // originais antigas quando o nome casa exatamente (sem inventar dados).
        materiais.forEach(m => {
            m.descricoesOriginais = this.normalizarDescricoesOriginais(m, { fornecedores });
        });

        // Origem do lançamento: vínculo opcional com uma atividade/instalação do
        // Quadro de Obras. Movimentos antigos (sem origem) continuam válidos.
        const normalizarOrigem = (o) => {
            if (!o || typeof o !== 'object') return null;
            const tipo = ['atividade', 'instalacao', 'estoque', 'nota'].includes(o.tipo) ? o.tipo : 'estoque';
            const registroTipo = o.registroTipo === 'interno' ? 'interno' : (o.registroTipo === 'obra' ? 'obra' : '');
            const origem = {
                tipo,
                registroTipo,
                clienteId: String(o.clienteId || ''),
                clienteCode: String(o.clienteCode || ''),
                clienteNome: String(o.clienteNome || ''),
                tarefaId: String(o.tarefaId || ''),
                tarefaCode: String(o.tarefaCode || ''),
                tarefaTexto: String(o.tarefaTexto || ''),
                numero: String(o.numero || ''),
                fornecedor: String(o.fornecedor || ''),
                fornecedorDocumento: String(o.fornecedorDocumento || ''),
                chave: String(o.chave || ''),
                arquivo: String(o.arquivo || ''),
                dataEmissao: String(o.dataEmissao || ''),
                rotulo: String(o.rotulo || '')
            };
            if (origem.tipo === 'nota') return origem;
            const temVinculo = origem.clienteId || origem.clienteNome || origem.tarefaId || origem.tarefaTexto;
            return temVinculo || origem.tipo !== 'estoque' ? origem : null;
        };

        const movimentacoes = (Array.isArray(db.movimentacoes) ? db.movimentacoes : [])
            .filter(m => m && typeof m === 'object')
            .map((m, idx) => ({
                ...m,
                id: idx + 1,
                data: (m.data && !isNaN(new Date(m.data))) ? m.data : new Date().toISOString(),
                materialId: parseInt(m.materialId) || 0,
                desc: String(m.desc || ""),
                tipo: TIPOS_MOV[m.tipo] ? m.tipo : "AJUSTE",
                qtd: num(m.qtd),
                saldoAnterior: num(m.saldoAnterior),
                saldoNovo: num(m.saldoNovo),
                un: String(m.un || '').trim().toUpperCase().slice(0, 6),
                valorUnitario: Math.max(0, num(m.valorUnitario)),
                grupoId: String(m.grupoId || ''),
                origem: normalizarOrigem(m.origem),
                obs: String(m.obs || ""),
                // Reclassificação auditável de contagens (ENTRADA sem vínculo).
                tipoOriginal: String(m.tipoOriginal || ''),
                reclassificadoEm: String(m.reclassificadoEm || ''),
                reclassificadoMotivo: String(m.reclassificadoMotivo || '')
            }));

        // Cadastros de categorias e unidades (únicos, sem diferenciar maiúsculas/minúsculas)
        const chave = (v) => String(v).trim().toLowerCase();
        const categorias = [];
        const addCat = (n) => {
            n = String(n ?? '').trim();
            if (n && !categorias.some(c => chave(c) === chave(n))) categorias.push(n);
        };
        (Array.isArray(db.categorias) ? db.categorias : MIGRACAO_LEGADA.categorias)
            .forEach(c => addCat(c && typeof c === 'object' ? c.nome : c));
        materiais.forEach(m => addCat(m.categoria));

        const unidades = [];
        const addUn = (sigla, nome) => {
            sigla = String(sigla ?? '').trim().toUpperCase();
            if (sigla && !unidades.some(u => u.sigla === sigla)) {
                unidades.push({ sigla, nome: String(nome || '').trim() || sigla });
            }
        };
        (Array.isArray(db.unidades) ? db.unidades : MIGRACAO_LEGADA.unidades)
            .forEach(u => addUn(u && typeof u === 'object' ? u.sigla : u, u && typeof u === 'object' ? u.nome : ''));
        materiais.forEach(m => addUn(m.un));

        // Alinha cada material ao cadastro (grafia canônica)
        materiais.forEach(m => {
            m.categoria = categorias.find(c => chave(c) === chave(m.categoria)) || m.categoria;
            m.un = String(m.un).trim().toUpperCase();
        });

        /* ---------------- Camadas de custo (v7) ----------------
         * O que veio do localStorage/D1 é normalizado. Bases antigas (sem o
         * campo) são reconstruídas UMA vez a partir do histórico, sem alterar
         * movimentações nem saldos. A regra fica em js/modelo/custo-medio.js. */
        let camadasCusto = (typeof CustoMedio !== 'undefined')
            ? CustoMedio.normalizarLista(db.camadasCusto)
            : (Array.isArray(db.camadasCusto) ? db.camadasCusto : []);
        const temEntradas = movimentacoes.some(m => String(m.tipo || '').toUpperCase() === 'ENTRADA');
        if (typeof CustoMedio !== 'undefined' &&
            (!Array.isArray(db.camadasCusto) || (camadasCusto.length === 0 && temEntradas))) {
            materiais.forEach(m => { m.cicloCusto = 1; m.cicloFechadoEm = ''; });
            camadasCusto = CustoMedio.reconstruir({ materiais, movimentacoes });
        }
        materiais.forEach(m => {
            m.cicloCusto = Math.max(1, parseInt(m.cicloCusto, 10) || 1);
            m.cicloFechadoEm = String(m.cicloFechadoEm || '');
        });

        return {
            // Preserva campos de versões futuras/anteriores que este código não
            // conhece (ex.: extensões ou backups de outra build). Os campos
            // conhecidos abaixo sempre prevalecem sobre o valor bruto.
            ...(db && typeof db === 'object' && !Array.isArray(db) ? db : {}),
            schemaVersion: CURRENT_SCHEMA_VERSION,
            dataAtualizacao: db.dataAtualizacao || new Date().toISOString(),
            materiais,
            movimentacoes,
            exclusoes: (Array.isArray(db.exclusoes) ? db.exclusoes : [])
                .filter(e => e && typeof e === 'object')
                .map((e, idx) => ({
                    ...e,
                    id: String(e.id || 'exc_' + (idx + 1)),
                    data: (e.data && !isNaN(new Date(e.data))) ? e.data : new Date().toISOString(),
                    movimento: (e.movimento && typeof e.movimento === 'object') ? e.movimento : null,
                    justificativa: String(e.justificativa || ''),
                    usuario: String(e.usuario || '')
                })),
            importacoesNF: (Array.isArray(db.importacoesNF) ? db.importacoesNF : [])
                .filter(i => i && typeof i === 'object')
                .map(i => ({
                    ...i,
                    id: String(i.id || ''),
                    data: (i.data && !isNaN(new Date(i.data))) ? i.data : new Date().toISOString(),
                    meta: (i.meta && typeof i.meta === 'object') ? i.meta : {},
                    itens: Array.isArray(i.itens) ? i.itens : [],
                    totalValor: num(i.totalValor),
                    grupoId: String(i.grupoId || '')
                })),
            fornecedores,
            codigosFornecedor: (Array.isArray(db.codigosFornecedor) ? db.codigosFornecedor : [])
                .filter(c => c && typeof c === 'object')
                .map((c, idx) => ({
                    ...c,
                    id: String(c.id || 'cf_' + (idx + 1)),
                    fornecedorId: String(c.fornecedorId || ''),
                    materialId: parseInt(c.materialId) || 0,
                    codigo: String(c.codigo || '').trim(),
                    descricaoFornecedor: String(c.descricaoFornecedor || '').trim(),
                    unFornecedor: String(c.unFornecedor || '').trim().toUpperCase(),
                    ultimoPreco: Math.max(0, num(c.ultimoPreco)),
                    atualizadoEm: c.atualizadoEm || new Date().toISOString()
                }))
                .filter(c => c.fornecedorId && c.materialId && c.codigo),
            precosFornecedor: this.normalizarPrecosFornecedor(db.precosFornecedor),
            camadasCusto,
            camadasCustoVersao: 1,
            categorias,
            unidades,
            cotacao: this.normalizarCotacao(db.cotacao)
        };
    },

    salvar(db) {
        db.schemaVersion = CURRENT_SCHEMA_VERSION;
        db.dataAtualizacao = new Date().toISOString();
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
            /* Virada para o D1: a gravação no cache continua síncrona; a fila
               de sincronização recebe somente o que mudou (debounce).
               Fica inerte no modo localStorage e durante o bootstrap. */
            try {
                if (window.Sincronizacao) window.Sincronizacao.agendarEstoque(db);
            } catch (erro) {
                console.warn('Falha ao agendar sincronização do estoque:', erro);
            }
            return true;
        } catch (e) {
            console.error("Falha ao gravar no LocalStorage:", e);
            alert("Não foi possível salvar os dados (armazenamento cheio ou bloqueado pelo navegador). Faça um backup JSON agora.");
            return false;
        }
    },

    /**
     * Chamado uma vez na abertura do sistema.
     * Se o navegador ainda não tem dados, importa a lista de data/estoque_inicial.json
     * e grava no localStorage. A partir daí o localStorage é a única fonte de dados.
     */
    async inicializar() {
        /* Abertura com D1: busca /api/bootstrap (timeout curto) e grava o
           cache antes de qualquer leitura da UI. Em falha, segue no cache. */
        const sincronizacaoAtiva = !!(window.Sincronizacao && window.Sincronizacao.ativo());
        if (sincronizacaoAtiva) {
            window.Sincronizacao.iniciarSessao();
            try { await window.Sincronizacao.bootstrap(); } catch (e) {
                console.warn('Bootstrap do D1 indisponível; usando o cache local.', e);
            }
        }

        try {
            let jaTemDados = false;
            try { jaTemDados = localStorage.getItem(STORAGE_KEY) !== null; } catch (_) {}

            if (!jaTemDados) {
                try {
                    // Base embutida (data/estoque_inicial.js) também funciona em file://.
                    let brutoInicial = window.ESTOQUE_INICIAL || null;
                    if (!brutoInicial) {
                        const resp = await fetch(ARQUIVO_CARGA_INICIAL, { cache: 'no-store' });
                        if (!resp.ok) throw new Error("HTTP " + resp.status);
                        brutoInicial = await resp.json();
                    }
                    this.salvar(this.normalizar(brutoInicial));
                } catch (e) {
                    console.warn("Carga inicial indisponível; o sistema começará vazio.", e);
                }
            }
        } finally {
            if (sincronizacaoAtiva) {
                window.Sincronizacao.marcarBaseSincronizada();
                window.Sincronizacao.finalizarSessao();
            }
        }

        // Pede ao navegador para não apagar estes dados em limpezas automáticas de espaço
        if (navigator.storage && navigator.storage.persist) {
            navigator.storage.persist().catch(() => {});
        }

        /* Bootstrap substituiu o cache: reavisa a UI para reler o módulo atual
           (o Quadro já escuta esta mensagem). */
        if (sincronizacaoAtiva && window.parent && window.parent !== window) {
            try { window.parent.postMessage({ tipo: 'estoque-atualizado', origem: 'sincronizacao' }, '*'); } catch (_) {}
        }
    },

    /* ---------- Histórico ---------- */
    registrarMovimentacao(db, mov) {
        const proximoId = db.movimentacoes.length ? db.movimentacoes[db.movimentacoes.length - 1].id + 1 : 1;
        db.movimentacoes.push({
            id: proximoId,
            data: new Date().toISOString(),
            materialId: mov.materialId,
            desc: mov.desc,
            tipo: mov.tipo,
            qtd: mov.qtd,
            saldoAnterior: mov.saldoAnterior,
            saldoNovo: mov.saldoNovo,
            un: String(mov.un || '').trim().toUpperCase().slice(0, 6),
            valorUnitario: Math.max(0, this.arredondar(mov.valorUnitario || 0)),
            grupoId: String(mov.grupoId || ''),
            origem: (mov.origem && typeof mov.origem === 'object') ? mov.origem : null,
            obs: mov.obs || ""
        });
        if (db.movimentacoes.length > LIMITE_HISTORICO) {
            db.movimentacoes.splice(0, db.movimentacoes.length - LIMITE_HISTORICO);
        }
    },

    limparHistorico(senha, justificativa = '') {
        if (String(senha || '') !== this.SENHA_EXCLUSAO_MOVIMENTACAO) return false;
        const motivo = String(justificativa || '').trim();
        if (motivo.length < 5) return false;
        const db = this.carregar();
        const total = db.movimentacoes.length;
        if (!Array.isArray(db.exclusoes)) db.exclusoes = [];
        db.exclusoes.push({
            id: 'exc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
            data: new Date().toISOString(),
            movimento: null,
            justificativa: `LIMPEZA TOTAL (${total} lançamento(s)): ${motivo}`,
            usuario: ''
        });
        db.movimentacoes = [];
        return this.salvar(db);
    },

    /* Senha de autorização para excluir lançamentos de teste do histórico.
       Entradas e saídas reais NÃO podem ser apagadas (ficam na auditoria). */
    SENHA_EXCLUSAO_MOVIMENTACAO: '18192320',

    excluirMovimentacao(id, senha, justificativa, usuario = '') {
        if (String(senha || '') !== this.SENHA_EXCLUSAO_MOVIMENTACAO) {
            return { ok: false, erro: 'Senha inválida. A exclusão não foi autorizada.' };
        }

        const motivo = String(justificativa || '').trim();
        if (motivo.length < 5) {
            return { ok: false, erro: 'Informe uma justificativa com pelo menos 5 caracteres.' };
        }

        const db = this.carregar();
        const indice = db.movimentacoes.findIndex(m => m.id === parseInt(id));
        if (indice < 0) return { ok: false, erro: 'Movimentação não encontrada.' };

        const mov = db.movimentacoes[indice];
        if (mov.tipo !== 'AJUSTE' && mov.tipo !== 'CADASTRO') {
            return {
                ok: false,
                erro: 'Somente lançamentos de AJUSTE e CADASTRO podem ser excluídos. Entradas e saídas reais permanecem no histórico.'
            };
        }

        db.movimentacoes.splice(indice, 1);
        if (!Array.isArray(db.exclusoes)) db.exclusoes = [];
        db.exclusoes.push({
            id: 'exc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
            data: new Date().toISOString(),
            movimento: mov,
            justificativa: motivo,
            usuario: String(usuario || '')
        });
        if (db.exclusoes.length > 1000) db.exclusoes.splice(0, db.exclusoes.length - 1000);

        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return { ok: true, movimento: mov };
    },

    /**
     * Exclui em lote somente AJUSTE/CADASTRO (usado para limpar o marco inicial
     * do controle). O saldo atual não é alterado; cada exclusão vai para a auditoria.
     * ids: array de ids; se vazio, usa todos os AJUSTE/CADASTRO do filtro informado.
     */
    excluirMovimentacoes(ids, senha, justificativa, usuario = '') {
        if (String(senha || '') !== this.SENHA_EXCLUSAO_MOVIMENTACAO) {
            return { ok: false, erro: 'Senha inválida. A exclusão não foi autorizada.' };
        }
        const motivo = String(justificativa || '').trim();
        if (motivo.length < 5) {
            return { ok: false, erro: 'Informe uma justificativa com pelo menos 5 caracteres.' };
        }

        const db = this.carregar();
        const alvo = new Set((Array.isArray(ids) ? ids : []).map(id => parseInt(id)));
        const removidos = [];
        const mantidos = [];

        db.movimentacoes.forEach(mov => {
            const selecionado = alvo.has(mov.id);
            const excluivel = mov.tipo === 'AJUSTE' || mov.tipo === 'CADASTRO';
            if (selecionado && excluivel) removidos.push(mov);
            else mantidos.push(mov);
        });

        if (!removidos.length) {
            return { ok: false, erro: 'Nenhum lançamento de AJUSTE ou CADASTRO para excluir com os filtros atuais.' };
        }

        db.movimentacoes = mantidos;
        if (!Array.isArray(db.exclusoes)) db.exclusoes = [];
        removidos.forEach(mov => {
            db.exclusoes.push({
                id: 'exc_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
                data: new Date().toISOString(),
                movimento: mov,
                justificativa: motivo,
                usuario: String(usuario || '')
            });
        });
        if (db.exclusoes.length > 1000) db.exclusoes.splice(0, db.exclusoes.length - 1000);

        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return { ok: true, removidos: removidos.length };
    },

    /* ---------- Reclassificação de contagens (ENTRADA sem vínculo) ----------
     * Converte o tipo efetivo para AJUSTE preservando quantidade, saldo
     * anterior e saldo novo. A auditoria fica no próprio lançamento e o
     * desfazer restaura o tipo ENTRADA. Nada é aplicado silenciosamente.
     */
    contagensReclassificaveis() {
        const db = this.carregar();
        return (db.movimentacoes || []).filter(mov => {
            if (String(mov.tipo || '').toUpperCase() !== 'ENTRADA') return false;
            const origem = mov.origem;
            if (!origem) return true;
            if (origem.tipo === 'nota') return false;
            return !origem.clienteId && !origem.tarefaId;
        });
    },

    reclassificarContagem(id, motivo) {
        const db = this.carregar();
        const mov = (db.movimentacoes || []).find(m => Number(m.id) === Number(id));
        if (!mov) return { ok: false, erro: 'Movimentação não encontrada.' };
        const motivoLimpo = String(motivo || '').trim();
        if (motivoLimpo.length < 5) return { ok: false, erro: 'Informe um motivo com pelo menos 5 caracteres.' };
        if (String(mov.tipo).toUpperCase() !== 'ENTRADA') return { ok: false, erro: 'Somente ENTRADA pode ser reclassificada.' };
        const origem = mov.origem;
        const semVinculo = !origem || (origem.tipo !== 'nota' && !origem.clienteId && !origem.tarefaId);
        if (!semVinculo) return { ok: false, erro: 'Somente ENTRADA sem vínculo (contagem) pode ser reclassificada.' };
        if (mov.tipoOriginal) return { ok: false, erro: 'Esta movimentação já foi reclassificada.' };
        mov.tipo = 'AJUSTE';
        mov.tipoOriginal = 'ENTRADA';
        mov.reclassificadoEm = new Date().toISOString();
        mov.reclassificadoMotivo = motivoLimpo;
        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return { ok: true, movimento: mov };
    },

    desfazerReclassificacao(id, motivo) {
        const db = this.carregar();
        const mov = (db.movimentacoes || []).find(m => Number(m.id) === Number(id));
        if (!mov) return { ok: false, erro: 'Movimentação não encontrada.' };
        if (mov.tipo !== 'AJUSTE' || !mov.tipoOriginal) return { ok: false, erro: 'Este lançamento não é uma contagem reclassificada.' };
        mov.tipo = 'ENTRADA';
        mov.tipoOriginal = '';
        mov.reclassificadoEm = '';
        mov.reclassificadoMotivo = 'Reclassificação desfeita: ' + (String(motivo || '').trim() || 'ação do usuário');
        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return { ok: true, movimento: mov };
    },

    /* ---------- Operações de negócio ---------- */
    movimentar(id, tipo, valor, obs = "", origem = null) {
        const db = this.carregar();
        const item = db.materiais.find(m => m.id === id);
        if (!item) return { ok: false, erro: "Material não encontrado." };
        if (!Number.isFinite(valor) || valor < 0) return { ok: false, erro: "Informe uma quantidade válida." };
        if (tipo !== "AJUSTE" && valor <= 0) return { ok: false, erro: "A quantidade deve ser maior que zero." };

        const anterior = item.qtdEstoque;
        let novo;
        if (tipo === "ENTRADA") {
            novo = this.arredondar(anterior + valor);
        } else if (tipo === "SAIDA") {
            if (valor > anterior) {
                return { ok: false, erro: `Estoque insuficiente! Saldo atual é de apenas ${anterior} ${item.un}.` };
            }
            novo = this.arredondar(anterior - valor);
        } else if (tipo === "AJUSTE") {
            novo = this.arredondar(valor);
        } else {
            return { ok: false, erro: "Tipo de operação inválido." };
        }

        item.qtdEstoque = novo;
        const precoNoLancamento = Number(item.precoUnitario) || 0;
        this.registrarMovimentacao(db, {
            materialId: item.id, desc: item.desc, tipo,
            qtd: this.arredondar(valor), saldoAnterior: anterior, saldoNovo: novo,
            valorUnitario: precoNoLancamento, origem, obs
        });
        this._aplicarCamadasMovimento(db, item, tipo, valor, { saldoAnterior: anterior, saldoNovo: novo });
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true, item, anterior, novo };
    },

    /**
     * Movimenta vários itens de uma só vez, mantendo um único grupo de lançamento.
     * Usado pelo Quadro de Obras ao consumir/entregar materiais em uma atividade.
     *
     * itens: [{ materialId, qtd }]
     * Retorno: { ok, movimentos, totalValor } ou { ok:false, erro }
     */
    movimentarVarios(itens, tipo, obs = "", origem = null) {
        const lista = (Array.isArray(itens) ? itens : [])
            .map(i => ({ materialId: parseInt(i && i.materialId), qtd: this.arredondar(i && i.qtd) }))
            .filter(i => Number.isInteger(i.materialId) && i.materialId > 0 && i.qtd >= 0);

        if (!lista.length) return { ok: false, erro: "Nenhum item válido informado." };
        if (!TIPOS_MOV[tipo]) return { ok: false, erro: "Tipo de operação inválido." };
        if (tipo !== "AJUSTE" && lista.some(i => i.qtd <= 0)) {
            return { ok: false, erro: "Informe uma quantidade maior que zero para cada item." };
        }

        const db = this.carregar();
        const grupoId = 'grp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
        const movimentos = [];
        let totalValor = 0;

        for (const entrada of lista) {
            const item = db.materiais.find(m => m.id === entrada.materialId);
            if (!item) return { ok: false, erro: `Material #${entrada.materialId} não encontrado.` };

            const anterior = item.qtdEstoque;
            let novo;
            if (tipo === "ENTRADA") novo = this.arredondar(anterior + entrada.qtd);
            else if (tipo === "SAIDA") {
                if (entrada.qtd > anterior) {
                    return { ok: false, erro: `Estoque insuficiente para ${item.desc}: saldo atual ${anterior} ${item.un}.` };
                }
                novo = this.arredondar(anterior - entrada.qtd);
            } else novo = this.arredondar(entrada.qtd);

            item.qtdEstoque = novo;
            const precoNoLancamento = Number(item.precoUnitario) || 0;
            const movimento = {
                materialId: item.id, desc: item.desc, tipo,
                qtd: entrada.qtd, saldoAnterior: anterior, saldoNovo: novo,
                valorUnitario: precoNoLancamento, origem, obs, grupoId
            };
            this.registrarMovimentacao(db, movimento);
            movimentos.push(movimento);
            totalValor += entrada.qtd * precoNoLancamento;
            this._aplicarCamadasMovimento(db, item, tipo, entrada.qtd, { saldoAnterior: anterior, saldoNovo: novo });
        }

        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true, grupoId, movimentos, totalValor: this.arredondar(totalValor) };
    },

    /* ---------- Fornecedores e códigos de produto ---------- */
    _normalizarNomeFornecedor(nome) {
        return String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    },

    _somenteDigitos(valor) {
        return String(valor || '').replace(/\D/g, '');
    },

    _encontrarFornecedorNoDb(db, dados = {}) {
        const documento = this._somenteDigitos(dados.documento);
        const nome = this._normalizarNomeFornecedor(dados.nome);
        const fornecedores = Array.isArray(db.fornecedores) ? db.fornecedores : [];
        if (documento) {
            const porDoc = fornecedores.find(f => this._somenteDigitos(f.documento) === documento);
            if (porDoc) return porDoc;
        }
        if (nome) {
            return fornecedores.find(f => this._normalizarNomeFornecedor(f.nome) === nome) || null;
        }
        return null;
    },

    _resolverFornecedorNoDb(db, dados = {}) {
        const nome = String(dados.nome || '').trim();
        if (!nome && !dados.documento) return null;
        let fornecedor = this._encontrarFornecedorNoDb(db, dados);
        const agora = new Date().toISOString();
        if (!fornecedor) {
            fornecedor = {
                id: 'f_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
                nome,
                documento: String(dados.documento || '').trim(),
                nomeFantasia: String(dados.nomeFantasia || '').trim(),
                email: String(dados.email || '').trim(),
                telefone: String(dados.telefone || '').trim(),
                municipio: String(dados.municipio || '').trim(),
                uf: String(dados.uf || '').trim().toUpperCase(),
                criadoEm: agora,
                atualizadoEm: agora
            };
            if (!Array.isArray(db.fornecedores)) db.fornecedores = [];
            db.fornecedores.push(fornecedor);
            return fornecedor;
        }
        // Completa dados que chegarem depois, sem apagar o que já existe.
        ['documento', 'nomeFantasia', 'email', 'telefone', 'municipio', 'uf'].forEach(campo => {
            if (!fornecedor[campo] && dados[campo]) fornecedor[campo] = String(dados[campo]).trim();
        });
        if (nome && !fornecedor.nome) fornecedor.nome = nome;
        fornecedor.atualizadoEm = agora;
        return fornecedor;
    },

    _registrarCodigoFornecedorNoDb(db, dados = {}) {
        const fornecedorId = String(dados.fornecedorId || '');
        const materialId = parseInt(dados.materialId);
        const codigo = String(dados.codigo || '').trim();
        if (!fornecedorId || !materialId || !codigo) return null;
        if (!Array.isArray(db.fornecedores) || !Array.isArray(db.materiais)) return null;
        if (!db.fornecedores.some(f => f.id === fornecedorId)) return null;
        if (!db.materiais.some(m => m.id === materialId)) return null;
        if (!Array.isArray(db.codigosFornecedor)) db.codigosFornecedor = [];
        const agora = new Date().toISOString();
        let registro = db.codigosFornecedor.find(c =>
            c.fornecedorId === fornecedorId && String(c.codigo).trim().toLowerCase() === codigo.toLowerCase()
        );
        if (!registro) {
            registro = {
                id: 'cf_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 5),
                fornecedorId,
                materialId,
                codigo,
                descricaoFornecedor: String(dados.descricaoFornecedor || '').trim(),
                unFornecedor: String(dados.unFornecedor || '').trim().toUpperCase(),
                ultimoPreco: Math.max(0, Number(dados.ultimoPreco) || 0),
                atualizadoEm: agora
            };
            db.codigosFornecedor.push(registro);
        } else {
            registro.materialId = materialId;
            if (dados.descricaoFornecedor) registro.descricaoFornecedor = String(dados.descricaoFornecedor).trim();
            if (dados.unFornecedor) registro.unFornecedor = String(dados.unFornecedor).trim().toUpperCase();
            if (dados.ultimoPreco != null) registro.ultimoPreco = Math.max(0, Number(dados.ultimoPreco) || 0);
            registro.atualizadoEm = agora;
        }
        return registro;
    },

    encontrarFornecedor(dados = {}) {
        const db = this.carregar();
        return this._encontrarFornecedorNoDb(db, dados);
    },

    obterOuCriarFornecedor(dados = {}) {
        const db = this.carregar();
        const fornecedor = this._resolverFornecedorNoDb(db, dados);
        if (!fornecedor) return null;
        if (!this.salvar(db)) return null;
        return fornecedor;
    },

    obterFornecedores() {
        const db = this.carregar();
        return (db.fornecedores || []).map(f => ({
            ...f,
            totalCodigos: (db.codigosFornecedor || []).filter(c => c.fornecedorId === f.id).length
        })).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    },

    obterCodigosFornecedor(fornecedorId) {
        const db = this.carregar();
        return (db.codigosFornecedor || [])
            .filter(c => c.fornecedorId === fornecedorId)
            .map(c => {
                const material = (db.materiais || []).find(m => m.id === c.materialId);
                return { ...c, materialDesc: material ? material.desc : 'Material removido', materialUn: material ? material.un : '', materialEstoque: material ? material.qtdEstoque : 0 };
            })
            .sort((a, b) => a.materialDesc.localeCompare(b.materialDesc, 'pt-BR'));
    },

    obterCodigosDoMaterial(materialId) {
        const db = this.carregar();
        return (db.codigosFornecedor || [])
            .filter(c => c.materialId === parseInt(materialId))
            .map(c => {
                const fornecedor = (db.fornecedores || []).find(f => f.id === c.fornecedorId);
                return { ...c, fornecedorNome: fornecedor ? fornecedor.nome : 'Fornecedor removido', fornecedorDocumento: fornecedor ? fornecedor.documento : '' };
            })
            .sort((a, b) => a.fornecedorNome.localeCompare(b.fornecedorNome, 'pt-BR'));
    },

    buscarMaterialPorCodigoFornecedor(fornecedorId, codigo) {
        const db = this.carregar();
        const alvo = String(codigo || '').trim().toLowerCase();
        if (!fornecedorId || !alvo) return null;
        const registro = (db.codigosFornecedor || []).find(c =>
            c.fornecedorId === fornecedorId && String(c.codigo).trim().toLowerCase() === alvo
        );
        if (!registro) return null;
        return (db.materiais || []).find(m => m.id === registro.materialId) || null;
    },

    salvarCodigoFornecedor(dados = {}) {
        const db = this.carregar();
        const fornecedor = this._resolverFornecedorNoDb(db, { nome: dados.fornecedorNome, documento: dados.fornecedorDocumento });
        if (!fornecedor) return { ok: false, erro: 'Informe o fornecedor.' };
        const registro = this._registrarCodigoFornecedorNoDb(db, {
            fornecedorId: fornecedor.id,
            materialId: dados.materialId,
            codigo: dados.codigo,
            descricaoFornecedor: dados.descricaoFornecedor,
            unFornecedor: dados.unFornecedor,
            ultimoPreco: dados.ultimoPreco
        });
        if (!registro) return { ok: false, erro: 'Informe material e código do fornecedor.' };
        if (Number(registro.ultimoPreco) > 0) {
            this._registrarPrecoFornecedorNoDb(db, {
                fornecedorId: fornecedor.id,
                fornecedor: fornecedor.nome,
                materialId: registro.materialId,
                codigo: registro.codigo,
                descricaoFornecedor: registro.descricaoFornecedor,
                unFornecedor: registro.unFornecedor,
                preco: registro.ultimoPreco,
                data: new Date().toISOString().slice(0, 10),
                documentoId: 'cadastro_codigo',
                documentoNumero: '',
                origem: 'manual'
            });
        }
        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return { ok: true, registro };
    },

    /**
     * Entrada de nota fiscal: lança todos os itens em uma única transação.
     * O chamador já revisou/vínculou os itens; aqui validamos tudo antes de
     * alterar qualquer saldo. Se um item falhar, nada é gravado.
     */
    importarNotaFiscal(itens, meta = {}) {
        const lista = (Array.isArray(itens) ? itens : [])
            .map(i => {
                const qtdBruta = i && (i.qtdDocumento != null ? i.qtdDocumento : i.qtd);
                const unBruta = i && (i.unDocumento != null ? i.unDocumento : i.un);
                const precoBruto = i && (i.precoDocumento != null ? i.precoDocumento : i.valorUnitario);
                const fatorBruto = i && (i.fatorConversao != null ? i.fatorConversao : i.fator);
                const fatorNum = Number(fatorBruto);
                return {
                    materialId: parseInt(i && i.materialId),
                    // Quantidade e preço exatamente como vieram no documento.
                    qtdDocumento: this.arredondar(qtdBruta),
                    unDocumento: String(unBruta || '').trim().toUpperCase().slice(0, 6),
                    precoDocumento: precoBruto != null ? Math.max(0, Number(precoBruto) || 0) : null,
                    fatorInformado: Number.isFinite(fatorNum) && fatorNum > 0
                        ? Math.round(fatorNum * PRECISAO_CONVERSAO) / PRECISAO_CONVERSAO
                        : null,
                    codigo: String((i && i.codigo) || '').trim(),
                    descNota: String((i && (i.descNota || i.desc)) || ''),
                    textoReconhecido: String((i && (i.textoReconhecido || i.descricaoReconhecida)) || ''),
                    linhaBruta: String((i && i.linhaBruta) || ''),
                    descricaoConfiavel: i && i.descricaoConfiavel !== false,
                    descricaoRevisada: !!(i && i.descricaoRevisada),
                    revisadoEm: String((i && i.revisadoEm) || ''),
                    notaMeta: (i && i.notaMeta && typeof i.notaMeta === 'object') ? i.notaMeta : null
                };
            })
            .filter(i => Number.isInteger(i.materialId) && i.materialId > 0 && i.qtdDocumento > 0);

        if (!lista.length) return { ok: false, erro: 'Nenhum item válido para dar entrada.' };

        const db = this.carregar();
        // Valida o fator antes de qualquer alteração de saldo.
        const conversoesAprendidas = [];
        for (const entrada of lista) {
            const item = db.materiais.find(m => m.id === entrada.materialId);
            if (!item) return { ok: false, erro: `Material #${entrada.materialId} não encontrado.` };
            const fator = this._resolverFatorConversao(item, entrada.unDocumento, entrada.fatorInformado);
            if (!(fator > 0)) {
                return {
                    ok: false,
                    erro: `Item #${entrada.materialId}: unidade do documento (${entrada.unDocumento || '—'}) difere do cadastro (${item.un || '—'}) e não há fator de conversão válido. Informe o fator antes de confirmar.`
                };
            }
            entrada.fatorConversao = fator;
            entrada.qtd = this.calcularQuantidadeEstoque(entrada.qtdDocumento, fator);
            if (!(entrada.qtd > 0)) {
                return { ok: false, erro: `Item #${entrada.materialId}: a quantidade convertida ficou zero. Confira a quantidade e o fator.` };
            }
            const precoDoc = entrada.precoDocumento != null ? entrada.precoDocumento : Number(item.precoUnitario) || 0;
            entrada.precoDocumento = precoDoc;
            // Custo por unidade de estoque (documento: preço por unidade do documento).
            entrada.valorUnitario = Math.round((precoDoc / fator) * PRECISAO_CONVERSAO) / PRECISAO_CONVERSAO;
            // O valor do documento não pode mudar com a conversão.
            const totalDoc = entrada.qtdDocumento * precoDoc;
            const totalMov = entrada.qtd * entrada.valorUnitario;
            const tolerancia = Math.max(0.02, Math.abs(totalDoc) * 1e-6);
            if (Math.abs(totalDoc - totalMov) > tolerancia) {
                return { ok: false, erro: `Item #${entrada.materialId}: o total do documento (${totalDoc.toFixed(2)}) não fecha com a movimentação convertida (${totalMov.toFixed(2)}).` };
            }
        }

        // Cada linha pode vir de um arquivo/nota diferente (importação múltipla).
        const cacheFornecedores = new Map();
        const resolverNota = nota => {
            if (!nota || !(nota.fornecedor || nota.documento)) return null;
            const chave = `${nota.documento || ''}|${this._normalizarNomeFornecedor(nota.fornecedor || '')}`;
            if (!cacheFornecedores.has(chave)) {
                cacheFornecedores.set(chave, this._resolverFornecedorNoDb(db, {
                    nome: nota.fornecedor || '',
                    documento: nota.documento || nota.fornecedorDocumento || '',
                    nomeFantasia: nota.nomeFantasia || '',
                    email: nota.email || '',
                    telefone: nota.telefone || '',
                    municipio: nota.municipio || '',
                    uf: nota.uf || ''
                }));
            }
            return cacheFornecedores.get(chave);
        };

        const agora = new Date();
        const grupoId = 'nf_' + agora.getTime().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
        const importacaoId = 'imp_' + agora.getTime().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
        const movimentos = [];
        const itensImportados = [];
        const notas = [];
        const notasPorChave = new Map();
        let totalValor = 0;
        let descricoesAdicionadas = 0;
        const descricoesVistas = new Set();
        const materiaisComCusto = new Set();

        for (const entrada of lista) {
            const nota = entrada.notaMeta || meta;
            const fornecedor = resolverNota(nota);
            const numero = String(nota.numero || '').trim();
            const chave = String(nota.chave || '').trim();
            const rotuloNota = [numero ? 'NF ' + numero : 'Nota fiscal', fornecedor ? fornecedor.nome : String(nota.fornecedor || '')].filter(Boolean).join(' · ');
            const origem = {
                tipo: 'nota', registroTipo: '', clienteId: '', clienteCode: '', clienteNome: '',
                tarefaId: '', tarefaCode: '', tarefaTexto: '',
                numero,
                fornecedor: fornecedor ? fornecedor.nome : String(nota.fornecedor || ''),
                fornecedorDocumento: fornecedor ? fornecedor.documento : String(nota.documento || ''),
                chave,
                arquivo: String(nota.arquivo || ''),
                dataEmissao: String(nota.dataEmissao || ''),
                rotulo: rotuloNota,
                // Auditoria da conversão de unidade: valores originais do documento.
                qtdDocumento: entrada.qtdDocumento,
                unDocumento: entrada.unDocumento || '',
                precoDocumento: entrada.precoDocumento,
                fatorConversao: entrada.fatorConversao
            };

            const item = db.materiais.find(m => m.id === entrada.materialId);
            const anterior = item.qtdEstoque;
            const novo = this.arredondar(anterior + entrada.qtd);
            const preco = entrada.valorUnitario;
            item.qtdEstoque = novo;
            const unEstoque = String(item.un || '').trim().toUpperCase();
            const detalheConversao = entrada.fatorConversao !== 1
                ? `Conversão: ${entrada.qtdDocumento} ${entrada.unDocumento || unEstoque} × ${entrada.fatorConversao} = ${entrada.qtd} ${unEstoque}`
                : '';
            const movimento = {
                materialId: item.id,
                desc: item.desc,
                tipo: 'ENTRADA',
                qtd: entrada.qtd,
                un: unEstoque,
                saldoAnterior: anterior,
                saldoNovo: novo,
                valorUnitario: preco,
                origem,
                grupoId,
                obs: [rotuloNota, entrada.descNota ? 'Item NF: ' + entrada.descNota : '', detalheConversao].filter(Boolean).join(' — ')
            };
            this.registrarMovimentacao(db, movimento);
            movimentos.push(movimento);
            totalValor += entrada.qtd * (Number(preco) || 0);

            /* Camada de custo da entrada por nota: guarda fornecedor,
               quantidade recebida, preço unitário, NF e descrição original. */
            if (typeof CustoMedio !== 'undefined') {
                CustoMedio.registrarCamada(this._garantirCamadas(db), item, {
                    fornecedorId: fornecedor ? fornecedor.id : '',
                    fornecedorNome: fornecedor ? fornecedor.nome : String(nota.fornecedor || ''),
                    quantidade: entrada.qtd,
                    precoUnitario: preco,
                    data: String(nota.dataEmissao || '') || agora.toISOString(),
                    documento: numero || chave || String(nota.arquivo || ''),
                    descricaoOriginal: entrada.descNota || ''
                });
                materiaisComCusto.add(item.id);
            }

            // Reaproveita a conversão nas próximas notas quando a unidade difere.
            if (entrada.fatorInformado != null && entrada.unDocumento &&
                this.familiaUnidade(entrada.unDocumento) !== this.familiaUnidade(unEstoque)) {
                const aprendida = this._salvarConversaoNoDb(db, item.id, entrada.unDocumento, entrada.fatorConversao);
                if (aprendida.ok) conversoesAprendidas.push(aprendida);
            }

            itensImportados.push({
                materialId: item.id,
                qtd: entrada.qtd,
                un: unEstoque,
                valorUnitario: preco,
                qtdDocumento: entrada.qtdDocumento,
                unDocumento: entrada.unDocumento || unEstoque,
                precoDocumento: entrada.precoDocumento,
                fatorConversao: entrada.fatorConversao,
                codigo: entrada.codigo,
                descNota: entrada.descNota,
                textoReconhecido: entrada.textoReconhecido,
                linhaBruta: entrada.linhaBruta,
                descricaoConfiavel: entrada.descricaoConfiavel,
                descricaoRevisada: entrada.descricaoRevisada,
                revisadoEm: entrada.revisadoEm
            });

            // Guarda o texto exato do fornecedor junto à descrição do catálogo.
            // A chave composta evita duplicar a mesma descrição na reimportação.
            const textoOriginal = this._limparDescricaoOriginal(entrada.descNota || '');
            if (textoOriginal && entrada.descricaoConfiavel !== false) {
                const documentoId = chave || numero || String(nota.arquivo || '');
                const revisado = entrada.descricaoRevisada === true;
                const registroDescricao = {
                    materialId: item.id,
                    texto: textoOriginal,
                    textoReconhecido: this._limparDescricaoOriginal(entrada.textoReconhecido || '') || textoOriginal,
                    origem: revisado
                        ? 'manual_revisado'
                        : this._normalizarOrigemDescricao(nota.origem || nota.tipoDocumento || meta.origem || 'documento'),
                    codigo: String(entrada.codigo || '').trim(),
                    documentoId,
                    documentoNumero: numero,
                    data: String(nota.dataEmissao || ''),
                    fornecedorId: fornecedor ? fornecedor.id : '',
                    fornecedor: fornecedor ? fornecedor.nome : String(nota.fornecedor || ''),
                    linhaBruta: entrada.linhaBruta || '',
                    revisado,
                    revisadoEm: revisado ? (entrada.revisadoEm || new Date().toISOString()) : ''
                };
                const chaveDescricao = this._chaveRegistroDescricaoOriginal(registroDescricao);
                if (!descricoesVistas.has(chaveDescricao)) {
                    descricoesVistas.add(chaveDescricao);
                    const resDescricao = this._registrarDescricaoOriginalNoDb(db, item.id, registroDescricao);
                    if (resDescricao.adicionado) descricoesAdicionadas++;
                }
            }

            if (fornecedor && entrada.codigo) {
                this._registrarCodigoFornecedorNoDb(db, {
                    fornecedorId: fornecedor.id,
                    materialId: item.id,
                    codigo: entrada.codigo,
                    descricaoFornecedor: entrada.descNota || item.desc,
                    unFornecedor: entrada.unDocumento || unEstoque,
                    ultimoPreco: entrada.precoDocumento
                });
            }

            // Histórico aditivo de preços por fornecedor+material. O preço do
            // catálogo não é alterado; serve para comparar cotações futuras.
            if (fornecedor && Number.isFinite(Number(preco)) && Number(preco) >= 0) {
                this._registrarPrecoFornecedorNoDb(db, {
                    fornecedorId: fornecedor.id,
                    fornecedor: fornecedor.nome,
                    materialId: item.id,
                    codigo: entrada.codigo || '',
                    descricaoFornecedor: entrada.descNota || item.desc,
                    unFornecedor: unEstoque,
                    preco: Number(preco) || 0,
                    quantidade: Number(entrada.qtd) || 0,
                    data: String(nota.dataEmissao || ''),
                    documentoId: chave || numero || String(nota.arquivo || ''),
                    documentoNumero: numero,
                    origem: entrada.descricaoRevisada === true
                        ? 'manual_revisado'
                        : this._normalizarOrigemDescricao(nota.origem || nota.tipoDocumento || meta.origem || 'documento')
                });
            }

            const chaveNota = [numero, chave, fornecedor ? fornecedor.id : (nota.fornecedor || ''), nota.arquivo || ''].join('|');
            if (!notasPorChave.has(chaveNota)) {
                const registroNota = {
                    numero,
                    chave,
                    fornecedor: fornecedor ? fornecedor.nome : String(nota.fornecedor || ''),
                    fornecedorId: fornecedor ? fornecedor.id : '',
                    fornecedorDocumento: fornecedor ? fornecedor.documento : String(nota.documento || ''),
                    arquivo: String(nota.arquivo || ''),
                    dataEmissao: String(nota.dataEmissao || ''),
                    totalDocumento: Number(nota.totalDocumento) || 0
                };
                notasPorChave.set(chaveNota, registroNota);
                notas.push(registroNota);
            }
        }

        /* Custo médio por camadas: recalcula o preço do catálogo somente
           depois de registrar TODAS as entradas desta nota. O valorUnitario
           das movimentações já gravadas permanece intacto. */
        materiaisComCusto.forEach(id => this._recalcularPrecoMaterial(db, id, agora.toISOString()));

        if (!Array.isArray(db.importacoesNF)) db.importacoesNF = [];
        const primeiraNota = notas[0] || {};
        db.importacoesNF.push({
            id: importacaoId,
            data: agora.toISOString(),
            meta: {
                numero: notas.length === 1 ? primeiraNota.numero : '',
                fornecedor: notas.length === 1 ? primeiraNota.fornecedor : (notas.length > 1 ? 'Múltiplos fornecedores' : ''),
                fornecedorId: notas.length === 1 ? primeiraNota.fornecedorId : '',
                fornecedorDocumento: notas.length === 1 ? primeiraNota.fornecedorDocumento : '',
                chave: notas.length === 1 ? primeiraNota.chave : '',
                arquivo: notas.length === 1 ? primeiraNota.arquivo : notas.map(n => n.arquivo).filter(Boolean).join(', '),
                dataEmissao: notas.length === 1 ? primeiraNota.dataEmissao : '',
                totalDocumento: notas.reduce((soma, n) => soma + (Number(n.totalDocumento) || 0), 0) || Number(meta.totalDocumento) || 0,
                arquivos: notas.map(n => n.arquivo).filter(Boolean),
                notas
            },
            itens: itensImportados,
            totalValor: this.arredondar(totalValor),
            grupoId
        });
        if (db.importacoesNF.length > 500) db.importacoesNF.splice(0, db.importacoesNF.length - 500);

        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return { ok: true, importacaoId, grupoId, movimentos, totalValor: this.arredondar(totalValor), notas, descricoesAdicionadas, conversoesAprendidas };
    },

    existeDescricao(desc, ignorarId = null) {
        const alvo = String(desc).trim().toLowerCase();
        return this.carregar().materiais.some(m => m.id !== ignorarId && m.desc.trim().toLowerCase() === alvo);
    },

    salvarMaterial(d) {
        const desc = String(d.desc || "").trim();
        const precoUnitario = Number(d.precoUnitario);
        const qtdMinima = this.arredondar(d.qtdMinima);

        if (!desc) return { ok: false, erro: "Informe a descrição do material." };
        if (![precoUnitario, qtdMinima].every(Number.isFinite) ||
            precoUnitario < 0 || qtdMinima < 0) {
            return { ok: false, erro: "Preço e estoque mínimo devem ser números maiores ou iguais a zero." };
        }

        const db = this.carregar();
        if (!db.categorias.includes(d.categoria)) return { ok: false, erro: "Selecione uma categoria cadastrada." };
        if (!db.unidades.some(u => u.sigla === d.un)) return { ok: false, erro: "Selecione uma unidade de medida cadastrada." };

        // O cadastro NÃO movimenta estoque. O saldo só muda em "Movimentar".
        const textoOriginal = d.descricaoOriginal != null ? this._limparDescricaoOriginal(d.descricaoOriginal) : null;
        if (textoOriginal && textoOriginal.length > 160) {
            return { ok: false, erro: 'A descrição de nota de entrada deve ter no máximo 160 caracteres.' };
        }
        if (d.id) {
            const item = db.materiais.find(m => m.id === d.id);
            if (!item) return { ok: false, erro: "Material não encontrado." };
            /* Com camadas de custo, o preço do catálogo É o custo médio das
               camadas: ignora um valor digitado à mão para não divergir. */
            const temCamadas = typeof CustoMedio !== 'undefined' &&
                (db.camadasCusto || []).some(c => Number(c.materialId) === item.id && Number(c.quantidadeRestante) > 0);
            const custoDasCamadas = temCamadas
                ? CustoMedio.calcularCustoMedio(db.camadasCusto || [], item.id, { material: item })
                : null;
            Object.assign(item, {
                desc,
                categoria: d.categoria,
                un: d.un,
                precoUnitario: custoDasCamadas && !custoDasCamadas.referencia ? custoDasCamadas.custo : precoUnitario,
                qtdMinima,
                conversoes: this.normalizarConversoes(d.conversoes != null ? d.conversoes : item.conversoes)
            });
            // Corrigir/alterar a descrição do catálogo não apaga o histórico original.
            // Um novo texto digitado pelo usuário é acrescentado ao histórico.
            if (textoOriginal) {
                const historico = Array.isArray(item.descricoesOriginais)
                    ? item.descricoesOriginais
                    : this.normalizarDescricoesOriginais(item);
                const ultima = historico.length ? this._limparDescricaoOriginal(historico[historico.length - 1].texto) : '';
                if (textoOriginal !== ultima) {
                    this._registrarDescricaoOriginalNoDb(db, item.id, {
                        texto: textoOriginal,
                        textoReconhecido: d.textoReconhecido || textoOriginal,
                        origem: d.origemDescricao || 'manual',
                        codigo: d.codigoFornecedor || d.codigo || '',
                        documentoId: d.documentoId || '',
                        documentoNumero: d.documentoNumero || d.numeroDocumento || '',
                        data: d.dataDocumento || '',
                        fornecedor: d.fornecedorDescricao || '',
                        linhaBruta: d.linhaBruta || '',
                        revisado: d.revisado === true,
                        revisadoEm: d.revisadoEm || ''
                    });
                }
            }
            if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
            return { ok: true, id: item.id, novo: false, saldoAtual: item.qtdEstoque };
        }

        const novoId = db.materiais.length ? Math.max(...db.materiais.map(m => m.id)) + 1 : 1;
        const novoItem = {
            id: novoId,
            desc,
            categoria: d.categoria,
            un: d.un,
            precoUnitario,
            qtdEstoque: 0,
            qtdMinima,
            descricaoOriginal: '',
            descricoesOriginais: [],
            conversoes: this.normalizarConversoes(d.conversoes)
        };
        if (textoOriginal) {
            const revisado = d.revisado === true || d.origemDescricao === 'manual_revisado';
            const avaliacao = this.avaliarDescricaoOriginal(textoOriginal);
            if (revisado || avaliacao.confiavel) {
                const registro = this._normalizarRegistroDescricaoOriginal({
                    texto: textoOriginal,
                    textoReconhecido: d.textoReconhecido || textoOriginal,
                    origem: revisado ? 'manual_revisado' : (d.origemDescricao || 'manual'),
                    codigo: d.codigoFornecedor || d.codigo || '',
                    documentoId: d.documentoId || '',
                    documentoNumero: d.documentoNumero || d.numeroDocumento || '',
                    data: d.dataDocumento || '',
                    fornecedor: d.fornecedorDescricao || '',
                    linhaBruta: d.linhaBruta || '',
                    revisado,
                    revisadoEm: d.revisadoEm || ''
                });
                if (registro) {
                    novoItem.descricaoOriginal = registro.texto;
                    novoItem.descricoesOriginais.push(registro);
                }
            }
        }
        db.materiais.push(novoItem);
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true, id: novoId, novo: true, saldoAtual: 0 };
    },

    /* Corrige SOMENTE a unidade de movimentação do material (campo `un`).
     * Não altera saldo, preço, movimentações nem conversões aprendidas.
     * Exige que a unidade exista em `db.unidades`; registra um histórico
     * aditivo de auditoria em `ajustesUnidade` (limite de 20 entradas). */
    alterarUnidadeMaterial(materialId, un) {
        const id = parseInt(materialId);
        if (!Number.isInteger(id) || id <= 0) return { ok: false, erro: 'Material inválido.' };
        const novaUnidade = String(un == null ? '' : un).trim().toUpperCase();
        if (!novaUnidade) return { ok: false, erro: 'Selecione uma unidade de medida.' };
        const db = this.carregar();
        const material = (db.materiais || []).find(m => m.id === id);
        if (!material) return { ok: false, erro: 'Material não encontrado.' };
        if (!(db.unidades || []).some(u => u.sigla === novaUnidade)) {
            return { ok: false, erro: `A unidade "${novaUnidade}" não está cadastrada em Unidades de medida.` };
        }
        const anterior = String(material.un || '').trim().toUpperCase();
        if (anterior === novaUnidade) {
            return { ok: true, id, de: anterior, para: novaUnidade, alterado: false };
        }
        material.un = novaUnidade;
        const historico = Array.isArray(material.ajustesUnidade) ? material.ajustesUnidade.slice() : [];
        historico.push({ de: anterior, para: novaUnidade, em: new Date().toISOString() });
        material.ajustesUnidade = historico.slice(-20);
        if (!this.salvar(db)) return { ok: false, erro: 'Falha ao gravar os dados.' };
        return { ok: true, id, de: anterior, para: novaUnidade, alterado: true };
    },

    excluirMaterial(id) {
        const db = this.carregar();
        const item = db.materiais.find(m => m.id === id);
        if (!item) return { ok: false, erro: "Material não encontrado." };
        db.materiais = db.materiais.filter(m => m.id !== id);
        if (Array.isArray(db.codigosFornecedor)) {
            db.codigosFornecedor = db.codigosFornecedor.filter(c => c.materialId !== id);
        }
        const saldoExcluido = Number(item.qtdEstoque) || 0;
        this.registrarMovimentacao(db, {
            materialId: item.id, desc: item.desc, tipo: "EXCLUSAO", qtd: saldoExcluido,
            saldoAnterior: item.qtdEstoque, saldoNovo: 0,
            valorUnitario: item.precoUnitario, obs: "Material excluído do estoque"
        });
        if (typeof CustoMedio !== 'undefined') {
            CustoMedio.fecharCiclo(this._garantirCamadas(db), item, new Date().toISOString());
        }
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true };
    },

    /* ---------- Operações da lista de cotação ---------- */

    /** Sugestão de compra: repor até 2x o mínimo (metros são fracionados) */
    sugestaoReposicao(item) {
        const bruto = Math.max(1, (Number(item.qtdMinima) || 0) * 2 - (Number(item.qtdEstoque) || 0));
        return item.un === 'MT' ? this.arredondar(bruto) : Math.ceil(bruto);
    },

    obterCotacao() {
        return this.carregar().cotacao;
    },

    salvarCotacao(cot) {
        const db = this.carregar();
        db.cotacao = this.normalizarCotacao(cot);
        if (!this.salvar(db)) return null;
        return db.cotacao;
    },

    /** Adiciona (ou atualiza) um material do estoque na lista de cotação */
    adicionarItemCotacao(materialId, qtd = null) {
        const db = this.carregar();
        const mat = db.materiais.find(m => m.id === materialId);
        if (!mat) return { ok: false, erro: "Material não encontrado." };

        const chave = 'm' + mat.id;
        const existente = db.cotacao.itens.find(i => i.chave === chave);
        const quantidade = qtd != null ? Math.max(0, Number(qtd) || 0) : null;

        if (existente) {
            if (quantidade != null) existente.qtd = quantidade;
        } else {
            db.cotacao.itens.push({
                chave,
                materialId: mat.id,
                desc: mat.desc,
                descOriginal: mat.descricaoOriginal || '',
                categoria: mat.categoria,
                un: mat.un,
                qtd: quantidade != null ? quantidade : this.sugestaoReposicao(mat)
            });
        }

        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true, chave };
    },

    /** Adiciona vários itens de uma vez: [{ materialId, qtd }] */
    adicionarItensCotacao(itens) {
        const db = this.carregar();
        let adicionados = 0;

        (Array.isArray(itens) ? itens : []).forEach(entrada => {
            const mat = db.materiais.find(m => m.id === parseInt(entrada.materialId));
            if (!mat) return;
            const chave = 'm' + mat.id;
            const quantidade = entrada.qtd != null ? Math.max(0, Number(entrada.qtd) || 0) : this.sugestaoReposicao(mat);
            const existente = db.cotacao.itens.find(i => i.chave === chave);
            if (existente) {
                existente.qtd = quantidade;
            } else {
                db.cotacao.itens.push({
                    chave,
                    materialId: mat.id,
                    desc: mat.desc,
                    descOriginal: mat.descricaoOriginal || '',
                    categoria: mat.categoria,
                    un: mat.un,
                    qtd: quantidade
                });
                adicionados++;
            }
        });

        if (!adicionados) return { ok: true, adicionados: 0 };
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true, adicionados };
    },

    /** Gera o próximo número sequencial da solicitação (ex.: COT-2026-001) */
    proximoNumeroCotacao() {
        const db = this.carregar();
        const contador = (parseInt(db.cotacao.contador) || 0) + 1;
        db.cotacao.contador = contador;
        if (!this.salvar(db)) return '';
        return `COT-${new Date().getFullYear()}-${String(contador).padStart(3, '0')}`;
    },

    limparCotacao() {
        const db = this.carregar();
        const contador = db.cotacao.contador;
        db.cotacao = this.cotacaoBase();
        db.cotacao.contador = contador;
        return this.salvar(db);
    },

    contarItensCotacao() {
        return this.carregar().cotacao.itens.length;
    },

    /* ---------- Cadastro de categorias ---------- */
    _chave(v) { return String(v ?? '').trim().toLowerCase(); },

    contarUsoCategoria(db, nome) {
        return db.materiais.filter(m => m.categoria === nome).length;
    },

    adicionarCategoria(nome) {
        nome = String(nome || '').trim().replace(/\s+/g, ' ');
        if (!nome) return { ok: false, erro: "Informe o nome da categoria." };
        if (nome.length > 40) return { ok: false, erro: "O nome da categoria deve ter até 40 caracteres." };
        const db = this.carregar();
        if (db.categorias.some(c => this._chave(c) === this._chave(nome))) {
            return { ok: false, erro: `A categoria "${nome}" já existe.` };
        }
        db.categorias.push(nome);
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true };
    },

    renomearCategoria(antigo, novo) {
        novo = String(novo || '').trim().replace(/\s+/g, ' ');
        if (!novo) return { ok: false, erro: "Informe o nome da categoria." };
        if (novo.length > 40) return { ok: false, erro: "O nome da categoria deve ter até 40 caracteres." };
        const db = this.carregar();
        const idx = db.categorias.indexOf(antigo);
        if (idx === -1) return { ok: false, erro: "Categoria não encontrada." };
        if (db.categorias.some((c, i) => i !== idx && this._chave(c) === this._chave(novo))) {
            return { ok: false, erro: `A categoria "${novo}" já existe.` };
        }
        db.categorias[idx] = novo;
        db.materiais.forEach(m => { if (m.categoria === antigo) m.categoria = novo; });
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true };
    },

    excluirCategoria(nome) {
        const db = this.carregar();
        if (!db.categorias.includes(nome)) return { ok: false, erro: "Categoria não encontrada." };
        const uso = this.contarUsoCategoria(db, nome);
        if (uso > 0) {
            return { ok: false, erro: `Não é possível excluir: ${uso} material(is) usam a categoria "${nome}". Mude a categoria deles antes.` };
        }
        db.categorias = db.categorias.filter(c => c !== nome);
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true };
    },

    /* ---------- Cadastro de unidades de medida ---------- */
    contarUsoUnidade(db, sigla) {
        return db.materiais.filter(m => m.un === sigla).length;
    },

    _validarUnidade(sigla, nome) {
        sigla = String(sigla || '').trim().toUpperCase();
        nome = String(nome || '').trim().replace(/\s+/g, ' ');
        if (!sigla) return { erro: "Informe a sigla da unidade (ex.: UN, MT, KG)." };
        if (sigla.length > 6 || /\s/.test(sigla)) return { erro: "A sigla deve ter até 6 caracteres, sem espaços." };
        if (!nome) return { erro: "Informe o nome da unidade (ex.: Metro)." };
        if (nome.length > 30) return { erro: "O nome da unidade deve ter até 30 caracteres." };
        return { sigla, nome };
    },

    adicionarUnidade(sigla, nome) {
        const v = this._validarUnidade(sigla, nome);
        if (v.erro) return { ok: false, erro: v.erro };
        const db = this.carregar();
        if (db.unidades.some(u => u.sigla === v.sigla)) return { ok: false, erro: `A sigla "${v.sigla}" já existe.` };
        db.unidades.push({ sigla: v.sigla, nome: v.nome });
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true };
    },

    editarUnidade(siglaAntiga, novaSigla, novoNome) {
        const v = this._validarUnidade(novaSigla, novoNome);
        if (v.erro) return { ok: false, erro: v.erro };
        const db = this.carregar();
        const idx = db.unidades.findIndex(u => u.sigla === siglaAntiga);
        if (idx === -1) return { ok: false, erro: "Unidade não encontrada." };
        if (db.unidades.some((u, i) => i !== idx && u.sigla === v.sigla)) {
            return { ok: false, erro: `A sigla "${v.sigla}" já existe.` };
        }
        db.unidades[idx] = { sigla: v.sigla, nome: v.nome };
        db.materiais.forEach(m => { if (m.un === siglaAntiga) m.un = v.sigla; });
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true };
    },

    excluirUnidade(sigla) {
        const db = this.carregar();
        if (!db.unidades.some(u => u.sigla === sigla)) return { ok: false, erro: "Unidade não encontrada." };
        const uso = this.contarUsoUnidade(db, sigla);
        if (uso > 0) {
            return { ok: false, erro: `Não é possível excluir: ${uso} material(is) usam a unidade "${sigla}". Mude a unidade deles antes.` };
        }
        db.unidades = db.unidades.filter(u => u.sigla !== sigla);
        if (!this.salvar(db)) return { ok: false, erro: "Falha ao gravar os dados." };
        return { ok: true };
    }
};
