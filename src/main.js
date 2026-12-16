import './style.css';
import { registerPlugin } from '@capacitor/core';
import * as ST from './store.js';
import * as LLM from './llm.js';
import * as SC from './scenes.js';
import { SKILLS, STAGES, isOn, enabledSkills, SKILLS_BATCH } from './skills.js';
import { ICON_NAMES } from './icons.js';
import { LOOKS } from './looks.js';
import { drawFrame, THEMES, W, H } from './renderer.js';
import { direct, PLACES, ACTIONS, SHOTS, CUTS, PAIRS } from './director.js';
import { exportMp4, canExport } from './exporter.js';
import * as CL from './cloud.js';
import * as DR from './direct.js';
import { space } from './net.js';
import * as PR from './pair.js';
import * as NT from './notify.js';
import * as CH from './channels.js';
import { scanQr } from './qr.js';
import * as EN from './enhance.js';
import * as PV from './pcvoice.js';
import * as EL from './eleven.js';
import * as SY from './sync.js';
import * as OP from './options.js';
import { recordOverVideo } from './recorder.js';
import { PALETTES, PROP_NAMES, PROPS } from './props.js';
import { TEMPLATES, FX, autoArt, fillArt, paletteOf } from './illus.js';
import { paintSvg } from './svg.js';
import * as MU from './music.js';
import * as BI from './biblio.js';

// The illustrated reels are lettered with a font that travels with the app; a canvas only uses it once it is loaded.
const fonts = Promise.all([800, 900].map((w) => document.fonts.load(`${w} 60px Nunito`, 'Aáñ1'))).catch(() => {});

// ── tiny DOM helper ──
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
const $app = document.getElementById('app');
const native = () => !!window.Capacitor?.isNativePlatform?.();

function toast(msg, kind = '') {
  const t = h('div', { class: `toast ${kind}` }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'err' ? 5200 : 2600);
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ── state ──
const S = { session: null, data: null, busy: false, prefill: null };
const cfg = () => ({ ...LLM.DEFAULT_SETTINGS, ...(S.data?.settings || {}) });
const save = () => ST.saveData(S.session, S.data);
const project = (id) => S.data.projects.find((p) => p.id === id);

// The waiting screen: a ring with the percentage (real when the task reports it, estimated from its steps otherwise)
// and an ✕ that cancels. Tasks get the cancel signal as `log.signal`; a task that ignores it is simply abandoned.
async function busy(label, fn, logEl) {
  if (S.busy) return toast('Espera a que termine la tarea en curso.');
  S.busy = true;
  const ctl = new AbortController();
  const R = 52, C = 2 * Math.PI * R;
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120'); svg.setAttribute('class', 'ring');
  svg.innerHTML = `<circle cx="60" cy="60" r="${R}" class="track"/><circle cx="60" cy="60" r="${R}" class="arc" stroke-dasharray="${C}" stroke-dashoffset="${C}"/>`;
  const pct = h('b', { class: 'pct' }, '0 %');
  const close = h('button', { class: 'busyx', 'aria-label': 'Cancelar', title: 'Cancelar', onclick: () => { if (ctl.signal.aborted) return; ctl.abort(new Error('Cancelado.')); close.disabled = true; ov.querySelector('.stage').textContent = 'Cancelando…'; } }, '✕');
  const ov = h('div', { class: 'busy', role: 'dialog', 'aria-live': 'polite' }, close, h('div', { class: 'ringbox' }, svg, pct), h('b', {}, label), h('span', { class: 'stage' }, ''), h('small', {}, ''));
  document.body.append(ov);
  let shown = 0, real = false, steps = 0;
  const set = (x) => { shown = Math.max(shown, Math.min(0.99, x)); svg.lastChild.setAttribute('stroke-dashoffset', String(C * (1 - shown))); pct.textContent = `${Math.round(shown * 100)} %`; };
  // Without real numbers the ring creeps towards 90 % and each new step of the task pushes it forward.
  const tick = setInterval(() => { if (!real) set(shown + (0.9 - shown) * 0.012); }, 250);
  const log = (m) => {
    m = String(m);
    const n = m.match(/(\d{1,3}(?:[.,]\d+)?)\s*%/);
    if (n) { real = true; set(Number(n[1].replace(',', '.')) / 100); } else if (!real) { steps++; set(shown + (0.9 - shown) * 0.18); }
    ov.querySelector(m.startsWith('Pensando con') ? 'small' : '.stage').textContent = m;
    if (logEl) logEl.textContent = m;
  };
  log.signal = ctl.signal;
  log.progress = (x) => { real = true; set(x); };
  const cancelled = new Promise((_, rej) => ctl.signal.addEventListener('abort', () => rej(ctl.signal.reason), { once: true }));
  cancelled.catch(() => {});
  try { return await Promise.race([fn(log, ctl.signal), cancelled]); }
  catch (e) { if (ctl.signal.aborted) toast('Tarea cancelada.'); else toast(e.message || String(e), 'err'); return undefined; }
  finally { clearInterval(tick); ov.remove(); S.busy = false; }
}

// ── router ──
function go(hash) { location.hash = hash; }
window.addEventListener('hashchange', route);

async function boot() {
  const s = await ST.restore().catch(() => null);
  if (s) {
    try { S.session = s; S.data = await ST.loadData(s); } catch { S.session = null; await ST.logout(); }
  }
  NT.onTap(go);
  route();
  listenLinks();
  if (S.data) {
    const due = S.data.projects.filter((p) => p.schedule?.at && !p.published && p.schedule.at <= Date.now());
    if (due.length) toast(`📣 Tienes ${due.length} reel${due.length > 1 ? 's' : ''} programado${due.length > 1 ? 's' : ''} para publicar. Míralos en Producción.`);
  }
}

function route() {
  if (!S.session) return authView();
  const [view, id, tab] = location.hash.replace(/^#\/?/, '').split('/');
  if (view === 'p' && project(id)) return shell('proyectos', projectView(project(id), tab || 'guion'));
  if (view === 'proyectos' || view === 'produccion') return shell('produccion', productionView(id));
  if (view === 'canales') return shell('canales', channelsView(id));
  if (view === 'skills') return shell('skills', skillsView());
  if (view === 'ajustes') {
    const sub = { nube: cloudView, voz: elevenView, pc: pcView, telefono: phoneView, directo: directView, manual: manualView, guia: guideView }[id];
    return shell('ajustes', sub ? sub() : settingsView());
  }
  return shell('crear', createView());
}

const engineName = (c) => {
  const d = DR.directOf(c.baseUrl);
  return d ? `✳ ${DR.DIRECT[d].label}` : CL.isCloud(c.baseUrl) ? '☁ Mi servidor' : c.pc ? '💻 Mi PC' : c.phone ? '📱 Este teléfono' : 'FreeLLMAPI';
};

function shell(active, content) {
  const nav = [['crear', '＋', 'Crear'], ['produccion', '▦', 'Producción'], ['canales', '◎', 'Canales'], ['skills', '✦', 'Skills'], ['ajustes', '⚙', 'Ajustes']];
  const c = cfg();
  const engine = c.baseUrl ? `${engineName(c)} · ${LLM.POWERS[c.power]?.label}` : 'Conecta el motor';
  $app.replaceChildren(
    h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('span', { class: 'dot' }), 'ReelForge'),
      h('button', { class: `engine ${c.baseUrl ? 'ok' : 'no'}`, onclick: () => go('#/ajustes') }, engine)),
    h('main', { class: 'view' }, content),
    h('nav', { class: 'tabs' }, nav.map(([id, ic, label]) =>
      h('button', { class: active === id ? 'on' : '', onclick: () => go(`#/${id}`) }, h('i', {}, ic), h('span', {}, label)))));
  window.scrollTo(0, 0);
}

// ── `reelforge conectar` in Termux opens the app with the address and key of the phone's server ──
let pendingLink = null;
async function listenLinks() {
  if (!native()) return;
  const { App } = await import('@capacitor/app');
  const take = (url) => { const l = PR.parseConnect(url); if (l) { pendingLink = l; offerLink(); } };
  await App.addListener('appUrlOpen', (e) => take(e.url));
  const first = await App.getLaunchUrl().catch(() => null);
  if (first?.url) take(first.url);
}
// Any app can open this one, so nothing changes until the person accepts.
async function offerLink() {
  if (!S.session || !pendingLink) return; // after signing in it is offered again
  const l = pendingLink; pendingLink = null;
  if (cfg().baseUrl === `http://${l.host}/v1` && cfg().apiKey === l.key) { toast('✔ El servidor de este teléfono ya está conectado'); return; }
  if (!confirm(`¿Usar el servidor de IA de este teléfono (${l.host}) como motor?\n\nAcepta sólo si acabas de ejecutar «reelforge» en Termux.`)) return;
  const r = await busy('Conectando con tu servidor…', () => connectIp(l.host, l.key));
  if (r) { toast('✔ Conectado al servidor de este teléfono'); go('#/ajustes'); route(); }
}

// ── auth ──
const isEmail = (x) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(String(x || '').trim());

// The personal cloud server is created (or found again) from the account's email and password.
async function linkCloud(email, password, { quiet = false } = {}) {
  const run = async (log) => {
    log?.('Generando tu dirección y tu clave…');
    const cl = await CL.provision(email, password);
    const st = { ...S.data.settings, cloud: cl };
    if (!st.baseUrl) Object.assign(st, { baseUrl: cl.baseUrl, apiKey: cl.apiKey, model: 'auto' });
    S.data.settings = st;
    await save();
    return cl;
  };
  if (quiet) { try { return await run(); } catch { return null; } }
  return busy('Creando tu servidor personal…', run);
}

async function authView() {
  const users = await ST.listUsers();
  let mode = users.length ? 'login' : 'register';
  const name = h('input', { type: 'email', placeholder: 'Tu correo', autocomplete: 'email', autocapitalize: 'none', inputmode: 'email', value: users[0] || '' });
  const pass = h('input', { type: 'password', placeholder: 'Contraseña (mín. 8)', autocomplete: 'current-password' });
  const btn = h('button', { class: 'primary big' });
  const sw = h('button', { class: 'link' });
  const paint = () => {
    btn.textContent = mode === 'login' ? 'Entrar' : 'Crear cuenta y mi servidor';
    sw.textContent = mode === 'login' ? '¿Nuevo? Crea tu cuenta' : 'Ya tengo cuenta';
    pass.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  };
  sw.onclick = () => { mode = mode === 'login' ? 'register' : 'login'; paint(); };
  const submit = async () => {
    const email = name.value.trim().toLowerCase(), pw = pass.value;
    try {
      S.session = mode === 'login' ? await ST.login(email, pw) : await ST.register(email, pw);
      S.data = await ST.loadData(S.session);
    } catch (e) { return toast(e.message, 'err'); }
    if (!S.data.settings?.cloud && isEmail(email)) await linkCloud(email, pw, { quiet: mode === 'login' });
    go(!S.data.settings?.baseUrl ? '#/ajustes' : S.data.settings?.cloud && !S.data.settings.cloud.fed ? '#/ajustes/nube' : '#/crear');
    route();
    offerLink();
  };
  btn.onclick = submit;
  pass.onkeydown = (e) => { if (e.key === 'Enter') submit(); }; // returning false would cancel every other key
  paint();
  $app.replaceChildren(h('div', { class: 'auth' },
    h('div', { class: 'logo' }, h('span', { class: 'dot big' }), h('h1', {}, 'ReelForge'), h('p', {}, 'Shorts y Reels animados con tu propio servidor de IA')),
    h('div', { class: 'card' }, name, pass, btn, sw),
    users.length ? h('div', { class: 'chips' }, users.map((u) => h('button', { class: 'chip', onclick: () => { name.value = u; mode = 'login'; paint(); pass.focus(); } }, u))) : null,
    h('p', { class: 'fine' }, 'Con tu correo se crea tu servidor personal de IA (dirección y clave propias). Tu contraseña nunca sale del teléfono; tus videos, imágenes y proyectos se guardan cifrados sólo aquí.')));
}

// ── options of the reel: duration, style, animations and shots ──
// What was chosen last is remembered for the next reel.
// Choices saved before 1.8 have no palette: those people start with the illustrated animation, as new ones do.
const lastOptions = () => { const c = S.data.settings.create; return OP.cleanOptions({ look: S.data.settings.look, ...c, ...(!c?.pal && { motion: 'ilustrado' }) }); };
const DEMO = { id: 'muestra', title: 'Muestra', hook: 'Tu cerebro se limpia cuando duermes', script: '', cta: '', voiceDur: 0,
  board: [{ kind: 'hook', text: 'Tu cerebro se limpia cuando duermes', keyword: 'cerebro', headline: 'Tu cerebro', icon: 'brain', mood: 'asombro', items: [], place: 'estudio', action: 'late', shots: ['dolly'] }] };
let demoLooks = { theme: '', by: {} };
// Small frames of every style, drawn once by the real renderer and reused while the app is open.
function demoStrip(theme, onPick) {
  if (demoLooks.theme !== theme) demoLooks = { theme, by: {} };
  const box = h('div', { class: 'looks' }, h('button', { class: 'look', type: 'button', 'data-look': 'auto', onclick: () => onPick('auto') }, h('div', { class: 'lookai' }, '✨'), h('span', {}, 'La IA elige')));
  const proj = { ...DEMO, times: [{ text: DEMO.hook, start: 0, end: 1.7 }] };
  let big = null;
  const jobs = [];
  for (const [id, L] of Object.entries(LOOKS)) {
    const cv = h('canvas', { width: 162, height: 288 });
    box.append(h('button', { class: 'look', type: 'button', 'data-look': id, onclick: () => onPick(id) }, cv, h('span', {}, L.name)));
    const put = () => cv.getContext('2d').drawImage(demoLooks.by[id], 0, 0);
    if (demoLooks.by[id]) { put(); continue; }
    jobs.push(() => {
      big ||= h('canvas', { width: W / 2, height: H / 2 });
      const bx = big.getContext('2d');
      bx.setTransform(0.5, 0, 0, 0.5, 0, 0);
      drawFrame(bx, proj, 1.3, { look: id, theme, power: 'alta' });
      const keep = h('canvas', { width: 162, height: 288 });
      keep.getContext('2d').drawImage(big, 0, 0, 162, 288);
      demoLooks.by[id] = keep; put();
    });
  }
  const next = () => { if (!jobs.length || demoLooks.theme !== theme) return; jobs.shift()(); requestAnimationFrame(next); };
  requestAnimationFrame(next);
  return box;
}

// `change(o)` receives the new options every time something is touched.
function optionsPanel(start, change) {
  let o = OP.cleanOptions(start), custom = !OP.SECONDS.includes(o.seconds), strip = null, stripTheme = '', open = false;
  const root = h('div', { class: 'opts' });
  const drawn = () => o.motion === 'ilustrado';
  const theme = () => o.theme || cfg().theme;
  const set = (x) => { o = OP.cleanOptions({ ...o, ...x }); change(o); paint(); };
  const chip = (label, on, click, extra = {}) => h('button', { class: `chip ${on ? 'on' : ''} ${extra.class || ''}`, type: 'button', 'aria-pressed': on ? 'true' : 'false', style: extra.style, onclick: click }, label);
  const many = (key, table, all = 'La IA decide') => h('div', { class: 'chips' }, chip(all, !o[key].length, () => set({ [key]: [] })),
    Object.entries(table).map(([k, v]) => chip(v.name ? `${v.icon} ${v.name}` : v, o[key].includes(k), () => set({ [key]: o[key].includes(k) ? o[key].filter((x) => x !== k) : [...o[key], k] }))));
  function paint() {
    const b = OP.budget(o);
    if (!drawn() && (!strip || stripTheme !== theme())) { stripTheme = theme(); const at = strip?.scrollLeft || 0; strip = demoStrip(stripTheme, (look) => set({ look })); requestAnimationFrame(() => { strip.scrollLeft = at; }); }
    const at = strip?.scrollLeft || 0;
    strip?.querySelectorAll('.look').forEach((x) => { const on = x.dataset.look === o.look; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    const secs = custom ? h('input', { class: 'secs', type: 'number', inputmode: 'numeric', min: OP.MIN_SECONDS, max: OP.MAX_SECONDS, value: o.seconds, 'aria-label': 'Duración en segundos', onchange: (e) => set({ seconds: e.target.value }) }) : null;
    const kids = [
      h('label', {}, 'Duración'),
      h('div', { class: 'chips' }, OP.SECONDS.map((s) => chip(`${s} s`, !custom && o.seconds === s, () => { custom = false; set({ seconds: s }); })),
        chip('Otra', custom, () => { custom = true; paint(); root.querySelector('.secs')?.select(); })),
      secs ? h('div', { class: 'secsrow' }, secs, h('span', { class: 'fine' }, `segundos, de ${OP.MIN_SECONDS} a ${OP.MAX_SECONDS}`)) : null,
      h('label', {}, 'Ritmo'),
      h('div', { class: 'chips' }, Object.entries(OP.PACES).map(([k, v]) => chip(v.name, o.pace === k, () => set({ pace: k })))),
      h('p', { class: 'fine' }, `${OP.PACES[o.pace].hint}: unas ${b.words} palabras en ${b.body + 2} escenas.`),
      h('label', {}, 'Cómo se anima'),
      h('div', { class: 'chips' }, Object.entries(OP.MOTIONS).map(([k, v]) => chip(v, o.motion === k, () => set({ motion: k })))),
      h('p', { class: 'fine' }, { ilustrado: 'Dibujos grandes que actúan cada frase, con titular y metáforas propias de tu tema. La mejor calidad.', cine: 'Personajes en escenarios 3D, con cámara en movimiento.', simple: 'Iconos planos, sin cámara. Lo más ligero para el teléfono.' }[o.motion]),
      drawn() ? [h('label', {}, 'Colores'), h('div', { class: 'chips' }, chip('✨ La IA elige', o.pal === 'auto', () => set({ pal: 'auto' })), Object.entries(PALETTES).map(([id, x]) => chip(x.name, o.pal === id, () => set({ pal: id }), { class: 'theme', style: `--c:${x.stops[0]}` })))]
        : [h('label', {}, `Estilo visual · ${o.look === 'auto' ? 'la IA elige el que va mejor con tu tema' : LOOKS[o.look].name}`), strip,
          o.look === 'auto' || LOOKS[o.look].p ? null : [h('label', {}, 'Color'), h('div', { class: 'chips' }, Object.entries(THEMES).map(([id, th]) => chip(th.name, theme() === id, () => set({ theme: id }), { class: 'theme', style: `--c:${th.accent}` })))]],
      h('label', {}, 'Tipos de animación · elige una o varias'), many('anims', OP.ANIMS),
      o.motion !== 'cine' ? null : h('details', { open, ontoggle: (e) => { open = e.target.open; } }, h('summary', {}, `Tomas, lugares y cortes · ${[o.shots, o.places, o.cuts].some((x) => x.length) ? 'a tu gusto' : 'la IA decide'}`),
        h('label', {}, 'Tomas de cámara'), many('shots', SHOTS), h('label', {}, 'Lugares'), many('places', PLACES), h('label', {}, 'Cortes entre escenas'), many('cuts', CUTS))];
    root.replaceChildren(...kids.flat(Infinity).filter(Boolean));
    if (strip) strip.scrollLeft = at;
  }
  paint();
  requestAnimationFrame(() => strip?.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }));
  return root;
}

// Style, colour and camera are seen at once; the rest is used the next time the AI writes or plans.
function applyOptions(p, o) {
  const before = p.opts && OP.cleanOptions(p.opts);
  p.opts = o;
  if (o.look !== 'auto' && o.look !== before?.look) p.look = o.look;
  if (o.theme) p.theme = o.theme;
  setKind(p, o.motion);
}
// Reels from before 1.8 carry no kind: they are «Cine».
const setKind = (p, m) => { if (m === 'cine') delete p.motion; else p.motion = m; };
const kindOf = (p) => p.motion || 'cine';
const optionsOf = (p) => OP.cleanOptions(p.opts || { ...lastOptions(), look: lookOf(p), theme: themeOf(p), motion: p.motion, seconds: Math.round(SC.scriptSeconds(p)) });
function projectOptions(p, hint) {
  const title = h('summary', {}), say = () => { title.textContent = `Opciones del video · ${OP.summary(optionsOf(p))}`; };
  let touched = false;
  say();
  return h('details', { class: 'card popts', ontoggle: (e) => { if (e.target === e.currentTarget && !e.target.open && touched) route(); } }, title, h('p', { class: 'fine' }, hint),
    optionsPanel(optionsOf(p), (o) => { touched = true; applyOptions(p, o); say(); save(); document.querySelectorAll('canvas.pv').forEach((x) => x.redraw?.()); }));
}

