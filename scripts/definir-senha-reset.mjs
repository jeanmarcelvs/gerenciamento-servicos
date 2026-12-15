#!/usr/bin/env node
/* =====================================================================
 * scripts/definir-senha-reset.mjs — OBSOLETO
 * ---------------------------------------------------------------------
 * A senha do reset de movimentações de estoque é fixa e conferida no
 * Worker: precisa ser exatamente 18192320.
 *
 * Para trocá-la, edite a constante SENHA_RESET em
 *   src/api/reset-estoque.js
 * e publique novamente (npm run deploy). Nada é gravado no banco.
 * ===================================================================== */
console.log('A senha do reset é fixa no Worker: 18192320.');
console.log('Para alterar, edite SENHA_RESET em src/api/reset-estoque.js e rode `npm run deploy`.');
