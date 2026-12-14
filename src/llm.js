// FreeLLMAPI (or any OpenAI-compatible server) as the engine. Each account brings its own address and key.
// In the Android app requests go through the native HTTP layer (CapacitorHttp), so the server needs no CORS.
import { candidates, lan, blocked, lanDenied, space } from './net.js';
import { DIRECT, directOf, askDirect } from './direct.js';

export const POWERS = {
  rapida: { label: 'Rápida', reviews: 0, hooks: 1 },
  alta: { label: 'Alta', reviews: 1, hooks: 3 },
  maxima: { label: 'Máxima', reviews: 2, hooks: 5 },
};

export const DEFAULT_SETTINGS = {
  baseUrl: '',
  apiKey: '',
  model: 'auto',
  power: 'alta',
  handle: '',
  closer: 'Suscríbete para más ciencia viral',
  niche: 'divulgación científica',
  lang: 'es',
  theme: 'brasa',
  duration: 35,
  timeout: 150,
  fusion: true, // the «Claude · Opus» agent: several models write and a judge joins the best of each one
  skills: null, // null = every skill on
};

export function normalizeUrl(u) {
  let s = String(u || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  const url = new URL(s);
  if (!url.port && url.protocol === 'http:' && !/\/v1$/.test(url.pathname)) url.port = '31415';
  if (!/\/v1$/.test(url.pathname)) url.pathname = `${url.pathname.replace(/\/$/, '')}/v1`;
  return url.toString().replace(/\/$/, '');
}

export const modelChain = (m) => {
  const list = String(m || '').split(',').map((x) => x.trim()).filter(Boolean);
  return list.length ? list : ['auto'];
};

const headers = (cfg) => ({ 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) });

function withTimeout(ms, outer) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(new Error('tiempo agotado')), ms);
  outer?.addEventListener('abort', () => c.abort(outer.reason), { once: true });
  return { signal: c.signal, done: () => clearTimeout(t) };
}

// FreeLLMAPI's `fusion`: several models answer at once and a judge writes the final text.
export const FUSION = 'fusion';
/** The same engine without the agent: for drawings, corrections and JSON retries, where one strong model is enough. */
export const solo = (cfg) => { const m = modelChain(cfg.model); return m[0] === FUSION ? { ...cfg, model: m.slice(1).join(', ') || 'auto' } : cfg; };

const WAITS = [4000, 10000, 20000];