// ── create ──
function createView() {
  const pre = S.prefill; S.prefill = null;
  const topic = h('textarea', { rows: 3, placeholder: 'Ej.: Encontraron microplásticos en testículos humanos y caninos', value: pre?.topic || '' });
  const source = h('textarea', { rows: 4, placeholder: 'Opcional: pega la noticia, el resumen del estudio o tus notas. La IA no inventará nada fuera de esto.', value: pre?.source || '' });
  const fileBtn = h('button', { class: 'ghost small', onclick: async () => {
    const f = await pickFile('.txt,.md,.srt,.vtt,.csv,.json,.html,text/*');
    if (!f) return;
    if (f.size > 400000) return toast('El archivo es muy grande: usa uno de texto de menos de 400 KB.', 'err');
    let t = await f.text();
    if (/\.html?$/i.test(f.name)) t = new DOMParser().parseFromString(t, 'text/html').body.innerText;
    if (/\.(srt|vtt)$/i.test(f.name)) t = t.replace(/^\d+\s*$|^[\d:.,]+ --> .*$|^WEBVTT.*$/gm, '').replace(/\n{2,}/g, '\n');
    source.value = (source.value ? `${source.value}\n\n` : '') + t.trim().slice(0, 12000);
    det.open = true; toast(`Fuente cargada: ${f.name}`);
  } }, '📄 Abrir archivo del teléfono');
  const det = h('details', { open: !!pre?.source }, h('summary', {}, 'Fuente o notas'), source, fileBtn);
  let options = lastOptions();
  const panel = optionsPanel(options, (o) => { options = o; S.data.settings.create = o; save(); });
  const create = async (c, log) => {
    const text = { topic: topic.value.trim(), source: source.value.trim() };
    const p = await SC.writeScript(c, text.topic, { source: text.source, options, log });
    const refs = (S.biblio?.chosen || []).map((r) => ({ title: r.title, authors: r.authors.slice(0, 6), year: r.year, journal: r.journal, doi: r.doi, url: r.url, short: BI.shortRef(r), use: true }));
    return { id: uid(), created: Date.now(), ...text, ...p, ...(refs.length && { refs }), ...(options.theme && { theme: options.theme }), ...(options.motion !== 'cine' && { motion: options.motion }), board: null, hooks: [], publish: null, voiceDur: 0 };
  };
  const go1 = async () => {
    if (!topic.value.trim()) return toast('Escribe el tema del video.');
    const c = cfg();
    const proj = await busy('Escribiendo el guion…', (log) => create(c, log));
    if (!proj) return;
    S.data.projects.unshift(proj);
    await save();
    go(`#/p/${proj.id}/guion`);
  };
  const auto = async () => {
    if (!topic.value.trim()) return toast('Escribe el tema del video.');
    const c = cfg();
    const id = await busy('Creando el reel completo…', async (log) => {
      const proj = await create(c, log);
      log('Guion listo. Planeando escenas…');
      proj.board = await SC.planScenes(c, proj, { log, signal: log.signal });
      proj.score = await MU.composeMusic(c, proj, { log, signal: log.signal });
      if (isOn(c, 'publicar-redes')) { log('Escribiendo los textos para redes…'); proj.publish = await SC.publishTexts(c, proj, { log, signal: log.signal }).catch(() => null); }
      S.data.projects.unshift(proj);
      await save();
      return proj.id;
    });
    if (id) go(`#/p/${id}/video`);
  };
  const recent = S.data.projects.slice(0, 3);
  return h('section', {},
    h('h2', {}, 'Nuevo reel'),
    biblioChat(topic, source, det),
    h('div', { class: 'card' }, h('label', {}, 'Tema'), topic, det),
    h('div', { class: 'card' }, h('h3', {}, 'Cómo será tu video'), panel,
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: go1 }, 'Escribir guion'), h('button', { class: 'ghost', onclick: auto }, '⚡ Todo automático'))),
    !cfg().baseUrl ? h('div', { class: 'note warn' }, 'Primero conecta tu motor de IA en ', h('a', { href: '#/ajustes' }, 'Ajustes › Conectar motor'), '.') : null,
    recent.length ? h('div', {}, h('h3', {}, 'Recientes'), recent.map(projectCard), h('button', { class: 'link', onclick: () => go('#/produccion') }, 'Ver toda la producción ›')) : null);
}

