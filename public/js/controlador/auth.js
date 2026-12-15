/* =====================================================================
 * js/controlador/auth.js
 * Autenticação, tela de login, módulo Usuários, Aprovações e Expediente
 * ---------------------------------------------------------------------
 * - Guarda o token de sessão em localStorage ("auth_token_v1").
 * - Bloqueia o app até autenticar; monta a interface conforme o perfil.
 * - Gerente: mantém o app atual + botões Usuários / Aprovações / Expediente.
 * - Eletricista: apenas o módulo de operação (operacao.js).
 * ===================================================================== */
const Auth = (() => {
  'use strict';

  const CHAVE_TOKEN = 'auth_token_v1';
  const CHAVE_USUARIO = 'auth_usuario_v1';

  function obterToken() {
    try { return window.localStorage.getItem(CHAVE_TOKEN) || ''; } catch (_) { return ''; }
  }
  function salvarSessao(token, usuario) {
    try {
      window.localStorage.setItem(CHAVE_TOKEN, token);
      window.localStorage.setItem(CHAVE_USUARIO, JSON.stringify(usuario || null));
    } catch (_) {}
    if (window.APP_CONFIG) window.APP_CONFIG.apiToken = token;
  }
  function limparSessao() {
    try {
      window.localStorage.removeItem(CHAVE_TOKEN);
      window.localStorage.removeItem(CHAVE_USUARIO);
    } catch (_) {}
    if (window.APP_CONFIG) delete window.APP_CONFIG.apiToken;
  }
  function usuarioSalvo() {
    try {
      const bruto = window.localStorage.getItem(CHAVE_USUARIO);
      return bruto ? JSON.parse(bruto) : null;
    } catch (_) { return null; }
  }
  function usuarioAtual() {
    const salvo = usuarioSalvo();
    if (salvo && salvo.perfil) return salvo;
    return usuarioGerente;
  }
  function ehGerente() {
    const u = usuarioAtual();
    return !!(u && u.perfil === 'gerente');
  }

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
    } catch (_) {
      return d.toLocaleString('pt-BR');
    }
  }

  /** fetch autenticado com token Bearer. */
  async function apiFetch(caminho, opcoes) {
    const opts = opcoes || {};
    const token = obterToken();
    const ehForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
    const headers = Object.assign(
      { Accept: 'application/json' },
      token ? { Authorization: 'Bearer ' + token } : {},
      opts.body && !ehForm ? { 'Content-Type': 'application/json' } : {},
      opts.headers || {}
    );
    let resposta;
    try {
      resposta = await fetch(caminho, {
        method: opts.method || 'GET',
        headers,
        body: opts.body === undefined ? undefined : (ehForm ? opts.body : JSON.stringify(opts.body)),
        cache: 'no-store'
      });
    } catch (_) {
      const err = new Error('Não foi possível conectar ao servidor.');
      err.status = 0;
      throw err;
    }
    if (resposta.status === 204) return { status: 204, data: null };
    let corpo = null;
    const tipo = resposta.headers.get('content-type') || '';
    try {
      corpo = tipo.indexOf('application/json') >= 0 ? await resposta.json() : await resposta.text();
    } catch (_) { corpo = null; }
    if (!resposta.ok) {
      const msg = (corpo && corpo.erro) || ('Falha na API (HTTP ' + resposta.status + ').');
      const err = new Error(msg);
      err.status = resposta.status;
      err.detalhes = corpo && corpo.detalhes;
      throw err;
    }
    return { status: resposta.status, data: corpo };
  }

  /* ------------------------------------------------------------------ */
  /* Tela de login                                                      */
  /* ------------------------------------------------------------------ */
  function criarTelaLogin(mensagem) {
    let overlay = document.getElementById('auth-login-overlay');
    if (overlay) return overlay;
    overlay = document.createElement('div');
    overlay.id = 'auth-login-overlay';
    overlay.className = 'auth-login-overlay';
    overlay.innerHTML = `
      <div class="auth-login-card">
        <div class="auth-login-brand">
          <div class="app-logo"><i class="fa-solid fa-bolt text-sm"></i></div>
          <div>
            <h1>Gestão de Obras &amp; Instalações</h1>
            <p>Jean Marcel — Engenheiro Eletricista</p>
          </div>
        </div>
        <form id="auth-login-form" class="auth-login-form" autocomplete="on">
          <label for="auth-login-usuario">Usuário</label>
          <input id="auth-login-usuario" name="username" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="Seu login" required>
          <label for="auth-login-senha">Senha</label>
          <input id="auth-login-senha" name="password" type="password" autocomplete="current-password" placeholder="Sua senha" required>
          <p id="auth-login-erro" class="auth-login-erro" role="alert"></p>
          <button type="submit" id="auth-login-btn" class="auth-login-btn">
            <i class="fa-solid fa-right-to-bracket"></i><span>Entrar</span>
          </button>
        </form>
        <p class="auth-login-foot">Acesso restrito. Fale com o gerente para criar seu usuário.</p>
      </div>`;
    document.body.appendChild(overlay);

    const form = overlay.querySelector('#auth-login-form');
    const erroEl = overlay.querySelector('#auth-login-erro');
    const btn = overlay.querySelector('#auth-login-btn');
    if (mensagem && erroEl) erroEl.textContent = mensagem;

    form.addEventListener('submit', async (evt) => {
      evt.preventDefault();
      const login = (overlay.querySelector('#auth-login-usuario').value || '').trim();
      const senha = overlay.querySelector('#auth-login-senha').value || '';
      if (!login || !senha) {
        if (erroEl) erroEl.textContent = 'Informe usuário e senha.';
        return;
      }
      if (erroEl) erroEl.textContent = '';
      if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Entrando…</span>'; }
      try {
        const r = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ login: login, senha: senha })
        });
        const corpo = await r.json().catch(() => null);
        if (!r.ok) throw new Error((corpo && corpo.erro) || 'Falha no login.');
        salvarSessao(corpo.token, corpo.usuario);
        overlay.remove();
        document.body.classList.remove('auth-pendente');
        if (typeof window.__iniciarAppAutenticada === 'function') {
          window.__iniciarAppAutenticada(corpo.usuario);
        } else {
          window.location.reload();
        }
      } catch (erro) {
        if (erroEl) erroEl.textContent = (erro && erro.message) || 'Não foi possível entrar.';
        if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-right-to-bracket"></i><span>Entrar</span>'; }
      }
    });
    return overlay;
  }

  /** Garante sessão válida. Devolve o usuário ou null (mostrando o login). */
  async function exigirLogin() {
    const token = obterToken();
    if (!token) {
      criarTelaLogin();
      return null;
    }
    if (window.APP_CONFIG) window.APP_CONFIG.apiToken = token;
    try {
      const r = await apiFetch('/api/auth/me');
      const usuario = r && r.data && r.data.usuario;
      if (!usuario) throw new Error('Sessão inválida.');
      try { window.localStorage.setItem(CHAVE_USUARIO, JSON.stringify(usuario)); } catch (_) {}
      return usuario;
    } catch (erro) {
      if (erro && erro.status === 401) {
        limparSessao();
        criarTelaLogin('Sua sessão expirou. Entre novamente.');
        return null;
      }
      // Falha de rede: se há usuário salvo, tenta seguir com a sessão local.
      const salvo = usuarioSalvo();
      if (salvo && salvo.perfil) return salvo;
      criarTelaLogin((erro && erro.message) || 'Falha ao verificar sessão.');
      return null;
    }
  }

  async function sair() {
    const token = obterToken();
    if (token) {
      try {
        await fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
      } catch (_) {}
    }
    limparSessao();
    window.location.reload();
  }

  /* ------------------------------------------------------------------ */
  /* Interface do gerente: cabeçalho + modais                           */
  /* ------------------------------------------------------------------ */
  let usuarioGerente = null;
  let timerPendencias = null;

  function montarInterfaceGerente(usuario) {
    usuarioGerente = usuario;
    const acoes = document.getElementById('header-actions');
    if (acoes && !document.getElementById('btn-usuarios')) {
      const html = `
        <button id="btn-usuarios" type="button" onclick="abrirModalUsuarios()" class="btn btn-tonal" title="Cadastro de usuários">
          <i class="fa-solid fa-users text-zinc-500"></i><span>Usuários</span>
        </button>
        <button id="btn-aprovacoes" type="button" onclick="abrirModalAprovacoes()" class="btn btn-tonal" title="Aprovações e solicitações">
          <i class="fa-solid fa-clipboard-check text-zinc-500"></i><span>Aprovações</span>
          <span id="aprovacoes-badge" class="btn-badge bg-zinc-200 text-zinc-600">0</span>
        </button>
        <button id="btn-expediente" type="button" onclick="abrirModalExpediente()" class="btn btn-icon" title="Horário de expediente" aria-label="Horário de expediente">
          <i class="fa-regular fa-clock"></i><span class="mobile-action-label">Expediente</span>
        </button>
        <div class="auth-user-chip" title="Usuário logado">
          <i class="fa-solid fa-circle-user"></i>
          <span class="auth-user-nome">${esc(usuario.nome || usuario.login)}</span>
          <span class="auth-user-perfil">${esc(usuario.perfil)}</span>
        </div>
        <button id="btn-sair" type="button" onclick="Auth.sair()" class="btn btn-icon" title="Sair" aria-label="Sair">
          <i class="fa-solid fa-right-from-bracket"></i><span class="mobile-action-label">Sair</span>
        </button>`;
      acoes.insertAdjacentHTML('afterbegin', html);
    }
    garantirModaisGerente();
    atualizarContadorAprovacoes();
    if (timerPendencias) clearInterval(timerPendencias);
    timerPendencias = setInterval(atualizarContadorAprovacoes, 45000);
  }

  function garantirModaisGerente() {
    if (document.getElementById('modal-usuarios')) return;
    const root = document.getElementById('modals-root') || document.body;
    root.insertAdjacentHTML('beforeend', `
      <div id="modal-usuarios" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print" role="dialog" aria-modal="true">
        <div class="bg-white rounded-xl max-w-3xl w-full shadow-xl border border-zinc-200 flex flex-col max-h-[92vh] overflow-hidden">
          <div class="flex items-start justify-between gap-3 border-b border-zinc-200 p-4">
            <div><h3 class="font-bold text-base text-zinc-900"><i class="fa-solid fa-users mr-2 text-zinc-400"></i>Usuários</h3>
            <p class="text-xs text-zinc-500 mt-0.5">Gerente tem acesso total; eletricista vê apenas o módulo de operação.</p></div>
            <button type="button" onclick="fecharModalUsuarios()" class="text-zinc-400 hover:text-zinc-700 p-1" aria-label="Fechar"><i class="fa-solid fa-xmark text-lg"></i></button>
          </div>
          <div class="p-4 border-b border-zinc-100 bg-zinc-50/60 space-y-3">
            <form id="usuario-form" class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input type="hidden" id="usuario-id">
              <div><label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Login *</label>
                <input id="usuario-login" type="text" placeholder="ex.: joao.eletricista" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white"></div>
              <div><label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Nome *</label>
                <input id="usuario-nome" type="text" placeholder="Nome completo" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white"></div>
              <div><label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1" id="usuario-senha-lbl">Senha *</label>
                <input id="usuario-senha" type="password" autocomplete="new-password" placeholder="Senha" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2 bg-white"></div>
              <div class="grid grid-cols-2 gap-2">
                <div><label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Perfil</label>
                  <select id="usuario-perfil" class="w-full text-sm border border-zinc-300 rounded-lg px-2 py-2 bg-white">
                    <option value="eletricista">Eletricista</option>
                    <option value="gerente">Gerente</option>
                  </select></div>
                <div><label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Ativo</label>
                  <label class="flex items-center gap-2 text-sm px-2 py-2"><input id="usuario-ativo" type="checkbox" checked class="w-4 h-4"></label></div>
              </div>
              <div class="sm:col-span-2 flex flex-wrap gap-2 items-center">
                <button type="submit" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-4 py-2 rounded-lg"><i class="fa-solid fa-floppy-disk mr-1.5"></i><span id="usuario-btn-rotulo">Criar usuário</span></button>
                <button type="button" onclick="limparFormularioUsuario()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg">Limpar</button>
                <span id="usuario-status" class="text-xs text-zinc-500"></span>
              </div>
            </form>
          </div>
          <div class="p-4 overflow-y-auto flex-1">
            <div id="usuarios-lista" class="space-y-2"></div>
          </div>
        </div>
      </div>

      <div id="modal-aprovacoes" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print" role="dialog" aria-modal="true">
        <div class="bg-white rounded-xl max-w-3xl w-full shadow-xl border border-zinc-200 flex flex-col max-h-[92vh] overflow-hidden">
          <div class="flex items-start justify-between gap-3 border-b border-zinc-200 p-4">
            <div><h3 class="font-bold text-base text-zinc-900"><i class="fa-solid fa-clipboard-check mr-2 text-zinc-400"></i>Aprovações e solicitações</h3>
            <p class="text-xs text-zinc-500 mt-0.5">Inícios fora do expediente e exclusão de fotos solicitados pelos eletricistas.</p></div>
            <div class="flex items-center gap-2">
              <button type="button" onclick="abrirModalExpediente()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold px-3 py-1.5 rounded-lg"><i class="fa-regular fa-clock mr-1"></i>Expediente</button>
              <button type="button" onclick="carregarAprovacoes()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold px-3 py-1.5 rounded-lg"><i class="fa-solid fa-rotate mr-1"></i>Atualizar</button>
              <button type="button" onclick="fecharModalAprovacoes()" class="text-zinc-400 hover:text-zinc-700 p-1" aria-label="Fechar"><i class="fa-solid fa-xmark text-lg"></i></button>
            </div>
          </div>
          <div class="p-4 overflow-y-auto flex-1 space-y-5">
            <p id="aprovacoes-status" class="text-xs text-zinc-500"></p>
            <section>
              <h4 class="text-xs font-bold text-zinc-700 uppercase tracking-wide mb-2"><i class="fa-solid fa-play mr-1.5 text-zinc-400"></i>Início fora do expediente</h4>
              <div id="aprovacoes-inicio" class="space-y-2"></div>
            </section>
            <section>
              <h4 class="text-xs font-bold text-zinc-700 uppercase tracking-wide mb-2"><i class="fa-solid fa-camera mr-1.5 text-zinc-400"></i>Exclusão de fotos</h4>
              <div id="aprovacoes-fotos" class="space-y-2"></div>
            </section>
          </div>
        </div>
      </div>

      <div id="modal-expediente" class="fixed inset-0 z-50 bg-zinc-900/40 backdrop-blur-sm flex items-center justify-center p-4 hidden no-print" role="dialog" aria-modal="true">
        <div class="bg-white rounded-xl max-w-md w-full shadow-xl border border-zinc-200 p-5 space-y-4">
          <div class="flex items-start justify-between gap-3 border-b border-zinc-200 pb-3">
            <div><h3 class="font-bold text-base text-zinc-900"><i class="fa-regular fa-clock mr-2 text-zinc-400"></i>Horário de expediente</h3>
            <p class="text-xs text-zinc-500 mt-0.5">Usado para autorizar início de tarefas pelo eletricista.</p></div>
            <button type="button" onclick="fecharModalExpediente()" class="text-zinc-400 hover:text-zinc-700 p-1" aria-label="Fechar"><i class="fa-solid fa-xmark text-lg"></i></button>
          </div>
          <div class="space-y-3">
            <div class="grid grid-cols-2 gap-3">
              <div><label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Início</label>
                <input id="exp-inicio" type="time" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2"></div>
              <div><label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Fim</label>
                <input id="exp-fim" type="time" class="w-full text-sm font-mono border border-zinc-300 rounded-lg px-3 py-2"></div>
            </div>
            <div>
              <span class="block text-[11px] font-bold text-zinc-600 uppercase mb-1.5">Dias com expediente</span>
              <div id="exp-dias" class="flex flex-wrap gap-2 text-xs"></div>
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div><label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Fuso horário</label>
                <input id="exp-timezone" type="text" value="America/Fortaleza" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2"></div>
              <div><label class="block text-[11px] font-bold text-zinc-600 uppercase mb-1">Validade da aprovação (min)</label>
                <input id="exp-validade" type="number" min="5" max="1440" class="w-full text-sm border border-zinc-300 rounded-lg px-3 py-2"></div>
            </div>
            <p class="text-[11px] text-zinc-500">A aprovação de início vale pelo tempo configurado e apenas no mesmo dia local.</p>
            <p id="exp-status" class="text-xs text-rose-700"></p>
            <div class="flex justify-end gap-2 pt-2 border-t border-zinc-200">
              <button type="button" onclick="fecharModalExpediente()" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-sm font-semibold px-4 py-2 rounded-lg">Cancelar</button>
              <button type="button" onclick="salvarExpediente()" class="bg-zinc-900 hover:bg-zinc-700 text-white text-sm font-bold px-5 py-2 rounded-lg">Salvar expediente</button>
            </div>
          </div>
        </div>
      </div>
    `);

    const formUsuario = document.getElementById('usuario-form');
    if (formUsuario) formUsuario.addEventListener('submit', salvarUsuarioFormulario);
    const diasEl = document.getElementById('exp-dias');
    if (diasEl) {
      const nomes = [['1', 'Seg'], ['2', 'Ter'], ['3', 'Qua'], ['4', 'Qui'], ['5', 'Sex'], ['6', 'Sáb'], ['0', 'Dom']];
      diasEl.innerHTML = nomes.map(([d, n]) =>
        `<label class="flex items-center gap-1.5 bg-zinc-50 border border-zinc-200 rounded-lg px-2.5 py-1.5 cursor-pointer"><input type="checkbox" data-dia="${d}" class="w-4 h-4">${n}</label>`
      ).join('');
    }
  }

  async function atualizarContadorAprovacoes() {
    const badge = document.getElementById('aprovacoes-badge');
    if (!badge) return;
    try {
      const r = await apiFetch('/api/aprovacoes');
      const total = (r.data && r.data.pendencias && r.data.pendencias.total) || 0;
      badge.textContent = String(total);
      badge.className = 'btn-badge ' + (total > 0 ? 'bg-rose-600 text-white' : 'bg-zinc-200 text-zinc-600');
    } catch (_) {}
  }

  /* ---------------- Usuários ---------------- */
  async function abrirModalUsuarios() {
    garantirModaisGerente();
    const modal = document.getElementById('modal-usuarios');
    if (!modal) return;
    modal.classList.remove('hidden');
    limparFormularioUsuario();
    await carregarUsuarios();
  }
  function fecharModalUsuarios() {
    const modal = document.getElementById('modal-usuarios');
    if (modal) modal.classList.add('hidden');
  }
  function limparFormularioUsuario() {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    set('usuario-id', '');
    set('usuario-login', '');
    set('usuario-nome', '');
    set('usuario-senha', '');
    const perfil = document.getElementById('usuario-perfil'); if (perfil) perfil.value = 'eletricista';
    const ativo = document.getElementById('usuario-ativo'); if (ativo) ativo.checked = true;
    const login = document.getElementById('usuario-login'); if (login) login.disabled = false;
    const rotulo = document.getElementById('usuario-btn-rotulo'); if (rotulo) rotulo.textContent = 'Criar usuário';
    const lbl = document.getElementById('usuario-senha-lbl'); if (lbl) lbl.textContent = 'Senha *';
    const st = document.getElementById('usuario-status'); if (st) st.textContent = '';
  }
  function editarUsuario(id) {
    const u = (usuariosCache || []).find(x => x.id === id);
    if (!u) return;
    const set = (elId, v) => { const el = document.getElementById(elId); if (el) el.value = v; };
    set('usuario-id', u.id);
    set('usuario-login', u.login);
    set('usuario-nome', u.nome);
    set('usuario-senha', '');
    const perfil = document.getElementById('usuario-perfil'); if (perfil) perfil.value = u.perfil;
    const ativo = document.getElementById('usuario-ativo'); if (ativo) ativo.checked = !!u.ativo;
    const login = document.getElementById('usuario-login'); if (login) login.disabled = true;
    const rotulo = document.getElementById('usuario-btn-rotulo'); if (rotulo) rotulo.textContent = 'Salvar alterações';
    const lbl = document.getElementById('usuario-senha-lbl'); if (lbl) lbl.textContent = 'Redefinir senha (opcional)';
    const st = document.getElementById('usuario-status'); if (st) st.textContent = 'Editando ' + u.login;
  }
  let usuariosCache = [];
  async function carregarUsuarios() {
    const lista = document.getElementById('usuarios-lista');
    if (lista) lista.innerHTML = '<p class="text-xs text-zinc-400 italic">Carregando…</p>';
    try {
      const r = await apiFetch('/api/usuarios');
      usuariosCache = (r.data && r.data.usuarios) || [];
      renderizarUsuarios();
    } catch (erro) {
      if (lista) lista.innerHTML = `<p class="text-xs text-rose-600">${esc(erro.message)}</p>`;
    }
  }
  function renderizarUsuarios() {
    const lista = document.getElementById('usuarios-lista');
    if (!lista) return;
    if (!usuariosCache.length) {
      lista.innerHTML = '<p class="text-xs text-zinc-400 italic">Nenhum usuário cadastrado.</p>';
      return;
    }
    lista.innerHTML = usuariosCache.map(u => `
      <div class="flex flex-wrap items-center justify-between gap-2 border border-zinc-200 rounded-lg p-3 bg-white">
        <div class="min-w-0">
          <div class="flex items-center gap-2 flex-wrap">
            <strong class="text-sm text-zinc-900">${esc(u.nome)}</strong>
            <span class="text-xs font-mono text-zinc-500">${esc(u.login)}</span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${u.perfil === 'gerente' ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-900'}">${u.perfil === 'gerente' ? 'GERENTE' : 'ELETRICISTA'}</span>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${u.ativo ? 'bg-emerald-100 text-emerald-800' : 'bg-zinc-200 text-zinc-600'}">${u.ativo ? 'ATIVO' : 'INATIVO'}</span>
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <button type="button" onclick="editarUsuario('${esc(u.id)}')" class="bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-semibold px-2.5 py-1.5 rounded-lg"><i class="fa-solid fa-pen mr-1"></i>Editar</button>
          <button type="button" onclick="excluirUsuario('${esc(u.id)}')" class="bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold px-2.5 py-1.5 rounded-lg"><i class="fa-solid fa-trash-can mr-1"></i>Excluir</button>
        </div>
      </div>`).join('');
  }
  async function salvarUsuarioFormulario(evt) {
    evt.preventDefault();
    const st = document.getElementById('usuario-status');
    const id = (document.getElementById('usuario-id').value || '').trim();
    const login = (document.getElementById('usuario-login').value || '').trim();
    const nome = (document.getElementById('usuario-nome').value || '').trim();
    const senha = document.getElementById('usuario-senha').value || '';
    const perfil = document.getElementById('usuario-perfil').value;
    const ativo = !!document.getElementById('usuario-ativo').checked;
    if (!id && (!login || !nome || !senha)) {
      if (st) st.textContent = 'Preencha login, nome e senha.';
      return;
    }
    if (!nome) { if (st) st.textContent = 'Informe o nome.'; return; }
    try {
      if (st) st.textContent = 'Salvando…';
      if (id) {
        const corpo = { nome, perfil, ativo };
        if (senha) corpo.senha = senha;
        await apiFetch('/api/usuarios/' + encodeURIComponent(id), { method: 'PUT', body: corpo });
      } else {
        await apiFetch('/api/usuarios', { method: 'POST', body: { login, nome, senha, perfil, ativo } });
      }
      if (st) st.textContent = 'Usuário salvo.';
      limparFormularioUsuario();
      await carregarUsuarios();
    } catch (erro) {
      if (st) st.textContent = erro.message;
    }
  }
  async function excluirUsuario(id) {
    const u = (usuariosCache || []).find(x => x.id === id);
    if (!u) return;
    if (!confirm(`Excluir o usuário "${u.nome} (${u.login})"? Esta ação não pode ser desfeita.`)) return;
    try {
      await apiFetch('/api/usuarios/' + encodeURIComponent(id), { method: 'DELETE' });
      await carregarUsuarios();
    } catch (erro) {
      alert(erro.message);
    }
  }

  /* ---------------- Aprovações ---------------- */
  async function abrirModalAprovacoes() {
    garantirModaisGerente();
    const modal = document.getElementById('modal-aprovacoes');
    if (!modal) return;
    modal.classList.remove('hidden');
    await carregarAprovacoes();
  }
  function fecharModalAprovacoes() {
    const modal = document.getElementById('modal-aprovacoes');
    if (modal) modal.classList.add('hidden');
  }
  async function carregarAprovacoes() {
    const st = document.getElementById('aprovacoes-status');
    const secInicio = document.getElementById('aprovacoes-inicio');
    const secFotos = document.getElementById('aprovacoes-fotos');
    if (st) st.textContent = 'Carregando…';
    try {
      const r = await apiFetch('/api/aprovacoes');
      const dados = r.data || {};
      renderizarAprovacoesInicio(dados.inicio || []);
      renderizarAprovacoesFotos(dados.fotos || []);
      const pend = (dados.pendencias && dados.pendencias.total) || 0;
      if (st) st.textContent = pend ? `${pend} pendência(s) aguardando decisão.` : 'Nenhuma pendência no momento.';
      atualizarContadorAprovacoes();
    } catch (erro) {
      if (st) st.textContent = 'Falha ao carregar: ' + erro.message;
    }
  }
  function renderizarAprovacoesInicio(lista) {
    const el = document.getElementById('aprovacoes-inicio');
    if (!el) return;
    if (!lista.length) { el.innerHTML = '<p class="text-xs text-zinc-400 italic">Nenhuma solicitação de início.</p>'; return; }
    el.innerHTML = lista.map(s => {
      const pendente = s.status === 'pendente';
      return `<div class="border border-zinc-200 rounded-lg p-3 bg-white space-y-1.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-sm text-zinc-900"><strong>${esc(s.clienteNome || s.clienteId)}</strong> — ${esc(s.tarefaTexto || s.tarefaId)}</div>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${s.status === 'pendente' ? 'bg-amber-100 text-amber-900' : s.status === 'aprovada' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">${esc(String(s.status || '').toUpperCase())}</span>
        </div>
        <div class="text-xs text-zinc-600">Eletricista: <strong>${esc(s.usuarioNome || s.usuarioLogin)}</strong> · Solicitado em ${esc(formatarDataHora(s.solicitadoEm))}</div>
        ${s.motivo ? `<div class="text-xs text-zinc-500">Motivo: ${esc(s.motivo)}</div>` : ''}
        ${s.decididoEm ? `<div class="text-xs text-zinc-500">Decidido por ${esc(s.decididoPorNome || s.decididoPor)} em ${esc(formatarDataHora(s.decididoEm))}${s.observacao ? ' — ' + esc(s.observacao) : ''}</div>` : ''}
        ${pendente ? `<div class="flex gap-2 pt-1">
          <button type="button" onclick="aprovarInicio('${esc(s.id)}')" class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg"><i class="fa-solid fa-check mr-1"></i>Aprovar</button>
          <button type="button" onclick="recusarInicio('${esc(s.id)}')" class="bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold px-3 py-1.5 rounded-lg"><i class="fa-solid fa-xmark mr-1"></i>Recusar</button>
        </div>` : ''}
      </div>`;
    }).join('');
  }
  function renderizarAprovacoesFotos(lista) {
    const el = document.getElementById('aprovacoes-fotos');
    if (!el) return;
    if (!lista.length) { el.innerHTML = '<p class="text-xs text-zinc-400 italic">Nenhuma solicitação de exclusão de foto.</p>'; return; }
    el.innerHTML = lista.map(s => {
      const pendente = s.status === 'pendente';
      const token = obterToken();
      const url = '/api/fotos/' + encodeURIComponent(s.fotoId) + '/arquivo' + (token ? '?access_token=' + encodeURIComponent(token) : '');
      return `<div class="border border-zinc-200 rounded-lg p-3 bg-white flex gap-3 items-start">
        <img src="${esc(url)}" alt="Foto" class="w-16 h-16 object-cover rounded-md border border-zinc-200 bg-zinc-100" onerror="this.style.opacity='0.3'">
        <div class="flex-1 min-w-0 space-y-1">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="text-sm text-zinc-900"><strong>${esc(s.clienteNome || '')}</strong>${s.tarefaTexto ? ' — ' + esc(s.tarefaTexto) : ''}</div>
            <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${s.status === 'pendente' ? 'bg-amber-100 text-amber-900' : s.status === 'aprovada' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">${esc(String(s.status || '').toUpperCase())}</span>
          </div>
          <div class="text-xs text-zinc-600">Foto: ${esc(s.descricao || s.nomeArquivo || s.fotoId)} · Solicitado por <strong>${esc(s.usuarioNome || s.usuarioLogin)}</strong> em ${esc(formatarDataHora(s.solicitadoEm))}</div>
          ${s.motivo ? `<div class="text-xs text-zinc-500">Motivo: ${esc(s.motivo)}</div>` : ''}
          ${pendente ? `<div class="flex gap-2 pt-1">
            <button type="button" onclick="aprovarExclusaoFoto('${esc(s.id)}')" class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg"><i class="fa-solid fa-check mr-1"></i>Aprovar exclusão</button>
            <button type="button" onclick="recusarExclusaoFoto('${esc(s.id)}')" class="bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold px-3 py-1.5 rounded-lg"><i class="fa-solid fa-xmark mr-1"></i>Recusar</button>
          </div>` : ''}
        </div>
      </div>`;
    }).join('');
  }
  async function aprovarInicio(id) {
    try {
      await apiFetch('/api/aprovacoes/inicio/' + encodeURIComponent(id) + '/aprovar', { method: 'POST', body: {} });
      await carregarAprovacoes();
    } catch (erro) { alert(erro.message); }
  }
  async function recusarInicio(id) {
    const motivo = prompt('Motivo da recusa (opcional):') || '';
    try {
      await apiFetch('/api/aprovacoes/inicio/' + encodeURIComponent(id) + '/recusar', { method: 'POST', body: { motivo } });
      await carregarAprovacoes();
    } catch (erro) { alert(erro.message); }
  }
  async function aprovarExclusaoFoto(id) {
    if (!confirm('Aprovar a exclusão? A foto será removida do servidor (R2 e D1) permanentemente.')) return;
    try {
      await apiFetch('/api/aprovacoes/foto/' + encodeURIComponent(id) + '/aprovar', { method: 'POST', body: {} });
      await carregarAprovacoes();
    } catch (erro) { alert(erro.message); }
  }
  async function recusarExclusaoFoto(id) {
    const motivo = prompt('Motivo da recusa (opcional):') || '';
    try {
      await apiFetch('/api/aprovacoes/foto/' + encodeURIComponent(id) + '/recusar', { method: 'POST', body: { motivo } });
      await carregarAprovacoes();
    } catch (erro) { alert(erro.message); }
  }

  /* ---------------- Expediente ---------------- */
  async function abrirModalExpediente() {
    garantirModaisGerente();
    const modal = document.getElementById('modal-expediente');
    if (!modal) return;
    const st = document.getElementById('exp-status');
    if (st) st.textContent = '';
    try {
      const r = await apiFetch('/api/expediente');
      const cfg = (r.data && r.data.expediente) || {};
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      set('exp-inicio', cfg.inicio || '08:00');
      set('exp-fim', cfg.fim || '18:00');
      set('exp-timezone', cfg.timezone || 'America/Fortaleza');
      set('exp-validade', String(cfg.validadeAprovacaoMinutos || 120));
      const dias = cfg.diasSemana || {};
      document.querySelectorAll('#exp-dias input[data-dia]').forEach(chk => {
        chk.checked = !!dias[chk.getAttribute('data-dia')];
      });
      modal.classList.remove('hidden');
    } catch (erro) {
      alert('Falha ao carregar expediente: ' + erro.message);
    }
  }
  function fecharModalExpediente() {
    const modal = document.getElementById('modal-expediente');
    if (modal) modal.classList.add('hidden');
  }
  async function salvarExpediente() {
    const st = document.getElementById('exp-status');
    const dias = {};
    document.querySelectorAll('#exp-dias input[data-dia]').forEach(chk => {
      dias[chk.getAttribute('data-dia')] = !!chk.checked;
    });
    const corpo = {
      inicio: document.getElementById('exp-inicio').value,
      fim: document.getElementById('exp-fim').value,
      timezone: document.getElementById('exp-timezone').value.trim(),
      validadeAprovacaoMinutos: Number(document.getElementById('exp-validade').value),
      diasSemana: dias
    };
    try {
      if (st) st.textContent = 'Salvando…';
      await apiFetch('/api/expediente', { method: 'PUT', body: corpo });
      fecharModalExpediente();
      alert('Expediente salvo.');
    } catch (erro) {
      if (st) st.textContent = erro.message;
    }
  }

  return {
    CHAVE_TOKEN,
    apiFetch,
    abrirModalAprovacoes,
    abrirModalExpediente,
    abrirModalUsuarios,
    atualizarContadorAprovacoes,
    carregarAprovacoes,
    carregarUsuarios,
    editarUsuario,
    ehGerente,
    excluirUsuario,
    exigirLogin,
    usuarioAtual,
    fecharModalAprovacoes,
    fecharModalExpediente,
    fecharModalUsuarios,
    formatarDataHora,
    limparFormularioUsuario,
    limparSessao,
    montarInterfaceGerente,
    obterToken,
    salvarExpediente,
    salvarSessao,
    sair,
    aprovarInicio,
    recusarInicio,
    aprovarExclusaoFoto,
    recusarExclusaoFoto
  };
})();

window.Auth = Auth;

/* Handlers inline do HTML/módulos do gerente */
window.abrirModalUsuarios = () => Auth.abrirModalUsuarios();
window.fecharModalUsuarios = () => Auth.fecharModalUsuarios();
window.limparFormularioUsuario = () => Auth.limparFormularioUsuario();
window.editarUsuario = (id) => Auth.editarUsuario(id);
window.excluirUsuario = (id) => Auth.excluirUsuario(id);
window.abrirModalAprovacoes = () => Auth.abrirModalAprovacoes();
window.fecharModalAprovacoes = () => Auth.fecharModalAprovacoes();
window.carregarAprovacoes = () => Auth.carregarAprovacoes();
window.aprovarInicio = (id) => Auth.aprovarInicio(id);
window.recusarInicio = (id) => Auth.recusarInicio(id);
window.aprovarExclusaoFoto = (id) => Auth.aprovarExclusaoFoto(id);
window.recusarExclusaoFoto = (id) => Auth.recusarExclusaoFoto(id);
window.abrirModalExpediente = () => Auth.abrirModalExpediente();
window.fecharModalExpediente = () => Auth.fecharModalExpediente();
window.salvarExpediente = () => Auth.salvarExpediente();
