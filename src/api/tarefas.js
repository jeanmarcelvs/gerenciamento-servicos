/* =====================================================================
 * src/api/tarefas.js
 * Rotas de tarefas (/api/tarefas e /api/tarefas/:id)
 * ---------------------------------------------------------------------
 * O CRUD real vive em clientes.js (a tarefa sempre pertence a um cadastro).
 * Este módulo expõe a coleção plana e reaproveita os handlers.
 * ===================================================================== */

import { json, metodoNaoPermitido, preflight, tratarErros, HttpError } from '../lib/http.js';
import { carregarClientes, obterTarefa, atualizarTarefa, removerTarefa } from './clientes.js';

/** GET /api/tarefas?clienteId=...&status=... — lista plana de tarefas. */
export function listarTarefas(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET']);

    const url = new URL(request.url);
    const clienteId = (url.searchParams.get('clienteId') || '').trim();
    const status = (url.searchParams.get('status') || '').trim().toLowerCase();

    if (clienteId) {
      const [cliente] = await carregarClientes(env.DB, clienteId);
      if (!cliente) throw new HttpError(404, 'Cadastro não encontrado.');
      const tarefas = status
        ? cliente.tasks.filter((t) => t.kanbanStatus === status)
        : cliente.tasks;
      return json({ tarefas, total: tarefas.length });
    }

    const clientes = await carregarClientes(env.DB);
    let tarefas = clientes.flatMap((cliente) =>
      cliente.tasks.map((tarefa) => ({ ...tarefa, clienteId: cliente.id, clienteNome: cliente.name }))
    );
    if (status) tarefas = tarefas.filter((t) => t.kanbanStatus === status);
    return json({ tarefas, total: tarefas.length });
  });
}

export { obterTarefa, atualizarTarefa, removerTarefa };