// ── research chat: real papers from OpenAlex, PubMed and Crossref, answered by the AI citing only those ──
function biblioChat(topic, source, det) {
  const B = (S.biblio ||= { msgs: [], chosen: [] });
  const box = h('div', { class: 'bchat', 'aria-live': 'polite' });
  const ask = h('textarea', { rows: 2, placeholder: 'Ej.: ¿Qué estudios hay sobre microplásticos en tejido humano?', maxlength: 400 });
  const picked = h('div', { class: 'bpicked' });
  const isChosen = (r) => B.chosen.some((x) => (x.doi && x.doi === r.doi) || x.title === r.title);
  const toggle = (r) => { if (isChosen(r)) B.chosen = B.chosen.filter((x) => !((x.doi && x.doi === r.doi) || x.title === r.title)); else B.chosen.push(r); paint(); };
  const refCard = (r, i) => h('div', { class: `bref ${isChosen(r) ? 'on' : ''}` },
    h('b', {}, `[${i + 1}] ${r.title}`),
    h('small', {}, [BI.shortRef(r), r.cites ? `${r.cites} citas` : '', r.src].filter(Boolean).join(' · ')),
    r.abstract ? h('details', {}, h('summary', {}, 'Resumen'), h('p', { class: 'fine' }, r.abstract)) : null,
    h('div', { class: 'sh' },
      h('button', { class: `${isChosen(r) ? 'primary' : 'ghost'} small`, onclick: () => toggle(r) }, isChosen(r) ? '✓ En mis fuentes' : '＋ Usar'),
      r.url ? h('a', { class: 'link', href: r.doi ? `https://doi.org/${r.doi}` : r.url, target: '_blank', rel: 'noopener' }, r.doi ? `doi:${r.doi}` : 'Abrir') : null));
  const paint = () => {
    box.replaceChildren(...(B.msgs.length ? B.msgs.map((m) => m.who === 'yo'
      ? h('div', { class: 'bmsg yo' }, m.text)
      : h('div', { class: 'bmsg ia' }, m.text ? h('p', {}, m.text) : null, m.refs?.length ? m.refs.map(refCard) : h('p', { class: 'fine' }, 'No encontré artículos para eso. Prueba con otras palabras.')))
      : [h('p', { class: 'fine' }, 'Pregunta por un tema y te muestro artículos reales (con DOI) para construir el guion. Marca los que quieras usar.')]));
    picked.replaceChildren(B.chosen.length ? h('div', { class: 'sh' },
      h('span', { class: 'fine' }, `${B.chosen.length} fuente${B.chosen.length > 1 ? 's' : ''} elegida${B.chosen.length > 1 ? 's' : ''}`),
      h('button', { class: 'primary small', onclick: useChosen }, '↓ Pasar a Fuente o notas'),
      h('button', { class: 'link', onclick: () => { B.chosen = []; paint(); } }, 'Quitar')) : '');
    box.scrollTop = box.scrollHeight;
  };
  const useChosen = () => {
    const lines = B.chosen.map((r, i) => `[${i + 1}] ${BI.fullRef(r)}${r.abstract ? `\nResumen: ${r.abstract.slice(0, 900)}` : ''}`);
    const lastAnswer = [...B.msgs].reverse().find((m) => m.who === 'ia' && m.text)?.text;
    const block = `Referencias reales (usa solo estos datos y cita la fuente en pantalla):\n${lines.join('\n\n')}${lastAnswer ? `\n\nNotas de la búsqueda:\n${lastAnswer}` : ''}`;
    source.value = (source.value.trim() ? `${source.value.trim()}\n\n` : '') + block;
    source.value = source.value.slice(0, 16000);
    if (!topic.value.trim()) topic.value = B.msgs.find((m) => m.who === 'yo')?.text || '';
    det.open = true; toast('Fuentes pasadas a «Fuente o notas».');
    det.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const send = async () => {
    const q = ask.value.trim();
    if (!q) return toast('Escribe qué quieres investigar.');
    const c = cfg();
    const res = await busy('Buscando artículos reales…', async (log) => {
      const { refs } = await BI.search(c.baseUrl ? c : null, q, { log, signal: log.signal });
      let text = '';
      if (c.baseUrl && refs.length) { log('Leyendo los resúmenes y escribiendo la respuesta…'); text = await BI.answer(c, q, refs, B.msgs, { log, signal: log.signal }).catch((e) => { if (log.signal.aborted) throw e; return ''; }); }
      return { refs, text };
    });
    if (!res) return;
    B.msgs.push({ who: 'yo', text: q }, { who: 'ia', text: res.text || (c.baseUrl ? '' : 'Conecta tu motor de IA para recibir un resumen; los artículos sí son reales.'), refs: res.refs });
    ask.value = '';
    paint();
  };
  ask.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  paint();
  return h('details', { class: 'card bib', open: B.msgs.length > 0 }, h('summary', {}, h('b', {}, '🔎 Investigar con fuentes reales')), box,
    h('div', { class: 'bask' }, ask, h('button', { class: 'primary', onclick: send, 'aria-label': 'Buscar' }, 'Buscar')),
    picked,
    B.msgs.length ? h('button', { class: 'link', onclick: () => { B.msgs = []; paint(); } }, 'Borrar conversación') : null);
}

function pickFile(accept) {
  return new Promise((res) => {
    const i = h('input', { type: 'file', accept, style: 'display:none' });
    i.onchange = () => { res(i.files?.[0] || null); i.remove(); };
    document.body.append(i); i.click();
  });
}

// Draft → exported (not published) → scheduled → published.
const STATUS = { borrador: ['Borrador', 'b'], listo: ['Sin publicar', 'l'], programado: ['Programado', 'p'], publicado: ['Publicado', 'ok'] };
const statusOf = (p) => (p.published ? 'publicado' : p.schedule?.at ? 'programado' : p.exported ? 'listo' : 'borrador');
const when = (t) => new Date(t).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function projectCard(p) {
  const st = statusOf(p);
  const desc = p.publish?.youtube?.description || p.publish?.instagram?.caption || p.hook || '';
  const sub = st === 'publicado' ? `Publicado ${when(p.published)}${p.published_on?.length ? ` · ${p.published_on.join(', ')}` : ''}`
    : st === 'programado' ? `Para el ${when(p.schedule.at)}${p.schedule.nets?.length ? ` · ${p.schedule.nets.join(', ')}` : ''}`
    : st === 'listo' ? `Exportado ${when(p.exported)}` : `${new Date(p.created).toLocaleDateString()} · ${p.board ? 'escenas listas' : 'guion'}`;
  return h('button', { class: 'pcard', onclick: () => go(`#/p/${p.id}/${p.board ? (st === 'borrador' ? 'video' : 'publicar') : 'guion'}`) },
    h('div', { class: 'ph' }, h('b', {}, p.title || p.topic), h('span', { class: `badge ${STATUS[st][1]}` }, STATUS[st][0])),
    desc ? h('p', { class: 'pdesc' }, desc.slice(0, 140)) : null,
    h('small', {}, sub));
}

function productionView(filter = 'todos') {
  const all = S.data.projects;
  const count = (k) => all.filter((p) => statusOf(p) === k).length;
  const list = filter === 'todos' ? all : all.filter((p) => statusOf(p) === filter);
  const sorted = filter === 'programado' ? [...list].sort((a, b) => a.schedule.at - b.schedule.at) : list;
  const files = h('div', {});
  const loadFiles = async () => {
    if (!native()) { files.replaceChildren(h('p', { class: 'fine' }, 'En la versión web los videos exportados quedan guardados en esta app (abre cada proyecto › Video).')); return; }
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const rows = [];
    for (const [dir, label] of [[Directory.Documents, 'Documentos/ReelForge'], [Directory.External, 'Carpeta de la app']]) {
      try {
        const r = await Filesystem.readdir({ path: 'ReelForge', directory: dir });
        for (const f of r.files || []) rows.push({ ...f, dir, label });
      } catch { /* folder not created yet */ }
    }
    if (!rows.length) { files.replaceChildren(h('p', { class: 'fine' }, 'Aún no hay videos guardados en el teléfono.')); return; }
    rows.sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
    files.replaceChildren(...rows.map((f) => h('div', { class: 'frow' },
      h('div', {}, h('b', {}, f.name), h('small', {}, `${f.label} · ${(Number(f.size || 0) / 1e6).toFixed(1)} MB`)),
      h('button', { class: 'ghost small', onclick: async () => {
        const { Share } = await import('@capacitor/share');
        await Share.share({ title: f.name, files: [f.uri], dialogTitle: 'Abrir, publicar o enviar' }).catch(() => {});
      } }, 'Abrir ↗'))));
  };
  return h('section', {}, h('h2', {}, 'Producción'),
    h('div', { class: 'filters' }, [['todos', `Todos ${all.length}`], ['borrador', `Borradores ${count('borrador')}`], ['listo', `Sin publicar ${count('listo')}`], ['programado', `Programados ${count('programado')}`], ['publicado', `Publicados ${count('publicado')}`]]
      .map(([id, l]) => h('button', { class: `chip ${filter === id ? 'on' : ''}`, onclick: () => go(`#/produccion/${id}`) }, l))),
    sorted.length ? sorted.map(projectCard) : h('p', { class: 'muted' }, all.length ? 'Nada en este filtro.' : 'Aún no hay videos. Crea el primero en «Crear».'),
    h('details', { class: 'card', ontoggle: (e) => e.target.open && loadFiles() }, h('summary', {}, '📁 Videos guardados en el teléfono'), files));
}

// ── project ──
const TABS = [['guion', 'Guion'], ['escenas', 'Escenas'], ['voz', 'Voz'], ['video', 'Video'], ['publicar', 'Publicar']];

const syncBoard = (p) => SC.alignBoard(p);

function projectView(p, tab) {
  const body = { guion: scriptTab, escenas: scenesTab, voz: voiceTab, video: videoTab, publicar: publishTab }[tab] || scriptTab;
  return h('section', { class: 'project' },
    h('div', { class: 'ptitle' }, h('button', { class: 'back', onclick: () => go('#/proyectos') }, '‹'), h('h2', {}, p.title || p.topic)),
    h('div', { class: 'seg' }, TABS.map(([id, l]) => h('button', { class: id === tab ? 'on' : '', onclick: () => go(`#/p/${p.id}/${id}`) }, l))),
    body(p));
}

function field(label, el) { return h('div', { class: 'field' }, h('label', {}, label), el); }

function scriptTab(p) {
  const title = h('input', { value: p.title });
  const hook = h('textarea', { rows: 2, value: p.hook });
  const script = h('textarea', { rows: 8, value: p.script });
  const cta = h('textarea', { rows: 2, value: p.cta });
  const keep = async () => {
    Object.assign(p, { title: title.value.trim(), hook: hook.value.trim(), script: script.value.trim(), cta: cta.value.trim() });
    syncBoard(p);
    await save();
    linesBox(p, lines);
  };
  for (const el of [title, hook, script, cta]) el.onchange = keep;
  const lines = h('div', { class: 'lines' });
  linesBox(p, lines);
  const hooksBox = h('div', { class: 'hooks' }, (p.hooks || []).map((x) => hookOption(p, x, hook)));
  const c = cfg();
  const secs = SC.videoLength(SC.phraseTimes(p, p.voiceDur)), want = p.opts ? OP.cleanOptions(p.opts).seconds : 0, off = want && !p.voiceDur && OP.offBy(secs, want);
  return h('div', {},
    projectOptions(p, 'El estilo y el color cambian al momento. Para la duración, el ritmo y las animaciones toca «Otro guion» y vuelve a planear las escenas.'),
    h('div', { class: 'card' }, field('Título', title), field('Gancho (frase 1)', hook),
      isOn(c, 'variaciones-hook') ? h('button', { class: 'ghost small', onclick: async () => {
        await keep();
        const list = await busy('Escribiendo variaciones del gancho…', (log) => SC.hookVariants(cfg(), p, { log, signal: log.signal }));
        if (!list) return;
        p.hooks = list; await save();
        hooksBox.replaceChildren(...list.map((x) => hookOption(p, x, hook)));
      } }, '🧪 Variaciones A/B del gancho') : null,
      hooksBox,
      field('Guion (una frase por línea)', script), field('Cierre (pregunta o invitación)', cta),
      h('p', { class: 'fine' }, `${SC.phrases(p).length} frases · ~${Math.round(secs)} s${want && !p.voiceDur ? ` · pediste ${want} s` : ''}`),
      off ? h('button', { class: 'ghost small', onclick: async () => {
        await keep();
        const np = await busy('Ajustando la duración…', (log) => SC.fitLength(cfg(), { title: p.title, hook: p.hook, script: p.script, cta: p.cta }, OP.cleanOptions(p.opts), { source: p.source, log }));
        if (!np) return;
        if (np.script === p.script) { toast('La IA no logró acercarse más. Edita el guion a mano.', 'err'); return; }
        Object.assign(p, np); syncBoard(p); await save(); route();
      } }, `⏱ Ajustar a ${want} s`) : null),
    moreCard(p, keep), h('div', { class: 'card' }, h('h3', {}, 'Qué se lee en pantalla'), h('p', { class: 'fine' }, 'Toca una frase para mostrar u ocultar su texto. Lo oculto se sigue narrando y conserva su animación.'), lines),
    h('div', { class: 'row' },
      h('button', { class: 'ghost', onclick: async () => {
        const np = await busy('Reescribiendo el guion…', (log) => SC.writeScript(cfg(), p.topic, { source: p.source, options: optionsOf(p), log, signal: log.signal }));
        if (!np) return;
        Object.assign(p, np); syncBoard(p); await save(); route();
      } }, '↻ Otro guion'),
      h('button', { class: 'primary', onclick: async () => { await keep(); go(`#/p/${p.id}/escenas`); } }, 'Siguiente: escenas ›')));
}

// Each phrase with its switch: written on screen, or only heard.
function linesBox(p, box) {
  const list = SC.phrases(p), off = list.filter((x) => SC.isHidden(p, x)).length;
  const all = async (on) => { for (const x of list) SC.setHidden(p, x, on); await save(); linesBox(p, box); };
  box.replaceChildren(
    h('div', { class: 'chips' }, h('button', { class: `chip ${off ? '' : 'on'}`, onclick: () => all(false) }, '👁 Mostrar todo'), h('button', { class: `chip ${off && off === list.length ? 'on' : ''}`, onclick: () => all(true) }, '🔇 Ocultar todo')),
    ...list.map((x) => {
      const hid = SC.isHidden(p, x);
      return h('button', { class: `line ${hid ? 'off' : ''}`, 'aria-pressed': hid ? 'false' : 'true', onclick: async () => { SC.setHidden(p, x, !hid); await save(); linesBox(p, box); } },
        h('i', {}, hid ? '🔇' : '👁'), h('span', {}, x), h('small', {}, hid ? 'sólo voz' : 'en pantalla'));
    }));
}

// ➕ More narration for this script, shown on screen or only heard.
function moreCard(p, keep) {
  let kind = 'dialogo', n = 2, show = true;
  const box = h('div', {});
  const names = { dialogo: '💬 Diálogo', contexto: '📖 Más contexto', ejemplo: '💡 Un ejemplo', datos: '🔎 Detallar los datos' };
  const chip = (l, on, fn) => h('button', { class: `chip ${on ? 'on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick: () => { fn(); paint(); } }, l);
  const run = async () => {
    await keep();
    if (p.voiceDur && !confirm('Este reel ya tiene voz. Con más texto habrá que grabarla otra vez. ¿Continuar?')) return;
    const added = await busy('Escribiendo más contenido…', async (log) => {
      const c = cfg(), more = await SC.moreLines(c, p, { kind, n, log });
      p.script = more.script;
      for (const x of more.added) SC.setHidden(p, x, !show);
      const fresh = syncBoard(p);
      if (fresh.length && kindOf(p) === 'ilustrado') { log('Dibujando las escenas nuevas…'); await SC.newIdeas(c, p, fresh, { log, signal: log.signal }).catch((e) => log(`Dibujo automático: ${e.message}`)); }
      // The old recording no longer matches the phrases.
      if (p.voiceDur) { await ST.deleteVoice(S.session, p.id); await ST.deleteVoice(S.session, `${p.id}~orig`).catch(() => {}); p.voiceDur = 0; delete p.voiceEnh; delete p.marks; delete p.voiceSrc; }
      await save();
      return more.added;
    });
    if (!added) return;
    toast(`✔ ${added.length} ${added.length === 1 ? 'frase nueva' : 'frases nuevas'}${show ? '' : ', sólo en la voz'}`); route();
  };
  function paint() {
    box.replaceChildren(h('label', {}, 'Qué agregar'), h('div', { class: 'chips' }, Object.entries(names).map(([k, v]) => chip(v, kind === k, () => { kind = k; }))),
      h('label', {}, 'Cuántas frases'), h('div', { class: 'chips' }, [1, 2, 3, 4, 6].map((x) => chip(String(x), n === x, () => { n = x; }))),
      h('label', {}, 'En el video'), h('div', { class: 'chips' }, chip('👁 Mostrar el texto', show, () => { show = true; }), chip('🔇 Sólo narrarlo', !show, () => { show = false; })),
      h('p', { class: 'fine' }, `El video durará unos ${Math.round(n * 4.5)} s más. Puedes editar o borrar cada frase arriba.`),
      h('button', { class: 'ghost', onclick: run }, '➕ Generar más contenido'));
  }
  paint();
  return h('details', { class: 'card popts', open: true }, h('summary', {}, '➕ Más diálogo o contenido'), box);
}

function hookOption(p, x, hookEl) {
  return h('button', { class: `hook ${p.hook === x.text ? 'on' : ''}`, onclick: async (e) => {
    p.hook = x.text; hookEl.value = x.text; syncBoard(p); await save();
    e.currentTarget.parentElement.querySelectorAll('.hook').forEach((b) => b.classList.remove('on'));
    e.currentTarget.classList.add('on');
  } }, x.trigger ? h('em', {}, x.trigger) : null, x.text);
}

function scenesTab(p) {
  const plan = async () => {
    const b = await busy('Planeando las escenas…', async (log) => {
      const board = await SC.planScenes(cfg(), p, { log, signal: log.signal });
      if (!p.score) p.score = await MU.composeMusic(cfg(), p, { log, signal: log.signal });
      return board;
    });
    if (!b) return;
    p.board = b; await save(); route();
  };
  const drawn = kindOf(p) === 'ilustrado';
  if (!p.board) {
    return h('div', { class: 'empty' }, h('p', {}, drawn ? 'La IA imagina una metáfora visual para cada frase, dibuja lo que falte y compone la música. La app lo anima con titulares y subtítulos karaoke.' : 'La IA planea una escena por frase y la app la dibuja: escenarios en 3D, personajes que actúan, cámara con tomas y ángulos distintos, contadores, comparaciones y subtítulos karaoke.'),
      h('button', { class: 'primary big', onclick: plan }, `🎬 Planear escenas · potencia ${LLM.POWERS[cfg().power]?.label}`));
  }
  const kinds = ['hook', 'stat', 'icon', 'compare', 'list', 'process', 'warning', 'cta'];
  const cine = kindOf(p) === 'cine', dirs = direct(p.board, p.id, p.take, OP.limitsOf(p.opts));
  // Changing one thing by hand fixes the whole direction first, so the other scenes stay as they were.
  const redirect = async (i, change) => {
    p.board.forEach((s, j) => { const { place, action, icon2, shots, cut } = dirs[j]; Object.assign(s, { place, action, shots: [...shots], cut }, icon2 ? { icon2 } : {}); });
    Object.assign(p.board[i], change);
    await save(); route();
  };
  const setMotion = async (m) => { setKind(p, m); if (p.opts) p.opts.motion = m; await save(); route(); };
  const pick = (label, opts, value, fn) => h('label', { class: 'dsel' }, h('span', {}, label), h('select', { onchange: (e) => fn(e.target.value) }, Object.entries(opts).map(([k, v]) => h('option', { value: k, selected: k === value }, v))));
  const direction = (s, i) => {
    if (!cine) return null;
    const d = dirs[i], acts = !['compare', 'list', 'process', 'stat', 'cta'].includes(s.kind), films = !['compare', 'list', 'process', 'cta'].includes(s.kind);
    return h('details', { class: 'dir' }, h('summary', {}, `🎥 ${[PLACES[d.place], acts && ACTIONS[d.action], films && SHOTS[d.shots[0]]].filter(Boolean).join(' · ')}`),
      h('div', { class: 'dgrid' },
        s.kind === 'compare' ? null : pick('Lugar', PLACES, d.place, (place) => redirect(i, { place })),
        acts ? pick('Acción', ACTIONS, d.action, (action) => redirect(i, { action, ...(PAIRS.includes(action) && !d.icon2 && { icon2: ICON_NAMES.find((n) => n === 'virus' && n !== s.icon) || 'cell' }) })) : null,
        acts && PAIRS.includes(d.action) ? pick('Segundo personaje', Object.fromEntries(ICON_NAMES.map((n) => [n, n])), d.icon2, (icon2) => redirect(i, { icon2 })) : null,
        films ? d.shots.map((_, n) => pick(`Toma ${n + 1}`, SHOTS, d.shots[n], (v) => redirect(i, { shots: [...new Set([0, 1, 2].map((j) => (j === n ? v : d.shots[j] === v ? d.shots[n] : d.shots[j])).filter(Boolean))] }))) : null,
        i ? pick('Entra con', CUTS, d.cut, (cut) => redirect(i, { cut })) : null),
      films ? h('p', { class: 'fine' }, 'Las frases cortas usan una sola toma; las largas, dos o tres.') : null);
  };
  return h('div', {},
    preview(p, { compact: true }),
    h('div', { class: 'row' },
      h('div', { class: 'seg wide' }, Object.entries(OP.MOTIONS).map(([k, v]) => h('button', { class: kindOf(p) === k ? 'on' : '', onclick: () => setMotion(k) }, v))),
      cine ? h('button', { class: 'ghost', onclick: async () => {
        // A new staging of the same script: the scenes stay, the shots, actions and cuts change.
        p.take = (p.take || 0) + 1;
        p.board.forEach((s) => { delete s.place; delete s.action; delete s.shots; delete s.cut; });
        await save(); route();
      } }, '🎲 Otra dirección') : null),
    p.voiceStale ? h('p', { class: 'note warn' }, STALE) : null,
    drawn && p.board.every((s) => !s.art || s.art.auto) ? h('p', { class: 'note warn' }, 'Estas escenas aún usan los dibujos automáticos. Toca «Replanear» para que la IA imagine una metáfora para cada frase.') : null,
    projectOptions(p, 'El estilo y el color cambian al momento. Para aplicar las animaciones, los lugares, las tomas y los cortes toca «Replanear» (usa la IA) u «Otra dirección» (sin IA).'),
    h('div', { class: 'scenes' }, p.board.map((s, i) => {
      const head = h('input', { value: s.headline, onchange: async (e) => { s.headline = e.target.value; await save(); } });
      const icon = h('select', { onchange: async (e) => { s.icon = e.target.value; await save(); } }, ICON_NAMES.map((n) => h('option', { value: n, selected: n === s.icon }, n)));
      const kind = h('select', { disabled: i === 0 || i === p.board.length - 1, onchange: async (e) => { s.kind = e.target.value; p.board = SC.normalizeBoard({ scenes: p.board }, p); await save(); route(); } },
        kinds.map((k) => h('option', { value: k, selected: k === s.kind }, k)));
      const thumb = h('div', { class: 'thumb' });
      if (s.img) ST.loadImage(S.session, s.img).then((b) => { if (b) thumb.style.backgroundImage = `url(${URL.createObjectURL(b)})`; });
      const photo = h('div', { class: 'photo' }, thumb,
        h('button', { class: 'ghost small', onclick: async () => {
          const f = await pickFile('image/*');
          if (!f) return;
          try {
            const blob = await shrinkImage(f);
            if (s.img) await ST.deleteImage(S.session, s.img);
            s.img = uid(); await ST.saveImage(S.session, s.img, blob); await save(); route();
          } catch { toast('No se pudo leer esa imagen.', 'err'); }
        } }, s.img ? '📷 Cambiar foto' : '📷 Foto de fondo'),
        s.img ? h('button', { class: 'link', onclick: async () => { await ST.deleteImage(S.session, s.img); delete s.img; await save(); route(); } }, 'Quitar') : null);
      if (drawn) return artScene(p, s, i, photo);
      return h('div', { class: 'scene' }, h('div', { class: 'sh' }, h('span', { class: 'n' }, i + 1), kind, icon), head, h('small', {}, s.text), sceneTools(p, s, i), !s.show ? direction(s, i) : null, photo);
    })),
    addSceneBox(p, p.board.length - 1, '＋ Agregar escena antes del cierre'),
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: plan }, '↻ Replanear'), h('button', { class: 'primary', onclick: () => go(`#/p/${p.id}/voz`) }, 'Siguiente: voz ›')));
}

// ── editing each scene: order, length, format; new scenes ──
const STALE = 'Cambiaste el orden o las frases: la voz grabada ya no coincide. Vuelve a generarla en la pestaña Voz.';
function sceneTools(p, s, i) {
  const n = p.board.length, nat = (() => { const t = SC.phraseTimes({ ...p, board: null }, p.voiceDur)[i]; return t ? t.end - t.start : 0; })();
  const redo = async (fn) => { fn(); await save(); route(); };
  const secs = SC.secsOf(s);
  const secsIn = h('input', { type: 'number', inputmode: 'decimal', min: 1, max: 30, step: 0.5, value: secs || Math.max(1, Math.round(nat * 2) / 2), disabled: !secs, 'aria-label': 'Segundos de la escena',
    onchange: async (e) => { s.secs = SC.secsOf({ secs: e.target.value }) || 1; await save(); route(); } });
  const mode = h('select', { 'aria-label': 'Duración', onchange: (e) => redo(() => { if (e.target.value === 'auto') delete s.secs; else s.secs = SC.secsOf({ secs: Math.max(1, Math.round(nat * 2) / 2) }) || 3; }) },
    h('option', { value: 'auto', selected: !secs }, `Según el texto (${nat.toFixed(1)} s)`), h('option', { value: 'fijo', selected: !!secs }, 'Segundos fijos'));
  const show = h('select', { 'aria-label': 'Tipo de escena', onchange: (e) => redo(() => { if (e.target.value === 'anim') delete s.show; else s.show = e.target.value; }) },
    Object.entries(SC.SHOWS).map(([k, v]) => h('option', { value: k, selected: k === (s.show || 'anim') }, v)));
  const extra = s.show === 'cita' ? field('Cita y fuente', h('div', { class: 'col' },
      h('input', { value: s.quote || '', placeholder: 'Frase citada (vacío = el texto de la escena)', maxlength: 160, onchange: async (e) => { s.quote = e.target.value.trim(); await save(); } }),
      h('input', { value: s.cite || '', placeholder: (p.refs || []).find((r) => r.use)?.short || 'Autor et al., Revista (año)', maxlength: 120, onchange: async (e) => { s.cite = e.target.value.trim(); await save(); } })))
    : s.show === 'cifra' ? field('Cifra', h('input', { value: s.value || '', placeholder: 'Ej.: 83 %', maxlength: 12, onchange: async (e) => { s.value = e.target.value.trim(); await save(); } }))
    : s.show === 'foto' && !s.img ? h('p', { class: 'fine' }, 'Elige una foto abajo con «📷 Foto de fondo».') : null;
  return h('div', { class: 'stools' },
    h('div', { class: 'sh' },
      h('button', { class: 'ghost small', disabled: i === 0, 'aria-label': 'Subir escena', title: 'Subir', onclick: () => redo(() => SC.moveScene(p, i, -1)) }, '↑'),
      h('button', { class: 'ghost small', disabled: i === n - 1, 'aria-label': 'Bajar escena', title: 'Bajar', onclick: () => redo(() => SC.moveScene(p, i, 1)) }, '↓'),
      show,
      h('button', { class: 'ghost small', disabled: n <= 2, 'aria-label': 'Borrar escena', title: 'Borrar', onclick: () => { if (confirm(`¿Borrar la escena ${i + 1}? Su frase sale del guion.`)) redo(() => SC.removeScene(p, i)); } }, '✕')),
    h('div', { class: 'sh' }, h('span', { class: 'fine' }, '⏱'), mode, secs ? secsIn : null, secs ? h('span', { class: 'fine' }, 's') : null),
    secs && p.voiceDur && secs < nat ? h('p', { class: 'fine' }, `La voz de esta frase dura ${nat.toFixed(1)} s: la escena no baja de eso.`) : null,
    extra,
    addSceneBox(p, i + 1, '＋ Escena debajo'));
}
function addSceneBox(p, at, label) {
  const text = h('textarea', { rows: 2, placeholder: 'Lo que se dice en esta escena (una o más frases)', maxlength: 400 });
  const kind = h('select', {}, Object.entries(SC.SHOWS).map(([k, v]) => h('option', { value: k }, v)));
  const add = async () => {
    if (!text.value.trim()) return toast('Escribe el texto de la escena.');
    SC.addScene(p, at, text.value.trim(), kind.value === 'anim' ? {} : { show: kind.value });
    await save(); toast(p.voiceDur ? STALE : 'Escena agregada.'); route();
  };
  return h('details', { class: 'addscene' }, h('summary', {}, label), text, h('div', { class: 'sh' }, kind, h('button', { class: 'primary small', onclick: add }, 'Agregar')));
}

// ── scenes of an illustrated reel ──
const TNAMES = { solo: 'Un dibujo en grande', contra: 'Frente a frente', entra: 'Uno entra en otro', cambio: 'Se transforma', choque: 'Choque', escudo: 'Escudo que protege', rodea: 'Lo rodean', lupa: 'Bajo la lupa', conteo: 'Conteo (5 de 6)', numero: 'Cifra gigante', barras: 'Dos barras', pasos: 'Pasos con flechas', lista: 'Lista', tiempo: 'Línea de tiempo', globo: 'Habla en un globo' };
const TFIELDS = { solo: ['a', 'b', 'ta', 'fx'], contra: ['a', 'sign', 'b', 'ta', 'tb'], entra: ['a', 'b', 'ta', 'tb'], cambio: ['a', 'b', 'ta', 'tb'], choque: ['a', 'b', 'ta', 'tb'], escudo: ['a', 'b', 'ta', 'tb'], rodea: ['a', 'b', 'ta'], lupa: ['a', 'b', 'tb'], conteo: ['a', 'm', 'n'], numero: ['a', 'value', 'ta'], barras: ['a', 'ta', 'la', 'b', 'tb', 'lb'], pasos: ['items'], lista: ['items'], tiempo: ['a', 'ta', 'tb', 'b'], globo: ['a', 'say', 'b'] };
const FNAMES = { ta: 'Etiqueta 1', tb: 'Etiqueta 2', say: 'Lo que dice', value: 'Cifra', n: 'De un total de', m: 'Se encienden', la: 'Altura 1 (%)', lb: 'Altura 2 (%)' };
const SIGN_NAMES = { '': 'Nada', x: '✕ Se corta', '>': '→ Causa', '+': '+ Más', '=': '= Igual', vs: 'VS' };
const FX_NAMES = { '': 'Ninguno', ondas: 'Ondas', destellos: 'Destellos', alerta: 'Alerta', latido: 'Latido', duerme: 'Duerme', lluvia: 'Lluvia del segundo dibujo' };

function drawingIcon(p, ref, size = 64) {
  const cv = h('canvas', { width: size * 2, height: size * 2, class: 'dib', style: `width:${size}px;height:${size}px` }), x = cv.getContext('2d'), src = ref?.[0] === '#' ? p.draws?.[ref.slice(1)] : PROPS[ref];
  x.translate(size, size); x.scale(size / 190, size / 190);
  if (src) paintSvg(x, src);
  return cv;
}

// Every drawing of the app and of this reel. Resolves the chosen one, '' for none, or undefined when closed.
function pickDrawing(p, { none = false } = {}) {
  return new Promise((done) => {
    const grid = h('div', { class: 'dgridp' }), find = h('input', { placeholder: 'Buscar: cerebro, virus, perro…', oninput: () => paint() });
    const end = (v) => { window.removeEventListener('hashchange', leave); ov.remove(); done(v); }, leave = () => end(undefined);
    const cell = (ref) => h('button', { class: 'dcell', onclick: () => end(ref) }, drawingIcon(p, ref, 60), h('small', {}, ref.replace(/^#/, '').replace(/_/g, ' ')));
    const ask = h('input', { placeholder: 'Ej.: una medusa transparente con luces', maxlength: 160 });
    const make = async () => {
      if (!ask.value.trim()) return toast('Escribe qué quieres que dibuje.');
      const d = await busy('Dibujando con IA…', (log) => SC.newDrawing(cfg(), ask.value.trim(), { log, signal: log.signal }));
      if (!d) return;
      let name = d.name; for (let i = 2; p.draws?.[name]; i++) name = `${d.name.slice(0, 20)}_${i}`;
      p.draws = { ...(p.draws || {}), [name]: d.svg }; await save(); end(`#${name}`);
    };
    const plain = (x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const paint = () => {
      const q = plain(find.value.trim()), names = [...Object.keys(p.draws || {}).map((k) => `#${k}`), ...PROP_NAMES].filter((k) => k.replace(/_/g, ' ').includes(q));
      grid.replaceChildren(...(none ? [h('button', { class: 'dcell', onclick: () => end('') }, h('span', { class: 'dnone' }, '∅'), h('small', {}, 'ninguno'))] : []), ...names.map(cell), ...(names.length ? [] : [h('p', { class: 'fine' }, 'No hay un dibujo con ese nombre. Pídeselo a la IA abajo.')]));
    };
    const ov = h('div', { class: 'sheet', onclick: (e) => { if (e.target === ov) leave(); } }, h('div', { class: 'sheetin' },
      h('div', { class: 'ph' }, h('h3', {}, 'Elige un dibujo'), h('button', { class: 'link', onclick: leave }, 'Cerrar')), find, grid,
      h('label', {}, '✨ Que la IA dibuje otro'), h('div', { class: 'askrow' }, ask, h('button', { class: 'ghost small', onclick: make }, 'Dibujar'))));
    window.addEventListener('hashchange', leave);
    paint(); document.body.append(ov);
  });
}

function artScene(p, s, i, photo) {
  const last = i === p.board.length - 1, hid = SC.isHidden(p, s.text);
  const top = (mid) => h('div', { class: 'sh' }, h('span', { class: 'n' }, i + 1), mid, h('button', { class: 'ghost small', 'aria-label': hid ? 'Mostrar el texto' : 'Ocultar el texto', title: hid ? 'Texto oculto' : 'Texto en pantalla', onclick: async () => { SC.setHidden(p, s.text, !hid); await save(); route(); } }, hid ? '🔇' : '👁'));
  if (last) return h('div', { class: 'scene' }, top(h('b', {}, 'Cierre con suscripción')), h('small', {}, s.text), sceneTools(p, s, i), photo);
  if (s.show) return h('div', { class: 'scene' }, top(h('b', {}, SC.SHOWS[s.show])), h('small', {}, s.text), field('Titular', h('input', { value: s.headline || '', maxlength: 60, onchange: async (e) => { s.headline = e.target.value.trim(); await save(); } })), sceneTools(p, s, i), photo);
  const art = fillArt(s.art || autoArt(s, i, p.board.length), s);
  const put = async (x, redraw = true) => { s.art = { ...art, ...x }; delete s.art.auto; for (const k of Object.keys(s.art)) if (s.art[k] === '') delete s.art[k]; s.art = fillArt(s.art, s); await save(); if (redraw) route(); };
  const pick = (k) => h('button', { class: 'dpick', onclick: async () => { const v = await pickDrawing(p, { none: !TEMPLATES[art.t].need.includes(k) }); if (v !== undefined) put({ [k]: v }); } }, art[k] ? drawingIcon(p, art[k], 54) : h('span', { class: 'dnone' }, '+'), h('small', {}, k === 'a' ? 'Dibujo 1' : 'Dibujo 2'));
  const text = (k) => field(FNAMES[k], h('input', { value: art[k] ?? '', maxlength: k === 'say' ? 60 : 28, onchange: (e) => put({ [k]: e.target.value.trim() }) }));
  const num = (k, lo, hi) => field(FNAMES[k], h('input', { type: 'number', inputmode: 'numeric', min: lo, max: hi, value: art[k], onchange: (e) => put({ [k]: Math.max(lo, Math.min(hi, Math.round(Number(e.target.value)) || lo)) }) }));
  const sel = (label, k, table) => field(label, h('select', { onchange: (e) => put({ [k]: e.target.value }) }, Object.entries(table).map(([v, l]) => h('option', { value: v, selected: v === (art[k] || '') }, l))));
  const item = (it, j) => h('div', { class: 'sh' }, h('button', { class: 'dpick sm', onclick: async () => { const v = await pickDrawing(p); if (v) put({ items: art.items.map((x, q) => (q === j ? { ...x, d: v } : x)) }); } }, drawingIcon(p, it.d, 40)),
    h('input', { value: it.t, maxlength: 28, onchange: (e) => put({ items: art.items.map((x, q) => (q === j ? { ...x, t: e.target.value.trim() } : x)) }) }),
    art.items.length > 2 ? h('button', { class: 'ghost small', 'aria-label': 'Quitar', onclick: () => put({ items: art.items.filter((_, q) => q !== j) }) }, '✕') : null);
  const fields = TFIELDS[art.t], rest = fields.filter((k) => !['a', 'b', 'items'].includes(k));
  const draw = { sign: () => sel('Entre los dos', 'sign', SIGN_NAMES), fx: () => sel('Efecto', 'fx', Object.fromEntries(Object.entries(FX_NAMES).filter(([k]) => !k || FX.includes(k)))), n: () => num('n', 2, 24), m: () => num('m', 0, 24), la: () => num('la', 5, 100), lb: () => num('lb', 5, 100) };
  return h('div', { class: 'scene' },
    top(h('select', { 'aria-label': 'Animación', onchange: (e) => put({ t: e.target.value }) }, Object.entries(TNAMES).map(([k, v]) => h('option', { value: k, selected: k === art.t }, v)))),
    h('small', {}, s.text),
    field('Titular · *entre asteriscos* va en color', h('input', { value: art.head || '', maxlength: 60, onchange: (e) => put({ head: e.target.value.trim() }) })),
    h('div', { class: 'dpicks' }, fields.filter((k) => k === 'a' || k === 'b').map(pick),
      h('button', { class: 'ghost small', onclick: async () => { const ok = await busy('Imaginando otra idea…', (log) => SC.newIdeas(cfg(), p, [i], { log, signal: log.signal })); if (ok) { await save(); route(); } } }, '🎲 Otra idea')),
    fields.includes('items') ? h('div', { class: 'col' }, art.items.map(item), art.items.length < 4 ? h('button', { class: 'link', onclick: () => put({ items: [...art.items, { d: 'bien', t: 'Nuevo' }] }) }, '+ Agregar') : null) : null,
    rest.length ? h('details', { class: 'dir' }, h('summary', {}, 'Etiquetas y detalles'), h('div', { class: 'dgrid' }, rest.map((k) => (draw[k] ? draw[k]() : text(k))))) : null,
    sceneTools(p, s, i),
    photo);
}

// Photos are reduced to the video size before saving, to keep the phone's storage light.
async function shrinkImage(file) {
  const bmp = await createImageBitmap(file);
  const r = Math.min(1, 1440 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * r); c.height = Math.round(bmp.height * r);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('img'))), 'image/jpeg', 0.86));
}
const loadImages = (p) => Promise.all((p.board || []).map(async (sc) => {
  if (!sc.img) return null;
  const b = await ST.loadImage(S.session, sc.img).catch(() => null);
  return b ? createImageBitmap(b).catch(() => null) : null;
}));

// ── animation style ──
const lookOf = (p) => p.look || S.data.settings.look || 'limpio';
const themeOf = (p) => p.theme || cfg().theme;
// Every card shows a frame of this same reel in that style, drawn by the real renderer.
function lookPicker(p) {
  const c = cfg();
  const proj = { ...p, times: SC.phraseTimes(p, p.voiceDur) };
  const big = h('canvas', { width: W / 2, height: H / 2 });
  const bx = big.getContext('2d');
  bx.scale(0.5, 0.5);
  const at = (proj.times[1]?.start ?? proj.times[0].end) - 0.35;
  const box = h('div', { class: 'looks' });
  const jobs = [];
  for (const [id, L] of Object.entries(LOOKS)) {
    const cv = h('canvas', { width: 162, height: 288 });
    box.append(h('button', { class: `look ${lookOf(p) === id ? 'on' : ''}`, onclick: async () => { p.look = id; if (p.opts) p.opts.look = id; S.data.settings.look = id; await save(); route(); } }, cv, h('span', {}, L.name)));
    jobs.push(() => { drawFrame(bx, proj, at, { look: id, theme: themeOf(p), power: c.power, closer: c.closer, handle: c.handle }); cv.getContext('2d').drawImage(big, 0, 0, 162, 288); });
  }
  // One per frame, so the tab opens at once on slow phones.
  const next = () => { if (!jobs.length) { box.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); return; } jobs.shift()(); requestAnimationFrame(next); };
  requestAnimationFrame(next);
  return box;
}

// ── live preview ──
function preview(p, { compact = false, from = 0.6 } = {}) {
  const c = cfg();
  const canvas = h('canvas', { width: W / 2, height: H / 2, class: compact ? 'pv compact' : 'pv' });
  const ctx = canvas.getContext('2d');
  ctx.scale(0.5, 0.5);
  const proj = { ...p, times: SC.phraseTimes(p, p.voiceDur) };
  const total = SC.videoLength(proj.times);
  const bar = h('input', { type: 'range', min: 0, max: total, step: 0.01, value: from });
  let t = from, playing = false, raf = 0, last = 0, audio = null, audioUrl = null, images = [];
  const draw = () => drawFrame(ctx, proj, t, { look: lookOf(p), theme: themeOf(p), power: c.power, closer: c.closer, handle: c.handle, images });
  canvas.redraw = () => { proj.opts = p.opts; proj.motion = p.motion; draw(); };
  if (p.board?.some((sc) => sc.img)) loadImages(p).then((x) => { images = x; draw(); });
  // The music of the reel sounds here as it will in the video, on the same clock.
  let mix = null, bed = null, song = null, songAt = 0;
  const hush = () => { try { song?.stop(); } catch { /* it had ended */ } song = null; };
  const sing = () => {
    hush();
    if (!playing || !bed || !mix) return;
    const g = mix.createGain(); g.gain.value = MU.bedGain(p.music ?? 0.16, !!p.voiceDur);
    song = mix.createBufferSource(); song.buffer = bed; song.connect(g).connect(mix.destination);
    song.start(0, Math.min(t, bed.duration - 0.01)); songAt = mix.currentTime - t;
  };
  const tune = async () => {
    if (compact || (p.music ?? 0.16) <= 0) return;
    mix ||= new AudioContext();
    if (mix.state === 'suspended') await mix.resume();
    bed ||= await MU.renderBed(total, MU.scoreOf(p));
  };
  canvas.retune = async () => { bed = null; hush(); if (playing) { await tune(); sing(); } };
  const loop = (now) => {
    if (!playing) return;
    if (!canvas.isConnected) { stop(); return; }
    t += (now - last) / 1000;
    last = now;
    if (t >= total) { t = 0; if (audio) { audio.pause(); audio.currentTime = 0; } sing(); }
    // The voice enters a little after the video and ends before it: the picture follows it while it sounds.
    if (audio) {
      // Where the voice should be now (scenes with their own seconds leave silences between phrases).
      const want = SC.voiceAt(proj.times, t, p.voiceDur - 0.05);
      if (want == null) { if (!audio.paused) audio.pause(); }
      else if (audio.paused) { audio.currentTime = want; audio.play().catch(() => {}); }
      else if (Math.abs(want - audio.currentTime) > 0.06) t += audio.currentTime - want;
    }
    if (song && Math.abs(mix.currentTime - songAt - t) > 0.25) sing();
    bar.value = t; draw();
    raf = requestAnimationFrame(loop);
  };
  const play = async () => {
    playing = true; btn.textContent = '❚❚'; last = performance.now();
    // The picture does not wait for the music: it joins in time as soon as it is ready.
    if (!bed) tune().then(sing).catch(() => {});
    await fonts;
    const blob = p.voiceDur ? await ST.loadVoice(S.session, p.id) : null;
    last = performance.now();
    if (blob) {
      audioUrl ||= URL.createObjectURL(blob);
      audio ||= new Audio(audioUrl);
      // The voice starts 0.25 s in, like in the export.
      audio.currentTime = SC.voiceAt(proj.times, t, p.voiceDur) ?? 0;
      last = performance.now();
    }
    if (!playing) return;
    sing();
    raf = requestAnimationFrame(loop);
  };
  const stop = () => { playing = false; btn.textContent = '▶'; cancelAnimationFrame(raf); audio?.pause(); hush(); if (!canvas.isConnected) { mix?.close(); mix = null; } };
  const btn = h('button', { class: 'play', onclick: () => (playing ? stop() : play()) }, '▶');
  bar.oninput = () => { t = Number(bar.value); if (audio) { const v = SC.voiceAt(proj.times, t, p.voiceDur); if (v == null) audio.pause(); else audio.currentTime = v; } sing(); draw(); };
  requestAnimationFrame(draw);
  fonts.then(draw);
  return h('div', { class: 'pvwrap' }, canvas, h('div', { class: 'pvbar' }, btn, bar));
}

// ── voice ──
// Every new voice goes through here: what is kept, its length and the second each phrase starts.
async function setVoice(p, blob, { src, marks = null, secs } = {}) {
  const dur = secs || (await EN.decode(blob)).duration;
  await ST.saveVoice(S.session, p.id, blob);
  await ST.deleteVoice(S.session, `${p.id}~orig`).catch(() => {});
  p.voiceDur = dur;
  delete p.voiceEnh;
  p.voiceSrc = src;
  delete p.voiceStale;
  if (SY.validMarks(marks, SC.phrases(p).length, dur)) p.marks = marks; else delete p.marks;
  await save();
}

// Trims the silence around a recording and, with marks, moves each one to the real pause of the voice.
async function finishTake(p, blob, marks) {
  let buf;
  try { buf = await EN.decode(blob); } catch { throw new Error('No se pudo leer la grabación. Intenta otra vez.'); }
  const all = buf.getChannelData(0);
  const lv = SY.levels(all, buf.sampleRate);
  const span = SY.voiceSpan(lv);
  if (!span) throw new Error('No se oyó ninguna voz. Revisa el micrófono e intenta otra vez.');
  const [a, b] = span;
  const cut = all.slice(Math.round(a * buf.sampleRate), Math.round(b * buf.sampleRate));
  const m = marks && SY.snapMarks(marks, lv).map((x, i) => (i ? Math.max(0, x - a) : 0));
  await setVoice(p, EN.wav(cut, buf.sampleRate), { src: 'grabada', marks: m, secs: cut.length / buf.sampleRate });
}

const aiVoice = (p) => !!p.voiceSrc && p.voiceSrc !== 'grabada';

function voiceTab(p) {
  const c = cfg();
  const label = aiVoice(p) ? p.voiceSrc : 'Voz grabada';
  return h('div', {},
    p.voiceDur ? h('div', { class: 'card' }, h('h3', {}, '🎧 Voz del reel'), h('p', { class: 'muted' }, `${label} · ${p.voiceDur.toFixed(1)} s`),
      p.board ? syncBox(p) : null,
      h('button', { class: 'link', onclick: async () => { await ST.deleteVoice(S.session, p.id); await ST.deleteVoice(S.session, `${p.id}~orig`).catch(() => {}); p.voiceDur = 0; delete p.voiceEnh; delete p.marks; delete p.voiceSrc; await save(); route(); } }, 'Quitar la voz'))
      : h('p', { class: 'muted' }, 'Sin voz, el video usa sólo música y subtítulos. Graba la tuya o crea una con ElevenLabs.'),
    recordCard(p, c),
    elevenCard(p, c),
    pcVoiceCard(p, c),
    p.voiceDur && !aiVoice(p) ? enhanceCard(p) : null,
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => go(`#/p/${p.id}/video`) }, 'Siguiente: video ›')));
}

