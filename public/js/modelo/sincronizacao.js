/* =====================================================================
 * public/js/modelo/sincronizacao.js
 * Camada de sincronização com o Cloudflare D1
 * ---------------------------------------------------------------------
 * Regra de ouro: a UI continua síncrona e lê o localStorage. Esta camada
 * apenas (a) popula o cache a partir de /api/bootstrap na abertura e
 * (b) envia, em segundo plano, SOMENTE o que mudou desde o último envio.
 *
 * Chaves usadas (não renomear):
 *   sync_d1_pendente_v1   fila durável de operações
 *   d1_ultimo_sync        ISO da última sincronização bem-sucedida
 *   d1_snapshot_v1        hashes do último estado sincronizado (por entidade)
 *
 * Nenhuma função daqui altera a lógica de negócio. Se
 * APP_CONFIG.backend !== 'd1', tudo fica inerte.
 * ===================================================================== */
(function () {
  'use strict';

  const CHAVE_CLIENTES = 'simple_electric_tasks_v3';
  const CHAVE_CLIENTES_SEGURANCA = 'simple_electric_tasks_v3_safety';
  const CHAVE_ESTOQUE = 'estoque_materiais_wallbox_db';
  const CHAVE_ESTOQUE_SEGURANCA = 'estoque_materiais_wallbox_db_seguranca';

  const CHAVE_FILA = 'sync_d1_pendente_v1';
  const CHAVE_ULTIMO_SYNC = 'd1_ultimo_sync';
  const CHAVE_SNAPSHOT = 'd1_snapshot_v1';

  const COLECOES_ESTOQUE = [
    { chave: 'materiais', rotulo: 'Materiais', tipoChave: 'id', permiteDelete: true },
    { chave: 'movimentacoes', rotulo: 'Movimentações', tipoChave: 'id', somenteNovos: true },
    { chave: 'fornecedores', rotulo: 'Fornecedores', tipoChave: 'id', permiteDelete: true },
    { chave: 'precosFornecedor', rotulo: 'Preços de fornecedor', tipoChave: 'id' },
    { chave: 'camadasCusto', rotulo: 'Camadas de custo', tipoChave: 'id' },
    { chave: 'codigosFornecedor', rotulo: 'Códigos de fornecedor', tipoChave: 'id' },
    { chave: 'categorias', rotulo: 'Categorias', tipoChave: 'valor' },
    { chave: 'unidades', rotulo: 'Unidades', tipoChave: 'sigla' },
    { chave: 'cotacao', rotulo: 'Cotação (rascunho)', tipoChave: 'unico' }
  ];

  /* ------------------------------------------------------------------ */
  /* Utilidades                                                          */
  /* ------------------------------------------------------------------ */
  function config() {
    return (typeof window !== 'undefined' && window.APP_CONFIG) || {};
  }

  function ativo() {
    return config().backend === 'd1';
  }

  function syncConfig() {
    const c = config().sync || {};
    return {
      debounceMs: Number(c.debounceMs) >= 0 ? Number(c.debounceMs) : 2000,
      maxTentativas: Math.max(1, Number(c.maxTentativas) || 4),
      retryBaseMs: Number(c.retryBaseMs) || 600,
      retryMaxMs: Number(c.retryMaxMs) || 10000
    };
  }

  function agoraISO() {
    return new Date().toISOString();
  }

  function lerJSON(chave, padrao) {
    try {
      const bruto = window.localStorage.getItem(chave);
      if (!bruto) return padrao;
      const valor = JSON.parse(bruto);
      return valor === null || valor === undefined ? padrao : valor;
    } catch (_) {
      return padrao;
    }
  }

  function gravarJSON(chave, valor) {
    try {
      window.localStorage.setItem(chave, JSON.stringify(valor));
      return true;
    } catch (erro) {
      console.warn('[Sync] Falha ao gravar no localStorage:', chave, erro);
      return false;
    }
  }

  function texto(valor) {
    return valor === undefined || valor === null ? '' : String(valor);
  }

  /** JSON canônico (chaves ordenadas) para hash estável. */
  function canonico(valor) {
    if (valor === undefined) return 'null';
    if (valor === null || typeof valor !== 'object') return JSON.stringify(valor);
    if (Array.isArray(valor)) return '[' + valor.map(canonico).join(',') + ']';
    return '{' + Object.keys(valor).sort().map(function (k) {
      return JSON.stringify(k) + ':' + canonico(valor[k]);
    }).join(',') + '}';
  }

  /** Hash DJB2 (rápido, suficiente para detectar conteúdo diferente). */
  function hash(valor) {
    const s = typeof valor === 'string' ? valor : canonico(valor);
    let h = 5381;
    for (let i = 0; i < s.length; i++) {
      h = ((h << 5) + h) ^ s.charCodeAt(i);
    }
    return (h >>> 0).toString(36) + ':' + s.length.toString(36);
  }

  function chaveDoItem(colecao, item) {
    const meta = COLECOES_ESTOQUE.find(function (c) { return c.chave === colecao; });
    if (!meta) return texto(item && item.id);
    if (meta.tipoChave === 'unico') return 'cotacao';
    if (meta.tipoChave === 'valor') return texto(item).trim();
    if (meta.tipoChave === 'sigla') {
      return texto(item && (item.sigla !== undefined ? item.sigla : item)).trim().toUpperCase();
    }
    return texto(item && item.id);
  }

  function listaDe(valor) {
    return Array.isArray(valor) ? valor : [];
  }

  function mapaDeLista(lista, colecao) {
    const mapa = Object.create(null);
    listaDe(lista).forEach(function (item) {
      if (item === null || item === undefined) return;
      const chave = chaveDoItem(colecao, item);
      if (!chave) return;
      mapa[chave] = hash(item);
    });
    return mapa;
  }

  /** Achata as tarefas de todos os cadastros (id da tarefa → hash). */
  function mapaTarefas(clientes) {
    const mapa = Object.create(null);
    listaDe(clientes).forEach(function (c) {
      listaDe(c && c.tasks).forEach(function (t) {
        if (!t || !t.id) return;
        mapa[texto(t.id)] = hash(t);
      });
    });
    return mapa;
  }

  /* ------------------------------------------------------------------ */
  /* Estado em memória                                                   */
  /* ------------------------------------------------------------------ */
  const estado = {
    modo: ativo() ? 'd1' : 'localstorage',
    pendentes: 0,
    ultimaSync: '',
    sincronizando: false,
    erro: null,
    autorizado: true,
    /* Trava anti-apagamento: ligada quando o envio de uma lista vazia foi
       bloqueado porque o snapshot ainda tinha registros (ver agendarClientes). */
    bloqueioVazio: false,
    cacheGravado: true
  };

  let suspensao = 0;
  let timerDebounce = null;
  let promessaProcessamento = null;
  let intervaloVigia = null;
  let listenersLigados = false;
  let ultimoBootstrapOk = false;

  function suspenso() {
    return suspensao > 0;
  }

  function iniciarSessao() {
    suspensao += 1;
  }

  function finalizarSessao() {
    suspensao = Math.max(0, suspensao - 1);
  }

  function emitirStatus() {
    estado.pendentes = lerFila().length;
    try {
      if (typeof document !== 'undefined' && document.dispatchEvent && typeof CustomEvent !== 'undefined') {
        document.dispatchEvent(new CustomEvent('sync-status', { detail: estadoPublico() }));
      }
    } catch (_) {}
  }

  function definirErro(erro) {
    estado.erro = erro ? (erro.message || String(erro)) : null;
    if (erro && Number(erro.status) === 401) {
      estado.autorizado = false;
      estado.modo = 'nao_autorizado';
    } else if (erro) {
      estado.autorizado = true;
      estado.modo = 'offline';
    }
    emitirStatus();
  }

  function estadoPublico() {
    return {
      modo: estado.modo,
      backend: config().backend || 'localstorage',
      pendentes: estado.pendentes,
      ultimaSync: estado.ultimaSync,
      sincronizando: estado.sincronizando,
      erro: estado.erro,
      autorizado: estado.autorizado,
      bloqueioVazio: estado.bloqueioVazio,
      cacheGravado: estado.cacheGravado,
      rotulo: rotuloStatus()
    };
  }

  function rotuloStatus() {
    if (!ativo()) return 'Local (sem D1)';
    if (estado.sincronizando) return 'Sincronizando…';
    if (estado.modo === 'nao_autorizado') return 'D1 — não autorizado';
    if (estado.modo === 'offline') {
      return estado.pendentes ? 'Offline — ' + estado.pendentes + ' pendente(s)' : 'Offline — usando cópia local';
    }
    if (estado.pendentes) return 'D1 — ' + estado.pendentes + ' pendente(s)';
    if (estado.modo === 'cache') return 'Cache local — D1 indisponível';
    return 'D1 sincronizado';
  }

  /* ------------------------------------------------------------------ */
  /* Fila durável                                                        */
  /* ------------------------------------------------------------------ */
  function lerFila() {
    const fila = lerJSON(CHAVE_FILA, []);
    return Array.isArray(fila) ? fila : [];
  }

  function gravarFila(fila) {
    gravarJSON(CHAVE_FILA, listaDe(fila));
    estado.pendentes = listaDe(fila).length;
    emitirStatus();
  }

  function chaveDaOperacao(op) {
    if (op.chave) return op.chave;
    if (op.tipo === 'estoque.importar') return 'estoque.importar:' + (op.colecao || '');
    if (op.tipo === 'estoque.material.delete') return 'estoque.material.delete:' + texto(op.id);
    if (op.tipo === 'estoque.fornecedor.delete') return 'estoque.fornecedor.delete:' + texto(op.id);
    return op.tipo + ':' + texto(op.id);
  }

  /** Mescla listas de uma coleção por chave (para coalescer importações). */
  function mesclarColecao(antiga, nova, colecao) {
    const mapa = new Map();
    listaDe(antiga).forEach(function (item) { mapa.set(chaveDoItem(colecao, item), item); });
    listaDe(nova).forEach(function (item) { mapa.set(chaveDoItem(colecao, item), item); });
    return Array.from(mapa.values());
  }

  function mesclarPayload(anterior, novo) {
    const base = (anterior && anterior.estoque) || {};
    const adicionar = (novo && novo.estoque) || {};
    const saida = { estoque: {} };
    Object.keys(base).forEach(function (k) { saida.estoque[k] = base[k]; });
    Object.keys(adicionar).forEach(function (k) {
      if (Array.isArray(adicionar[k]) && Array.isArray(saida.estoque[k])) {
        saida.estoque[k] = mesclarColecao(saida.estoque[k], adicionar[k], k);
      } else if (adicionar[k] && typeof adicionar[k] === 'object' && !Array.isArray(adicionar[k]) &&
                 saida.estoque[k] && typeof saida.estoque[k] === 'object') {
        saida.estoque[k] = Object.assign({}, saida.estoque[k], adicionar[k]);
      } else {
        saida.estoque[k] = adicionar[k];
      }
    });
    return saida;
  }

  function enfileirar(operacoes) {
    if (!operacoes || !operacoes.length) return;
    const fila = lerFila();
    operacoes.forEach(function (op) {
      const chave = chaveDaOperacao(op);
      const indice = fila.findIndex(function (existente) { return chaveDaOperacao(existente) === chave; });
      if (indice >= 0) {
        const anterior = fila[indice];
        if (op.tipo === 'estoque.importar' && anterior.tipo === 'estoque.importar') {
          anterior.payload = mesclarPayload(anterior.payload, op.payload);
          anterior.tentativas = 0;
          anterior.atualizadaEm = agoraISO();
        } else {
          op.chave = chave;
          fila[indice] = op;
        }
      } else {
        op.chave = chave;
        fila.push(op);
      }
    });
    gravarFila(fila);
  }

  /* ------------------------------------------------------------------ */
  /* Snapshot do último estado sincronizado                              */
  /* ------------------------------------------------------------------ */
  function lerSnapshot() {
    const snap = lerJSON(CHAVE_SNAPSHOT, null);
    if (!snap || typeof snap !== 'object') return null;
    return {
      clientes: snap.clientes || {},
      tarefas: snap.tarefas || {},
      estoque: snap.estoque || {},
      atualizadoEm: snap.atualizadoEm || ''
    };
  }

  function gravarSnapshot(snapshot) {
    snapshot.atualizadoEm = agoraISO();
    gravarJSON(CHAVE_SNAPSHOT, snapshot);
  }

  function lerCacheClientes() {
    const bruto = lerJSON(CHAVE_CLIENTES, []);
    if (Array.isArray(bruto)) return bruto;
    if (bruto && Array.isArray(bruto.data)) return bruto.data;
    return [];
  }

  function lerCacheEstoque() {
    const bruto = lerJSON(CHAVE_ESTOQUE, null);
    return bruto && typeof bruto === 'object' && !Array.isArray(bruto) ? bruto : null;
  }

  function montarSnapshot(clientes, estoque) {
    const snapshot = { clientes: mapaDeLista(clientes, 'clientes'), tarefas: mapaTarefas(clientes), estoque: {} };
    COLECOES_ESTOQUE.forEach(function (meta) {
      if (meta.tipoChave === 'unico') {
        const valor = estoque && estoque.cotacao ? estoque.cotacao : null;
        snapshot.estoque[meta.chave] = valor ? { cotacao: hash(valor) } : {};
      } else {
        snapshot.estoque[meta.chave] = mapaDeLista(estoque ? estoque[meta.chave] : [], meta.chave);
      }
    });
    return snapshot;
  }

  /** Reconstrói o snapshot a partir do cache atual (após bootstrap/render).
   *  Aceita explicitamente os dados do bootstrap: quando a gravação do cache
   *  falha (quota/armazenamento bloqueado), o snapshot precisa refletir o que
   *  está na TELA, não o cache vazio. */
  function marcarBaseSincronizada(clientes, estoque) {
    if (!ativo()) return null;
    const usaExplicito = Array.isArray(clientes);
    // Sem snapshot anterior e sem bootstrap bem-sucedido, não marca o cache
    // como "já sincronizado" (evita nunca enviar dados nascidos offline).
    if (!usaExplicito && !lerSnapshot() && !ultimoBootstrapOk) return null;
    const snapshot = montarSnapshot(
      usaExplicito ? clientes : lerCacheClientes(),
      estoque !== undefined ? estoque : lerCacheEstoque()
    );
    gravarSnapshot(snapshot);
    estado.modo = estado.modo === 'localstorage' ? 'd1' : estado.modo;
    emitirStatus();
    return snapshot;
  }

  /** Marca o estoque local como já sincronizado (usado após o reset no D1).
   *  Mantém o snapshot de clientes/tarefas intacto. */
  function marcarEstoqueSincronizado(estoque, colecoes) {
    if (!ativo()) return null;
    const base = estoque && typeof estoque === 'object' ? estoque : lerCacheEstoque();
    const snapshot = lerSnapshot() || montarSnapshot(lerCacheClientes(), null);
    const novo = montarSnapshot([], base || {}).estoque;
    const alvo = Array.isArray(colecoes) && colecoes.length ? colecoes : Object.keys(novo);
    snapshot.estoque = snapshot.estoque || {};
    alvo.forEach(function (chave) {
      if (novo[chave] !== undefined) snapshot.estoque[chave] = novo[chave];
    });
    gravarSnapshot(snapshot);
    emitirStatus();
    return snapshot;
  }

  /** Ajusta a fila de estoque depois do reset.
   *  • Remove operações das coleções indicadas (movimentações/camadas).
   *  • Em operações que carregam materiais, mantém o CADASTRO do produto
   *    (descrição, preço, categoria, unidade...) e zera apenas o saldo
   *    (qtdEstoque/ciclo de custo), para que nenhum saldo antigo volte ao D1
   *    sem apagar produtos que ainda não tinham sido sincronizados.
   *  • Não mexe em exclusões de cadastro nem em fornecedores. */
  function descartarPendenciasEstoque(colecoes) {
    const alvo = new Set(Array.isArray(colecoes) ? colecoes : []);
    if (!alvo.size) return 0;
    const fila = lerFila();
    let alteradas = 0;
    const restante = [];
    fila.forEach(function (op) {
      if (op.tipo === 'estoque.material.delete' || op.tipo === 'estoque.fornecedor.delete') {
        restante.push(op);
        return;
      }
      if (op.tipo !== 'estoque.importar') {
        restante.push(op);
        return;
      }
      const dados = (op.payload && op.payload.estoque) || {};
      const novoDados = {};
      let mudou = false;
      Object.keys(dados).forEach(function (chave) {
        if (chave === 'materiais' && alvo.has('materiais') && Array.isArray(dados.materiais)) {
          novoDados.materiais = dados.materiais.map(function (m) {
            if (!m || typeof m !== 'object') return m;
            const copia = Object.assign({}, m);
            copia.qtdEstoque = 0;
            copia.cicloCusto = 1;
            copia.cicloFechadoEm = '';
            copia.custoMedioEm = '';
            if (Number(m.qtdEstoque) !== 0 || Number(m.cicloCusto || 1) !== 1 || m.cicloFechadoEm || m.custoMedioEm) {
              mudou = true;
            }
            return copia;
          });
          return;
        }
        if (alvo.has(chave)) {
          mudou = true;
          return; // descarta movimentações/camadas antigas
        }
        novoDados[chave] = dados[chave];
      });

      const temConteudo = Object.keys(novoDados).some(function (chave) {
        const valor = novoDados[chave];
        return Array.isArray(valor) ? valor.length > 0 : !!valor;
      });
      if (!temConteudo) {
        alteradas += 1;
        return;
      }
      if (mudou) {
        const copiaOp = Object.assign({}, op, {
          payload: Object.assign({}, op.payload, { estoque: novoDados }),
          tentativas: 0,
          atualizadaEm: agoraISO()
        });
        restante.push(copiaOp);
        alteradas += 1;
      } else {
        restante.push(op);
      }
    });

    if (alteradas) {
      gravarFila(restante);
      estado.pendentes = restante.length;
      emitirStatus();
    }
    return alteradas;
  }

  /** Mapa de clientes já com as operações pendentes aplicadas (coalescência). */
  function clientesEfetivos(base, fila) {
    const mapa = Object.assign(Object.create(null), base || {});
    listaDe(fila).forEach(function (op) {
      if (op.tipo === 'cliente.put') mapa[texto(op.id)] = hash(op.payload);
      else if (op.tipo === 'cliente.delete') delete mapa[texto(op.id)];
    });
    return mapa;
  }

  /** Mapa de uma coleção do estoque com as operações pendentes aplicadas. */
  function colecaoEfetiva(base, fila, colecao) {
    const mapa = Object.assign(Object.create(null), base || {});
    listaDe(fila).forEach(function (op) {
      if (op.tipo === 'estoque.importar') {
        const dados = (op.payload && op.payload.estoque) || {};
        if (Array.isArray(dados[colecao])) {
          dados[colecao].forEach(function (item) {
            mapa[chaveDoItem(colecao, item)] = hash(item);
          });
        } else if (dados[colecao] && typeof dados[colecao] === 'object' && colecao === 'cotacao') {
          mapa.cotacao = hash(dados[colecao]);
        }
      }
      if (op.tipo === 'estoque.material.delete' && colecao === 'materiais') delete mapa[texto(op.id)];
      if (op.tipo === 'estoque.fornecedor.delete' && colecao === 'fornecedores') delete mapa[texto(op.id)];
    });
    return mapa;
  }

  /* ------------------------------------------------------------------ */
  /* Diff e agendamento (chamado por persistencia.js e estoque/js/db.js) */
  /* ------------------------------------------------------------------ */
  function agendarClientes(clientes) {
    if (!ativo() || suspenso()) return;
    try {
      const lista = listaDe(clientes);
      const fila = lerFila();
      const snapshot = lerSnapshot();
      const base = snapshot ? (snapshot.clientes || {}) : {};
      const efetivo = clientesEfetivos(base, fila);
      const atuais = mapaDeLista(lista, 'clientes');
      const operacoes = [];

      /* TRAVA ANTI-APAGAMENTO -------------------------------------------
       * Lista local vazia com snapshot cheio não é exclusão em massa: é
       * estado vazio acidental (cache limpo, gravação bloqueada, abertura
       * em navegador novo antes do bootstrap). Sem esta trava o diff gera
       * um DELETE por cliente e apaga o D1 inteiro. */
      if (!lista.length && Object.keys(efetivo).length) {
        estado.bloqueioVazio = true;
        emitirStatus();
        if (window.console && window.console.warn) {
          window.console.warn(
            '[Sync] Envio de lista vazia bloqueado: o snapshot tem ' +
            Object.keys(efetivo).length + ' cadastro(s). Nada foi apagado no D1.'
          );
        }
        return;
      }
      estado.bloqueioVazio = false;

      lista.forEach(function (cliente) {
        if (!cliente || !cliente.id) return;
        const id = texto(cliente.id);
        if (efetivo[id] !== atuais[id]) {
          operacoes.push({
            tipo: 'cliente.put', entidade: 'clientes', id: id,
            payload: cliente, tentativas: 0, criadaEm: agoraISO()
          });
        }
      });

      Object.keys(efetivo).forEach(function (id) {
        if (atuais[id] === undefined) {
          operacoes.push({
            tipo: 'cliente.delete', entidade: 'clientes', id: id,
            payload: null, tentativas: 0, criadaEm: agoraISO()
          });
        }
      });

      if (!operacoes.length) return;
      enfileirar(operacoes);
      agendarProcessamento();
    } catch (erro) {
      console.warn('[Sync] Falha ao agendar clientes:', erro);
    }
  }

  function agendarEstoque(banco) {
    if (!ativo() || suspenso()) return;
    try {
      const db = banco && typeof banco === 'object' ? banco : {};
      const fila = lerFila();
      const snapshot = lerSnapshot();
      const base = (snapshot && snapshot.estoque) || {};
      const operacoes = [];

      COLECOES_ESTOQUE.forEach(function (meta) {
        const colecao = meta.chave;
        const efetiva = colecaoEfetiva(base[colecao], fila, colecao);

        if (colecao === 'cotacao') {
          const cotacao = db.cotacao || null;
          const hashAtual = cotacao ? hash(cotacao) : '';
          if ((efetiva.cotacao || '') !== hashAtual) {
            operacoes.push({
              tipo: 'estoque.importar', entidade: 'estoque', colecao: colecao, id: colecao,
              payload: { estoque: { cotacao: cotacao } }, tentativas: 0, criadaEm: agoraISO()
            });
          }
          return;
        }

        const lista = listaDe(db[colecao]);
        const atuais = mapaDeLista(lista, colecao);
        const alterados = [];

        lista.forEach(function (item) {
          const chave = chaveDoItem(colecao, item);
          if (!chave) return;
          if (meta.somenteNovos) {
            if (efetiva[chave] === undefined) alterados.push(item);
          } else if (efetiva[chave] !== atuais[chave]) {
            alterados.push(item);
          }
        });

        if (alterados.length) {
          const dados = {};
          dados[colecao] = alterados;
          // Materiais dependem dos catálogos: envia os catálogos atuais juntos.
          if (colecao === 'materiais') {
            dados.categorias = listaDe(db.categorias);
            dados.unidades = listaDe(db.unidades);
          }
          operacoes.push({
            tipo: 'estoque.importar', entidade: 'estoque', colecao: colecao, id: colecao,
            payload: { estoque: dados }, tentativas: 0, criadaEm: agoraISO()
          });
        }

        if (meta.permiteDelete) {
          Object.keys(efetiva).forEach(function (chave) {
            if (atuais[chave] !== undefined) return;
            operacoes.push({
              tipo: colecao === 'materiais' ? 'estoque.material.delete' : 'estoque.fornecedor.delete',
              entidade: 'estoque', colecao: colecao, id: chave,
              payload: null, tentativas: 0, criadaEm: agoraISO()
            });
          });
        }
      });

      if (!operacoes.length) return;
      enfileirar(operacoes);
      agendarProcessamento();
    } catch (erro) {
      console.warn('[Sync] Falha ao agendar estoque:', erro);
    }
  }

  function agendarProcessamento() {
    if (timerDebounce) clearTimeout(timerDebounce);
    const espera = syncConfig().debounceMs;
    timerDebounce = setTimeout(function () {
      timerDebounce = null;
      processarFila().catch(function (erro) {
        console.warn('[Sync] Falha ao processar a fila:', erro);
      });
    }, espera);
  }

  /* ------------------------------------------------------------------ */
  /* Execução da fila                                                    */
  /* ------------------------------------------------------------------ */
  function executarOperacao(op) {
    const Api = window.ApiD1;
    if (!Api) throw new Error('Cliente da API (ApiD1) não carregado.');

    if (op.tipo === 'cliente.put') {
      return Api.requisicao('/clientes/' + encodeURIComponent(op.id), { method: 'PUT', body: op.payload });
    }
    if (op.tipo === 'cliente.delete') {
      return Api.requisicao('/clientes/' + encodeURIComponent(op.id), { method: 'DELETE' });
    }
    if (op.tipo === 'estoque.importar') {
      return Api.requisicao('/importar', { method: 'POST', body: op.payload });
    }
    if (op.tipo === 'estoque.material.delete') {
      return Api.requisicao('/estoque/materiais/' + encodeURIComponent(op.id), { method: 'DELETE' });
    }
    if (op.tipo === 'estoque.fornecedor.delete') {
      return Api.requisicao('/estoque/fornecedores/' + encodeURIComponent(op.id), { method: 'DELETE' });
    }
    return Promise.reject(new Error('Operação de sincronização desconhecida: ' + op.tipo));
  }

  function e404DeDelete(op, erro) {
    return Number(erro && erro.status) === 404 &&
      (op.tipo === 'cliente.delete' || op.tipo.indexOf('delete') >= 0);
  }

  function esperar(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  /** Aplica uma operação concluída ao snapshot (sem refazer GET). */
  function aplicarNoSnapshot(op) {
    const snapshot = lerSnapshot() || montarSnapshot([], null);
    if (op.tipo === 'cliente.put') {
      snapshot.clientes[texto(op.id)] = hash(op.payload);
      snapshot.tarefas = Object.assign({}, snapshot.tarefas || {}, mapaTarefas([op.payload]));
    } else if (op.tipo === 'cliente.delete') {
      if (op.payload) {
        // Sem payload, remove apenas o cliente; tarefas ficam no snapshot antigo
        // (o próximo bootstrap reconstói a base).
      }
      delete snapshot.clientes[texto(op.id)];
    } else if (op.tipo === 'estoque.material.delete') {
      snapshot.estoque = snapshot.estoque || {};
      delete (snapshot.estoque.materiais || {})[texto(op.id)];
    } else if (op.tipo === 'estoque.fornecedor.delete') {
      snapshot.estoque = snapshot.estoque || {};
      delete (snapshot.estoque.fornecedores || {})[texto(op.id)];
    } else if (op.tipo === 'estoque.importar') {
      snapshot.estoque = snapshot.estoque || {};
      const dados = (op.payload && op.payload.estoque) || {};
      Object.keys(dados).forEach(function (colecao) {
        if (colecao === 'cotacao') {
          if (dados.cotacao) snapshot.estoque.cotacao = { cotacao: hash(dados.cotacao) };
          return;
        }
        if (!Array.isArray(dados[colecao])) return;
        if (!snapshot.estoque[colecao]) snapshot.estoque[colecao] = {};
        dados[colecao].forEach(function (item) {
          const chave = chaveDoItem(colecao, item);
          if (chave) snapshot.estoque[colecao][chave] = hash(item);
        });
      });
    }
    gravarSnapshot(snapshot);
  }

  /**
   * Processa a fila em série, uma operação por vez.
   * Retorna { ok, processadas, restantes, erro }.
   */
  function processarFila() {
    if (!ativo()) return Promise.resolve({ ok: true, processadas: 0, restantes: 0 });
    if (promessaProcessamento) return promessaProcessamento;

    promessaProcessamento = (async function () {
      const cfg = syncConfig();
      let processadas = 0;
      let erroFinal = null;

      estado.sincronizando = true;
      emitirStatus();

      while (true) {
        const fila = lerFila();
        if (!fila.length) break;
        const op = fila[0];
        let concluida = false;
        let ultimoErro = null;

        const tentativasAnteriores = Number(op.tentativas) || 0;
        for (let tentativa = 0; tentativa < cfg.maxTentativas; tentativa++) {
          try {
            await executarOperacao(op);
            concluida = true;
            break;
          } catch (erro) {
            ultimoErro = erro;
            if (e404DeDelete(op, erro)) { concluida = true; break; }
            if (Number(erro && erro.status) === 401) {
              op.tentativas = tentativa + 1;
              const atual = lerFila();
              if (atual[0]) { atual[0].tentativas = op.tentativas; atual[0].ultimoErro = erro.message; gravarFila(atual); }
              erroFinal = erro;
              estado.sincronizando = false;
              definirErro(erro);
              return { ok: false, processadas: processadas, restantes: lerFila().length, erro: erro.message, naoAutorizado: true };
            }
            op.tentativas = tentativa + 1;
            const atual = lerFila();
            if (atual[0]) {
              atual[0].tentativas = op.tentativas;
              atual[0].ultimoErro = erro.message || String(erro);
              atual[0].atualizadaEm = agoraISO();
              gravarFila(atual);
            }
            const atraso = Math.min(cfg.retryMaxMs, cfg.retryBaseMs * Math.pow(2, tentativasAnteriores + tentativa));
            if (!concluida && tentativa + 1 < cfg.maxTentativas) await esperar(atraso);
          }
        }

        if (!concluida) {
          erroFinal = ultimoErro;
          estado.sincronizando = false;
          definirErro(ultimoErro);
          return {
            ok: false, processadas: processadas, restantes: lerFila().length,
            erro: ultimoErro ? ultimoErro.message : 'Falha ao sincronizar.'
          };
        }

        // Remove a operação concluída (pelo identificador, não pelo índice).
        const chave = chaveDaOperacao(op);
        const restante = lerFila().filter(function (existente) {
          return chaveDaOperacao(existente) !== chave;
        });
        gravarFila(restante);
        aplicarNoSnapshot(op);
        processadas += 1;
        estado.ultimaSync = agoraISO();
        try { window.localStorage.setItem(CHAVE_ULTIMO_SYNC, estado.ultimaSync); } catch (_) {}
        estado.erro = null;
        estado.autorizado = true;
        if (estado.modo !== 'd1') estado.modo = 'd1';
        emitirStatus();
      }

      estado.sincronizando = false;
      if (!lerFila().length) {
        estado.erro = null;
        if (estado.modo !== 'd1') estado.modo = 'd1';
      }
      emitirStatus();
      return { ok: !erroFinal, processadas: processadas, restantes: lerFila().length, erro: erroFinal ? erroFinal.message : null };
    })();

    const promessa = promessaProcessamento;
    promessaProcessamento = promessa.then(
      function (resultado) {
        promessaProcessamento = null;
        return resultado;
      },
      function (erro) {
        promessaProcessamento = null;
        estado.sincronizando = false;
        definirErro(erro);
        return { ok: false, processadas: 0, restantes: lerFila().length, erro: erro.message || String(erro) };
      }
    );

    return promessaProcessamento;
  }

  /** Força o envio imediato (usado em testes e na tela de conferência). */
  function flush() {
    if (timerDebounce) {
      clearTimeout(timerDebounce);
      timerDebounce = null;
    }
    return processarFila();
  }

  /* ------------------------------------------------------------------ */
  /* Bootstrap                                                           */
  /* ------------------------------------------------------------------ */
  function gravarCacheClientes(clientes) {
    const ok = gravarJSON(CHAVE_CLIENTES, listaDe(clientes));
    estado.cacheGravado = ok;
    return ok;
  }

  function gravarCacheEstoque(estoque) {
    if (estoque && typeof estoque === 'object' && !Array.isArray(estoque)) {
      gravarJSON(CHAVE_ESTOQUE, estoque);
    }
  }

  /**
   * Abre a sessão com o D1: se houver fila pendente, empurra primeiro; depois
   * busca /api/bootstrap e grava o cache. Em falha, mantém o cache atual.
   */
  /**
   * Abre a sessão com o D1: se houver fila pendente, empurra primeiro; depois
   * busca /api/bootstrap e grava o cache. Em falha, mantém o cache atual.
   *
   * `opcoes.timeoutMs`  – limite da primeira tentativa (padrão: bootstrapTimeoutMs)
   * `opcoes.tentativas` – quantas vezes tentar antes de desistir (padrão: 2)
   *
   * Devolve SEMPRE os dados carregados (clientes/estoque) para que o chamador
   * possa renderizar direto, sem depender da gravação do cache.
   */
  async function bootstrap(opcoes) {
    const opts = opcoes || {};
    if (!ativo()) {
      estado.modo = 'localstorage';
      emitirStatus();
      return { modo: 'localstorage', ok: true, pendentes: lerFila().length };
    }

    estado.sincronizando = true;
    estado.modo = 'd1';
    emitirStatus();

    try {
      if (lerFila().length) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw Object.assign(new Error('Há operações pendentes e o navegador está offline.'), { status: 0 });
        }
        // Conflito: o que está na fila é alteração local ainda não confirmada.
        // Só recarrega o D1 depois de esvaziar a fila (nunca sobrescreve antes).
        const envio = await processarFila();
        if (!envio.ok) {
          throw Object.assign(
            new Error(envio.naoAutorizado
              ? 'Não autorizado ao enviar a fila pendente.'
              : 'Não foi possível enviar a fila pendente; mantendo a cópia local.'),
            { status: envio.naoAutorizado ? 401 : 0 }
          );
        }
      }

      const Api = window.ApiD1;
      if (!Api) throw new Error('Cliente da API (ApiD1) não carregado.');

      const tentativas = Math.max(1, Number(opts.tentativas) || 2);
      const limiteInicial = Number(opts.timeoutMs) > 0
        ? Number(opts.timeoutMs)
        : (Number(config().bootstrapTimeoutMs) || 8000);
      const limiteTotal = Number(config().timeoutMs) || 15000;

      let dados = null;
      let ultimoErro = null;
      for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
        try {
          // 1ª tentativa com o timeout curto da abertura; as seguintes usam o
          // timeout normal (o D1 pode estar em cold start / rede lenta).
          dados = await Api.carregarTudo({
            timeoutMs: tentativa === 1 ? limiteInicial : limiteTotal
          });
          ultimoErro = null;
          break;
        } catch (erro) {
          ultimoErro = erro;
          // 401/4xx não melhora repetindo; só insiste em falha de rede/timeout.
          if (Number(erro && erro.status) >= 400) break;
        }
      }
      if (!dados) throw ultimoErro || new Error('Bootstrap sem resposta.');

      const gravou = gravarCacheClientes(dados.clientes || []);
      if (dados.estoque) gravarCacheEstoque(dados.estoque);

      estado.ultimaSync = agoraISO();
      try { window.localStorage.setItem(CHAVE_ULTIMO_SYNC, estado.ultimaSync); } catch (_) {}
      estado.modo = 'd1';
      estado.erro = null;
      estado.autorizado = true;
      ultimoBootstrapOk = true;
      gravarSnapshot(montarSnapshot(dados.clientes || [], dados.estoque || null));
      estado.sincronizando = false;
      emitirStatus();
      return {
        modo: 'd1', ok: true, clientes: dados.clientes || [],
        estoque: dados.estoque || null, meta: dados.meta || {},
        pendentes: lerFila().length,
        /* cacheGravado === false ⇒ a tela precisa ser desenhada direto dos
           dados acima: nada foi persistido no localStorage. */
        cacheGravado: gravou
      };
    } catch (erro) {
      estado.sincronizando = false;
      estado.modo = 'cache';
      ultimoBootstrapOk = false;
      definirErro(erro);
      return {
        modo: 'cache', ok: false, erro: erro.message,
        status: erro.status || 0, pendentes: lerFila().length
      };
    }
  }

  /* ------------------------------------------------------------------ */
  /* Conferência de divergências                                         */
  /* ------------------------------------------------------------------ */
  function idsOrdenados(mapa) {
    return Object.keys(mapa).sort(function (a, b) { return a.localeCompare(b, 'pt-BR', { numeric: true }); });
  }

  function compararMapas(rotulo, mapaLocal, mapaD1) {
    const soLocal = [];
    const soD1 = [];
    const diferentes = [];
    Object.keys(mapaLocal).forEach(function (id) {
      if (mapaD1[id] === undefined) soLocal.push(id);
      else if (mapaD1[id] !== mapaLocal[id]) diferentes.push(id);
    });
    Object.keys(mapaD1).forEach(function (id) {
      if (mapaLocal[id] === undefined) soD1.push(id);
    });
    return {
      chave: rotulo.chave || rotulo,
      rotulo: rotulo.rotulo || rotulo,
      local: Object.keys(mapaLocal).length,
      d1: Object.keys(mapaD1).length,
      soLocal: soLocal,
      soD1: soD1,
      diferentes: diferentes
    };
  }

  function compararCachesComD1(clientesLocal, estoqueLocal, clientesD1, estoqueD1) {
    const colecoes = [];
    colecoes.push(compararMapas(
      { chave: 'cadastros', rotulo: 'Cadastros' },
      mapaDeLista(clientesLocal, 'clientes'), mapaDeLista(clientesD1, 'clientes')
    ));
    colecoes.push(compararMapas(
      { chave: 'tarefas', rotulo: 'Tarefas' },
      mapaTarefas(clientesLocal), mapaTarefas(clientesD1)
    ));

    COLECOES_ESTOQUE.forEach(function (meta) {
      if (meta.tipoChave === 'unico') {
        const local = estoqueLocal && estoqueLocal.cotacao ? { cotacao: hash(estoqueLocal.cotacao) } : {};
        const d1 = estoqueD1 && estoqueD1.cotacao ? { cotacao: hash(estoqueD1.cotacao) } : {};
        colecoes.push(compararMapas({ chave: meta.chave, rotulo: meta.rotulo }, local, d1));
      } else {
        colecoes.push(compararMapas(
          { chave: meta.chave, rotulo: meta.rotulo },
          mapaDeLista(estoqueLocal ? estoqueLocal[meta.chave] : [], meta.chave),
          mapaDeLista(estoqueD1 ? estoqueD1[meta.chave] : [], meta.chave)
        ));
      }
    });
    return colecoes;
  }

  async function conferir() {
    const clientesLocal = lerCacheClientes();
    const estoqueLocal = lerCacheEstoque();
    const base = {
      modo: estado.modo,
      ultimaSync: lerJSON(CHAVE_ULTIMO_SYNC, '') || estado.ultimaSync || '',
      pendentes: lerFila().length,
      autorizado: estado.autorizado
    };

    if (!ativo()) {
      return Object.assign(base, {
        ok: true, modo: 'localstorage', colecoes: [], aviso: 'Backend configurado como localStorage; não há D1 para comparar.'
      });
    }

    try {
      const Api = window.ApiD1;
      if (!Api) throw new Error('Cliente da API (ApiD1) não carregado.');
      const dados = await Api.carregarTudo({ timeoutMs: Number(config().timeoutMs) || 15000 });
      const colecoes = compararCachesComD1(clientesLocal, estoqueLocal, dados.clientes || [], dados.estoque || null);
      return Object.assign(base, {
        ok: true,
        geradoEm: agoraISO(),
        colecoes: colecoes,
        d1: { clientes: (dados.clientes || []).length, estoque: dados.estoque || null },
        divergencias: colecoes.reduce(function (soma, c) {
          return soma + c.soLocal.length + c.soD1.length + c.diferentes.length;
        }, 0)
      });
    } catch (erro) {
      return Object.assign(base, {
        ok: false, erro: erro.message, status: erro.status || 0,
        colecoes: compararCachesComD1(clientesLocal, estoqueLocal, [], null),
        aviso: 'Não foi possível ler o D1 agora; as contagens de D1 aparecem zeradas.'
      });
    }
  }

  /** Monta operações para empurrar o cache local sobre o D1 (sem apagar nada). */
  function operacoesDasDiferencas(clientesLocal, estoqueLocal, clientesD1, estoqueD1) {
    const operacoes = [];

    const mapaLocal = mapaDeLista(clientesLocal, 'clientes');
    const mapaD1 = mapaDeLista(clientesD1, 'clientes');
    clientesLocal.forEach(function (cliente) {
      if (!cliente || !cliente.id) return;
      const id = texto(cliente.id);
      if (mapaD1[id] !== mapaLocal[id]) {
        operacoes.push({
          tipo: 'cliente.put', entidade: 'clientes', id: id,
          payload: cliente, tentativas: 0, criadaEm: agoraISO()
        });
      }
    });

    COLECOES_ESTOQUE.forEach(function (meta) {
      const colecao = meta.chave;
      if (colecao === 'cotacao') {
        const local = estoqueLocal && estoqueLocal.cotacao;
        const d1 = estoqueD1 && estoqueD1.cotacao;
        if (local && hash(local) !== hash(d1 || null)) {
          operacoes.push({
            tipo: 'estoque.importar', entidade: 'estoque', colecao: colecao, id: colecao,
            payload: { estoque: { cotacao: local } }, tentativas: 0, criadaEm: agoraISO()
          });
        }
        return;
      }
      const mapaLocalCol = mapaDeLista(estoqueLocal ? estoqueLocal[colecao] : [], colecao);
      const mapaD1Col = mapaDeLista(estoqueD1 ? estoqueD1[colecao] : [], colecao);
      const alterados = listaDe(estoqueLocal ? estoqueLocal[colecao] : []).filter(function (item) {
        const chave = chaveDoItem(colecao, item);
        return chave && mapaD1Col[chave] !== mapaLocalCol[chave];
      });
      if (alterados.length) {
        const dados = {};
        dados[colecao] = alterados;
        if (colecao === 'materiais') {
          dados.categorias = listaDe(estoqueLocal.categorias);
          dados.unidades = listaDe(estoqueLocal.unidades);
        }
        operacoes.push({
          tipo: 'estoque.importar', entidade: 'estoque', colecao: colecao, id: colecao,
          payload: { estoque: dados }, tentativas: 0, criadaEm: agoraISO()
        });
      }
    });

    return operacoes;
  }

  /** Ação explícita da conferência: envia só as diferenças locais. */
  async function enviarDiferencasLocais() {
    if (!ativo()) return { ok: false, erro: 'Backend local; não há D1 para receber diferenças.' };
    const Api = window.ApiD1;
    if (!Api) return { ok: false, erro: 'Cliente da API não carregado.' };

    let dados;
    try {
      dados = await Api.carregarTudo({ timeoutMs: Number(config().timeoutMs) || 15000 });
    } catch (erro) {
      return { ok: false, erro: erro.message, status: erro.status || 0 };
    }

    const operacoes = operacoesDasDiferencas(
      lerCacheClientes(), lerCacheEstoque(), dados.clientes || [], dados.estoque || null
    );
    if (!operacoes.length) return { ok: true, enviadas: 0, mensagem: 'Nenhuma diferença local para enviar.' };

    enfileirar(operacoes);
    const resultado = await flush();
    return {
      ok: !!resultado.ok,
      enviadas: resultado.processadas,
      restantes: resultado.restantes,
      erro: resultado.erro || null
    };
  }

  /** Ação explícita da conferência: substitui o cache pelo D1 (com cópia). */
  async function baixarD1ParaCache() {
    if (!ativo()) return { ok: false, erro: 'Backend local; não há D1 para baixar.' };
    const Api = window.ApiD1;
    if (!Api) return { ok: false, erro: 'Cliente da API não carregado.' };

    let dados;
    try {
      dados = await Api.carregarTudo({ timeoutMs: Number(config().timeoutMs) || 15000 });
    } catch (erro) {
      return { ok: false, erro: erro.message, status: erro.status || 0 };
    }

    // Cópias de segurança antes de substituir o cache (inclusive da fila).
    try {
      const clientesAtuais = window.localStorage.getItem(CHAVE_CLIENTES);
      if (clientesAtuais) window.localStorage.setItem(CHAVE_CLIENTES_SEGURANCA, clientesAtuais);
      const estoqueAtual = window.localStorage.getItem(CHAVE_ESTOQUE);
      if (estoqueAtual) window.localStorage.setItem(CHAVE_ESTOQUE_SEGURANCA, estoqueAtual);
      const filaAtual = window.localStorage.getItem(CHAVE_FILA);
      if (filaAtual && lerFila().length) {
        window.localStorage.setItem(CHAVE_FILA + '_seguranca', filaAtual);
      }
    } catch (erro) {
      console.warn('[Sync] Falha ao guardar cópia de segurança:', erro);
    }

    suspensao += 1;
    try {
      gravarCacheClientes(dados.clientes || []);
      if (dados.estoque) gravarCacheEstoque(dados.estoque);
      // A fila antiga foi descartada conscientemente; fica na cópia de segurança.
      gravarFila([]);
      estado.ultimaSync = agoraISO();
      try { window.localStorage.setItem(CHAVE_ULTIMO_SYNC, estado.ultimaSync); } catch (_) {}
      gravarSnapshot(montarSnapshot(dados.clientes || [], dados.estoque || null));
      estado.modo = 'd1';
      estado.erro = null;
      ultimoBootstrapOk = true;
      emitirStatus();
    } finally {
      suspensao = Math.max(0, suspensao - 1);
    }
    return { ok: true, clientes: (dados.clientes || []).length, dataAtualizacao: estado.ultimaSync };
  }

  /* ------------------------------------------------------------------ */
  /* Vigia: online + retentativa periódica                               */
  /* ------------------------------------------------------------------ */
  function ligarVigia() {
    if (listenersLigados || !ativo()) return;
    listenersLigados = true;
    try {
      window.addEventListener('online', function () {
        processarFila().catch(function () {});
      });
    } catch (_) {}
    intervaloVigia = setInterval(function () {
      if (!lerFila().length) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (estado.sincronizando) return;
      processarFila().catch(function () {});
    }, 30000);
    try {
      if (intervaloVigia && intervaloVigia.unref) intervaloVigia.unref();
    } catch (_) {}
  }

  /* ------------------------------------------------------------------ */
  /* Inicialização                                                       */
  /* ------------------------------------------------------------------ */
  estado.ultimaSync = lerJSON(CHAVE_ULTIMO_SYNC, '') || '';
  estado.pendentes = lerFila().length;
  ligarVigia();

  window.Sincronizacao = {
    ativo: ativo,
    iniciarSessao: iniciarSessao,
    finalizarSessao: finalizarSessao,
    suspenso: suspenso,
    bootstrap: bootstrap,
    marcarBaseSincronizada: marcarBaseSincronizada,
    marcarEstoqueSincronizado: marcarEstoqueSincronizado,
    descartarPendenciasEstoque: descartarPendenciasEstoque,
    agendarClientes: agendarClientes,
    agendarEstoque: agendarEstoque,
    processarFila: processarFila,
    flush: flush,
    conferir: conferir,
    enviarDiferencasLocais: enviarDiferencasLocais,
    baixarD1ParaCache: baixarD1ParaCache,
    estado: estadoPublico,
    rotuloStatus: rotuloStatus,
    // Expostos para testes/diagnóstico (não usar na UI).
    _interno: {
      hash: hash,
      lerFila: lerFila,
      lerSnapshot: lerSnapshot,
      lerCacheClientes: lerCacheClientes,
      lerCacheEstoque: lerCacheEstoque,
      montarSnapshot: montarSnapshot,
      chaves: {
        fila: CHAVE_FILA, ultimoSync: CHAVE_ULTIMO_SYNC, snapshot: CHAVE_SNAPSHOT,
        clientes: CHAVE_CLIENTES, estoque: CHAVE_ESTOQUE
      }
    }
  };
})();
