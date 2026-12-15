/* =====================================================================
 * src/api/reset-estoque.js
 * POST /api/estoque/reset-movimentacoes
 * ---------------------------------------------------------------------
 * Zera SOMENTE o que é movimentação de estoque:
 *   • apaga o histórico de movimentações (entradas, saídas, ajustes,
 *     acertos, cadastros e exclusões, inclusive as vinculadas a clientes);
 *   • apaga as camadas de custo (derivadas das entradas);
 *   • zera a quantidade em estoque de todos os materiais.
 *
 * Preserva cadastros, preços, fornecedores, categorias, unidades, cotação,
 * clientes, tarefas, históricos, observações, Kanban/Gantt e posições.
 *
 * Autorização em três camadas:
 *   1. frase de confirmação exata ("ZERAR ESTOQUE");
 *   2. justificativa com pelo menos 10 caracteres;
 *   3. senha conferida no servidor: precisa ser exatamente 18192320.
 *
 * Toda execução bem-sucedida grava uma linha em estoque_reset_auditoria.
 * ===================================================================== */

import {
  HttpError, json, preflight, metodoNaoPermitido, lerJson, tratarErros, texto
} from '../lib/http.js';
import { buscar, agoraISO } from '../lib/db.js';

const FRASE_CONFIRMACAO = 'ZERAR ESTOQUE';
const SENHA_RESET = '18192320';

/** Comparação em tempo constante (evita vazar informação por tempo). */
function iguaisEmTempoConstante(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  if (x.length !== y.length) return false;
  let diferenca = 0;
  for (let i = 0; i < x.length; i++) diferenca |= x[i] ^ y[i];
  return diferenca === 0;
}

/** A senha de autorização do reset é exatamente 18192320. */
function senhaValida(senha) {
  return iguaisEmTempoConstante(senha, SENHA_RESET);
}

/* ---------------- Prévia (somente leitura) ---------------- */
/** GET /api/estoque/reset-movimentacoes — mostra o que seria apagado. */
export function previaResetMovimentacoes(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'GET') return metodoNaoPermitido(['GET', 'POST']);

    const [movs, camadas, materiais, comSaldo] = await Promise.all([
      buscar(env.DB, 'SELECT COUNT(*) AS total FROM estoque_movimentacoes'),
      buscar(env.DB, 'SELECT COUNT(*) AS total FROM estoque_camadas_custo'),
      buscar(env.DB, 'SELECT COUNT(*) AS total FROM estoque_materiais'),
      buscar(env.DB, 'SELECT COUNT(*) AS total FROM estoque_materiais WHERE qtd_estoque <> 0')
    ]);
    const ultimo = await buscar(
      env.DB,
      'SELECT em, justificativa FROM estoque_reset_auditoria ORDER BY id DESC LIMIT 1'
    );

    return json({
      ok: true,
      movimentacoes: Number(movs && movs.total) || 0,
      camadas: Number(camadas && camadas.total) || 0,
      materiais: Number(materiais && materiais.total) || 0,
      materiaisComSaldo: Number(comSaldo && comSaldo.total) || 0,
      ultimoReset: ultimo ? { em: ultimo.em, justificativa: ultimo.justificativa } : null,
      fraseConfirmacao: FRASE_CONFIRMACAO,
      preserva: [
        'cadastros de clientes, tarefas e observações',
        'status, datas e posições no Kanban/Gantt/listas',
        'cadastro de materiais, preços, fornecedores, categorias e unidades',
        'rascunho de cotação'
      ]
    });
  });
}

