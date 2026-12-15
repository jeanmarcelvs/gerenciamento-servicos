/* =====================================================================
 * js/controlador/guia-ux.js — selo de versão e pequenos ajustes de UI
 * ---------------------------------------------------------------------
 * Sem telas de ajuda: apenas confirma a versão instalada no cabeçalho.
 * ===================================================================== */
(function () {
  'use strict';

  function versao() {
    try {
      if (typeof Constantes !== 'undefined' && Constantes.VERSAO_DA_APP) return Constantes.VERSAO_DA_APP;
    } catch (_) {}
    return '3.17.0';
  }

  function aplicarVersao() {
    const selo = document.getElementById('app-versao-badge');
    if (!selo) return;
    selo.innerHTML = '<i class="fa-solid fa-circle-check"></i> v' + versao();
    selo.title = 'Versão instalada do sistema: ' + versao();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', aplicarVersao);
  else aplicarVersao();
})();