// 🎬 Record while the video plays, or (folded) the plain recorder with the whole text.
// The music bed for a take, long enough for a slow read (it loops); cached by music.js.
const bedFor = (p) => MU.renderBed(Math.ceil(Math.max(20, (SC.phraseTimes(p, 0).at(-1)?.end || 20) * 1.6) / 10) * 10, MU.scoreOf(p)).catch(() => null);
function recordCard(p, c) {
  let mode = c.recMode || 'lead', pace = c.recPace || 2.7;
  const keep = (k, v) => { S.data.settings = { ...S.data.settings, [k]: v }; save(); };
  const seg = (list, cur, set) => {
    const box = h('div', { class: 'seg' }, list.map(([v, l]) => h('button', { class: v === cur ? 'on' : '', onclick: (e) => {
      set(v); box.querySelectorAll('button').forEach((x) => x.classList.remove('on')); e.currentTarget.classList.add('on');
    } }, l)));
    return box;
  };
  const hints = { lead: 'Lee la frase y toca la pantalla para pasar a la siguiente. Las animaciones esperan a tu voz.', follow: 'El video avanza solo y tú lo sigues leyendo, como un doblaje.' };
  const hint = h('p', { class: 'fine' }, hints[mode]);
  const vol = p.music ?? 0.16, sc = MU.scoreOf(p);
  const withMusic = () => vol > 0 && c.recMusic !== false;
  if (p.board && withMusic()) setTimeout(() => bedFor(p).catch(() => {}), 400); // ready before you press record
  const tune = vol > 0
    ? h('div', {}, field('Música mientras grabas', seg([[true, '🎵 Sí, que suene'], [false, 'Sin música']], c.recMusic !== false, (v) => { c.recMusic = v; keep('recMusic', v); })),
      h('p', { class: 'fine' }, `Suena bajito para que sigas el ritmo; el video final la mezcla bajo tu voz${sc.by === 'ia' ? ' (la compuesta con IA)' : ''}. Mejor con audífonos.`))
    : h('p', { class: 'fine' }, 'La música está apagada: actívala en la pestaña Video para que el reel la lleve bajo tu voz.');
  const paces = field('Velocidad del video', seg([[2.2, 'Lenta'], [2.7, 'Normal'], [3.1, 'Rápida']], pace, (v) => { pace = v; keep('recPace', v); }));
  paces.hidden = mode !== 'follow';
  const start = async () => {
    const times = SC.phraseTimes(p, 0, { pace: mode === 'follow' ? pace : 2.7 });
    let music = null;
    if (withMusic()) {
      const ctx = new AudioContext(); ctx.resume().catch(() => {});
      const buffer = await busy('Preparando la música…', () => bedFor(p));
      if (buffer === undefined) { ctx.close().catch(() => {}); return; } // cancelled with ✕
      music = buffer ? { ctx, buffer, gain: MU.bedGain(vol, true) } : null;
      if (!music) { ctx.close().catch(() => {}); toast('No se pudo preparar la música: grabas sin ella y el video la llevará igual.'); }
    }
    const take = await recordOverVideo({
      times, mode, images: await loadImages(p), music,
      draw: (ctx, times, t, images) => drawFrame(ctx, { ...p, times }, t, { look: lookOf(p), theme: themeOf(p), power: c.power, closer: c.closer, handle: c.handle, images }),
    }).catch((e) => { toast(e.message, 'err'); return null; });
    if (!take) return;
    const ok = await busy('Ajustando las animaciones a tu voz…', async () => { await finishTake(p, take.blob, take.marks); return true; });
    if (ok) await afterTake(p, '✔ Voz grabada y sincronizada. Revísala con ▶');
  };
  return h('div', { class: 'card' }, h('h3', {}, '🎬 Grabar sobre el video'),
    p.board ? [
      seg([['lead', 'Yo marco el ritmo'], ['follow', 'Sigo el video']], mode, (v) => { mode = v; hint.textContent = hints[v]; paces.hidden = v !== 'follow'; keep('recMode', v); }),
      hint, paces, tune,
      h('button', { class: 'rec', onclick: start }, p.voiceDur ? '● Grabar otra vez' : '● Grabar con el video'),
    ] : [h('p', { class: 'muted' }, 'Primero planea las escenas para ver el video mientras grabas.'), h('button', { class: 'ghost', onclick: () => go(`#/p/${p.id}/escenas`) }, 'Ir a escenas')],
    h('p', { class: 'fine' }, 'Graba en un lugar sin eco, con el teléfono a un palmo de la boca.'),
    h('details', { class: 'help' }, h('summary', {}, 'Grabar sólo con el texto'), plainRecorder(p)));
}

function plainRecorder(p) {
  const status = h('p', { class: 'muted' });
  let rec, stream;
  const btn = h('button', { class: 'rec' }, '● Grabar');
  btn.onclick = async () => {
    if (rec?.state === 'recording') { rec.stop(); return; }
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch { toast('Permite el micrófono para grabar la voz.', 'err'); return; }
    const chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      btn.textContent = '● Grabar'; btn.classList.remove('on');
      try {
        await finishTake(p, new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
        await afterTake(p, `Voz grabada · ${p.voiceDur.toFixed(1)} s`);
      } catch (e) { toast(e.message, 'err'); }
    };
    rec.start();
    const t0 = Date.now();
    btn.textContent = '■ Detener'; btn.classList.add('on');
    const tick = setInterval(() => { if (rec.state !== 'recording') { clearInterval(tick); return; } status.textContent = `Grabando… ${((Date.now() - t0) / 1000).toFixed(0)} s`; }, 300);
  };
  return h('div', {}, h('div', { class: 'prompter' }, SC.phrases(p).map((x) => h('p', {}, x))), btn, status);
}

// 🎯 See the reel with its voice and move any phrase a tenth of a second.
function syncBox(p) {
  const list = SC.phrases(p);
  const has = SY.validMarks(p.marks, list.length, p.voiceDur);
  const pv = h('div', {});
  const rows = h('div', { class: 'sync' });
  const show = (from) => pv.replaceChildren(preview(p, { compact: true, from }));
  const paint = () => {
    const times = SC.phraseTimes(p, p.voiceDur);
    rows.replaceChildren(...list.map((x, i) => {
      const move = async (d) => {
        p.marks = SY.nudge(times.map((y) => Math.max(0, y.start - SY.LEAD)), i, d, p.voiceDur);
        await save(); paint(); show(SY.LEAD + p.marks[i]);
      };
      return h('div', { class: 'srow' }, h('button', { class: 'st', onclick: () => show(times[i].start) }, h('b', {}, `${times[i].start.toFixed(1)} s`), h('span', {}, x)),
        i ? [h('button', { class: 'ghost small', 'aria-label': 'Antes', onclick: () => move(-0.1) }, '−'), h('button', { class: 'ghost small', 'aria-label': 'Después', onclick: () => move(0.1) }, '+')] : null);
    }));
  };
  show(); paint();
  return h('div', {},
    h('p', { class: 'fine' }, has ? 'Cada escena entra cuando empieza su frase.' : 'Las escenas se reparten según el largo de cada frase. Para que sigan tu voz, graba sobre el video.'),
    pv, h('details', { class: 'help' }, h('summary', {}, 'Ajustar la sincronía frase por frase'), rows,
      has ? h('button', { class: 'link', onclick: async () => { delete p.marks; await save(); route(); } }, 'Repartir automáticamente') : null));
}

// 🎙 La voz clonada en VoiceStudio de la PC: el guion se lee allá y vuelve al celular, sin claves aquí.
function pcVoiceCard(p, c) {
  const head = h('h3', {}, '🎙 Voz de mi PC (VoiceStudio)');
  if (!EN.relayBase(c)) {
    return h('div', { class: 'card' }, head,
      h('p', { class: 'fine' }, 'Usa las voces que creaste en VoiceStudio en tu PC. Conecta tu PC primero.'),
      h('button', { class: 'ghost', onclick: () => go('#/ajustes/pc') }, 'Conectar mi PC ›'));
  }
  const box = h('div', {}, h('p', { class: 'muted' }, 'Buscando tus voces en la PC…'));
  PV.pcVoices(c).then((list) => {
    if (!list.length) { box.replaceChildren(h('p', { class: 'note warn' }, 'Tu PC no tiene voces de VoiceStudio. Abre VoiceStudio en la PC y crea una voz.')); return; }
    let cur = list.find((v) => v.id === p.pcVoice) || list[0];
    const sel = h('select', { onchange: async (e) => { cur = list.find((v) => v.id === e.target.value); p.pcVoice = cur.id; await save(); } },
      list.map((v) => h('option', { value: v.id, selected: v.id === cur.id }, v.name)));
    box.replaceChildren(sel, h('button', { class: 'primary', onclick: async () => {
      if (p.voiceDur && !confirm('Esto reemplaza la voz actual del reel. ¿Continuar?')) return;
      const text = PV.narrationOf(SC.phrases(p));
      const ok = await busy('Creando la voz…', async (log) => {
        log(cur.name);
        const r = await PV.pcSpeak(c, cur.id, text);
        // Sin tiempos de la PC: se reparten por longitud y se ajustan a las pausas reales (igual que con ElevenLabs).
        const buf = await EN.decode(r.blob);
        const secs = buf.duration;
        const marks = SY.snapMarks(SC.phraseTimes({ ...p, marks: null }, secs).map((x) => x.start - SY.LEAD), SY.levels(buf.getChannelData(0), buf.sampleRate));
        await setVoice(p, r.blob, { src: `VoiceStudio · ${cur.name}`, marks, secs });
        return true;
      });
      if (ok) { toast('✔ Voz lista. Escúchala con ▶'); route(); }
    } }, '🎙 Leer con mi voz de la PC'));
  }).catch((e) => box.replaceChildren(h('p', { class: 'note warn' }, e.message)));
  return h('div', { class: 'card' }, head, box,
    h('p', { class: 'fine' }, 'Tu PC lee el guion con la voz que clonaste en VoiceStudio. Es gratis y la voz no sale de tu red.'));
}

