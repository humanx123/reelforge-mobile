// ReelForge Cloud: one personal OpenAI-compatible server per user, created from the email of their
// ReelForge Móvil account. The user feeds it with their own free provider keys (Gemini, Groq, Cerebras…),
// and it answers /v1/chat/completions with automatic failover between them.
//
// Privacy: the phone never sends the password. It sends `auth` = PBKDF2(password, email) computed on the
// phone; here only SHA-256(salt + auth) is stored. Provider keys and the personal API key are stored
// encrypted with AES-GCM (secret ENC_KEY). Nothing about prompts or answers is stored.

const PROVIDERS = {
  cerebras: { label: 'Cerebras', base: 'https://api.cerebras.ai/v1', keyUrl: 'https://cloud.cerebras.ai/platform', prefer: ['gpt-oss-120b', 'qwen-3-235b-a22b-instruct-2507', 'llama-3.3-70b'] },
  groq: { label: 'Groq', base: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys', prefer: ['openai/gpt-oss-120b', 'moonshotai/kimi-k2-instruct-0905', 'llama-3.3-70b-versatile'] },
  gemini: { label: 'Google AI Studio (Gemini)', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey', prefer: ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'] },
  mistral: { label: 'Mistral', base: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys', prefer: ['mistral-large-latest', 'mistral-medium-latest', 'mistral-small-latest'] },
  openrouter: { label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/settings/keys', prefer: ['deepseek/deepseek-chat-v3.1:free', 'meta-llama/llama-3.3-70b-instruct:free', 'openai/gpt-oss-120b:free'] },
  nvidia: { label: 'NVIDIA NIM', base: 'https://integrate.api.nvidia.com/v1', keyUrl: 'https://build.nvidia.com/settings/api-keys', prefer: ['openai/gpt-oss-120b', 'meta/llama-3.3-70b-instruct', 'deepseek-ai/deepseek-v3.1'] },
};
const ORDER = ['cerebras', 'groq', 'gemini', 'mistral', 'openrouter', 'nvidia'];
const NOT_CHAT = /embed|whisper|tts|speech|audio|guard|moderation|image|vision-only|rerank|transcri|imagen|veo|aqa|learnlm|ocr/i;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
  'Access-Control-Max-Age': '600',
};
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });
const oaErr = (message, status) => json({ error: { message, type: 'reelforge_cloud' } }, status);

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const rand = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));

let aesKey;
async function aes(env) {
  return (aesKey ||= crypto.subtle.importKey('raw', unb64(env.ENC_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']));
}
async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(env), enc.encode(text)))}`;
}
async function unseal(env, box) {
  const [iv, data] = box.split('.');
  return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aes(env), unb64(data)));
}

const normEmail = (e) => String(e || '').trim().toLowerCase();
const validEmail = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(e);

// Brute-force guard per isolate (cheap, no KV writes).
const tries = new Map();
function limited(ip) {
  const now = Date.now();
  const t = tries.get(ip) || { n: 0, at: now };
  if (now - t.at > 10 * 60e3) { t.n = 0; t.at = now; }
  t.n++; tries.set(ip, t);
  return t.n > 20;
}

async function userByKey(env, req) {
  const m = (req.headers.get('Authorization') || '').match(/^Bearer\s+(rfk_[a-f0-9]+_[a-f0-9]+)$/);
  if (!m) return null;
  const id = m[1].split('_')[1];
  const u = await env.USERS.get(`user:${id}`, 'json');
  if (!u || u.keyHash !== (await sha(m[1]))) return null;
  return u;
}

async function providerKeys(env, u) {
  const out = {};
  for (const [p, box] of Object.entries(u.providers || {})) { try { out[p] = await unseal(env, box); } catch {} }
  return out;
}

async function upstream(p, key, path, init = {}, ms = 25000) {
  return fetch(`${PROVIDERS[p].base}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, ...(p === 'openrouter' ? { 'HTTP-Referer': 'https://humanx123.github.io/reelforge-mobile/', 'X-Title': 'ReelForge' } : {}), ...(init.headers || {}) },
    signal: AbortSignal.timeout(ms),
  });
}

