// ReelForge Cloud: every account gets its own OpenAI-compatible server, created from its email.
// The password never leaves the phone: the server receives PBKDF2(password, email) and keeps only a hash of it.
export const CLOUD_URL = 'https://reelforge-cloud.mdatosinfo.workers.dev';

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function cloudAuth(email, password) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(`rf:${String(email).trim().toLowerCase()}`), iterations: 200000, hash: 'SHA-256' }, base, 256);
  return hex(bits);
}

async function call(path, { method = 'GET', key, body, ms = 30000 } = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(`${CLOUD_URL}${path}`, {
      method, signal: c.signal,
      headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || j.error || `El servidor en la nube respondió ${r.status}.`);
    return j;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('El servidor en la nube no respondió. Revisa tu conexión a internet.');
    throw e;
  } finally { clearTimeout(t); }
}

// Creates the personal server for this email (or returns the existing one if the password matches).
export async function provision(email, password) {
  const auth = await cloudAuth(email, password);
  const r = await call('/api/account', { method: 'POST', body: { email, auth } });
  return { email, baseUrl: r.baseUrl, apiKey: r.apiKey, created: r.created, at: Date.now() };
}

export const providers = (cloud) => call('/api/providers', { key: cloud.apiKey }).then((r) => r.providers);
export const setProvider = (cloud, provider, key) => call('/api/providers', { method: 'PUT', key: cloud.apiKey, body: { provider, key }, ms: 40000 });
export const removeProvider = (cloud, provider) => call('/api/providers', { method: 'DELETE', key: cloud.apiKey, body: { provider } });
export const isCloud = (baseUrl) => String(baseUrl || '').startsWith(CLOUD_URL);