// 🗣 The script read by ElevenLabs with the user's own key.
function elevenCard(p, c) {
  const el = c.eleven || {};
  if (!el.key) {
    return h('div', { class: 'card' }, h('h3', {}, '🗣 Voz con ElevenLabs'),
      h('p', { class: 'fine' }, 'Conecta tu clave y la IA lee el guion con la voz que elijas, ya sincronizada con las animaciones.'),
      h('button', { class: 'ghost', onclick: () => go('#/ajustes/voz') }, 'Conectar mi clave ›'));
  }
  const n = EL.speechText(SC.phrases(p), el.model || EL.DEFAULT_MODEL, c.lang).text.length;
  const left = h('span', {});
  EL.credits(el.key).then((x) => { if (x) left.textContent = ` Te quedan ${x.left.toLocaleString('es')} créditos.`; });
  return h('div', { class: 'card' }, h('h3', {}, '🗣 Voz con ElevenLabs'),
    voicePicker(el), h('p', { class: 'fine' }, `Este guion tiene ${n} caracteres; gasta hasta 1 crédito por cada uno.`, left),
    h('button', { class: 'primary', onclick: async () => {
      if (p.voiceDur && !confirm('Esto reemplaza la voz actual del reel. ¿Continuar?')) return;
      const now = cfg().eleven;
      const ok = await busy('Creando la voz…', async (log) => {
        log(now.voiceName || 'ElevenLabs');
        const r = await EL.speak(now, SC.phrases(p), c.lang);
        let marks = r.marks, secs;
        if (!marks) { // no usable times in the reply: guess them by length and move each to the nearest pause
          const buf = await EN.decode(r.blob);
          secs = buf.duration;
          marks = SY.snapMarks(SC.phraseTimes({ ...p, marks: null }, secs).map((x) => x.start - SY.LEAD), SY.levels(buf.getChannelData(0), buf.sampleRate));
        }
        await setVoice(p, r.blob, { src: `ElevenLabs · ${now.voiceName || 'voz'}`, marks, secs });
        return true;
      });
      if (ok) { toast('✔ Voz lista y sincronizada. Escúchala con ▶'); route(); }
    } }, '✨ Crear la voz'));
}

const setEleven = (patch) => { S.data.settings.eleven = { ...(S.data.settings.eleven || {}), ...patch }; return save(); };

function voicePicker(el) {
  const box = h('div', {}, h('p', { class: 'muted' }, 'Leyendo tus voces…'));
  const model = h('select', { onchange: async (e) => { await setEleven({ model: e.target.value }); } }, EL.MODELS.map(([v, l]) => h('option', { value: v, selected: v === (el.model || EL.DEFAULT_MODEL) }, l)));
  const byId = (why) => h('div', {}, h('p', { class: 'note warn' }, why),
    field('ID de la voz (elevenlabs.io › Voices › ⋯ › Copy voice ID)', h('input', { value: el.voice || '', autocapitalize: 'none', onchange: async (e) => { await setEleven({ voice: e.target.value.trim(), voiceName: 'voz propia' }); toast('Voz guardada'); } })));
  EL.voices(el.key).then(async (list) => {
    if (!list.length) { box.replaceChildren(byId('Tu cuenta no tiene voces guardadas.')); return; }
    let cur = list.find((v) => v.id === el.voice);
    if (!cur) { cur = list[0]; await setEleven({ voice: cur.id, voiceName: cur.name }); }
    const audio = new Audio();
    const opt = (v) => h('option', { value: v.id, selected: v.id === cur.id }, `${v.name}${v.accent ? ` · ${v.accent}` : ''}`);
    const group = (l, vs) => (vs.length ? h('optgroup', { label: l }, vs.map(opt)) : null);
    const sel = h('select', { onchange: async (e) => { audio.pause(); cur = list.find((v) => v.id === e.target.value); await setEleven({ voice: cur.id, voiceName: cur.name }); } },
      group('Mis voces', list.filter((v) => v.own)), group('Voces de ElevenLabs', list.filter((v) => !v.own)));
    const sample = () => {
      if (!cur.sample) { toast('Esta voz no tiene muestra.'); return; }
      if (!audio.paused) { audio.pause(); return; }
      audio.src = cur.sample; audio.play().catch(() => toast('No se pudo reproducir la muestra.', 'err'));
    };
    box.replaceChildren(field('Voz', sel), h('button', { class: 'ghost small', onclick: sample }, '▶ Oír muestra'));
  }).catch((e) => box.replaceChildren(byId(e.message)));
  return h('div', {}, box, field('Modelo', model));
}

function elevenView() {
  const el = cfg().eleven || {};
  const key = h('input', { type: 'password', placeholder: 'Pega tu clave de ElevenLabs', autocomplete: 'off' });
  const check = async () => {
    const k = key.value.trim();
    if (k.length < 20) { toast('Pega la clave completa.', 'err'); return; }
    const ok = await busy('Comprobando la clave…', async () => {
      // A key without the Voices permission can still speak: only a rejected key stops here.
      try { await EL.voices(k); } catch (e) { if (!/permiso/.test(e.message)) throw e; }
      await setEleven({ key: k });
      return true;
    });
    if (ok) { toast('✔ ElevenLabs conectado'); route(); }
  };
  return h('section', {}, h('div', { class: 'ptitle' }, back(), h('h2', {}, 'Voz con ElevenLabs')),
    h('div', { class: 'card' },
      el.key ? [h('p', { class: 'ok' }, `✔ Clave guardada (${mask(el.key)})`), voicePicker(el),
        h('button', { class: 'link danger', onclick: async () => { delete S.data.settings.eleven; await save(); route(); } }, 'Quitar la clave')]
        : [h('p', {}, 'La IA lee tus guiones con tu cuenta de ElevenLabs. También limpia tu voz grabada o la pasa a otra voz.'),
          key, h('button', { class: 'primary big', onclick: check }, 'Comprobar y guardar')],
      h('p', { class: 'fine' }, 'La clave se guarda cifrada en este teléfono y sólo se envía a ElevenLabs. Cada voz gasta créditos de tu cuenta.')),
    h('details', { class: 'card help', open: !el.key }, h('summary', {}, '¿Cómo saco mi clave?'),
      h('ol', { class: 'steps' }, h('li', {}, 'Entra a ElevenLabs con tu cuenta. ', ext('https://elevenlabs.io/app/settings/api-keys', 'Abrir')),
        h('li', {}, 'Toca «Create API Key» y ponle un nombre.'),
        h('li', {}, 'Activa los permisos Text to Speech, Speech to Speech, Audio Isolation, Voices (lectura) y User (lectura).'),
        h('li', {}, 'Copia la clave y pégala arriba. Sólo se muestra una vez.')),
      h('p', { class: 'fine' }, 'Con el plan gratuito, ElevenLabs puede rechazar por API las voces de su biblioteca.')));
}

// ✨ Estudio de voz con IA. The person's AI reads the measurements with the voice skills and decides; the noise is
// removed on this device (DeepFilterNet3), by ElevenLabs or by the PC; the finish is always applied here.
// The original is kept apart the first time, to compare (A/B) and go back.
const VOICE_WAIT = [90, 45]; // seconds for the decision and for the review; after that, the fixed rules of the skills
function voiceAsk(c, log) {
  if (!c.baseUrl) return null;
  let turn = 0;
  return (prompt) => {
    const secs = VOICE_WAIT[Math.min(turn++, 1)];
    const stop = new AbortController(); let t;
    const skip = h('button', { class: 'ghost small' }, 'No esperar a la IA');
    document.querySelector('.busy')?.append(skip);
    const late = new Promise((_, rej) => { skip.onclick = () => { stop.abort(new Error('la saltaste')); rej(new Error('elegiste no esperarla')); }; t = setTimeout(() => { stop.abort(new Error('tardó demasiado')); rej(new Error('tu servidor de IA tardó demasiado')); }, secs * 1000); });
    return Promise.race([LLM.askJson({ ...c, timeout: secs }, prompt, { signal: stop.signal, log, temperature: 0.2 }), late]).finally(() => { clearTimeout(t); skip.remove(); });
  };
}

async function improveVoice(p, engine, log) {
  const c = cfg(), origKey = `${p.id}~orig`;
  // Always from the original, never from an already improved version.
  const orig = (await ST.loadVoice(S.session, origKey)) || (await ST.loadVoice(S.session, p.id));
  if (!orig) throw new Error('No encuentro la grabación.');
  let source = orig, by = 'DeepFilterNet3 en este aparato', clean = false; const extra = [];
  if (engine !== 'device') {
    log(engine === 'eleven' ? 'ElevenLabs está aislando tu voz…' : 'Tu PC está limpiando la voz…');
    try {
      const x = engine === 'eleven' ? await EL.enhance(c.eleven, 'isolate', orig) : await EN.pcEnhance(c, 'isolate', orig);
      source = x.blob; clean = true; by = x.attribution || x.label; extra.push(...(x.warnings || []));
    } catch (e) { extra.push(`${e.message} Usé la limpieza con IA de este aparato.`); }
  }
  const skills = enabledSkills(c).filter((s) => s.stage === 'voz');
  const secs = (await EN.decode(orig)).duration;
  const r = await EN.studio(source, { ask: voiceAsk(c, log), log, skills, clean, text: SC.phrases(p).join(' '), seconds: secs });
  if (!(await ST.loadVoice(S.session, origKey))) await ST.saveVoice(S.session, origKey, orig);
  await ST.saveVoice(S.session, p.id, r.blob);
  p.voiceDur = r.duration;
  if (!r.ai) extra.push(!c.baseUrl ? 'Sin servidor de IA conectado: usé los criterios fijos de las skills. Conéctalo en Ajustes para que la IA decida.'
    : !skills.length ? 'Tienes apagadas las skills de voz: usé criterios fijos. Enciéndelas en Skills › Voz.' : `La IA no respondió (${r.note}). Usé los criterios fijos de las skills.`);
  p.voiceEnh = { label: r.ai ? 'estudio con IA' : 'estudio', attribution: by, warnings: [...extra, ...r.warnings], ai: r.ai, reviewed: r.reviewed, why: r.plan.why, rows: r.rows, skills: r.skills, at: Date.now() };
  await save();
}

// Right after recording: improve it at once on this device (free). ElevenLabs is never used here by itself: it costs credits.
async function afterTake(p, msg) {
  if (cfg().voiceAuto !== false) {
    const ok = await busy('Mejorando tu voz con IA…', async (log) => { await improveVoice(p, 'device', log); return true; });
    if (ok) msg = '✔ Voz grabada, sincronizada y mejorada. Compárala con la original.';
  }
  toast(msg); route();
}

function enhanceCard(p) {
  const c = cfg();
  const origKey = `${p.id}~orig`;
  const ab = h('div', { class: 'ab' });
  const pcBox = h('div', { class: 'col' });
  const player = (label, blob) => h('div', {}, h('small', {}, label), h('audio', { controls: true, preload: 'metadata', src: URL.createObjectURL(blob), style: 'width:100%' }));
  (async () => {
    const cur = await ST.loadVoice(S.session, p.id);
    const orig = p.voiceEnh ? await ST.loadVoice(S.session, origKey) : null;
    ab.replaceChildren(...(orig ? [player('A · original', orig), player(`B · mejorada (${p.voiceEnh.label})`, cur)] : cur ? [player('Tu grabación', cur)] : []));
  })();
  const v = p.voiceEnh;
  const info = v ? h('div', {},
    v.why?.length ? h('div', { class: 'vwhy' }, h('b', {}, v.ai ? `🎚 Lo que decidió la IA${v.reviewed ? ' (y revisó)' : ''}` : '🎚 Lo que se arregló'), h('ul', {}, v.why.map((x) => h('li', {}, x)))) : null,
    v.rows?.length ? h('table', { class: 'vrows' }, h('tr', {}, h('th', {}, ''), h('th', {}, 'Antes'), h('th', {}, 'Después')), v.rows.map(([a, b1, b2]) => h('tr', {}, h('td', {}, a), h('td', {}, b1), h('td', {}, b2)))) : null,
    (v.warnings || []).map((w) => h('p', { class: 'note warn' }, `⚠ ${w}`)),
    h('p', { class: 'fine' }, `Ruido: ${v.attribution || v.label}.${v.skills?.length ? ` Skills: ${v.skills.join(', ')}.` : ''} Es automático: escúchala y compárala con la original antes de exportar.`)) : null;
  const apply = async (label, run) => {
    const r = await busy(label, async (log) => {
      const orig = (await ST.loadVoice(S.session, origKey)) || (await ST.loadVoice(S.session, p.id));
      if (!orig) throw new Error('No encuentro la grabación.');
      log('Procesando…');
      const out = await run(orig);
      const buf = await EN.decode(out.blob);
      if (!(await ST.loadVoice(S.session, origKey))) await ST.saveVoice(S.session, origKey, orig);
      await ST.saveVoice(S.session, p.id, out.blob);
      p.voiceDur = buf.duration;
      p.voiceEnh = { label: out.label, attribution: out.attribution, warnings: out.warnings, at: Date.now() };
      await save();
      return out;
    });
    if (r) { toast('✔ Voz mejorada. Compárala con la original.'); route(); }
  };
  const restore = async () => {
    const orig = await ST.loadVoice(S.session, origKey);
    if (!orig) return;
    await ST.saveVoice(S.session, p.id, orig);
    await ST.deleteVoice(S.session, origKey);
    p.voiceDur = (await EN.decode(orig)).duration;
    delete p.voiceEnh; await save(); route();
    toast('Volviste a la grabación original.');
  };

  const engines = [['device', '📱 Aquí'], c.eleven?.key ? ['eleven', '🎧 ElevenLabs'] : null, EN.relayBase(c) ? ['pc', '💻 Mi PC'] : null].filter(Boolean);
  const hints = { device: 'DeepFilterNet3 quita el ruido en este aparato: gratis y tu voz no sale de aquí.', eleven: 'ElevenLabs aísla tu voz (también quita eco). Gasta créditos de tu cuenta.', pc: 'Tu PC quita el ruido y te devuelve la voz por la Wi-Fi.' };
  let engine = engines.some(([k]) => k === c.voiceEngine) ? c.voiceEngine : 'device';
  const hint = h('p', { class: 'fine' }, hints[engine]);
  const pick = engines.length > 1 ? h('div', { class: 'seg' }, engines.map(([k, l]) => h('button', { class: k === engine ? 'on' : '', onclick: (e) => {
    engine = k; hint.textContent = hints[k]; S.data.settings.voiceEngine = k; save();
    pick.querySelectorAll('button').forEach((x) => x.classList.remove('on')); e.currentTarget.classList.add('on');
  } }, l))) : null;
  const go1 = async () => {
    const ok = await busy('Mejorando tu voz con IA…', async (log) => { await improveVoice(p, engine, log); return true; });
    if (ok) { toast('✔ Voz mejorada. Compárala con la original.'); route(); }
  };

  const elBox = h('div', { class: 'col' });
  if (c.eleven?.key) {
    const run = (label, m) => () => apply(`${label}…`, (blob) => EL.enhance(cfg().eleven, m, blob));
    elBox.append(h('button', { class: 'ghost', onclick: run('ElevenLabs: aislando tu voz', 'isolate') }, '🎧 ElevenLabs · sólo aislar mi voz'),
      h('button', { class: 'ghost', onclick: run('ElevenLabs: cambiando la voz', 'voice') }, '🗣 ElevenLabs · pasar a la voz elegida'),
      h('p', { class: 'fine' }, 'Usan créditos de tu cuenta de ElevenLabs. La voz se elige arriba.'));
  }
  if (EN.relayBase(c)) {
    pcBox.append(h('p', { class: 'fine' }, 'Revisando qué puede hacer tu PC…'));
    EN.pcStatus(c).then((st) => {
      const btns = EN.PC_METHODS.map(([k, label]) => h('button', { class: 'ghost', disabled: !st.methods?.[k], onclick: () => {
        if (k.startsWith('el-')) toast('Usa créditos del ElevenLabs configurado en tu PC.');
        apply(`${label}…`, (blob) => EN.pcEnhance(c, k, blob));
      } }, st.methods?.[k] ? label : `${label} · ${k.startsWith('el-') ? 'sin clave en la PC' : 'instala el motor en la PC'}`));
      pcBox.replaceChildren(...btns, ...(st.warnings || []).map((w) => h('p', { class: 'note warn' }, `⚠ ${w}`)));
    }).catch((e) => pcBox.replaceChildren(h('p', { class: 'note warn' }, e.message)));
  }
  const auto = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.voiceAuto !== false, onchange: (e) => { S.data.settings.voiceAuto = e.target.checked; save(); } }), h('span', {}, 'Mejorarla sola cada vez que grabe'));
  return h('div', { class: 'card' },
    h('h3', {}, '✨ Mejorar mi voz con IA'),
    h('p', { class: 'muted' }, 'La IA mide tu grabación, decide con las skills de voz qué arreglar (ruido, graves, claridad, eses, volumen) y revisa el resultado. La sincronía con las animaciones no cambia.'),
    ab, info, pick, hint,
    h('button', { class: 'primary', onclick: go1 }, v ? '↻ Mejorar otra vez' : '✨ Mejorar mi voz con IA'),
    auto,
    v ? h('button', { class: 'link', onclick: restore }, '↺ Volver a la grabación original') : null,
    h('details', { class: 'help' }, h('summary', {}, 'Más opciones'),
      h('div', { class: 'col' }, h('button', { class: 'ghost', onclick: () => apply('Limpiando la voz en el celular…', EN.quickClean) }, '📱 Limpieza rápida (sin IA)')),
      elBox, pcBox));
}

// ── video ──
async function saveAndShare(blob, name, { share = true } = {}) {
  if (native()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const data = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.readAsDataURL(blob); });
    // Documents is visible in the Files app; when Android refuses it (scoped storage) the app's own folder works.
    let saved, where = 'Documentos/ReelForge';
    try { saved = await Filesystem.writeFile({ path: `ReelForge/${name}`, data, directory: Directory.Documents, recursive: true }); }
    catch { saved = await Filesystem.writeFile({ path: `ReelForge/${name}`, data, directory: Directory.External, recursive: true }); where = 'la carpeta de la app'; }
    if (share) {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: name, files: [saved.uri], dialogTitle: 'Publicar o guardar el reel' }).catch(() => {});
    } else toast(`Guardado en ${where}`);
    return { uri: saved.uri, where, name };
  }
  const file = new File([blob], name, { type: blob.type });
  if (share && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }).catch(() => {}); return; }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
}

const fileName = (p) => `${(p.title || 'reel').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'reel'}.mp4`;

// 🎵 Music that follows the mood of the reel: the AI writes the score and the app plays it.
function musicCard(p) {
  const box = h('div', { class: 'card' }), retune = () => document.querySelectorAll('canvas.pv').forEach((x) => x.retune?.());
  const set = async (score, mood) => { p.score = score; if (mood) p.mood = mood; await save(); paint(); retune(); };
  let turn = 0;
  function paint() {
    const sc = MU.scoreOf(p), vol = p.music ?? 0.16, off = vol <= 0;
    const loud = async (v) => { p.music = v; await save(); paint(); retune(); };
    box.replaceChildren(h('h3', {}, '🎵 Música de fondo'),
      h('p', { class: 'muted' }, off ? 'Sin música.' : `${sc.name ? `«${sc.name}» · ` : ''}${MU.MOODS[sc.mood].icon} ${MU.MOODS[sc.mood].name} · ${sc.bpm} pulsos por minuto · ${sc.by === 'ia' ? 'compuesta por la IA' : 'compuesta por la app'}`),
      h('label', {}, 'Mood'),
      h('div', { class: 'chips' }, Object.entries(MU.MOODS).map(([k, m]) => h('button', { class: `chip ${sc.mood === k ? 'on' : ''}`, 'aria-pressed': sc.mood === k ? 'true' : 'false', onclick: () => set(MU.autoScore(p, k), k) }, `${m.icon} ${m.name}`))),
      h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: async () => {
        const s = await busy('Componiendo la música…', (log) => MU.composeMusic(cfg(), p, { mood: p.mood || 'auto', log, signal: log.signal }));
        if (s) { await set(s); toast(s.by === 'ia' ? '✔ Música nueva. Escúchala con ▶' : 'La IA no respondió: la compuso la app. Escúchala con ▶'); }
      } }, '✨ Componer con IA'), h('button', { class: 'ghost', onclick: () => set(MU.autoScore(p, sc.mood, ++turn)) }, '🎲 Otra variación')),
      p.mood ? h('button', { class: 'link', onclick: async () => { delete p.mood; await set(MU.autoScore(p)); } }, 'Que el mood siga al guion') : '',
      field('Volumen', h('input', { type: 'range', min: 0, max: 0.4, step: 0.02, value: vol, onchange: (e) => loud(Number(e.target.value)) })),
      h('p', { class: 'fine' }, 'Es música original: la IA escribe los acordes, la melodía y el ritmo, y la app los toca. Con voz, suena detrás; sin voz, sube sola.'));
  }
  paint();
  return box;
}

