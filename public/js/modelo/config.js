/* =====================================================================
 * public/js/modelo/config.js
 * Configuração de fonte de dados do app
 * ---------------------------------------------------------------------
 * O app CONTINUA usando localStorage por padrão. Nada muda no comportamento
 * atual enquanto `backend` for 'localstorage'.
 *
 * Para migrar para o Cloudflare D1 (quando a API estiver publicada):
 *   1. Troque o valor para 'd1'.
 *   2. Carregue este arquivo e `js/modelo/api.js` no index.html DEPOIS de
 *      js/modelo/persistencia.js.
 *   3. A inicialização do app precisa aguardar ApiD1.carregar() (é assíncrona)
 *      antes de renderizar. Isso exige uma pequena alteração no bootstrap
 *      (ver README-DEPLOY.md, seção "Ligar o app ao D1").
 *
 * Enquanto os passos 2 e 3 não forem feitos, mudar a flag não tem efeito.
 * ===================================================================== */
window.APP_CONFIG = {
  backend: 'localstorage',       // 'localstorage' (padrão) | 'd1'
  apiBase: '/api',               // base da API do Worker
  timeoutMs: 15000,              // tempo máximo de cada requisição
  logRequisicoes: false          // true = registra chamadas no console
};