/* ---------------- Reset ---------------- */
export function resetarMovimentacoes(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'POST']);
    if (request.method !== 'POST') return metodoNaoPermitido(['GET', 'POST']);

    const corpo = await lerJson(request);
    if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
      throw new HttpError(400, 'Envie um objeto JSON com senha, confirmação e justificativa.');
    }

    const confirmacao = texto(corpo.confirmacao, 'confirmacao', { max: 40 }).trim().toUpperCase();
    if (confirmacao !== FRASE_CONFIRMACAO) {
      throw new HttpError(400, `Frase de confirmação incorreta. Digite exatamente: ${FRASE_CONFIRMACAO}`);
    }

    const justificativa = texto(corpo.justificativa, 'justificativa', { max: 500 }).trim();
    if (justificativa.length < 10) {
      throw new HttpError(400, 'Informe uma justificativa com pelo menos 10 caracteres.');
    }

    /* Comparação exata: sem trim, sem normalização. */
    const senha = corpo.senha === undefined || corpo.senha === null ? '' : String(corpo.senha);
    if (!senha) throw new HttpError(400, 'Informe a senha de autorização.');
    if (senha.length > 200) throw new HttpError(400, 'Senha inválida.');

    if (!senhaValida(senha)) {
      throw new HttpError(403, 'Senha incorreta. O reset não foi autorizado.');
    }

    const [movs, camadas, materiais, comSaldo] = await Promise.all([
      buscar(env.DB, 'SELECT COUNT(*) AS total FROM estoque_movimentacoes'),
      buscar(env.DB, 'SELECT COUNT(*) AS total FROM estoque_camadas_custo'),
      buscar(env.DB, 'SELECT COUNT(*) AS total FROM estoque_materiais'),
      buscar(env.DB, 'SELECT COUNT(*) AS total FROM estoque_materiais WHERE qtd_estoque <> 0')
    ]);
    const totalMovs = Number(movs && movs.total) || 0;
    const totalCamadas = Number(camadas && camadas.total) || 0;
    const totalMateriais = Number(materiais && materiais.total) || 0;
    const zerados = Number(comSaldo && comSaldo.total) || 0;
    const em = agoraISO();

    /* Um único batch: ou tudo acontece, ou nada é apagado. */
    const statements = [
      env.DB.prepare('DELETE FROM estoque_movimentacoes'),
      env.DB.prepare('DELETE FROM estoque_camadas_custo'),
      env.DB.prepare(
        `UPDATE estoque_materiais
            SET qtd_estoque = 0,
                ciclo_custo = 1,
                ciclo_fechado_em = '',
                custo_medio_em = '',
                updated_at = ?
          WHERE qtd_estoque <> 0
             OR ciclo_custo <> 1
             OR ciclo_fechado_em <> ''
             OR custo_medio_em <> ''`
      ).bind(em),
      env.DB.prepare("DELETE FROM sqlite_sequence WHERE name = 'estoque_movimentacoes'"),
      env.DB.prepare(
        `INSERT INTO meta (chave, valor) VALUES ('estoque.dataAtualizacao', ?)
           ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor`
      ).bind(em)
    ];

    await env.DB.batch(statements);

    /* Auditoria em separado: se a migration 0004 ainda não foi aplicada, o
       reset continua válido e o registro é apenas omitido. */
    try {
      await env.DB.prepare(
        `INSERT INTO estoque_reset_auditoria
           (em, justificativa, movimentacoes_removidas, camadas_removidas, materiais_zerados, origem, detalhes_json)
         VALUES (?, ?, ?, ?, ?, 'api', ?)`
      ).bind(
        em, justificativa, totalMovs, totalCamadas, zerados,
        JSON.stringify({ materiaisCadastrados: totalMateriais, frase: FRASE_CONFIRMACAO })
      ).run();
    } catch (erro) {
      console.warn('Reset executado, mas a auditoria não pôde ser gravada:', erro && erro.message);
    }

    return json({
      ok: true,
      em,
      movimentacoesRemovidas: totalMovs,
      camadasRemovidas: totalCamadas,
      materiaisZerados: zerados,
      materiaisPreservados: totalMateriais,
      produtosPreservados: totalMateriais,
      justificativa
    });
  });
}