async function liveModels(p, key) {
  try {
    const r = await upstream(p, key, '/models', {}, 12000);
    if (!r.ok) return [];
    const j = await r.json();
    return (j.data || j.models || []).map((m) => String(m.id || m.name || '').replace(/^models\//, '')).filter((id) => id && !NOT_CHAT.test(id));
  } catch { return []; }
}

async function account(env, req) {
  const ip = req.headers.get('CF-Connecting-IP') || 'x';
  if (limited(ip)) return json({ error: 'Demasiados intentos. Espera unos minutos.' }, 429);
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Solicitud inválida.' }, 400); }
  const email = normEmail(body.email);
  const auth = String(body.auth || '');
  if (!validEmail(email)) return json({ error: 'Escribe un correo válido.' }, 400);
  if (!/^[a-f0-9]{64}$/.test(auth)) return json({ error: 'Solicitud inválida.' }, 400);
  const emailKey = `email:${await sha(email)}`;
  const id = await env.USERS.get(emailKey);
  const base = `${new URL(req.url).origin}/v1`;
  if (id) {
    const u = await env.USERS.get(`user:${id}`, 'json');
    if (!u || u.authHash !== (await sha(u.salt + auth))) return json({ error: 'Ese correo ya tiene servidor y la contraseña no coincide. Usa la misma contraseña con la que lo creaste.' }, 403);
    let apiKey = await unseal(env, u.keyBox);
    if (body.rotate) {
      apiKey = `rfk_${id}_${rand(20)}`;
      u.keyHash = await sha(apiKey); u.keyBox = await seal(env, apiKey);
      await env.USERS.put(`user:${id}`, JSON.stringify(u));
    }
    return json({ created: false, baseUrl: base, apiKey, providers: Object.keys(u.providers || {}) });
  }
  const nid = rand(8);
  const apiKey = `rfk_${nid}_${rand(20)}`;
  const salt = rand(16);
  const u = { id: nid, email, salt, authHash: await sha(salt + auth), keyHash: await sha(apiKey), keyBox: await seal(env, apiKey), providers: {}, created: Date.now() };
  await env.USERS.put(`user:${nid}`, JSON.stringify(u));
  await env.USERS.put(emailKey, nid);
  return json({ created: true, baseUrl: base, apiKey, providers: [] }, 201);
}

async function providersApi(env, req, u) {
  if (req.method === 'GET') {
    const keys = await providerKeys(env, u);
    return json({
      providers: ORDER.map((p) => ({ id: p, label: PROVIDERS[p].label, keyUrl: PROVIDERS[p].keyUrl, set: !!keys[p], masked: keys[p] ? `••••${keys[p].slice(-4)}` : '' })),
    });
  }
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Solicitud inválida.' }, 400); }
  const p = String(body.provider || '');
  if (!PROVIDERS[p]) return json({ error: 'Proveedor desconocido.' }, 400);
  u.providers ||= {};
  if (req.method === 'DELETE') {
    delete u.providers[p];
    await env.USERS.put(`user:${u.id}`, JSON.stringify(u));
    return json({ ok: true });
  }
  const key = String(body.key || '').trim();
  if (key.length < 12 || key.length > 300 || /\s/.test(key)) return json({ error: 'Esa clave no parece válida.' }, 400);
  const models = await liveModels(p, key);
  if (!models.length) return json({ error: `${PROVIDERS[p].label} no aceptó la clave (o no respondió). Revisa que la copiaste completa.` }, 400);
  u.providers[p] = await seal(env, key);
  await env.USERS.put(`user:${u.id}`, JSON.stringify(u));
  return json({ ok: true, models: models.length });
}

// Reads a public YouTube channel feed for the web version (browsers can't, because of CORS).
async function youtube(req) {
  const raw = String(new URL(req.url).searchParams.get('c') || '').trim().slice(0, 200);
  let id = (raw.match(/(UC[\w-]{22})/) || [])[1];
  if (!id) {
    const handle = raw.replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//i, '').replace(/^\/?/, '').split(/[/?#]/)[0].replace(/[^\w.@-]/g, '');
    if (!handle) return json({ error: 'Escribe el @usuario del canal.' }, 400);
    const html = await (await fetch(`https://www.youtube.com/${handle.startsWith('@') ? handle : `@${handle}`}`, { headers: { 'Accept-Language': 'es' } })).text();
    // The canonical link names the channel itself; other ids on the page belong to related channels.
    id = (html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/) || html.match(/"externalId":"(UC[\w-]{22})"/) || html.match(/<meta itemprop="identifier" content="(UC[\w-]{22})"/) || html.match(/"channelId":"(UC[\w-]{22})"/) || [])[1];
    if (!id) return json({ error: 'No encontré ese canal de YouTube.' }, 404);
  }
  const r = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`);
  if (!r.ok) return json({ error: `YouTube respondió ${r.status}.` }, 502);
  return json({ channelId: id, xml: await r.text() });
}

async function models(env, u) {
  const keys = await providerKeys(env, u);
  const lists = await Promise.all(ORDER.filter((p) => keys[p]).map(async (p) => (await liveModels(p, keys[p])).map((id) => ({ id: `${p}/${id}`, object: 'model', owned_by: p }))));
  return json({ object: 'list', data: [{ id: 'auto', object: 'model', owned_by: 'reelforge' }, ...lists.flat()] });
}

async function chat(env, req, u) {
  let body;
  try { body = await req.json(); } catch { return oaErr('JSON inválido.', 400); }
  const keys = await providerKeys(env, u);
  const have = ORDER.filter((p) => keys[p]);
  if (!have.length) return oaErr('Tu servidor ReelForge Cloud aún no tiene claves de proveedores. Agrégalas en la app: Ajustes › Mi servidor › Alimentar.', 424);
  const want = String(body.model || 'auto');
  // Attempts: an explicit "provider/model" first, then every provider with its preferred models.
  const plan = [];
  const slash = want.indexOf('/');
  if (want !== 'auto' && slash > 0 && keys[want.slice(0, slash)]) plan.push([want.slice(0, slash), want.slice(slash + 1)]);
  for (const p of have) for (const m of PROVIDERS[p].prefer.slice(0, 2)) if (!plan.some(([a, b]) => a === p && b === m)) plan.push([p, m]);
  const { model: _m, stream: _s, ...rest } = body;
  const errors = [];
  for (const [p, m] of plan.slice(0, 8)) {
    try {
      const r = await upstream(p, keys[p], '/chat/completions', { method: 'POST', body: JSON.stringify({ ...rest, model: m, stream: false }) }, 90000);
      if (r.ok) {
        const j = await r.json();
        if (j?.choices?.[0]?.message?.content) { j.model = `${p}/${m}`; return json(j); }
        errors.push(`${p}/${m}: vacío`); continue;
      }
      errors.push(`${p}/${m}: ${r.status}`);
      if (r.status === 401 || r.status === 403) continue; // that key is bad: try the next provider
    } catch (e) { errors.push(`${p}/${m}: ${e.name === 'TimeoutError' ? 'sin respuesta' : e.message}`); }
  }
  return oaErr(`Ningún proveedor respondió (${errors.slice(0, 4).join('; ')}).`, 503);
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const { pathname } = new URL(req.url);
    try {
      if (pathname === '/' || pathname === '/health') return json({ app: 'ReelForge Cloud', ok: true, providers: ORDER.map((p) => ({ id: p, label: PROVIDERS[p].label, keyUrl: PROVIDERS[p].keyUrl })) });
      if (pathname === '/api/account' && req.method === 'POST') return await account(env, req);
      const u = await userByKey(env, req);
      if (pathname.startsWith('/v1') || pathname.startsWith('/api/')) {
        if (!u) return oaErr('Clave inválida.', 401);
        if (pathname === '/api/providers') return await providersApi(env, req, u);
        if (pathname === '/api/youtube' && req.method === 'GET') return await youtube(req);
        if (pathname === '/v1/models' && req.method === 'GET') return await models(env, u);
        if (pathname === '/v1/chat/completions' && req.method === 'POST') return await chat(env, req, u);
      }
      return json({ error: 'No encontrado.' }, 404);
    } catch (e) {
      return json({ error: `Error interno: ${e.message}` }, 500);
    }
  },
};