function videoTab(p) {
  if (!p.board) return h('div', { class: 'empty' }, h('p', {}, 'Primero planea las escenas.'), h('button', { class: 'primary', onclick: () => go(`#/p/${p.id}/escenas`) }, 'Ir a escenas'));
  const c = cfg();
  const themes = h('div', { class: 'chips' }, Object.entries(THEMES).map(([id, th]) =>
    h('button', { class: `chip theme ${themeOf(p) === id ? 'on' : ''}`, style: `--c:${th.accent}`, onclick: async () => { S.data.settings.theme = p.theme = id; if (p.opts) p.opts.theme = id; await save(); route(); } }, th.name)));
  const bar = h('div', { class: 'progress' }, h('i'));
  const exportIt = async (share) => {
    const blob = await busy('Exportando MP4…', async (log) => {
      const blobV = p.voiceDur ? await ST.loadVoice(S.session, p.id) : null;
      const voiceBuffer = blobV ? await EN.decode(blobV) : null;
      const proj = { ...p, times: SC.phraseTimes(p, p.voiceDur) };
      const images = await loadImages(p);
      await fonts;
      return exportMp4(proj, { look: lookOf(p), theme: themeOf(p), power: c.power, closer: c.closer, handle: c.handle, music: p.music ?? 0.16, score: MU.scoreOf(p), images }, {
        voiceBuffer, signal: log.signal, onProgress: (x) => { log(`${Math.round(x * 100)} %`); bar.firstChild.style.width = `${x * 100}%`; },
      });
    });
    if (!blob) return;
    p.exported = Date.now();
    if (!native()) await ST.saveVideo(S.session, p.id, blob).catch(() => {});
    const file = await saveAndShare(blob, fileName(p), { share });
    if (file) p.file = file;
    await save();
    route();
  };
  return h('div', {},
    preview(p),
    musicCard(p),
    kindOf(p) === 'ilustrado' ? h('div', { class: 'card' }, h('h3', {}, 'Colores'), h('div', { class: 'chips' }, Object.entries(PALETTES).map(([id, x]) => h('button', { class: `chip theme ${paletteOf(p) === id ? 'on' : ''}`, style: `--c:${x.stops[0]}`, onclick: async () => { p.pal = id; if (p.opts) p.opts.pal = id; await save(); route(); } }, x.name))))
      : h('div', { class: 'card' }, h('label', {}, `Estilo de animación · ${Object.keys(LOOKS).length}`), lookPicker(p),
        h('label', {}, 'Color'), themes, LOOKS[lookOf(p)]?.p ? h('p', { class: 'muted' }, 'Este estilo trae sus propios colores. El tema se usa en Limpio, Letrero neón y Tipografía cinética.') : null),
    !canExport() ? h('div', { class: 'note warn' }, 'Este navegador no puede exportar video. Usa la app de Android o Chrome actualizado.') : null,
    bar,
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => exportIt(false) }, '⬇ Guardar MP4'), h('button', { class: 'primary', onclick: () => exportIt(true) }, '↗ Exportar y compartir')),
    p.exported && !native() ? h('button', { class: 'ghost', onclick: async () => {
      const b = await ST.loadVideo(S.session, p.id);
      if (b) await saveAndShare(b, fileName(p), { share: true }); else toast('Ese video ya no está guardado: expórtalo otra vez.');
    } }, `▶ Último video (${when(p.exported)})`) : null,
    h('button', { class: 'link', onclick: () => go(`#/p/${p.id}/publicar`) }, 'Textos para publicar y programar ›'));
}

// ── publish ──
function copyBtn(text) {
  return h('button', { class: 'ghost small', onclick: async () => { await navigator.clipboard.writeText(text).catch(() => {}); toast('Copiado'); } }, 'Copiar');
}
function netCard(name, parts) {
  const full = parts.filter(Boolean).join('\n\n');
  return h('div', { class: 'card net' }, h('div', { class: 'nh' }, h('b', {}, name), copyBtn(full)), h('pre', {}, full));
}
const tags = (a) => (Array.isArray(a) ? a : String(a || '').split(/\s+/)).filter(Boolean).map((x) => (x.startsWith('#') ? x : `#${x}`)).join(' ');

function publishTab(p) {
  const gen = async () => {
    const t = await busy('Escribiendo los textos de cada red…', (log) => SC.publishTexts(cfg(), p, { log, signal: log.signal }));
    if (!t) return;
    p.publish = t; await save(); route();
  };
  const x = p.publish;
  return h('div', {},
    !x ? h('div', { class: 'empty' }, h('p', {}, 'Título, descripción y hashtags distintos para cada red, con las skills de publicación activas.'), h('button', { class: 'primary big', onclick: gen }, '📣 Escribir textos')) : h('div', {},
      netCard('YouTube Shorts', [x.youtube?.title, x.youtube?.description, tags(x.youtube?.hashtags)]),
      netCard('Instagram Reels', [x.instagram?.caption, tags(x.instagram?.hashtags)]),
      netCard('TikTok', [x.tiktok?.caption, tags(x.tiktok?.hashtags)]),
      netCard('Facebook Reels', [x.facebook?.title, x.facebook?.caption, tags(x.facebook?.hashtags)]),
      x.pinned ? netCard('Comentario fijado', [x.pinned]) : null,
      h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: gen }, '↻ Reescribir'), h('button', { class: 'primary', onclick: () => go(`#/p/${p.id}/video`) }, '↗ Compartir el video'))),
    h('p', { class: 'fine' }, 'Al compartir, elige la app de YouTube, Instagram, TikTok o Facebook y pega el texto copiado.'),
    scheduleCard(p),
    h('button', { class: 'link danger', onclick: async () => {
      if (!confirm('¿Borrar este proyecto, su voz, sus fotos y su video? No se puede deshacer.')) return;
      await NT.cancelPost(p);
      await ST.deleteVoice(S.session, p.id);
      await ST.deleteVideo(S.session, p.id).catch(() => {});
      for (const sc of p.board || []) if (sc.img) await ST.deleteImage(S.session, sc.img);
      S.data.projects = S.data.projects.filter((q) => q.id !== p.id); await save(); go('#/proyectos');
    } }, 'Borrar proyecto'));
}

const NETS = ['YouTube', 'Instagram', 'TikTok', 'Facebook'];
const localInput = (t) => { const d = new Date(t - new Date(t).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

function scheduleCard(p) {
  const st = statusOf(p);
  const next = p.schedule?.at || (() => { const d = new Date(Date.now() + 864e5); d.setHours(19, 0, 0, 0); return d.getTime(); })();
  const at = h('input', { type: 'datetime-local', value: localInput(next), min: localInput(Date.now()) });
  const picked = new Set(p.schedule?.nets || p.published_on || NETS);
  const nets = h('div', { class: 'chips' }, NETS.map((n) => h('button', { class: `chip ${picked.has(n) ? 'on' : ''}`, onclick: (e) => {
    picked.has(n) ? picked.delete(n) : picked.add(n); e.currentTarget.classList.toggle('on');
  } }, n)));
  const program = async () => {
    const t = new Date(at.value).getTime();
    if (!t || t < Date.now() + 60000) return toast('Elige una fecha y hora futuras.', 'err');
    p.schedule = { at: t, nets: [...picked] };
    delete p.published;
    await save();
    const ok = await NT.schedulePost(p, t).catch(() => false);
    toast(ok ? `🔔 Te aviso el ${when(t)}` : native() ? 'Programado. Activa las notificaciones de ReelForge para recibir el aviso.' : `Programado para el ${when(t)}. En la web lo verás al abrir la app.`);
    route();
  };
  const unschedule = async () => { await NT.cancelPost(p); delete p.schedule; await save(); route(); };
  const markPublished = async () => {
    p.published = Date.now(); p.published_on = [...picked]; await NT.cancelPost(p); delete p.schedule; await save();
    toast('✔ Marcado como publicado'); route();
  };
  return h('div', { class: 'card sched' },
    h('div', { class: 'ph' }, h('h3', {}, 'Programar y notificar'), h('span', { class: `badge ${STATUS[st][1]}` }, STATUS[st][0])),
    st === 'publicado' ? h('p', { class: 'muted' }, `Publicado el ${when(p.published)}${p.published_on?.length ? ` en ${p.published_on.join(', ')}` : ''}.`) : null,
    st === 'programado' ? h('p', { class: 'muted' }, `🔔 Aviso el ${when(p.schedule.at)}.`) : null,
    field('Redes', nets), field('Fecha y hora de publicación', at),
    h('div', { class: 'row' },
      h('button', { class: 'ghost', onclick: program }, st === 'programado' ? '↻ Reprogramar' : '🔔 Programar aviso'),
      h('button', { class: 'primary', onclick: markPublished }, '✔ Marcar publicado')),
    st === 'programado' ? h('button', { class: 'link', onclick: unschedule }, 'Quitar la programación') : null,
    st === 'publicado' ? h('button', { class: 'link', onclick: async () => { delete p.published; delete p.published_on; await save(); route(); } }, 'Marcar como no publicado') : null,
    h('p', { class: 'fine' }, 'Las redes no permiten que otra app publique por ti sin su verificación; a la hora elegida ReelForge te avisa y, al tocar el aviso, abre este proyecto con los textos listos para copiar y el video para compartir.'));
}

// ── skills ──
function skillsView() {
  const c = cfg();
  const toggle = async (id, on) => {
    const cur = new Set(SKILLS.map((s) => s.id).filter((x) => isOn(c, x)));
    on ? cur.add(id) : cur.delete(id);
    S.data.settings.skills = [...cur]; S.data.settings.skillsSeen = SKILLS_BATCH; await save();
  };
  return h('section', {}, h('h2', {}, 'Skills profesionales'),
    h('p', { class: 'muted' }, 'Reglas que la IA sigue en cada etapa. Todas vienen integradas y funcionan con tu FreeLLMAPI.'),
    Object.entries(STAGES).map(([stage, label]) => h('div', {}, h('h3', {}, label),
      SKILLS.filter((s) => s.stage === stage).map((s) => h('details', { class: 'skill' },
        h('summary', {}, h('span', { class: 'si' }, s.icon), h('div', {}, h('b', {}, s.name), h('small', {}, s.summary)),
          h('label', { class: 'switch', onclick: (e) => e.stopPropagation() }, h('input', { type: 'checkbox', checked: isOn(c, s.id), onchange: (e) => toggle(s.id, e.target.checked) }), h('i'))),
        h('pre', {}, s.rules))))));
}

// ── channels ──
function channelsView(openId) {
  S.data.channels ||= [];
  const net = h('select', {}, Object.entries(CH.NETS).map(([v, l]) => h('option', { value: v }, l)));
  const handle = h('input', { placeholder: '@tucanal  o  enlace del canal', autocapitalize: 'none' });
  const add = async () => {
    const v = handle.value.trim();
    if (!v) return toast('Escribe el @usuario o el enlace del canal.');
    const ch = { id: uid(), net: net.value, handle: v, name: v, videos: [], notes: '', report: null, added: Date.now() };
    if (ch.net === 'youtube') {
      const r = await busy('Leyendo el canal de YouTube…', () => CH.fetchYoutube(v, cfg().cloud));
      if (!r) return;
      Object.assign(ch, { name: r.name || v, channelId: r.channelId, videos: r.videos, fetched: Date.now() });
    }
    S.data.channels.unshift(ch); await save(); go(`#/canales/${ch.id}`);
  };
  const open = S.data.channels.find((c) => c.id === openId);
  if (open) return channelDetail(open);
  return h('section', {}, h('h2', {}, 'Canales'),
    h('p', { class: 'muted' }, 'Agrega tus canales y analízalos con las skills profesionales: qué funciona, qué no y qué reels hacer después.'),
    h('div', { class: 'card' }, field('Red', net), field('Canal', handle), h('button', { class: 'primary', onclick: add }, '＋ Agregar canal'),
      h('p', { class: 'fine' }, 'YouTube se lee solo (últimos 15 videos con vistas). En TikTok, Instagram y Facebook pegas tus títulos y números.')),
    S.data.channels.map((c) => h('button', { class: 'pcard', onclick: () => go(`#/canales/${c.id}`) },
      h('div', { class: 'ph' }, h('b', {}, c.name), h('span', { class: 'badge b' }, CH.NETS[c.net])),
      h('small', {}, `${c.videos.length} videos${c.report ? ` · puntaje ${c.report.puntaje}/100 · analizado ${when(c.report.at)}` : ' · sin analizar'}`))));
}

function channelDetail(ch) {
  const manual = h('textarea', { rows: 6, placeholder: 'Un video por línea:  Título | vistas\nEj.: Lo que nadie te dice del café | 12.4K', value: ch.net === 'youtube' ? '' : ch.videos.map((v) => `${v.title} | ${v.views}`).join('\n') });
  const notes = h('textarea', { rows: 2, placeholder: 'Opcional: a quién le hablas, qué quieres lograr…', value: ch.notes || '' });
  const keep = async () => { if (ch.net !== 'youtube') ch.videos = CH.parseManual(manual.value); ch.notes = notes.value.trim(); await save(); };
  const r = ch.report;
  const list = (title, arr) => (arr?.length ? h('div', {}, h('h4', {}, title), h('ul', {}, arr.map((x) => h('li', {}, x)))) : null);
  return h('section', {},
    h('div', { class: 'ptitle' }, h('button', { class: 'back', onclick: () => go('#/canales') }, '‹'), h('h2', {}, ch.name)),
    h('div', { class: 'card' },
      h('p', { class: 'muted' }, `${CH.NETS[ch.net]} · ${ch.handle}`),
      ch.net === 'youtube'
        ? h('div', {}, h('p', { class: 'fine' }, `${ch.videos.length} videos leídos${ch.fetched ? ` el ${when(ch.fetched)}` : ''}.`),
          h('ol', { class: 'vids' }, ch.videos.slice(0, 15).map((v) => h('li', {}, v.title, v.views ? h('small', {}, ` · ${v.views.toLocaleString('es')} vistas`) : null))),
          h('button', { class: 'ghost small', onclick: async () => {
            const x = await busy('Actualizando…', () => CH.fetchYoutube(ch.channelId || ch.handle, cfg().cloud));
            if (!x) return; Object.assign(ch, { videos: x.videos, fetched: Date.now() }); await save(); route();
          } }, '↻ Actualizar videos'))
        : field('Tus videos recientes', manual),
      field('Notas', notes),
      h('button', { class: 'primary', onclick: async () => {
        await keep();
        const rep = await busy('Analizando con las skills…', (log) => CH.analyze(cfg(), ch, { log, signal: log.signal }));
        if (!rep) return; ch.report = rep; await save(); route();
      } }, r ? '↻ Analizar otra vez' : '✦ Analizar con skills')),
    r ? h('div', { class: 'card report' },
      h('div', { class: 'score' }, h('b', {}, r.puntaje), h('span', {}, '/100')),
      h('p', {}, r.resumen),
      list('Fortalezas', r.fortalezas), list('Debilidades', r.debilidades), list('Patrones ganadores', r.patrones),
      list('Ganchos listos para usar', r.ganchos), list('SEO y palabras clave', r.seo),
      r.frecuencia ? h('p', {}, h('b', {}, 'Frecuencia: '), r.frecuencia) : null,
      r.horario ? h('p', {}, h('b', {}, 'Mejor horario: '), r.horario) : null,
      r.ideas.length ? h('div', {}, h('h4', {}, 'Próximos reels'), r.ideas.map((i) => h('div', { class: 'idea' },
        h('b', {}, i.tema), i.gancho ? h('p', {}, `🪝 ${i.gancho}`) : null, i.por_que ? h('small', {}, i.por_que) : null,
        h('button', { class: 'ghost small', onclick: () => { S.prefill = { topic: i.tema, source: `Gancho sugerido: ${i.gancho}\nPor qué funciona en ${ch.name}: ${i.por_que}` }; go('#/crear'); } }, '＋ Crear este reel')))) : null) : null,
    h('button', { class: 'link danger', onclick: async () => {
      if (!confirm('¿Quitar este canal y su análisis?')) return;
      S.data.channels = S.data.channels.filter((c) => c.id !== ch.id); await save(); go('#/canales');
    } }, 'Quitar canal'));
}

// ── settings ──
const back = (to = '#/ajustes') => h('button', { class: 'back', onclick: () => go(to) }, '‹');
const mask = (k) => (k ? `${k.slice(0, 4)}••••${k.slice(-4)}` : '');
const copy = (text, label = 'Copiar') => h('button', { class: 'ghost small', onclick: async () => { await navigator.clipboard.writeText(text).catch(() => {}); toast('Copiado'); } }, label);
const ext = (href, label) => h('a', { class: 'ext', href, target: '_blank', rel: 'noopener' }, label, ' ↗');
const IMG = (n) => `${import.meta.env.BASE_URL}guide/${n}`;

function useEngine(baseUrl, apiKey, extra = {}) {
  LLM.forgetRank();
  S.data.settings = { ...S.data.settings, baseUrl, apiKey, model: 'auto', ...extra };
  for (const k of ['pc', 'phone']) if (!(k in extra)) delete S.data.settings[k];
  return save();
}

async function testNow(out) {
  const r = await busy('Probando el motor…', () => LLM.testEngine(cfg()));
  if (r) { out.textContent = `✔ Responde en ${(r.ms / 1000).toFixed(1)} s: «${r.reply}»`; out.className = 'ok'; }
  return r;
}

function settingsView() {
  const c = cfg();
  const direct = DR.directOf(c.baseUrl);
  const where = !c.baseUrl ? 'Sin conectar' : direct ? `✳ ${DR.DIRECT[direct].label} · ${c.model}` : CL.isCloud(c.baseUrl) ? '☁ Mi servidor en la nube' : c.pc ? `💻 Mi PC (${c.pc.pc || c.pc.host})` : c.phone ? `📱 Este teléfono (${new URL(c.baseUrl).host})` : `✍ ${c.baseUrl}`;
  const opt = (href, ic, title, sub, on) => h('button', { class: `opt ${on ? 'on' : ''}`, onclick: () => go(href) }, h('i', {}, ic), h('div', {}, h('b', {}, title), h('small', {}, sub)), h('span', {}, '›'));
  const handle = h('input', { value: c.handle, placeholder: '@tucanal', autocapitalize: 'none' });
  const closer = h('input', { value: c.closer });
  const niche = h('input', { value: c.niche });
  const lang = h('select', {}, [['es', 'Español'], ['en', 'English']].map(([v, l]) => h('option', { value: v, selected: c.lang === v }, l)));
  const daily = h('input', { type: 'time', value: c.daily || '' });
  let power = c.power;
  const powers = h('div', { class: 'seg' }, Object.entries(LLM.POWERS).map(([id, x]) =>
    h('button', { class: id === power ? 'on' : '', onclick: (e) => { power = id; powers.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); S.data.settings = { ...S.data.settings, power }; save().then(() => toast(`Potencia ${x.label}`)); } }, x.label)));
  const out = h('p', { class: 'muted' });
  const agentSays = h('p', { class: 'fine' });
  const agent = !c.baseUrl || direct ? null : h('div', {},
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: c.fusion !== false, onchange: (e) => { const on = e.target.checked; S.data.settings = { ...S.data.settings, fusion: on }; save().then(() => toast(on ? 'Agente Opus activado' : 'Agente Opus apagado')); } }), '✳ Agente Claude · Opus (fusion)'),
    h('p', { class: 'fine' }, 'Varios modelos de tu servidor escriben a la vez y un juez une lo mejor. Es el equivalente de FreeLLMAPI: el Opus de Anthropic sólo interviene si agregas tu clave de Claude. Tarda más y gasta más peticiones. Con «Rápida» no se usa.'), agentSays);
  if (agent) LLM.hasFusion(c).then((ok) => { agentSays.textContent = ok ? '✔ Tu servidor puede usarlo.' : 'Tu servidor no responde, no tiene claves o no incluye fusion. ReelForge usa el modelo más fuerte que encuentre.'; agentSays.className = ok ? 'ok' : 'fine'; }).catch(() => {});
  const store = async () => {
    S.data.settings = { ...S.data.settings, handle: handle.value.trim(), closer: closer.value.trim() || LLM.DEFAULT_SETTINGS.closer, niche: niche.value.trim() || LLM.DEFAULT_SETTINGS.niche, lang: lang.value, daily: daily.value };
    await save();
    const ok = await NT.setDaily(daily.value).catch(() => false);
    toast(daily.value && native() && !ok ? 'Guardado. Activa las notificaciones para el aviso diario.' : 'Guardado');
  };
  return h('section', {}, h('h2', {}, 'Ajustes'),
    h('div', { class: 'card' }, h('h3', {}, 'Conectar motor de IA'), h('p', { class: 'muted' }, `Ahora: ${where}`),
      opt('#/ajustes/nube', '☁', 'Mi servidor (automático)', c.cloud ? `Creado con ${c.cloud.email}. Aliméntalo con tus claves gratis.` : 'Se crea con tu correo: dirección y clave propias.', CL.isCloud(c.baseUrl)),
      opt('#/ajustes/pc', '💻', 'Mi PC con FreeLLMAPI', 'Escanea el QR de ReelForge en la PC o búscala en tu Wi-Fi.', !!c.pc),
      opt('#/ajustes/telefono', '📱', 'Servidor en este teléfono (Termux)', 'Tu propio servidor de IA dentro del teléfono, con un comando. Sin PC.', !!c.phone),
      opt('#/ajustes/directo', '✳', 'Claude o ChatGPT', 'Directo con tu clave API de Anthropic u OpenAI, sin servidor.', !!direct),
      opt('#/ajustes/manual', '🔌', 'IP y clave API', 'Escribe la IP de tu PC y la clave de FreeLLMAPI. Funciona en la web y en la app; también con un servidor propio o un túnel.', c.baseUrl && !c.pc && !c.phone && !direct && !CL.isCloud(c.baseUrl)),
      opt('#/ajustes/guia', '📖', 'Guía con imágenes', 'Cómo obtener la clave y alimentar las API paso a paso.'),
      c.baseUrl ? h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => testNow(out) }, 'Probar conexión'),
        direct ? null : h('button', { class: 'primary', onclick: async () => {
          const m = await busy('Buscando los modelos más fuertes…', async () => LLM.rankModels(await LLM.listModels(cfg())));
          if (!m) return;
          S.data.settings = { ...S.data.settings, model: m, power: 'maxima', timeout: 300 };
          await save(); toast('⚡ Máxima potencia activada'); route();
        } }, '⚡ Máxima potencia')) : null,
      out, field('Potencia', powers), agent),
    h('div', { class: 'card' }, h('h3', {}, 'Voz'), opt('#/ajustes/voz', '🗣', 'Voz con ElevenLabs', c.eleven?.key ? `Conectado${c.eleven.voiceName ? ` · ${c.eleven.voiceName}` : ''}` : 'Con tu clave: la IA lee el guion o mejora tu voz.', !!c.eleven?.key)),
    h('div', { class: 'card' }, h('h3', {}, 'Canal'), field('Tu cuenta', handle), field('Texto del botón final', closer), field('Nicho', niche), field('Idioma', lang)),
    h('div', { class: 'card' }, h('h3', {}, 'Notificaciones'), field('Aviso diario para publicar (opcional)', daily),
      h('p', { class: 'fine' }, 'Además, cada reel programado en «Publicar» te avisa a su hora.')),
    h('button', { class: 'primary big', onclick: store }, 'Guardar'),
    h('div', { class: 'card' }, h('h3', {}, `Cuenta · ${S.session.id}`),
      h('div', { class: 'row' },
        h('button', { class: 'ghost', onclick: async () => { await ST.logout(); S.session = null; S.data = null; go('#/'); route(); } }, 'Cerrar sesión'),
        h('button', { class: 'ghost danger', onclick: async () => {
          if (!confirm('¿Borrar tu cuenta, tus ajustes y todos tus proyectos, fotos y videos de este teléfono? No se puede deshacer.')) return;
          await ST.deleteAccount(S.session); S.session = null; S.data = null; route();
        } }, 'Borrar cuenta'))),
    h('p', { class: 'fine center' }, 'ReelForge Móvil 1.10 · código abierto · ', ext('https://humanx123.github.io/reelforge-mobile/descargar/#guia', 'Guía paso a paso')));
}

