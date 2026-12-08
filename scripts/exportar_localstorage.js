/* =====================================================================
 * scripts/exportar_localstorage.js
 * Exporta os dados do navegador para backup_d1.json
 * ---------------------------------------------------------------------
 * COMO USAR (não precisa de servidor):
 *   1. Abra o app no navegador (o mesmo perfil onde os dados estão salvos).
 *   2. Abra o DevTools (F12) → aba Console.
 *   3. Cole TODO o conteúdo deste arquivo e pressione Enter.
 *   4. O download de `backup_d1.json` começa automaticamente.
 *
 * O arquivo gerado tem o formato aceito por POST /api/importar:
 *   { "clientes": [...], "estoque": { ... } }
 *
 * Nada é apagado do navegador: o localStorage continua intacto.
 * ===================================================================== */
(function exportarLocalStorageParaD1() {
  'use strict';

  const CHAVE_CLIENTES = 'simple_electric_tasks_v3';
  const CHAVE_ESTOQUE = 'estoque_materiais_wallbox_db';

  function lerJson(chave) {
    const bruto = window.localStorage.getItem(chave);
    if (!bruto) return null;
    try {
      return JSON.parse(bruto);
    } catch (erro) {
      console.error('Não foi possível interpretar a chave "' + chave + '":', erro);
      return null;
    }
  }

  const clientes = lerJson(CHAVE_CLIENTES);
  const estoque = lerJson(CHAVE_ESTOQUE);

  if (!clientes && !estoque) {
    console.warn(
      'Nenhum dado encontrado. Abra esta página no MESMO navegador/perfil onde o app foi usado ' +
      'e confirme que as chaves existem em Application → Local Storage.'
    );
    return;
  }

  const backup = {
    exportadoEm: new Date().toISOString(),
    origem: window.location.origin + window.location.pathname,
    versaoApp: window.Constantes && window.Constantes.VERSAO_DA_APP ? window.Constantes.VERSAO_DA_APP : '',
    clientes: Array.isArray(clientes) ? clientes : [],
    estoque: estoque && typeof estoque === 'object' ? estoque : null
  };

  const texto = JSON.stringify(backup, null, 2);
  const blob = new Blob([texto], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'backup_d1.json';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(function () { URL.revokeObjectURL(url); }, 2000);

  const totalTarefas = backup.clientes.reduce(function (soma, cliente) {
    return soma + (Array.isArray(cliente.tasks) ? cliente.tasks.length : 0);
  }, 0);
  console.log(
    '[exportar] backup_d1.json gerado — ' +
    backup.clientes.length + ' cadastro(s), ' + totalTarefas + ' tarefa(s), ' +
    (backup.estoque && Array.isArray(backup.estoque.materiais) ? backup.estoque.materiais.length : 0) +
    ' material(is), ' +
    (backup.estoque && Array.isArray(backup.estoque.movimentacoes) ? backup.estoque.movimentacoes.length : 0) +
    ' movimentação(ões).'
  );
})();
