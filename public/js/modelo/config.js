/* =====================================================================
 * public/js/modelo/config.js
 * Configuração de fonte de dados do app
 * ---------------------------------------------------------------------
 * `backend` é o interruptor da virada:
 *   'd1'           → D1 é a fonte da verdade; localStorage vira cache e
 *                    cópia de emergência (com fila de sincronização).
 *   'localstorage' → comportamento antigo, idêntico ao de antes da virada.
 *
 * A API é pública (sem token no front). Se API_TOKEN for ativado no Worker,
 * o app apenas mostra "não autorizado" no selo e preserva os dados locais.
 * ===================================================================== */
window.APP_CONFIG = {
  backend: 'd1',                 // 'd1' (padrão) | 'localstorage'
  apiBase: '/api',               // base da API do Worker
  timeoutMs: 15000,              // tempo máximo de cada requisição
  bootstrapTimeoutMs: 8000,      // timeout curto do /api/bootstrap na abertura
  logRequisicoes: false,         // true = registra chamadas no console

  /* Sincronização (só usada quando backend === 'd1') */
  sync: {
    debounceMs: 2000,            // agrupa gravações antes de enviar
    maxTentativas: 4,            // tentativas por operação da fila
    retryBaseMs: 600,            // espera = base * 2^(tentativa-1), com teto
    retryMaxMs: 10000
  }
};