// ☁ Personal cloud server: created from the email, fed with the user's free provider keys.
function cloudView() {
  const c = cfg();
  const box = h('div', {});
  const out = h('p', { class: 'muted' });
  if (!c.cloud) {
    const email = h('input', { type: 'email', value: isEmail(S.session.id) ? S.session.id : '', placeholder: 'Tu correo', autocapitalize: 'none' });
    const pw = h('input', { type: 'password', placeholder: 'Tu contraseña de ReelForge' });
    return h('section', {}, h('div', { class: 'ptitle' }, back(), h('h2', {}, 'Mi servidor')),
      h('div', { class: 'card' }, h('p', {}, 'Tu servidor personal se genera con tu correo: una dirección y una clave sólo tuyas, que funcionan con Wi-Fi o datos, sin dejar la PC encendida.'),
        email, pw, h('button', { class: 'primary big', onclick: async () => {
          if (!isEmail(email.value)) return toast('Escribe un correo válido.', 'err');
          if (pw.value.length < 8) return toast('La contraseña tiene al menos 8 caracteres.', 'err');
          if (await linkCloud(email.value.trim().toLowerCase(), pw.value)) route();
        } }, 'Crear mi servidor')));
  }
  const cl = c.cloud;
  const paint = async () => {
    box.replaceChildren(h('p', { class: 'muted' }, 'Leyendo tus proveedores…'));
    let list;
    try { list = await CL.providers(cl); } catch (e) { box.replaceChildren(h('p', { class: 'note warn' }, e.message)); return; }
    const fed = list.filter((x) => x.set).length;
    if (fed !== (cl.fed || 0)) { cl.fed = fed; S.data.settings.cloud = { ...cl }; save(); }
    box.replaceChildren(
      h('p', { class: fed ? 'ok' : 'note warn' }, fed ? `✔ ${fed} proveedor${fed > 1 ? 'es' : ''} conectado${fed > 1 ? 's' : ''}. Tu servidor salta al siguiente si uno se agota.` : 'Tu servidor aún no tiene claves. Agrega al menos una (Google AI Studio o Groq son las más fáciles y gratis).'),
      ...list.map((x) => {
        const key = h('input', { type: 'password', placeholder: `Pega tu clave de ${x.label}`, autocomplete: 'off' });
        return h('div', { class: `prov ${x.set ? 'set' : ''}` },
          h('div', { class: 'ph' }, h('b', {}, x.label), x.set ? h('span', { class: 'badge ok' }, x.masked) : ext(x.keyUrl, 'Obtener clave')),
          x.set ? h('button', { class: 'link danger', onclick: async () => { if (await busy('Quitando…', () => CL.removeProvider(cl, x.id))) paint(); } }, 'Quitar')
            : h('div', { class: 'row' }, key, h('button', { class: 'primary small', onclick: async () => {
              if (key.value.trim().length < 10) return toast('Pega la clave completa.', 'err');
              const r = await busy(`Comprobando la clave de ${x.label}…`, () => CL.setProvider(cl, x.id, key.value.trim()));
              if (r) { toast(`✔ ${x.label} conectado`); paint(); }
            } }, 'Guardar')));
      }));
  };
  paint();
  const using = cfg().baseUrl === cl.baseUrl;
  return h('section', {}, h('div', { class: 'ptitle' }, back(), h('h2', {}, 'Mi servidor')),
    h('div', { class: 'card' }, h('h3', {}, 'Tu dirección y tu clave'),
      h('p', { class: 'fine' }, `Generadas para ${cl.email}. Sirven en esta app y en cualquier programa compatible con OpenAI.`),
      h('div', { class: 'kv' }, h('span', {}, 'Dirección'), h('code', {}, cl.baseUrl), copy(cl.baseUrl)),
      h('div', { class: 'kv' }, h('span', {}, 'Clave'), h('code', {}, mask(cl.apiKey)), copy(cl.apiKey)),
      using ? h('p', { class: 'ok' }, '✔ Es tu motor actual.') : h('button', { class: 'primary', onclick: async () => { await useEngine(cl.baseUrl, cl.apiKey); toast('Motor: Mi servidor'); route(); } }, 'Usar como motor'),
      using ? h('button', { class: 'ghost small', onclick: () => testNow(out) }, 'Probar') : null, out),
    h('div', { class: 'card' }, h('h3', {}, 'Alimentar mi servidor'),
      h('p', { class: 'fine' }, 'Cada proveedor da una clave gratis. Toca «Obtener clave», inicia sesión, crea la clave, cópiala y pégala aquí. Se comprueba antes de guardarse y se guarda cifrada.'),
      box),
    h('details', { class: 'card help' }, h('summary', {}, '¿Cómo saco cada clave?'), providerSteps()));
}

const PROVIDER_STEPS = [
  ['Google AI Studio (Gemini)', 'https://aistudio.google.com/apikey', 'Entra con tu cuenta de Google › «Create API key» › elige o crea un proyecto › copia la clave (empieza con AIza).'],
  ['Groq', 'https://console.groq.com/keys', 'Crea tu cuenta › «Create API Key» › ponle un nombre › copia la clave (empieza con gsk_). Sólo se muestra una vez.'],
  ['Cerebras', 'https://cloud.cerebras.ai/platform', 'Crea tu cuenta › menú «API Keys» › «Generate API Key» › copia (empieza con csk-).'],
  ['Mistral', 'https://console.mistral.ai/api-keys', 'Crea tu cuenta › elige el plan gratis «Experiment» › «Create new key» › copia.'],
  ['OpenRouter', 'https://openrouter.ai/settings/keys', 'Crea tu cuenta › «Create Key» › copia (empieza con sk-or-). Usa los modelos «:free».'],
  ['NVIDIA NIM', 'https://build.nvidia.com/settings/api-keys', 'Crea tu cuenta de NVIDIA › «Generate API Key» › copia (empieza con nvapi-).'],
];
const providerSteps = () => h('ol', { class: 'steps' }, PROVIDER_STEPS.map(([n, url, t]) => h('li', {}, h('b', {}, n), ' — ', t, ' ', ext(url, 'Abrir'))));

// 📱 FreeLLMAPI inside the phone, with Termux. The command lives in public/termux.sh.
const TERMUX_CMD = 'curl -fsSL https://humanx123.github.io/reelforge-mobile/termux.sh | bash';
const BUTTONS_CMD = `${TERMUX_CMD} -s -- --botones`;
const command = (cmd) => h('div', { class: 'cmd' }, h('pre', {}, cmd), copy(cmd));
const PHONE_INTRO = 'Instala tu propio FreeLLMAPI dentro del teléfono. Las claves se guardan cifradas aquí, sin PC y sin cuenta. Necesitas Android 7 o más nuevo y unos 500 MB libres.';
const TERMUX_PAGE = 'https://f-droid.org/packages/com.termux/';
const manualSteps = (cmd) => h('ol', { class: 'steps' },
  h('li', {}, h('b', {}, 'Instala Termux'), ' desde F-Droid (la de Google Play está limitada). ', ext(TERMUX_PAGE, 'Descargar Termux')),
  h('li', {}, h('b', {}, 'Abre Termux y pega este comando'), ' (mantén pulsada la pantalla › Paste) y pulsa Enter:', command(cmd)),
  h('li', {}, h('b', {}, 'Agrega tus claves'), ' en el menú que aparece (si Android pregunta si Termux puede seguir en segundo plano, acepta). Gemini o Groq son gratis; Claude, de pago, da la mejor calidad. Agrega las que quieras: el menú sigue abierto hasta que escribas 0.'),
  h('li', {}, h('b', {}, 'Conecta: '), native() ? 'al terminar, Termux abre esta app y pregunta si quieres usarlo. Acepta y listo.' : 'copia aquí la clave que muestra Termux al terminar.'));

// How to add more providers from Termux. Shown in «Servidor en este teléfono» and in the guide.
const moreKeys = (where) => [
  h('ol', { class: 'steps' },
    h('li', {}, native() && cfg().phone ? ['Toca ', h('b', {}, '🔑 Claves'), `${where}, o escribe esto en Termux:`] : 'Escribe esto en Termux:', command('reelforge claves')),
    h('li', {}, 'Escribe el número o el nombre del proveedor y pulsa Enter.'),
    h('li', {}, 'Cuando pregunte «¿Abro esa página?», pulsa Enter. En el navegador inicia sesión, crea la clave y cópiala.'),
    h('li', {}, 'Vuelve a Termux, mantén pulsada la pantalla › Paste y pulsa Enter. La clave no se ve al pegarla: es normal. Se comprueba en ese momento.'),
    h('li', {}, 'El menú vuelve a salir para agregar otra. Escribe 0 cuando termines.')),
  h('h4', {}, 'Cuál elegir'),
  h('ul', {},
    h('li', {}, h('b', {}, 'La mejor calidad: '), 'Claude (Anthropic). Se paga por uso. Atajo:', command('reelforge claves claude')),
    h('li', {}, h('b', {}, 'Claude, GPT y Gemini con una sola clave: '), 'OpenRouter con saldo o Vercel AI Gateway.'),
    h('li', {}, h('b', {}, 'Gratis: '), 'Gemini primero; después Groq y NVIDIA. Con dos o tres, si una llega a su límite sigue otra.'),
    h('li', {}, h('b', {}, 'Otra que no está en la lista: '), 'escribe «m» para ver 27 más, u «o» para poner la dirección y la clave de cualquier servicio compatible con OpenAI.')),
  h('p', { class: 'fine' }, 'Al elegir Claude, Termux recomienda el Sonnet más nuevo: escribe muy bien y cuesta menos que Opus. Pon un límite de gasto en tu cuenta. Desconfía de las páginas que regalan «Claude gratis sin límite»: verían todo lo que escribes.'),
  h('p', {}, 'Después, en Ajustes toca «⚡ Máxima potencia» para que ReelForge use los modelos más fuertes de tu servidor.'),
  h('h4', {}, 'Agente Claude · Opus'),
  h('p', {}, 'Al encender el servidor, Termux lo prepara solo: hasta tres modelos responden y un juez une lo mejor. Con dos claves o más rinde mejor. Para ver cómo está:'), command('reelforge agente'),
  h('p', { class: 'fine' }, 'Para apagarlo: reelforge agente no. ¿Ya tenías el servidor? Toca «Actualizar» una vez.')];