export async function complete(cfg, prompt, { signal, log = () => {}, temperature = 0.8 } = {}) {
  if (!cfg.baseUrl) throw new Error('Conecta tu motor de IA en Ajustes.');
  const direct = directOf(cfg.baseUrl);
  const models = modelChain(cfg.model);
  let last, plainTemp = false;
  for (let attempt = 0; attempt <= WAITS.length; attempt++) {
    if (attempt && models[attempt - 1] === FUSION) log(`El agente no respondió (${last.message}). Sigo con ${models[attempt]}…`);
    else if (attempt) {
      log(`${direct ? DIRECT[direct].label : 'El servidor'} está saturado (${last.message}). Reintento ${attempt}/${WAITS.length}…`);
      await new Promise((r) => setTimeout(r, WAITS[attempt - 1]));
      if (signal?.aborted) throw signal.reason || new Error('cancelado');
    }
    const model = models[attempt % models.length];
    log(model === FUSION ? 'El agente Opus está pensando: varios modelos escriben y un juez une lo mejor…' : `Pensando con ${model}…`);
    const ms = Math.max(cfg.timeout || 150, model === FUSION ? cfg.timeoutMin ?? 300 : 0, direct ? cfg.timeoutMin ?? 300 : 0) * 1000; // the strong models think before they write
    const tm = withTimeout(ms, signal);
    try {
      if (direct) {
        const out = await askDirect(cfg, model, prompt, { signal: tm.signal, timeoutMs: ms });
        if (out.trim()) return out;
        last = new Error(`${model}: respuesta vacía`);
        continue;
      }
      const r = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST', headers: headers(cfg), signal: tm.signal, ...lan(cfg.baseUrl),
        body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], ...(plainTemp ? {} : { temperature }) }),
      });
      const text = await r.text();
      if (r.status === 401 || r.status === 403) throw Object.assign(new Error('La clave de FreeLLMAPI no es válida. Revísala en Ajustes › Motor.'), { fatal: true });
      if (!r.ok) {
        last = new Error(`${model}: ${r.status}`);
        if (r.status >= 500 || r.status === 429) continue;
        let msg = text.slice(0, 160);
        try { const j = JSON.parse(text); msg = j.error?.message || j.error || msg; } catch {}
        // Some strong models take no temperature, and one model of the list can be gone: the next try solves both.
        if (r.status === 400 && !plainTemp && /temperature/i.test(msg)) { plainTemp = true; last = new Error(`${model}: ${msg}`); continue; }
        if ([400, 404, 413].includes(r.status) && models.length > 1 && attempt < WAITS.length) { last = new Error(`${model}: ${msg}`); continue; }
        throw Object.assign(new Error(r.status === 424 ? msg : `El servidor respondió ${r.status}: ${msg}`), { fatal: true });
      }
      const out = JSON.parse(text)?.choices?.[0]?.message?.content;
      if (!out || !String(out).trim()) { last = new Error(`${model}: respuesta vacía`); continue; }
      return String(out);
    } catch (e) {
      if (e.fatal || signal?.aborted) throw e;
      last = new Error(e.message === 'tiempo agotado' ? `${model}: sin respuesta a tiempo` : `${model}: ${e.message}`);
    } finally { tm.done(); }
  }
  if (direct) throw new Error(`${DIRECT[direct].label} no pudo responder (${last?.message}). Revisa tu conexión a internet e inténtalo otra vez.`);
  throw new Error(`FreeLLMAPI no pudo responder (${last?.message}). Comprueba la dirección, que el servidor esté encendido y que tenga claves de proveedores.`);
}

