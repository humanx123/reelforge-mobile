// Accounts and storage, all on this device. Each account keeps its own engine (FreeLLMAPI address and key),
// skills and projects. Its data is encrypted with AES-GCM using a key derived from its password (PBKDF2),
// so nothing readable is left on the phone, and no server ever sees a password or an API key.
const DB = 'reelforge';
let dbp;
function db() {
  return (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('kv', mode);
    const req = fn(t.objectStore('kv'));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
  });
}
export const get = (k) => tx('readonly', (s) => s.get(k));
export const put = (k, v) => tx('readwrite', (s) => s.put(v, k));
export const del = (k) => tx('readwrite', (s) => s.delete(k));

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  // Not extractable: the key can be kept for the session but never read back out.
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(value)));
  return { iv: b64(iv), data: b64(data) };
}
async function open(key, box) {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(box.iv) }, key, unb64(box.data));
  return JSON.parse(dec.decode(plain));
}

export const cleanName = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z0-9._@+-]/g, '').slice(0, 64);

export async function listUsers() {
  return Object.keys((await get('users')) || {});
}

export async function register(name, password) {
  const id = cleanName(name);
  if (!/^[^@]{1,64}@[^@]+\.[a-z]{2,}$/.test(id)) throw new Error('Escribe un correo válido: con él se crea tu servidor personal.');
  if (String(password).length < 8) throw new Error('La contraseña necesita al menos 8 caracteres.');
  const users = (await get('users')) || {};
  if (users[id]) throw new Error('Ese usuario ya existe en este teléfono.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveKey(password, salt);
  users[id] = { salt: b64(salt), check: await seal(key, 'ok'), created: Date.now() };
  await put('users', users);
  await put(`u:${id}:data`, await seal(key, { settings: {}, projects: [] }));
  await put('session', { id, key });
  return { id, key };
}

export async function login(name, password) {
  const id = cleanName(name);
  const u = ((await get('users')) || {})[id];
  if (!u) throw new Error('No hay una cuenta con ese correo en este teléfono.');
  const key = await deriveKey(password, unb64(u.salt));
  try { await open(key, u.check); } catch { throw new Error('Contraseña incorrecta.'); }
  await put('session', { id, key });
  return { id, key };
}

export const restore = () => get('session');
export const logout = () => del('session');

export async function loadData(s) {
  const box = await get(`u:${s.id}:data`);
  return box ? open(s.key, box) : { settings: {}, projects: [] };
}
export async function saveData(s, data) {
  await put(`u:${s.id}:data`, await seal(s.key, data));
}

export async function deleteAccount(s) {
  const users = (await get('users')) || {};
  const data = await loadData(s).catch(() => ({ projects: [] }));
  for (const p of data.projects || []) {
    await del(`u:${s.id}:voice:${p.id}`);
    await del(`u:${s.id}:video:${p.id}`);
    for (const sc of p.board || []) if (sc.img) await del(`u:${s.id}:img:${sc.img}`);
  }
  delete users[s.id];
  await put('users', users);
  await del(`u:${s.id}:data`);
  await logout();
}

// Recorded voices are big, so they live apart from the encrypted JSON, keyed by account and project.
export const saveVoice = (s, pid, blob) => put(`u:${s.id}:voice:${pid}`, blob);
export const loadVoice = (s, pid) => get(`u:${s.id}:voice:${pid}`);
export const deleteVoice = (s, pid) => del(`u:${s.id}:voice:${pid}`);

// Photos picked from the phone for scenes. Kept on the device only, keyed by account.
export const saveImage = (s, id, blob) => put(`u:${s.id}:img:${id}`, blob);
export const loadImage = (s, id) => get(`u:${s.id}:img:${id}`);
export const deleteImage = (s, id) => del(`u:${s.id}:img:${id}`);
// Exported videos in the web version (Android saves them as files in Documents/ReelForge).
export const saveVideo = (s, pid, blob) => put(`u:${s.id}:video:${pid}`, blob);
export const loadVideo = (s, pid) => get(`u:${s.id}:video:${pid}`);
export const deleteVideo = (s, pid) => del(`u:${s.id}:video:${pid}`);
