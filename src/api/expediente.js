/* =====================================================================
 * src/api/expediente.js
 * Horário de expediente configurável (meta D1 "expediente.config")
 * ---------------------------------------------------------------------
 * Padrão: seg–sex 08:00–18:00, sábado/domingo desativados,
 * fuso America/Fortaleza (UTC-03:00), aprovação válida por 120 min.
 * ===================================================================== */

import { HttpError, json, metodoNaoPermitido, preflight, lerJson, tratarErros, texto } from '../lib/http.js';
import { buscar, executar, agoraISO } from '../lib/db.js';

export const EXPEDIENTE_PADRAO = {
  timezone: 'America/Fortaleza',
  inicio: '08:00',
  fim: '18:00',
  diasSemana: { '0': false, '1': true, '2': true, '3': true, '4': true, '5': true, '6': false },
  validadeAprovacaoMinutos: 120
};

const DIAS_VALIDOS = ['0', '1', '2', '3', '4', '5', '6'];

function normalizarConfig(bruta) {
  const base = JSON.parse(JSON.stringify(EXPEDIENTE_PADRAO));
  if (!bruta || typeof bruta !== 'object') return base;
  const cfg = { ...base };
  if (typeof bruta.timezone === 'string' && bruta.timezone.trim()) cfg.timezone = bruta.timezone.trim();
  if (typeof bruta.inicio === 'string') cfg.inicio = bruta.inicio;
  if (typeof bruta.fim === 'string') cfg.fim = bruta.fim;
  if (bruta.diasSemana && typeof bruta.diasSemana === 'object') {
    DIAS_VALIDOS.forEach((d) => {
      if (bruta.diasSemana[d] !== undefined) cfg.diasSemana[d] = !!bruta.diasSemana[d];
    });
  }
  const v = Number(bruta.validadeAprovacaoMinutos);
  if (Number.isFinite(v) && v > 0) cfg.validadeAprovacaoMinutos = v;
  return cfg;
}

export async function obterExpediente(db) {
  const linha = await buscar(db, "SELECT valor FROM meta WHERE chave = 'expediente.config'");
  if (!linha || !linha.valor) return JSON.parse(JSON.stringify(EXPEDIENTE_PADRAO));
  try {
    return normalizarConfig(JSON.parse(linha.valor));
  } catch (_) {
    return JSON.parse(JSON.stringify(EXPEDIENTE_PADRAO));
  }
}

function minutosDeHHMM(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/** Data/hora local no fuso configurado (America/Fortaleza por padrão). */
export function agoraNoFuso(timezone, data = new Date()) {
  const tz = timezone || 'America/Fortaleza';
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit',
      hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit'
    });
  } catch (_) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Fortaleza', weekday: 'short', hour: '2-digit', minute: '2-digit',
      hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit'
    });
  }
  const partes = {};
  fmt.formatToParts(data).forEach((p) => { partes[p.type] = p.value; });
  const mapa = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = mapa[partes.weekday] !== undefined ? mapa[partes.weekday] : data.getUTCDay();
  const hora = `${String(partes.hour || '00').padStart(2, '0')}:${String(partes.minute || '00').padStart(2, '0')}`;
  const minutos = Number(partes.hour || 0) * 60 + Number(partes.minute || 0);
  const dataLocal = `${partes.year}-${partes.month}-${partes.day}`;
  return { weekday, hora, minutos, dataLocal, timezone: tz };
}

/** Verifica se o instante está dentro do expediente. */
export function verificarExpediente(cfg, data = new Date()) {
  const local = agoraNoFuso(cfg.timezone, data);
  const diaAtivo = !!cfg.diasSemana[String(local.weekday)];
  const inicioMin = minutosDeHHMM(cfg.inicio);
  const fimMin = minutosDeHHMM(cfg.fim);
  const dentro = !!(diaAtivo && inicioMin !== null && fimMin !== null && local.minutos >= inicioMin && local.minutos < fimMin);
  let motivo = '';
  if (!diaAtivo) motivo = 'dia da semana sem expediente';
  else if (inicioMin === null || fimMin === null) motivo = 'horário de expediente inválido';
  else if (local.minutos < inicioMin) motivo = `antes do início (${cfg.inicio})`;
  else if (local.minutos >= fimMin) motivo = `após o fim (${cfg.fim})`;
  return { dentro, motivo, local };
}

