#!/usr/bin/env node
/* =====================================================================
 * scripts/importar_para_d1.mjs
 * Envia o backup_d1.json exportado do navegador para POST /api/importar
 * ---------------------------------------------------------------------
 * Uso:
 *   node scripts/importar_para_d1.mjs backup_d1.json
 *   node scripts/importar_para_d1.mjs backup_d1.json http://localhost:8787
 *   node scripts/importar_para_d1.mjs backup_d1.json https://app.exemplo.workers.dev SEU_TOKEN
 *
 * - URL padrão da API: http://localhost:8787 (wrangler dev)
 * - O token é opcional; só é necessário se API_TOKEN estiver configurado.
 * - O script NÃO apaga dados: a importação é idempotente (UPSERT).
 * ===================================================================== */

import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

function uso() {
  console.log('Uso: node scripts/importar_para_d1.mjs <backup_d1.json> [urlDaApi] [token]');
}

function formatarContagem(contagem) {
  return Object.entries(contagem || {})
    .filter(([, valor]) => Number(valor) > 0)
    .map(([chave, valor]) => `  • ${chave}: ${valor}`)
    .join('\n');
}

async function principal() {
  const [, , arquivo, urlArg, tokenArg] = process.argv;

  if (!arquivo) {
    uso();
    process.exit(1);
  }

  const urlBase = (urlArg || 'http://localhost:8787').replace(/\/$/, '');
  const url = `${urlBase}/api/importar`;

  let conteudo;
  try {
    conteudo = await readFile(arquivo, 'utf8');
  } catch (erro) {
    console.error(`Não foi possível ler o arquivo "${arquivo}": ${erro.message}`);
    process.exit(1);
  }

  let dados;
  try {
    dados = JSON.parse(conteudo);
  } catch (erro) {
    console.error(`"${arquivo}" não é um JSON válido: ${erro.message}`);
    process.exit(1);
  }

  if (!Array.isArray(dados.clientes) && !(dados.estoque && typeof dados.estoque === 'object')) {
    console.error('O arquivo precisa conter "clientes" (lista) e/ou "estoque" (objeto).');
    process.exit(1);
  }

  const clientes = Array.isArray(dados.clientes) ? dados.clientes.length : 0;
  const tarefas = Array.isArray(dados.clientes)
    ? dados.clientes.reduce((soma, c) => soma + (Array.isArray(c.tasks) ? c.tasks.length : 0), 0)
    : 0;
  const materiais = dados.estoque && Array.isArray(dados.estoque.materiais) ? dados.estoque.materiais.length : 0;

  console.log(`Arquivo: ${basename(arquivo)}`);
  console.log(`Destino: ${url}`);
  console.log(`Conteúdo: ${clientes} cadastro(s), ${tarefas} tarefa(s), ${materiais} material(is).`);
  console.log('Enviando...');

  const cabecalhos = { 'Content-Type': 'application/json' };
  if (tokenArg) cabecalhos.Authorization = `Bearer ${tokenArg}`;

  const inicio = Date.now();
  let resposta;
  try {
    resposta = await fetch(url, {
      method: 'POST',
      headers: cabecalhos,
      body: JSON.stringify(dados)
    });
  } catch (erro) {
    console.error(`Falha de rede: ${erro.message}`);
    console.error('Confirme se o Worker está rodando (npm run dev) e se a URL está correta.');
    process.exit(1);
  }

  const tipo = resposta.headers.get('content-type') || '';
  const corpo = tipo.includes('application/json') ? await resposta.json() : await resposta.text();

  if (!resposta.ok) {
    console.error(`A API respondeu HTTP ${resposta.status}.`);
    if (corpo && corpo.erro) console.error(`Mensagem: ${corpo.erro}`);
    else console.error(corpo);
    process.exit(1);
  }

  console.log(`Concluído em ${Date.now() - inicio} ms.`);
  if (corpo && corpo.contagem) {
    console.log('Registros gravados:');
    console.log(formatarContagem(corpo.contagem));
  }
  if (corpo && corpo.statements) console.log(`Statements executados: ${corpo.statements}`);
}

principal().catch((erro) => {
  console.error('Erro inesperado:', erro && (erro.stack || erro.message));
  process.exit(1);
});