// In the Android app: buttons that install and open the server. They look again every time the person comes back.
const Termux = registerPlugin('Termux');
function termuxCard() {
  const box = h('div', { class: 'card' });
  const ready = () => !!S.data.settings.termuxReady; // Termux already obeyed a button once
  let seen = '';
  const paste = (why) => {
    box.querySelector('.paste')?.remove();
    const hand = box.querySelector('.byhand');
    hand.hidden = true; // the same steps, already on screen
    hand.before(h('div', { class: 'note paste' }, h('p', {}, why),
      h('ol', { class: 'steps' }, h('li', {}, 'Toca el botón: copia el comando y abre Termux.'), h('li', {}, 'En Termux mantén pulsada la pantalla, toca «Paste» y pulsa Enter.'), h('li', {}, 'Sigue el menú. Al terminar, Termux vuelve a esta app.')),
      h('button', { class: 'primary big', onclick: async () => {
        try { await navigator.clipboard.writeText(BUTTONS_CMD); } catch { return toast('No se pudo copiar. Mantén pulsado el comando para copiarlo.', 'err'); }
        toast('Comando copiado');
        await Termux.open().catch((e) => toast(e.message, 'err'));
      } }, '📋 Copiar comando y abrir Termux'),
      h('p', { class: 'fine' }, 'El comando instala el servidor y activa en Termux el ajuste «allow-external-apps», para que estos botones funcionen después. Sólo lo pueden usar las apps a las que des permiso.'), command(BUTTONS_CMD)));
    box.querySelector('.paste').scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const run = async (action) => {
    try {
      await Termux.run({ action });
      if (!ready()) { S.data.settings.termuxReady = true; await save(); seen = ''; }
    } catch (e) {
      if (e.code === 'missing') { seen = ''; look(); return; }
      S.data.settings.termuxReady = false;
      paste(e.code === 'external' ? 'La primera vez, Termux pide que pegues tú el comando. Después, los botones lo hacen solos.'
        : e.code === 'permission' ? 'Sin ese permiso el botón no puede escribir en Termux. Puedes pegar el comando tú.'
          : 'Termux no aceptó el botón. Si lo acabas de instalar, ábrelo una vez. También puedes pegar el comando tú.');
    }
  };
  const look = async () => {
    const t = await Termux.status().catch(() => ({ installed: false }));
    const now = `${t.installed}${t.play}${ready()}${!!cfg().phone}`;
    if (now === seen) return;
    seen = now;
    const b = (label, action, cls = 'ghost') => h('button', { class: cls, onclick: () => run(action) }, label);
    const has = ready() || cfg().phone;
    box.replaceChildren(h('p', {}, PHONE_INTRO), ...(!t.installed ? [
      h('p', { class: 'tstate' }, '① Falta Termux, la app donde corre el servidor.'),
      h('a', { class: 'primary btnlink', href: TERMUX_PAGE, target: '_blank', rel: 'noopener' }, '⬇ Descargar Termux'),
      h('p', { class: 'fine' }, 'Se abre su página en F-Droid: baja hasta «Download APK», ábrelo al terminar y toca «Instalar». Si Android lo pregunta, permite instalar desde tu navegador. Luego vuelve aquí: el siguiente botón aparece solo.')]
      : [h('p', { class: 'tstate ok' }, '✔ Termux está instalado.'),
        t.play ? h('div', { class: 'note warn' }, 'Tienes la versión de Google Play, que está limitada y puede fallar. Si no funciona, desinstálala y usa la de F-Droid. ', ext(TERMUX_PAGE, 'Abrir F-Droid')) : null,
        has ? b('▶ Abrir FreeLLMAPI', 'abrir', 'primary big') : b('▶ Instalar FreeLLMAPI', 'instalar', 'primary big'),
        h('p', { class: 'fine' }, has ? 'Lo enciende, comprueba que responde y lo conecta con esta app. Si no está instalado, lo instala.' : 'Lanza el script en Termux: instala el servidor, te pide tus claves y lo conecta con esta app. Android te preguntará si ReelForge puede ejecutar comandos en Termux: toca «Permitir».'),
        has ? h('div', { class: 'row wrap' }, b('🔑 Claves', 'claves'), b('🖥 Panel', 'panel'), b('⬆ Actualizar', 'actualizar'), b('⏹ Apagar', 'apagar')) : null]).filter(Boolean),
      h('details', { class: 'byhand' }, h('summary', {}, '¿No funciona el botón? Hazlo a mano'), manualSteps(BUTTONS_CMD)));
  };
  const again = () => { if (!box.isConnected) document.removeEventListener('visibilitychange', again); else if (!document.hidden) look(); };
  document.addEventListener('visibilitychange', again);
  look();
  return box;
}
function phoneView() {
  const c = cfg();
  const key = h('input', { type: 'password', placeholder: 'freellmapi-…', autocomplete: 'off', value: c.phone ? c.apiKey : '' });
  const address = h('input', { value: c.phone ? new URL(c.baseUrl).host : '127.0.0.1:3001', autocapitalize: 'none', autocomplete: 'off', inputmode: 'url' });
  const out = h('p', { class: 'muted' });
  const doIt = async () => {
    if (!key.value.trim()) return toast('Pega la clave que muestra Termux.', 'err');
    const r = await busy('Conectando con tu servidor…', (log) => {
      if (web443()) log('Si el navegador pregunta por las apps de este dispositivo, toca «Permitir».');
      return connectIp(address.value, key.value.trim());
    });
    if (r) { toast('✔ Conectado al servidor de este teléfono'); route(); }
  };
  return h('section', {}, h('div', { class: 'ptitle' }, back(), h('h2', {}, 'Servidor en este teléfono')),
    c.phone ? h('div', { class: 'card' }, h('p', { class: 'ok' }, '✔ Es tu motor actual.'), h('p', { class: 'fine' }, `Dirección ${new URL(c.baseUrl).host} · clave ${mask(c.apiKey)}. Si no responde, ${native() ? 'toca «Abrir FreeLLMAPI»' : 'abre Termux y escribe: reelforge iniciar'}.`),
      h('button', { class: 'ghost small', onclick: () => testNow(out) }, 'Probar'), out) : null,
    native() ? termuxCard() : h('div', { class: 'card' }, h('p', {}, PHONE_INTRO), manualSteps(TERMUX_CMD)),
    h('div', { class: 'card' }, h('h3', {}, native() ? 'O conéctalo a mano' : 'Conectar'),
      h('p', { class: 'fine' }, 'En Termux escribe «reelforge conectar» para ver la dirección y la clave.'),
      field('Dirección', address), field('Clave', key), h('button', { class: 'primary', onclick: doIt }, 'Conectar')),
    h('details', { class: 'card help', open: !!c.phone }, h('summary', {}, '🔑 Agregar más APIs: Claude, GPT, Gemini…'), moreKeys(', aquí arriba')),
    h('details', { class: 'card help' }, h('summary', {}, 'Comandos útiles en Termux'),
      h('ul', {}, [['reelforge iniciar', 'lo enciende (por ejemplo, después de reiniciar el teléfono)'], ['reelforge claves', 'agrega o quita claves: 43 servicios y el tuyo propio'], ['reelforge claves claude', 'va directo a ese proveedor'], ['reelforge probar', 'comprueba que la IA responde'],
        ['reelforge detener', 'lo apaga'], ['reelforge panel', 'abre el panel completo'], ['reelforge autoinicio', 'arranca solo con el teléfono'], ['reelforge actualizar', 'instala la versión nueva'], ['reelforge quitar', 'lo borra todo']]
        .map(([k, t]) => h('li', {}, h('code', {}, k), ` — ${t}`)))),
    h('details', { class: 'card help' }, h('summary', {}, 'Si deja de responder'),
      h('p', {}, 'Algunos teléfonos cierran las apps en segundo plano. En Ajustes de Android › Apps › Termux › Batería elige «Sin restricciones», y no cierres la notificación de Termux mientras creas videos.')));
}

// ✳ Claude or ChatGPT with the person's own API key.
function directView() {
  const c = cfg();
  const now = DR.directOf(c.baseUrl);
  const out = h('p', { class: 'muted' });
  const card = (id) => {
    const d = DR.DIRECT[id], saved = c.direct?.[id];
    const key = h('input', { type: 'password', placeholder: d.placeholder, autocomplete: 'off', autocapitalize: 'none' });
    const keep = async (x) => { S.data.settings.direct = { ...S.data.settings.direct, [id]: x }; await save(); };
    const start = async (x) => { await keep(x); await useEngine(d.baseUrl, x.key, { model: x.model }); };
    const model = saved && h('select', { onchange: async () => { const x = { ...saved, model: model.value }; if (now === id) await start(x); else await keep(x); toast(`Modelo: ${x.model}`); route(); } },
      saved.models.map(([v, l]) => h('option', { value: v, selected: v === saved.model }, l)));
    const doIt = async () => {
      const k = key.value.trim(), bad = DR.keyProblem(id, k);
      if (bad) return toast(bad, 'err');
      const models = await busy(`Comprobando tu clave de ${d.label}…`, () => DR.connectDirect(id, k));
      if (!models) return;
      await start({ key: k, models, model: models[0][0] });
      toast(`✔ ${d.label} conectado`); route();
    };
    return h('div', { class: `card ${saved ? 'set' : ''}` },
      h('div', { class: 'ph' }, h('h3', {}, d.label), saved ? h('span', { class: 'badge ok' }, mask(saved.key)) : ext(d.keyUrl, 'Obtener clave')),
      saved ? [field('Modelo', model),
        now === id ? [h('p', { class: 'ok' }, '✔ Es tu motor actual.'), h('button', { class: 'ghost small', onclick: () => testNow(out) }, 'Probar'), out]
          : h('button', { class: 'primary', onclick: async () => { await start(saved); toast(`Motor: ${d.label}`); route(); } }, 'Usar como motor'),
        h('button', { class: 'link danger', onclick: async () => {
          if (!confirm(`¿Quitar tu clave de ${d.label} de este aparato?`)) return;
          delete S.data.settings.direct[id];
          if (now === id) { if (c.cloud) await useEngine(c.cloud.baseUrl, c.cloud.apiKey); else await useEngine('', ''); }
          await save(); route();
        } }, 'Quitar clave')]
        : [key, h('button', { class: 'primary big', onclick: doIt }, `Conectar ${d.label}`)]);
  };
  return h('section', {}, h('div', { class: 'ptitle' }, back(), h('h2', {}, 'Claude o ChatGPT')),
    h('p', { class: 'muted' }, 'Tu clave se guarda cifrada en este aparato y sólo se envía a Anthropic u OpenAI.'),
    h('div', { class: 'note warn' }, 'Se usa una clave API, que se paga por uso y aparte: una suscripción de Claude Pro/Max o ChatGPT Plus no la incluye. Pon un límite de gasto en tu cuenta. Con potencia Máxima se gasta más.'),
    card('claude'), card('chatgpt'),
    h('details', { class: 'card help' }, h('summary', {}, '¿Cómo saco la clave?'), h('ol', { class: 'steps' },
      h('li', {}, h('b', {}, 'Claude'), ' — entra a la consola de Anthropic › «Create Key» › copia (empieza con sk-ant-). En Billing agrega saldo. ', ext(DR.DIRECT.claude.keyUrl, 'Claves'), ' ', ext(DR.DIRECT.claude.billUrl, 'Saldo')),
      h('li', {}, h('b', {}, 'ChatGPT'), ' — entra a la plataforma de OpenAI › «Create new secret key» › copia (empieza con sk-). En Billing agrega saldo. ', ext(DR.DIRECT.chatgpt.keyUrl, 'Claves'), ' ', ext(DR.DIRECT.chatgpt.billUrl, 'Saldo')))),
    h('p', { class: 'fine' }, 'Si Claude prefiere no tratar un tema, Anthropic lo intenta una vez con otro de sus modelos antes de rendirse.'));
}

// 💻 Pair with the FreeLLMAPI on the PC through ReelForge desktop's relay.
function pcView() {
  const c = cfg();
  const host = h('input', { placeholder: '192.168.1.50', inputmode: 'decimal', autocapitalize: 'none', value: c.pc?.host?.replace(/:31416$/, '') || '' });
  const code = h('input', { placeholder: '6 dígitos', inputmode: 'numeric', maxlength: 6, class: 'code' });
  const cam = h('div', { class: 'qrbox' });
  const found = h('p', { class: 'muted' });
  const out = h('p', { class: 'muted' });
  let stopCam = null;
  const doPair = async (hosts, pin) => {
    const r = await busy('Conectando con tu PC…', () => PR.pair(hosts, pin));
    if (!r) return;
    await useEngine(r.baseUrl, r.apiKey, { pc: { host: hosts.find((x) => r.baseUrl.includes(x)) || hosts[0], pc: r.pc, at: Date.now() } });
    toast(`✔ Conectado a ${r.pc || 'tu PC'}`);
    route();
  };
  return h('section', {}, h('div', { class: 'ptitle' }, back(), h('h2', {}, 'Mi PC')),
    c.pc ? h('div', { class: 'card' }, h('p', { class: 'ok' }, `✔ Conectado a ${c.pc.pc || c.pc.host}`), h('p', { class: 'fine' }, `Dirección ${c.baseUrl} · clave ${mask(c.apiKey)}`),
      h('button', { class: 'ghost small', onclick: () => testNow(out) }, 'Probar'), out) : null,
    native() ? null : ipCard(),
    h('div', { class: 'card' }, h('h3', {}, native() ? '1 · En la PC' : 'O con un código · 1 · En la PC'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Abre ReelForge en la PC › Configuración › IA generativa. Si FreeLLMAPI no está encendido, toca «Encender».'),
        h('li', {}, 'Toca «📱 Conectar celular». Aparece un código QR, un código de 6 dígitos y la dirección.'),
        h('li', {}, 'Si Windows pregunta por el firewall, permite el acceso en redes privadas.'),
        h('li', {}, 'El celular y la PC deben estar en la misma Wi-Fi.'))),
    h('div', { class: 'card' }, h('h3', {}, '2 · En el celular'),
      h('button', { class: 'primary big', onclick: async () => {
        stopCam?.();
        stopCam = await scanQr(cam, {
          onText: (t) => { const q = PR.parsePairQr(t); if (!q) return toast('Ese QR no es de ReelForge. Usa el que muestra «Conectar celular».', 'err'); doPair(q.hosts, q.code); },
          onError: (m) => toast(m, 'err'),
        });
      } }, '📷 Escanear el QR de la PC'),
      cam,
      h('p', { class: 'center muted' }, '— o —'),
      h('button', { class: 'ghost', onclick: async () => {
        const r = await busy('Buscando tu PC en el Wi-Fi…', (log) => PR.scanWifi({ onProgress: (x) => log(`${Math.round(x * 100)} %`) }));
        if (r) { host.value = r.host.replace(/:31416$/, ''); found.textContent = `✔ Encontré ${r.pc || 'tu PC'} en ${r.host}. Escribe el código de 6 dígitos.`; code.focus(); }
        else if (r === null) found.textContent = 'No la encontré. Revisa que ReelForge en la PC tenga «Conectar celular» abierto y que estén en la misma Wi-Fi, o escribe la dirección.';
      } }, '📡 Buscar mi PC en el Wi-Fi'),
      found,
      field('Dirección de la PC', host), field('Código', code),
      h('button', { class: 'primary', onclick: () => {
        const hh = PR.hostOf(host.value), pin = code.value.replace(/\D/g, '');
        if (!hh) return toast('Escribe la dirección que muestra la PC.', 'err');
        if (pin.length !== 6) return toast('El código tiene 6 dígitos.', 'err');
        doPair([hh], pin);
      } }, 'Conectar')),
    h('p', { class: 'fine' }, 'Fuera de casa la PC no se alcanza: para eso usa «Mi servidor» en la nube, o un túnel (ver la guía).'));
}

const onPhone = (baseUrl) => /Android/i.test(navigator.userAgent) && space(new URL(baseUrl).hostname) === 'loopback';

// «IP + clave»: the same on the web page and in the app.
async function connectIp(address, key) {
  const r = await LLM.connect(address, key);
  const host = new URL(r.baseUrl).host;
  const relay = host.endsWith(`:${PR.RELAY_PORT}`) ? await PR.hello(host, 4000) : null; // ReelForge on the PC: it also improves voices
  await useEngine(r.baseUrl, key, relay ? { pc: { host, pc: relay.pc, at: Date.now() } } : onPhone(r.baseUrl) ? { phone: true } : {});
  return { ...r, pc: relay?.pc };
}

function ipCard() {
  const c = cfg();
  const url = h('input', { value: c.baseUrl ? c.baseUrl.replace(/^http:\/\//, '').replace(/\/v1$/, '') : '', placeholder: '192.168.1.50', autocapitalize: 'none', autocomplete: 'off', inputmode: 'url' });
  const key = h('input', { type: 'password', value: c.apiKey, placeholder: 'freellmapi-…', autocomplete: 'off' });
  const out = h('p', { class: 'muted' });
  const doIt = async () => {
    if (!key.value.trim()) return toast('Pega la clave de FreeLLMAPI.', 'err');
    out.textContent = '';
    const r = await busy('Conectando con FreeLLMAPI…', async (log) => {
      if (web443()) log('Si el navegador pregunta por tu red local, toca «Permitir».');
      return connectIp(url.value, key.value.trim());
    });
    if (!r) return;
    toast(`✔ Conectado a ${r.pc || r.baseUrl}`);
    route();
  };
  return h('div', { class: 'card' }, h('h3', {}, '🔌 IP y clave API'),
    h('p', { class: 'muted' }, 'Usa el FreeLLMAPI de tu PC desde esta página o desde la app.'),
    field('IP de la PC o dirección del servidor', url), field('Clave API de FreeLLMAPI', key),
    h('button', { class: 'link', onclick: () => { key.type = key.type === 'password' ? 'text' : 'password'; } }, 'Mostrar / ocultar clave'),
    h('button', { class: 'primary big', onclick: doIt }, 'Conectar'), out,
    h('details', { class: 'help' }, h('summary', {}, '¿Dónde están la IP y la clave?'),
      h('ol', { class: 'steps' },
        h('li', {}, 'En la PC abre ReelForge › Configuración › IA generativa y toca «📱 Conectar celular». Déjalo encendido.'),
        h('li', {}, 'Ahí mismo, en «Para la página web», copia la IP y la clave.'),
        h('li', {}, 'Si abres esta página en la misma PC, usa 127.0.0.1 como IP.'),
        web443() ? h('li', {}, 'Usa Chrome o Edge actualizado. La primera vez pregunta si la página puede conectarse a tu red local: toca «Permitir». Safari y Firefox no lo dejan.') : null)));
}
const web443 = () => !native() && location.protocol === 'https:';

function manualView() {
  const c = cfg();
  const model = h('input', { value: c.model, placeholder: 'auto  (o varios separados por coma)', autocapitalize: 'none' });
  const timeout = h('input', { type: 'number', min: 30, max: 600, value: c.timeout });
  const out = h('p', { class: 'muted' });
  const store = async () => {
    S.data.settings = { ...S.data.settings, model: model.value.trim() || 'auto', timeout: Math.max(30, Math.min(600, Number(timeout.value) || 150)) };
    await save(); toast('Guardado'); return true;
  };
  return h('section', {}, h('div', { class: 'ptitle' }, back(), h('h2', {}, 'IP y clave')),
    c.baseUrl ? h('p', { class: 'ok' }, `Motor actual: ${c.pc?.pc ? `${c.pc.pc} · ` : ''}${c.baseUrl} · clave ${mask(c.apiKey)}`) : null,
    ipCard(),
    h('p', { class: 'fine' }, 'También sirve un servidor propio o un túnel: pega su dirección https:// completa.'),
    h('div', { class: 'card' }, h('h3', {}, 'Modelos'),
      field('Modelos', model), field('Espera máxima por respuesta (s)', timeout),
      h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: async () => { if (await store()) testNow(out); } }, 'Probar el motor'), h('button', { class: 'primary', onclick: store }, 'Guardar')),
      out),
    h('p', { class: 'fine' }, '¿No sabes qué poner? Abre la ', h('a', { href: '#/ajustes/guia' }, 'guía con imágenes'), '.'));
}

function guideView() {
  const fig = (src, cap) => h('figure', {}, h('img', { src: IMG(src), alt: cap, loading: 'lazy' }), h('figcaption', {}, cap));
  return h('section', { class: 'guide' }, h('div', { class: 'ptitle' }, back(), h('h2', {}, 'Guía de conexión')),
    h('div', { class: 'card' }, h('h3', {}, 'Elige un camino'),
      h('ul', {},
        h('li', {}, h('b', {}, '☁ Mi servidor: '), 'lo más fácil. Ya se creó con tu correo; sólo pégale una o más claves gratis. Funciona en cualquier lugar.'),
        h('li', {}, h('b', {}, '💻 Mi PC: '), 'usa el FreeLLMAPI de tu computadora (con todas sus claves). Funciona en la misma Wi-Fi.'),
        h('li', {}, h('b', {}, '📱 Este teléfono (Termux): '), 'tu propio servidor dentro del teléfono, con un comando. No necesita PC.'),
        h('li', {}, h('b', {}, '✳ Claude o ChatGPT: '), 'directo con tu clave API de pago de Anthropic u OpenAI.'),
        h('li', {}, h('b', {}, '🔌 IP y clave API: '), 'escribes la IP de tu PC y la clave. Sirve en la página web (Chrome o Edge) y en la app, y también para un servidor propio o un túnel.'))),
    h('details', { class: 'card help', open: true }, h('summary', {}, '☁ Alimentar Mi servidor'),
      h('p', {}, 'En Ajustes › Mi servidor verás tu dirección, tu clave y la lista de proveedores gratis. (Para usar Claude ve a «Claude o ChatGPT» o al servidor en el teléfono.) Para cada uno: «Obtener clave» › crea la clave › cópiala › pégala › «Guardar». La app la comprueba al momento.'),
      fig('rf-servidor.webp', 'Mi servidor: (1) tu dirección y tu clave, generadas con tu correo; (2) «Obtener clave» abre la página del proveedor; (3) pega la clave y toca «Guardar».'),
      providerSteps(),
      h('button', { class: 'primary', onclick: () => go('#/ajustes/nube') }, 'Ir a Mi servidor')),
    h('details', { class: 'card help' }, h('summary', {}, '📱 Servidor en el teléfono con Termux'),
      h('p', {}, 'Instala Termux desde F-Droid, ábrelo, pega este comando y sigue el menú:'), command(TERMUX_CMD),
      h('h4', {}, 'Agregar más APIs'), moreKeys(' en Ajustes › Servidor en este teléfono'),
      h('button', { class: 'primary', onclick: () => go('#/ajustes/telefono') }, 'Ir a Servidor en este teléfono')),
    h('details', { class: 'card help' }, h('summary', {}, '💻 FreeLLMAPI en la PC: obtener la clave'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Instala ReelForge para Windows y abre Configuración › IA generativa. Toca «Encender» y luego «Abrir panel»: se abre el panel de FreeLLMAPI en http://127.0.0.1:31415.'),
        h('li', {}, 'En el panel, entra a «Claves» y toca «Añadir clave».')),
      fig('fl-claves.webp', 'Panel de FreeLLMAPI › Claves: (1) «Añadir clave». Abajo, «Añadir más proveedores» muestra todos los disponibles.'),
      h('ol', { class: 'steps', start: 3 }, h('li', {}, 'Elige la plataforma (Google, Groq, Cerebras…), pega la clave de ese proveedor y toca «Añadir clave». Repite con cada proveedor: entre más, más fuerte y estable.')),
      fig('fl-anadir.webp', 'Añadir clave: (1) plataforma, (2) clave API del proveedor, (3) guardar.'),
      h('ol', { class: 'steps', start: 4 }, h('li', {}, 'Abre la pestaña «Clave unificada»: ahí está la clave de tu FreeLLMAPI (empieza con freellmapi-) y la URL base. Esa es la que usa el teléfono.')),
      fig('fl-clave-unificada.webp', 'Clave unificada: (1) pestaña, (2) copiar la clave, (3) URL base del servidor.'),
      h('ol', { class: 'steps', start: 5 }, h('li', {}, 'No tienes que copiarla a mano: en ReelForge de la PC toca «📱 Conectar celular» y en el teléfono «Mi PC › Escanear QR». La app recibe la dirección y la clave sola.')),
      fig('rf-conectar-pc.webp', 'ReelForge en la PC › «📱 Conectar celular»: (1) QR para escanear, (2) código de 6 dígitos, (3) dirección en tu Wi-Fi.'),
      h('button', { class: 'primary', onclick: () => go('#/ajustes/pc') }, 'Conectar con mi PC')),
    h('details', { class: 'card help' }, h('summary', {}, '🔌 Conectar la página web con tu PC (IP y clave)'),
      h('ol', { class: 'steps' },
        h('li', {}, 'En la PC: ReelForge › Configuración › IA generativa › «📱 Conectar celular». En «Para la página web» están la IP y el botón para copiar la clave.'),
        h('li', {}, 'En la página: Ajustes › IP y clave API. Pega las dos y toca «Conectar». En la misma PC usa 127.0.0.1.'),
        h('li', {}, 'Chrome y Edge preguntan una vez si la página puede conectarse a tu red local: toca «Permitir». Safari y Firefox no lo dejan; ahí usa «Mi servidor» o la app de Android.')),
      h('button', { class: 'primary', onclick: () => go('#/ajustes/manual') }, 'Escribir IP y clave')),
    h('details', { class: 'card help' }, h('summary', {}, '🌐 Usar la PC fuera de casa (túnel)'),
      h('p', {}, 'FreeLLMAPI escucha sólo en la PC. Para llegar desde datos móviles, publícalo con un túnel HTTPS:'),
      h('pre', {}, 'cloudflared tunnel --url http://127.0.0.1:31415'),
      h('p', {}, 'Copia la dirección https://….trycloudflare.com que aparece y ponla en «IP y clave API» con tu clave freellmapi-. También sirve Tailscale (la IP 100.x de tu PC). Cuida esa dirección: quien tenga la clave puede usar tu servidor.'),
      ext('https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/', 'Instrucciones de Cloudflare Tunnel')),
    h('div', { class: 'ptitle' }, h('h2', {}, 'Cómo sacarle más calidad')),
    h('details', { class: 'card help' }, h('summary', {}, '🎨 Escenas ilustradas'),
      h('ol', { class: 'steps' },
        h('li', {}, 'En Crear deja elegido «Ilustrado». La IA imagina una metáfora para cada frase y la app la dibuja y la anima.'),
        h('li', {}, 'En la pestaña Escenas puedes cambiar los dibujos y el movimiento de cada frase.'),
        h('li', {}, 'Mientras más fuerte sea el modelo, mejores ideas: usa potencia Alta o Máxima y, si puedes, Claude.')),
      h('p', { class: 'fine' }, 'Los modelos gratis dan buenos resultados, pero no siempre igualan a Claude. Si las escenas no te convencen, toca «↻ Replanear» o cambia los dibujos a mano.')),
    h('details', { class: 'card help' }, h('summary', {}, '💬 Más diálogo, visible o sólo narrado'),
      h('ol', { class: 'steps' },
        h('li', {}, 'En la pestaña Guion abre «➕ Más diálogo o contenido».'),
        h('li', {}, 'Elige qué agregar (diálogo, contexto, un ejemplo o detallar los datos) y cuántas frases.'),
        h('li', {}, 'Elige «👁 Mostrar el texto» o «🔇 Sólo narrarlo» y toca «➕ Generar más contenido».'),
        h('li', {}, 'En «Qué se lee en pantalla» cambias cada frase cuando quieras. Las ocultas se narran y tienen dibujo, pero no salen escritas.'))),
    h('details', { class: 'card help' }, h('summary', {}, '🎵 Música según el mood'),
      h('p', {}, 'La IA escribe una música original según el tono del guion. En la pestaña Video puedes elegir otro mood, tocar «✨ Componer con IA» para otra versión o bajar el volumen. No usa canciones de nadie.')));
}

if ('serviceWorker' in navigator && !native() && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
boot();
