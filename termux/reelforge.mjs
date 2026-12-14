// `reelforge`: control of the AI server that runs on the phone (Termux) or on any Linux.
// The server is FreeLLMAPI (MIT, https://github.com/tashfeenahmed/freellmapi), packed by termux/empaquetar.mjs.
// Everything lives in ~/.reelforge: the program in app/, the keys (encrypted) in datos/. It listens on 127.0.0.1 only.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, rmSync, openSync, closeSync, statSync, chmodSync, renameSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.REELFORGE_SERVER_HOME || join(homedir(), '.reelforge');
const DATA = join(BASE, 'datos');
const CONF = join(BASE, 'cuenta.json');
const PID = join(BASE, 'servidor.pid');
const LOG = join(BASE, 'servidor.log');
const PREFIX = process.env.PREFIX || '';
const TERMUX = PREFIX.includes('com.termux');
const WEB = 'https://humanx123.github.io';
const INSTALL = `${WEB}/reelforge-mobile/termux.sh`;
const ANDROID_APP = 'io.github.humanx123.reelforge/.MainActivity';

const color = process.stdout.isTTY ? (n, s) => `\x1b[${n}m${s}\x1b[0m` : (_, s) => s;
const ok = (s) => console.log(color(32, `✔ ${s}`));
const warn = (s) => console.log(color(33, `⚠ ${s}`));
const bold = (s) => color(1, s);
const say = (s = '') => console.log(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class Stop extends Error {}

// ── saved state ──
const conf = () => { try { return JSON.parse(readFileSync(CONF, 'utf8')); } catch { return {}; } };
function saveConf(patch) {
  mkdirSync(BASE, { recursive: true, mode: 0o700 });
  const c = { ...conf(), ...patch };
  writeFileSync(`${CONF}.tmp`, JSON.stringify(c, null, 2), { mode: 0o600 });
  renameSync(`${CONF}.tmp`, CONF);
  return c;
}
const port = () => conf().puerto || 3001;
const origin = () => `http://127.0.0.1:${port()}`;
const version = () => readFileSync(join(APP, 'VERSION'), 'utf8').trim();

// ── phone helpers (all optional) ──
const has = (cmd) => spawnSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' }).status === 0;
const quiet = (cmd, args) => has(cmd) && spawnSync(cmd, args, { stdio: 'ignore', timeout: 8000 }).status === 0;
const openUrl = (url) => TERMUX && quiet('termux-open-url', [url]);

// ── the process ──
function pid() {
  let p; try { p = Number(readFileSync(PID, 'utf8')); } catch { return 0; }
  if (!p) return 0;
  try { process.kill(p, 0); } catch { return 0; }
  // A recycled number must not be taken for the server.
  try { return readFileSync(`/proc/${p}/cmdline`, 'utf8').includes('servidor.mjs') ? p : 0; } catch { return p; }
}
async function alive() {
  try { const r = await fetch(`${origin()}/api/auth/status`, { signal: AbortSignal.timeout(3000) }); return typeof (await r.json()).needsSetup === 'boolean'; } catch { return false; }
}
async function freePort(first) {
  const { createServer, connect: dial } = await import('node:net');
  // Both checks: some systems let two programs share a port, and we must not talk to somebody else's server.
  const answers = (p) => new Promise((res) => { const s = dial(p, '127.0.0.1'); const end = (v) => { s.destroy(); res(v); }; s.once('connect', () => end(true)); s.once('error', () => end(false)); s.setTimeout(1500, () => end(false)); });
  const canListen = (p) => new Promise((res) => { const s = createServer(); s.once('error', () => res(false)); s.listen(p, '127.0.0.1', () => s.close(() => res(true))); });
  const free = async (p) => !await answers(p) && canListen(p);
  for (const p of [first, ...Array.from({ length: 20 }, (_, i) => 3001 + i)]) if (await free(p)) return p;
  throw new Stop('No hay un puerto libre entre 3001 y 3020.');
}

async function start() {
  if (pid() && await alive()) return false;
  if (pid()) await stop();
  mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const c = saveConf({ puerto: await freePort(port()) });
  try { if (statSync(LOG).size > 2e6) rmSync(LOG); } catch { /* no log yet */ }
  if (TERMUX) quiet('termux-wake-lock', []); // Android would pause the server with the screen off
  const env = {
    ...process.env, PORT: String(c.puerto), HOST: c.red ? '0.0.0.0' : '127.0.0.1',
    FREEAPI_DB_PATH: join(DATA, 'freeapi.db'), CLIENT_DIST: join(APP, 'panel'), FREEAPI_ENV_PATH: join(BASE, 'servidor.env'),
    FREEAPI_VERSION: version(),
    DASHBOARD_ORIGINS: WEB, // the ReelForge web page opened on this same phone
  };
  delete env.NODE_ENV; // the server then creates its own encryption key file beside the database
  const out = openSync(LOG, 'a', 0o600);
  const child = spawn(process.execPath, ['--no-warnings', join(APP, 'servidor.mjs')], { cwd: BASE, env, detached: true, stdio: ['ignore', out, out] });
  closeSync(out);
  let dead = false;
  child.on('exit', () => { dead = true; });
  child.on('error', () => { dead = true; });
  child.unref();
  writeFileSync(PID, String(child.pid), { mode: 0o600 });
  for (let i = 0; i < 180 && !dead; i++) {
    if (await alive()) { await account(); return true; }
    await sleep(500);
  }
  throw new Stop(`El servidor no arrancó. Últimas líneas del registro:\n${tail(12)}`);
}
async function stop() {
  const p = pid();
  if (!p) { rmSync(PID, { force: true }); return false; }
  process.kill(p, 'SIGTERM');
  for (let i = 0; i < 40 && pid(); i++) await sleep(200);
  if (pid()) process.kill(p, 'SIGKILL');
  rmSync(PID, { force: true });
  if (TERMUX) quiet('termux-wake-unlock', []);
  return true;
}
const tail = (n) => { try { return readFileSync(LOG, 'utf8').trimEnd().split('\n').slice(-n).join('\n'); } catch { return '(sin registro)'; } };

// ── its API ──
let token = '';
async function api(method, path, body) {
  const r = await fetch(origin() + path, {
    method, signal: AbortSignal.timeout(60000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Stop(j.error?.message || `El servidor respondió ${r.status}.`), { status: r.status });
  return j;
}
// The panel's account is created here with a random password, so nobody else on the phone can claim it first.
async function account() {
  if (conf().clavePanel) return;
  const usuario = 'yo@reelforge.app', clavePanel = randomBytes(12).toString('base64url');
  try { token = (await api('POST', '/api/auth/setup', { email: usuario, password: clavePanel })).token; } catch (e) {
    throw e.status === 409 ? new Stop('Este servidor ya tiene una cuenta que no creó ReelForge. Usa el panel, o «reelforge quitar» para empezar de cero.') : e;
  }
  saveConf({ usuario, clavePanel });
}
async function login() {
  if (await start()) ok('Servidor encendido');
  await account();
  if (token) return;
  const c = conf();
  token = (await api('POST', '/api/auth/login', { email: c.usuario, password: c.clavePanel })).token;
}
const unifiedKey = async () => (await api('GET', '/api/settings/api-key')).apiKey;
const keys = async () => { const r = await api('GET', '/api/keys'); return Array.isArray(r) ? r : r.keys || []; };

// ── questions ──
let typed = null; // not a terminal (tests, scripts): one answer per line
function ask(text, { hidden = false } = {}) {
  return new Promise((res, rej) => {
    const inp = process.stdin;
    process.stdout.write(text);
    if (!inp.isTTY) {
      const take = () => { const l = typed.shift(); say(); if (l === undefined) rej(new Stop('Hace falta una terminal para responder.')); else res(l.trim()); };
      if (typed) return void take();
      let all = '';
      inp.setEncoding('utf8');
      inp.on('data', (d) => { all += d; });
      inp.on('end', () => { typed = all.trimEnd().split('\n'); take(); });
      return;
    }
    let buf = '';
    const done = (v, err) => { inp.off('data', on); inp.setRawMode(false); inp.pause(); say(); if (err) rej(err); else res(v); };
    const on = (d) => {
      for (const ch of String(d).replace(/\x1b\[[0-9;]*[A-Za-z~]/g, '')) {
        if (ch === '\r' || ch === '\n') return done(buf.trim());
        if (ch === '\x03' || ch === '\x04') return done('', new Stop('Cancelado.'));
        if (ch === '\x7f' || ch === '\b') { if (buf) { buf = buf.slice(0, -1); process.stdout.write('\b \b'); } continue; }
        if (ch < ' ') continue;
        buf += ch;
        process.stdout.write(hidden ? '•' : ch);
      }
    };
    inp.setEncoding('utf8');
    inp.setRawMode(true);
    inp.on('data', on);
    inp.resume();
  });
}
const yes = async (q) => /^s/i.test(await ask(`${q} (s/n): `));

// ── provider keys ──
const PROVIDERS = [
  ['google', 'Google Gemini', 'https://aistudio.google.com/apikey', '«Create API key» › copia la clave'],
  ['groq', 'Groq', 'https://console.groq.com/keys', '«Create API Key» › copia (empieza con gsk_)'],
  ['cerebras', 'Cerebras', 'https://cloud.cerebras.ai/platform', '«API Keys» › «Generate API Key» (empieza con csk-)'],
  ['mistral', 'Mistral', 'https://console.mistral.ai/api-keys', 'plan gratis «Experiment» › «Create new key»'],
  ['openrouter', 'OpenRouter', 'https://openrouter.ai/settings/keys', '«Create Key» (empieza con sk-or-)'],
  ['nvidia', 'NVIDIA NIM', 'https://build.nvidia.com/settings/api-keys', '«Generate API Key» (empieza con nvapi-)'],
];
const STATUS = { healthy: '✔ funciona', rate_limited: '✔ funciona (límite alcanzado por ahora)', invalid: '✖ la clave no es válida', error: '⚠ no se pudo comprobar', unknown: '… sin comprobar' };
const nameOf = (k) => (k.platform === 'custom' ? `Mi IA (${k.label || k.baseUrl || 'propia'})` : PROVIDERS.find((p) => p[0] === k.platform)?.[1] || k.platform);

async function addKey([id, name, url, how]) {
  say(`\n${bold(name)}: ${how}\n${color(36, url)}`);
  if (TERMUX && await yes('¿Abro esa página?')) openUrl(url);
  const key = await ask('Pega la clave (no se muestra; Enter sola = cancelar): ', { hidden: true });
  if (!key) return;
  const added = await api('POST', '/api/keys', { platform: id, key, label: 'ReelForge' });
  say('Comprobando…');
  const { status } = await api('POST', `/api/health/check/${added.id}`).catch(() => ({ status: 'error' }));
  if (status === 'invalid') {
    await api('DELETE', `/api/keys/${added.id}`);
    return warn(`${name} rechazó esa clave. No se guardó.`);
  }
  (status === 'error' ? warn : ok)(`${name} guardado · ${STATUS[status] || status}`);
}
async function addOwn() {
  say(`\n${bold('Mi propia IA')}: cualquier servidor compatible con OpenAI.\nEjemplos: http://127.0.0.1:11434/v1 (Ollama en este teléfono) · http://192.168.1.50:1234/v1 (LM Studio en tu PC)`);
  let baseUrl = await ask('Dirección: ');
  if (!baseUrl) return;
  if (!/^https?:\/\//i.test(baseUrl)) baseUrl = `http://${baseUrl}`;
  baseUrl = baseUrl.replace(/\/+$/, '');
  const apiKey = await ask('Clave (Enter si no usa): ', { hidden: true });
  let found = [];
  try {
    const r = await api('POST', '/api/keys/custom/discover-models', { baseUrl, apiKey });
    found = (r.models || []).map((m) => m.id || m.modelId || m).filter((x) => typeof x === 'string');
  } catch (e) { warn(e.message); }
  if (found.length) say(`Modelos: ${found.slice(0, 20).join(', ')}${found.length > 20 ? '…' : ''}`);
  const which = await ask(found.length ? 'Cuáles uso, separados por coma (Enter = todos): ' : 'Nombre del modelo: ');
  const models = which ? which.split(',').map((x) => x.trim()).filter(Boolean) : found.slice(0, 50);
  if (!models.length) return warn('Sin modelo no se puede guardar.');
  await api('POST', '/api/keys/custom', { baseUrl, apiKey, models, label: new URL(baseUrl).host });
  ok(`Guardada con ${models.length} modelo${models.length > 1 ? 's' : ''}.`);
}

async function keysMenu() {
  await login();
  for (;;) {
    const list = await keys();
    say(`\n${bold('Claves de tu servidor')} (se guardan cifradas en este teléfono)`);
    if (list.length) list.forEach((k) => say(`  · ${nameOf(k)}  ${STATUS[k.status] || k.status || ''}`));
    else say('  todavía no hay ninguna');
    say('\nAgregar:');
    PROVIDERS.forEach((p, i) => say(`  ${i + 1}) ${p[1]}${i < 2 ? ' · gratis, de las más fáciles' : ''}`));
    say('  7) Mi propia IA (Ollama, LM Studio u otra dirección)\n  8) Activar servicios que no piden clave\n  9) Quitar una clave\n  0) Listo');
    say(color(2, 'Claude y ChatGPT se conectan directo en la app: Ajustes › Claude o ChatGPT.'));
    const n = await ask('Número: ');
    if (n === '0' || n === '') return;
    try {
      if (PROVIDERS[n - 1]) await addKey(PROVIDERS[n - 1]);
      else if (n === '7') await addOwn();
      else if (n === '8') {
        warn('Son servicios gratuitos de terceros: reciben el texto que generes. No les mandes nada privado.');
        if (await yes('¿Activarlos?')) { await api('POST', '/api/keys/keyless-available/enable'); ok('Activados.'); }
      } else if (n === '9') {
        list.forEach((k, i) => say(`  ${i + 1}) ${nameOf(k)}`));
        const k = list[Number(await ask('Cuál quito: ')) - 1];
        if (k) { await api('DELETE', `/api/keys/${k.id}`); ok('Quitada.'); }
      } else warn('Escribe un número de la lista.');
    } catch (e) {
      if (!(e instanceof Stop) || /terminal|Cancelado/.test(e.message)) throw e;
      warn(e.message);
    }
  }
}

// ── connection with the app ──
async function connect() {
  await login();
  const key = await unifiedKey();
  say(`\n${bold('Datos para la app o la página web')} (Ajustes › Servidor en este teléfono)`);
  say(`  Dirección: ${color(36, `127.0.0.1:${port()}`)}\n  Clave:     ${color(36, key)}`);
  say(color(2, '  Esa clave es sólo de este servidor. No la compartas.'));
  if (!TERMUX) return;
  // Sent to ReelForge by its exact name: no other app can receive the key. The app asks before using it.
  const uri = `reelforge://conectar?h=127.0.0.1:${port()}&k=${encodeURIComponent(key)}`;
  const r = has('am') ? spawnSync('am', ['start', '-a', 'android.intent.action.VIEW', '-n', ANDROID_APP, '-d', uri], { encoding: 'utf8', timeout: 20000 }) : { status: 1 };
  if (r.status === 0 && !/error/i.test(`${r.stdout}${r.stderr}`)) ok('Abriendo ReelForge: toca «Conectar» en la app.');
  else say(`  ¿Aún no tienes la app? Descarga el APK en https://github.com/humanx123/reelforge-mobile/releases/latest\n  o usa la página ${WEB}/reelforge-mobile/ en Chrome. Después ejecuta: reelforge conectar`);
}

async function test() {
  await login();
  say('Preguntando a tu IA…');
  const t = Date.now();
  const r = await fetch(`${origin()}/v1/chat/completions`, {
    method: 'POST', signal: AbortSignal.timeout(90000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await unifiedKey()}` },
    body: JSON.stringify({ model: 'auto', messages: [{ role: 'user', content: 'Responde solo: OK' }] }),
  });
  const j = await r.json().catch(() => ({}));
  const text = j.choices?.[0]?.message?.content;
  if (!r.ok || !text) throw new Stop(`No respondió (${r.status}): ${j.error?.message || 'sin texto'}\nRevisa tus claves con: reelforge claves`);
  ok(`Responde en ${((Date.now() - t) / 1000).toFixed(1)} s: «${text.trim().slice(0, 40)}»`);
}

async function status() {
  const on = pid() && await alive();
  say(`${bold('Servidor ReelForge')} · FreeLLMAPI ${version()}`);
  say(on ? color(32, `● Encendido en 127.0.0.1:${port()}${conf().red ? ' (y en tu Wi-Fi)' : ''}`) : '○ Apagado · enciéndelo con: reelforge iniciar');
  if (!on) return;
  await login();
  const l = await keys();
  say(`Claves: ${l.length ? l.map(nameOf).join(', ') : 'ninguna · agrégalas con: reelforge claves'}`);
}

function addresses() {
  try { return Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address); } catch { return []; }
}
async function network(v) {
  if (!/^(si|sí|no)$/i.test(v || '')) throw new Stop('Usa: reelforge red si  ·  reelforge red no');
  const red = !/^no$/i.test(v);
  saveConf({ red });
  await stop();
  await start();
  if (!red) return ok('Sólo este teléfono puede usar el servidor.');
  warn('Los aparatos de tu Wi-Fi ya pueden llegar al servidor (con su clave). Úsalo sólo en redes de confianza.');
  const a = addresses();
  say(a.length ? a.map((x) => `  http://${x}:${port()}/v1`).join('\n') : `  La IP está en Ajustes › Wi-Fi del teléfono; el puerto es ${port()}.`);
}

function autostart(v) {
  const f = join(homedir(), '.termux', 'boot', 'reelforge');
  if (/^no$/i.test(v || '')) { rmSync(f, { force: true }); return ok('Ya no arranca con el teléfono.'); }
  if (!TERMUX) throw new Stop('Esto es sólo para Termux.');
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, `#!${PREFIX}/bin/sh\n${PREFIX}/bin/reelforge iniciar\n`);
  chmodSync(f, 0o700);
  ok('Listo. Instala también «Termux:Boot» desde F-Droid y ábrelo una vez: https://f-droid.org/packages/com.termux.boot/');
}

async function panel() {
  await login();
  const c = conf();
  say(`Panel: ${color(36, origin())}\n  Usuario:    ${c.usuario}\n  Contraseña: ${c.clavePanel}`);
  if (process.stdin.isTTY) await ask('\nCópialos y pulsa Enter para abrirlo en el navegador: ');
  openUrl(origin());
}

async function remove() {
  warn('Se borran el servidor y todas las claves guardadas en él. No se puede deshacer.');
  if ((await ask('Escribe BORRAR para continuar: ')) !== 'BORRAR') return say('No se borró nada.');
  await stop();
  const bin = TERMUX ? join(PREFIX, 'bin') : join(homedir(), '.local', 'bin');
  for (const f of [BASE, join(bin, 'reelforge'), join(homedir(), '.termux', 'boot', 'reelforge')]) rmSync(f, { recursive: true, force: true });
  ok('Servidor quitado.');
}

function update() {
  const r = spawnSync('bash', ['-c', `set -o pipefail; curl -fsSL ${INSTALL} | bash -s -- --sin-asistente`], { stdio: 'inherit' });
  if (r.status) throw new Stop('No se pudo actualizar.');
}

async function wizard() {
  if (await start()) ok('Servidor encendido'); else ok('El servidor ya estaba encendido');
  await login();
  if (!(await keys()).length) await keysMenu();
  if ((await keys()).length) await test().catch((e) => warn(e.message));
  await connect();
  say(`\nPara volver a encenderlo otro día: ${bold('reelforge iniciar')}   ·   todas las opciones: ${bold('reelforge ayuda')}`);
}

const HELP = `${bold('reelforge')} — tu servidor de IA en el teléfono

  reelforge            enciende, pide claves si faltan y conecta la app
  reelforge iniciar    enciende el servidor
  reelforge detener    lo apaga
  reelforge estado     muestra si está encendido y qué claves tiene
  reelforge claves     agrega o quita claves, o conecta tu propia IA
  reelforge conectar   conecta la app y muestra la dirección y la clave
  reelforge probar     comprueba que la IA responde
  reelforge panel      abre el panel completo de FreeLLMAPI
  reelforge red si|no  deja (o no) que lo usen otros aparatos de tu Wi-Fi
  reelforge autoinicio arranca solo al encender el teléfono (Termux:Boot)
  reelforge registro   últimas líneas del registro
  reelforge actualizar instala la versión nueva
  reelforge quitar     borra el servidor y sus claves`;

const COMMANDS = {
  asistente: wizard,
  iniciar: async () => ok(`${await start() ? 'Servidor encendido' : 'Ya estaba encendido'} en 127.0.0.1:${port()}`),
  detener: async () => ok(await stop() ? 'Servidor apagado' : 'Ya estaba apagado'),
  reiniciar: async () => { await stop(); await start(); ok('Servidor reiniciado'); },
  estado: status, claves: keysMenu, conectar: connect, probar: test, panel, red: network, autoinicio: autostart,
  registro: () => say(tail(60)), actualizar: update, quitar: remove, ayuda: () => say(HELP), help: () => say(HELP),
};
const [cmd = 'asistente', ...args] = process.argv.slice(2);
const name = cmd.replace(/^-+/, '');
try {
  if (!Object.hasOwn(COMMANDS, name)) throw new Stop(`No conozco «${cmd}».\n\n${HELP}`);
  await COMMANDS[name](...args);
  process.exit(0);
} catch (e) {
  console.error(color(31, `✖ ${e instanceof Stop ? e.message : e.stack || e}`));
  process.exit(1);
}