export function parseJson(text) {
  const s = String(text).replace(/```(?:json)?/gi, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('sin JSON');
  return JSON.parse(s.slice(a, b + 1));
}

export async function askJson(cfg, prompt, opts = {}) {
  const first = await complete(cfg, prompt, opts);
  try { return parseJson(first); } catch {
    const again = await complete(solo(cfg), `${prompt}\n\nIMPORTANTE: responde únicamente con el objeto JSON, sin texto antes ni después.`, opts);
    try { return parseJson(again); } catch { throw new Error('El modelo no devolvió JSON válido. Prueba otra vez o sube la potencia.'); }
  }
}

export async function listModels(cfg) {
  const tm = withTimeout(12000);
  try {
    const r = await fetch(`${cfg.baseUrl}/models`, { headers: headers(cfg), signal: tm.signal, ...lan(cfg.baseUrl) });
    if (r.status === 401 || r.status === 403) throw new Error('La clave no es válida.');
    if (!r.ok) throw new Error(`El servidor respondió ${r.status}.`);
    return ((await r.json()).data || []).filter((m) => m.id);
  } finally { tm.done(); }
}

// «IP + clave»: tries each address the typed one can mean and returns the first that accepts the key.
export async function connect(input, apiKey) {
  let list;
  try { list = candidates(input); } catch { list = []; }
  if (!list.length) throw new Error('Escribe la dirección, por ejemplo 192.168.1.50');
  const no = blocked(list[0]);
  if (no) throw new Error(no);
  for (const baseUrl of list) {
    const tm = withTimeout(20000); // the first time the browser waits for the person to accept its permission
    let r;
    try { r = await fetch(`${baseUrl}/models`, { headers: headers({ apiKey }), signal: tm.signal, ...lan(baseUrl) }); } catch { continue; } finally { tm.done(); }
    if (r.status === 401 || r.status === 403) throw new Error('Encontré el servidor, pero la clave no es válida. Cópiala otra vez.');
    const j = r.ok ? await r.json().catch(() => null) : null;
    if (Array.isArray(j?.data)) return { baseUrl, models: j.data.length };
  }
  if (await lanDenied(list[0])) throw new Error('El navegador tiene bloqueado el acceso a tu red local. Toca el icono junto a la dirección de la página › Configuración del sitio › Acceso a la red local › Permitir, y recarga.');
  if (space(new URL(list[0]).hostname) === 'loopback') throw new Error('No hay un servidor encendido en este aparato. En el teléfono toca Ajustes › Servidor en este teléfono › Abrir FreeLLMAPI, o escribe en Termux: reelforge iniciar. En la PC abre ReelForge y enciende FreeLLMAPI.');
  throw new Error('No hay respuesta en esa dirección. En la PC abre ReelForge › Configuración › IA generativa › «📱 Conectar celular» y déjalo encendido; los dos aparatos deben estar en la misma Wi-Fi.');
}

// The strongest models the server has available, best first, ending in "auto" as the safety net.
const RANK = [/fable|opus|claude.*sonnet/i, /nemotron.*ultra|deepseek.*(v[4-9]|r2)|kimi.*k[2-9]|qwen-?[3-9].*(235|480|max)|gpt-?[5-9]|gemini.*(pro|[3-9])|glm.*[5-9](\.\d)?$|grok-?[4-9]/i, /sonnet|mistral.*large|llama.*(4|3\.3.*70)|glm.*4\.[5-9]|gpt-oss-120/i];
// FreeLLMAPI also lists the Claude slots (claude-opus-4-5…): names that go to another model, with no status of their own.
const slot = (m) => /^claude-(opus|sonnet|haiku)-4-5$/.test(m.id) && m.owned_by === 'freellmapi' && !m.execution_status;
export function rankModels(list, max = 4) {
  const score = (id) => { if (/flash|\bmini\b|lite|nano|small|tiny|\b[0-9]b\b|\bbatch\b|image|\btts\b|embed|transcri|\blive\b|audio/i.test(id)) return 9; const i = RANK.findIndex((re) => re.test(id)); return i < 0 ? 9 : i; };
  const best = list.filter((m) => m.available !== false && m.id !== 'auto' && !slot(m)).map((m) => m.id)
    .filter((id) => score(id) < 9).sort((a, b) => score(a) - score(b)).slice(0, max);
  return [...best, 'auto'].join(', ');
}

// Who writes and directs: the agent first (if the server has `fusion`), then its strongest models. With «Rápida», or
// with one exact model written by the person, nothing changes.
const ranked = new Map();
export async function strongest(cfg) {
  const chain = modelChain(cfg.model);
  if (!cfg.baseUrl || directOf(cfg.baseUrl) || cfg.power === 'rapida' || chain.at(-1) !== 'auto') return cfg;
  let was = ranked.get(cfg.baseUrl);
  if (!was || Date.now() - was.at > 600000) {
    try {
      const list = await listModels(cfg);
      was = { at: Date.now(), model: rankModels(list, 3), fusion: list.some((m) => m.id === FUSION && m.available !== false) };
      ranked.set(cfg.baseUrl, was);
    } catch { return cfg; }
  }
  const model = chain.length > 1 ? chain.join(', ') : was.model;
  return { ...cfg, model: was.fusion && cfg.fusion !== false && chain[0] !== FUSION ? `${FUSION}, ${model}` : model };
}
export const forgetRank = () => ranked.clear();

/** Whether this server can run the agent. */
export const hasFusion = async (cfg) => !!cfg.baseUrl && !directOf(cfg.baseUrl) && modelChain((await strongest({ ...cfg, model: 'auto', power: 'alta', fusion: true })).model)[0] === FUSION;

export async function testEngine(cfg) {
  const t0 = performance.now();
  const out = await complete({ ...cfg, timeout: Math.min(cfg.timeout || 60, 60), timeoutMin: 60 }, 'Responde solo: OK', { temperature: 0 });
  return { ms: Math.round(performance.now() - t0), reply: out.trim().slice(0, 40) };
}