export function obterExpedienteHandler(request, env) {
  return tratarErros(async () => {
    if (request.method === 'OPTIONS') return preflight(['GET', 'PUT']);
    if (request.method === 'GET') {
      return json({ expediente: await obterExpediente(env.DB) });
    }
    if (request.method !== 'PUT') return metodoNaoPermitido(['GET', 'PUT']);
    if (!env.USUARIO_ATUAL || env.USUARIO_ATUAL.perfil !== 'gerente') {
      throw new HttpError(403, 'Apenas o gerente pode alterar o expediente.');
    }
    const corpo = await lerJson(request);
    const atual = await obterExpediente(env.DB);
    const novo = { ...atual };

    if (corpo.inicio !== undefined) {
      const v = texto(corpo.inicio, 'inicio', { max: 5 });
      if (minutosDeHHMM(v) === null) throw new HttpError(400, 'Campo "inicio" deve estar em HH:MM.');
      novo.inicio = v;
    }
    if (corpo.fim !== undefined) {
      const v = texto(corpo.fim, 'fim', { max: 5 });
      if (minutosDeHHMM(v) === null) throw new HttpError(400, 'Campo "fim" deve estar em HH:MM.');
      novo.fim = v;
    }
    if (minutosDeHHMM(novo.inicio) >= minutosDeHHMM(novo.fim)) {
      throw new HttpError(400, 'O horário de início deve ser anterior ao horário de fim.');
    }
    if (corpo.timezone !== undefined) {
      const tz = texto(corpo.timezone, 'timezone', { max: 60 }) || EXPEDIENTE_PADRAO.timezone;
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
      } catch (_) {
        throw new HttpError(400, 'Fuso horário inválido. Use, por exemplo, America/Fortaleza.');
      }
      novo.timezone = tz;
    }
    if (corpo.diasSemana !== undefined) {
      if (!corpo.diasSemana || typeof corpo.diasSemana !== 'object' || Array.isArray(corpo.diasSemana)) {
        throw new HttpError(400, 'Campo "diasSemana" deve ser um objeto { "0": bool, ..., "6": bool }.');
      }
      const dias = { ...novo.diasSemana };
      DIAS_VALIDOS.forEach((d) => {
        if (corpo.diasSemana[d] !== undefined) dias[d] = !!corpo.diasSemana[d];
      });
      novo.diasSemana = dias;
    }
    if (corpo.validadeAprovacaoMinutos !== undefined) {
      const v = Number(corpo.validadeAprovacaoMinutos);
      if (!Number.isFinite(v) || v < 5 || v > 1440) {
        throw new HttpError(400, 'validadeAprovacaoMinutos deve estar entre 5 e 1440.');
      }
      novo.validadeAprovacaoMinutos = Math.round(v);
    }

    const valor = JSON.stringify(novo);
    await executar(
      env.DB,
      `INSERT INTO meta (chave, valor) VALUES ('expediente.config', ?)
       ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor`,
      [valor]
    );
    return json({ expediente: novo, atualizadoEm: agoraISO() });
  });
}

/** Aprovação de início válida: aprovada, dentro da janela e do mesmo dia local. */
export function aprovacaoValida(solic, cfg, agora = new Date()) {
  if (!solic || solic.status !== 'aprovada' || !solic.decidido_em) return false;
  const decidido = new Date(solic.decidido_em);
  if (Number.isNaN(decidido.getTime())) return false;
  const minutos = Number(cfg.validadeAprovacaoMinutos) || EXPEDIENTE_PADRAO.validadeAprovacaoMinutos;
  if (agora.getTime() - decidido.getTime() > minutos * 60000) return false;
  if (agora.getTime() < decidido.getTime() - 60000) return false;
  const localAgora = agoraNoFuso(cfg.timezone, agora);
  const localDecidido = agoraNoFuso(cfg.timezone, decidido);
  return localAgora.dataLocal === localDecidido.dataLocal;
}
