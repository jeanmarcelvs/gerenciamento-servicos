/* =====================================================================
 * js/controlador/operacao.js
 * Módulo de operação do eletricista (interface isolada)
 * ---------------------------------------------------------------------
 * - Substitui toda a interface do app quando o perfil é "eletricista".
 * - Lista tarefas abertas, permite iniciar (o servidor registra data/hora),
 *   mostra "Iniciada em ..." somente leitura, fotos e solicitações.
 * - Nenhuma menção a estoque, relatórios, faturamento, usuários ou cadastros.
 * ===================================================================== */
const Operacao = (() => {
  'use strict';

  let usuarioAtual = null;
  let estado = { tarefas: [], solicitacoes: { inicio: [], fotos: [] }, expediente: null, dentro: true, motivo: '' };
  let timerAtualizacao = null;
  let fotoContexto = null;

  function esc(valor) {
    return String(valor == null ? '' : valor)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  }

  function formatarDataHora(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    try {
      const fmt = new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
      });
      return fmt.format(d).replace(',', '');
    } catch (_) { return d.toLocaleString('pt-BR'); }
  }

  function formatarData(isoOuData) {
    if (!isoOuData) return '';
    const partes = String(isoOuData).split('-');
    if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
    return formatarDataHora(isoOuData).split(' ')[0] || '';
  }

  function urlFoto(fotoId) {
    const token = Auth.obterToken();
    return '/api/fotos/' + encodeURIComponent(fotoId) + '/arquivo' + (token ? '?access_token=' + encodeURIComponent(token) : '');
  }

  function diasLegiveis(diasSemana) {
    const nomes = { '0': 'Dom', '1': 'Seg', '2': 'Ter', '3': 'Qua', '4': 'Qui', '5': 'Sex', '6': 'Sáb' };
    const ativos = ['1', '2', '3', '4', '5', '6', '0'].filter(d => diasSemana && diasSemana[d]);
    return ativos.map(d => nomes[d]).join(', ') || 'nenhum dia';
  }

  function montarInterfaceEletricista(usuario) {
    usuarioAtual = usuario;
    document.body.classList.add('modo-operacao');
    // Esconde completamente a interface do app (gerente).
    ['.app-topbar', '#sync-aviso', 'main', '#mobile-bottom-nav', '#fab-novo-registro', '#modals-root', '#toast', '#print-executive-content', '#print-stock-report', '#kb-menu-pop']
      .forEach(sel => {
        document.querySelectorAll(sel).forEach(el => { el.style.display = 'none'; });
      });
    let root = document.getElementById('operacao-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'operacao-root';
      root.className = 'op-root';
      document.body.appendChild(root);
    }
    root.innerHTML = `
      <header class="op-header">
        <div class="op-header-brand">
          <div class="op-logo"><i class="fa-solid fa-bolt"></i></div>
          <div>
            <h1>Operação de Campo</h1>
            <p id="op-usuario-info">${esc(usuario.nome || usuario.login)} · Eletricista</p>
          </div>
        </div>
        <div class="op-header-actions">
          <button type="button" class="op-btn op-btn-ghost" onclick="Operacao.atualizar()" title="Atualizar"><i class="fa-solid fa-rotate"></i><span>Atualizar</span></button>
          <button type="button" class="op-btn op-btn-ghost" onclick="Auth.sair()" title="Sair"><i class="fa-solid fa-right-from-bracket"></i><span>Sair</span></button>
        </div>
      </header>
      <main class="op-main">
        <div id="op-expediente-banner" class="op-banner"></div>
        <div id="op-status-msg" class="op-msg hidden"></div>
        <section class="op-section">
          <h2><i class="fa-solid fa-play-circle"></i> Em execução por mim</h2>
          <div id="op-minhas" class="op-grid"></div>
        </section>
        <section class="op-section">
          <h2><i class="fa-solid fa-list-check"></i> Tarefas disponíveis</h2>
          <div id="op-disponiveis" class="op-grid"></div>
        </section>
        <section class="op-section">
          <h2><i class="fa-solid fa-clock-rotate-left"></i> Minhas solicitações</h2>
          <div id="op-solicitacoes" class="op-solic-list"></div>
        </section>
      </main>`;
    carregarDados();
    if (timerAtualizacao) clearInterval(timerAtualizacao);
    timerAtualizacao = setInterval(() => { if (!document.hidden) carregarDados(true); }, 60000);
  }

  function mostrarMensagem(texto, tipo) {
    const el = document.getElementById('op-status-msg');
    if (!el) return;
    el.textContent = texto || '';
    el.className = 'op-msg ' + (texto ? '' : 'hidden') + (tipo === 'erro' ? ' op-msg-erro' : tipo === 'ok' ? ' op-msg-ok' : '');
  }

  async function carregarDados(silencioso) {
    try {
      const [tarefasR, solicR, expR] = await Promise.all([
        Auth.apiFetch('/api/operacao/tarefas'),
        Auth.apiFetch('/api/operacao/solicitacoes'),
        Auth.apiFetch('/api/operacao/expediente')
      ]);
      estado.tarefas = (tarefasR.data && tarefasR.data.tarefas) || [];
      estado.solicitacoes = (solicR.data && solicR.data) || { inicio: [], fotos: [] };
      const exp = expR.data || {};
      estado.expediente = exp.expediente || null;
      estado.dentro = !!exp.dentroDoExpediente;
      estado.motivo = exp.motivo || '';
      renderizar();
    } catch (erro) {
      if (erro && erro.status === 401) { Auth.limparSessao(); window.location.reload(); return; }
      if (!silencioso) mostrarMensagem('Não foi possível carregar as tarefas: ' + (erro.message || 'falha na conexão'), 'erro');
    }
  }

  function renderizar() {
    const banner = document.getElementById('op-expediente-banner');
    if (banner && estado.expediente) {
      const cfg = estado.expediente;
      const dentroTxt = estado.dentro
        ? '<span class="op-badge op-badge-ok"><i class="fa-solid fa-circle-check"></i> Dentro do expediente</span>'
        : `<span class="op-badge op-badge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Fora do expediente${estado.motivo ? ' (' + esc(estado.motivo) + ')' : ''}</span>`;
      banner.innerHTML = `<div>${dentroTxt} <span class="op-banner-txt">Expediente: ${esc(diasLegiveis(cfg.diasSemana))} · ${esc(cfg.inicio)}–${esc(cfg.fim)} (${esc(cfg.timezone)})</span></div>
        <div class="op-banner-hint">Fora do expediente, o início é enviado para aprovação do gerente.</div>`;
    }

    const minhas = estado.tarefas.filter(t => t.iniciadaPorMim);
    const disponiveis = estado.tarefas.filter(t => !t.iniciadaPorMim && !t.iniciadaPorOutro);
    const elMinhas = document.getElementById('op-minhas');
    const elDisp = document.getElementById('op-disponiveis');
    const elSolic = document.getElementById('op-solicitacoes');

    if (elMinhas) {
      elMinhas.innerHTML = minhas.length ? minhas.map(cartaoTarefa).join('')
        : '<p class="op-empty">Você ainda não iniciou nenhuma tarefa.</p>';
    }
    if (elDisp) {
      elDisp.innerHTML = disponiveis.length ? disponiveis.map(cartaoTarefa).join('')
        : '<p class="op-empty">Nenhuma tarefa disponível no momento.</p>';
    }
    if (elSolic) {
      const itens = [];
      (estado.solicitacoes.inicio || []).forEach(s => {
        itens.push({
          titulo: `Início — ${s.tarefaTexto || s.tarefaCodigo || s.tarefaId}`,
          sub: s.clienteNome || '',
          status: s.status,
          quando: s.solicitadoEm,
          motivo: s.status === 'recusada' ? (s.motivo || s.observacao || '') : (s.observacao || s.motivo || '')
        });
      });
      (estado.solicitacoes.fotos || []).forEach(s => {
        itens.push({
          titulo: `Exclusão de foto — ${s.descricao || s.nomeArquivo || s.fotoId}`,
          sub: '',
          status: s.status,
          quando: s.solicitadoEm,
          motivo: s.motivo || ''
        });
      });
      elSolic.innerHTML = itens.length ? itens.map(s => `
        <div class="op-solic-item">
          <div class="op-solic-top">
            <strong>${esc(s.titulo)}</strong>
            <span class="op-badge ${s.status === 'pendente' ? 'op-badge-warn' : s.status === 'aprovada' ? 'op-badge-ok' : 'op-badge-err'}">${esc(String(s.status || '').toUpperCase())}</span>
          </div>
          <div class="op-solic-meta">${s.sub ? esc(s.sub) + ' · ' : ''}Solicitado em ${esc(formatarDataHora(s.quando))}${s.motivo ? ' · ' + esc(s.motivo) : ''}</div>
        </div>`).join('') : '<p class="op-empty">Nenhuma solicitação enviada.</p>';
    }
  }

  function cartaoTarefa(t) {
    const solicitacao = t.solicitacao;
    const iniciada = !!t.inicioOperacaoEm;
    let acao = '';
    if (iniciada) {
      acao = `<div class="op-iniciada"><i class="fa-solid fa-lock"></i> Iniciada em ${esc(formatarDataHora(t.inicioOperacaoEm))}</div>`;
    } else if (solicitacao && solicitacao.status === 'pendente') {
      acao = `<div class="op-aguardando"><i class="fa-solid fa-hourglass-half"></i> Fora do expediente: solicitação enviada ao gerente. Aguardando aprovação.</div>
        <button type="button" class="op-btn op-btn-primary op-btn-big" disabled><i class="fa-solid fa-hourglass-half"></i> Aguardando gerente</button>`;
    } else if (solicitacao && solicitacao.status === 'aprovada') {
      acao = `<div class="op-aprovado"><i class="fa-solid fa-circle-check"></i> Início autorizado pelo gerente. Confirme abaixo.</div>
        <button type="button" class="op-btn op-btn-primary op-btn-big" onclick="Operacao.iniciar('${esc(t.id)}','${esc(solicitacao.id)}',this)"><i class="fa-solid fa-play"></i> Confirmar início autorizado</button>`;
    } else {
      acao = `<button type="button" class="op-btn op-btn-primary op-btn-big" onclick="Operacao.iniciar('${esc(t.id)}','',this)"><i class="fa-solid fa-play"></i> Pegar para fazer / Iniciar</button>`;
    }
    return `<article class="op-card">
      <div class="op-card-top">
        <div class="op-card-codigo">${esc(t.tarefaCodigo || '')}</div>
        <span class="op-badge ${iniciada ? 'op-badge-info' : 'op-badge-neutral'}">${iniciada ? 'EM EXECUÇÃO' : 'DISPONÍVEL'}</span>
      </div>
      <h3 class="op-card-titulo">${esc(t.text || 'Tarefa')}</h3>
      <div class="op-card-info">
        <div><i class="fa-solid fa-user"></i> ${esc(t.clienteNome || '')}${t.clienteCodigo ? ' (' + esc(t.clienteCodigo) + ')' : ''}</div>
        <div><i class="fa-solid fa-location-dot"></i> ${esc(t.clienteLocal || 'Local não informado')}</div>
        ${t.scheduledDate ? `<div><i class="fa-regular fa-calendar"></i> Agendada: ${esc(formatarData(t.scheduledDate))}${t.scheduledTime ? ' ' + esc(t.scheduledTime) : ''}</div>` : ''}
      </div>
      <div class="op-card-acoes">
        ${acao}
        <button type="button" class="op-btn op-btn-soft" onclick="Operacao.abrirFotos('${esc(t.clienteId)}','${esc(t.id)}')"><i class="fa-solid fa-camera"></i> Fotos</button>
      </div>
    </article>`;
  }

  async function iniciar(tarefaId, solicitacaoId, botao) {
    if (!solicitacaoId) {
      const ok = confirm('Confirmar que você pegou esta tarefa? A data e hora do início serão registradas automaticamente e não poderão ser alteradas.');
      if (!ok) return;
    }
    if (botao) { botao.disabled = true; botao.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Iniciando…'; }
    mostrarMensagem('', '');
    try {
      const corpo = solicitacaoId ? { solicitacaoId } : {};
      const r = await Auth.apiFetch('/api/operacao/tarefas/' + encodeURIComponent(tarefaId) + '/iniciar', {
        method: 'POST', body: corpo
      });
      const d = r.data || {};
      if (d.foraDoExpediente) {
        mostrarMensagem(d.mensagem || 'Fora do expediente: solicitação enviada ao gerente.', 'erro');
      } else {
        mostrarMensagem(d.mensagem || 'Tarefa iniciada.', 'ok');
      }
      await carregarDados(true);
    } catch (erro) {
      if (erro && erro.status === 401) { Auth.limparSessao(); window.location.reload(); return; }
      mostrarMensagem((erro && erro.message) || 'Não foi possível iniciar a tarefa.', 'erro');
      await carregarDados(true);
    }
  }

  /* ---------------- Fotos (eletricista) ---------------- */
  function garantirModalFotos() {
    let modal = document.getElementById('op-modal-fotos');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'op-modal-fotos';
    modal.className = 'op-modal hidden';
    modal.innerHTML = `
      <div class="op-modal-card">
        <div class="op-modal-head">
          <div><h3>Fotos da tarefa</h3><p id="op-fotos-sub"></p></div>
          <button type="button" class="op-btn op-btn-ghost" onclick="Operacao.fecharFotos()" aria-label="Fechar"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="op-modal-upload">
          <label class="op-upload-btn">
            <i class="fa-solid fa-camera"></i><span>Selecionar / tirar fotos</span>
            <input type="file" id="op-fotos-input" accept="image/*" capture="environment" multiple class="hidden">
          </label>
          <input type="text" id="op-fotos-desc" placeholder="Descrição (opcional)" class="op-input">
        </div>
        <p id="op-fotos-status" class="op-fotos-status"></p>
        <div id="op-fotos-lista" class="op-fotos-grid"></div>
      </div>`;
    document.body.appendChild(modal);
    const input = modal.querySelector('#op-fotos-input');
    if (input) input.addEventListener('change', () => enviarFotos());
    return modal;
  }

  function abrirFotos(clienteId, tarefaId, titulo) {
    fotoContexto = { clienteId, tarefaId, fotos: [] };
    const modal = garantirModalFotos();
    const sub = modal.querySelector('#op-fotos-sub');
    const tarefa = (estado.tarefas || []).find(t => t.id === tarefaId);
    if (sub) sub.textContent = titulo || (tarefa && tarefa.text) || '';
    const desc = modal.querySelector('#op-fotos-desc');
    if (desc) desc.value = '';
    const status = modal.querySelector('#op-fotos-status');
    if (status) { status.textContent = ''; status.className = 'op-fotos-status'; }
    modal.classList.remove('hidden');
    carregarFotos();
  }

  function fecharFotos() {
    const modal = document.getElementById('op-modal-fotos');
    if (modal) modal.classList.add('hidden');
    fotoContexto = null;
  }

  async function carregarFotos() {
    const lista = document.getElementById('op-fotos-lista');
    if (!fotoContexto || !lista) return;
    lista.innerHTML = '<p class="op-empty">Carregando fotos…</p>';
    try {
      const q = '?clienteId=' + encodeURIComponent(fotoContexto.clienteId) + '&tarefaId=' + encodeURIComponent(fotoContexto.tarefaId);
      const r = await Auth.apiFetch('/api/fotos' + q);
      fotoContexto.fotos = (r.data && r.data.fotos) || [];
      renderizarFotos();
    } catch (erro) {
      lista.innerHTML = `<p class="op-empty op-erro">Não foi possível carregar as fotos: ${esc(erro.message)}</p>`;
    }
  }

  function renderizarFotos() {
    const lista = document.getElementById('op-fotos-lista');
    if (!lista || !fotoContexto) return;
    const fotos = fotoContexto.fotos || [];
    if (!fotos.length) { lista.innerHTML = '<p class="op-empty">Nenhuma foto enviada ainda.</p>'; return; }
    lista.innerHTML = fotos.map(f => {
      const minha = usuarioAtual && f.usuarioId === usuarioAtual.id;
      return `<div class="op-foto-card">
        <a href="${esc(urlFoto(f.id))}" target="_blank" rel="noopener" class="op-foto-thumb"><img src="${esc(urlFoto(f.id))}" alt="${esc(f.descricao || f.nomeArquivo || 'Foto')}" loading="lazy"></a>
        <div class="op-foto-meta">
          <span class="op-foto-nome">${esc(f.descricao || f.nomeArquivo || 'Foto')}</span>
          <span class="op-foto-data">${esc(formatarDataHora(f.criadoEm))}</span>
        </div>
        ${minha ? `<button type="button" class="op-btn op-btn-danger-soft" onclick="Operacao.solicitarExclusaoFoto('${esc(f.id)}',this)"><i class="fa-solid fa-trash-can"></i> Solicitar exclusão</button>` : '<span class="op-foto-outro">Enviada por outro usuário</span>'}
      </div>`;
    }).join('');
  }

  async function enviarFotos() {
    const input = document.getElementById('op-fotos-input');
    const descEl = document.getElementById('op-fotos-desc');
    const status = document.getElementById('op-fotos-status');
    if (!input || !input.files || !input.files.length || !fotoContexto) return;
    const arquivos = Array.from(input.files);
    const descricao = descEl ? descEl.value.trim() : '';
    let enviadas = 0; const falhas = [];
    for (let i = 0; i < arquivos.length; i++) {
      if (status) { status.textContent = `Enviando ${i + 1} de ${arquivos.length}: ${arquivos[i].name}…`; status.className = 'op-fotos-status'; }
      try {
        const form = new FormData();
        form.append('arquivo', arquivos[i], arquivos[i].name || 'foto');
        form.append('clienteId', fotoContexto.clienteId);
        form.append('tarefaId', fotoContexto.tarefaId);
        if (descricao) form.append('descricao', descricao);
        await Auth.apiFetch('/api/fotos', { method: 'POST', body: form });
        enviadas++;
      } catch (erro) {
        falhas.push(`${arquivos[i].name}: ${erro.message}`);
      }
    }
    input.value = '';
    if (descEl && enviadas > 0) descEl.value = '';
    if (status) {
      status.textContent = falhas.length ? `${enviadas} enviada(s); falhas: ${falhas.join(' | ')}` : `${enviadas} foto(s) enviada(s).`;
      status.className = 'op-fotos-status ' + (falhas.length ? 'op-erro' : 'op-ok');
    }
    await carregarFotos();
  }

  async function solicitarExclusaoFoto(fotoId, botao) {
    if (!confirm('Solicitar ao gerente a exclusão desta foto?')) return;
    if (botao) botao.disabled = true;
    const status = document.getElementById('op-fotos-status');
    try {
      const r = await Auth.apiFetch('/api/fotos/' + encodeURIComponent(fotoId) + '/solicitar-exclusao', { method: 'POST', body: {} });
      if (status) {
        status.textContent = (r.data && r.data.mensagem) || 'Solicitação de exclusão enviada ao gerente.';
        status.className = 'op-fotos-status op-ok';
      }
    } catch (erro) {
      if (status) { status.textContent = erro.message; status.className = 'op-fotos-status op-erro'; }
      if (botao) botao.disabled = false;
    }
  }

  return {
    montarInterfaceEletricista,
    atualizar: () => carregarDados(),
    iniciar,
    abrirFotos,
    fecharFotos,
    solicitarExclusaoFoto
  };
})();

window.Operacao = Operacao;
