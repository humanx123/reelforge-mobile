import './style.css';
import * as ST from './store.js';
import * as LLM from './llm.js';
import * as SC from './scenes.js';
import { SKILLS, STAGES, isOn } from './skills.js';
import { ICON_NAMES } from './icons.js';
import { drawFrame, THEMES, W, H } from './renderer.js';
import { exportMp4, canExport } from './exporter.js';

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
const S = { session: null, data: null, busy: false };
const cfg = () => ({ ...LLM.DEFAULT_SETTINGS, ...(S.data?.settings || {}) });
const save = () => ST.saveData(S.session, S.data);
const project = (id) => S.data.projects.find((p) => p.id === id);

async function busy(label, fn, logEl) {
  if (S.busy) return toast('Espera a que termine la tarea en curso.');
  S.busy = true;
  const ov = h('div', { class: 'busy' }, h('div', { class: 'spin' }), h('b', {}, label), h('span', { class: 'stage' }, ''), h('small', {}, ''));
  document.body.append(ov);
  const log = (m) => { ov.querySelector(m.startsWith('Pensando con') ? 'small' : '.stage').textContent = m; if (logEl) logEl.textContent = m; };
  try { return await fn(log); } catch (e) { toast(e.message || String(e), 'err'); return undefined; } finally { ov.remove(); S.busy = false; }
}

// ── router ──
function go(hash) { location.hash = hash; }
window.addEventListener('hashchange', route);

async function boot() {
  const s = await ST.restore().catch(() => null);
  if (s) {
    try { S.session = s; S.data = await ST.loadData(s); } catch { S.session = null; await ST.logout(); }
  }
  route();
}

function route() {
  if (!S.session) return authView();
  const [view, id, tab] = location.hash.replace(/^#\/?/, '').split('/');
  if (view === 'p' && project(id)) return shell('proyectos', projectView(project(id), tab || 'guion'));
  if (view === 'proyectos') return shell('proyectos', projectsView());
  if (view === 'skills') return shell('skills', skillsView());
  if (view === 'ajustes') return shell('ajustes', settingsView());
  return shell('crear', createView());
}

function shell(active, content) {
  const nav = [['crear', '＋', 'Crear'], ['proyectos', '▦', 'Proyectos'], ['skills', '✦', 'Skills'], ['ajustes', '⚙', 'Ajustes']];
  const c = cfg();
  $app.replaceChildren(
    h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('span', { class: 'dot' }), 'ReelForge'),
      h('button', { class: `engine ${c.baseUrl ? 'ok' : 'no'}`, onclick: () => go('#/ajustes') }, c.baseUrl ? `FreeLLMAPI · ${LLM.POWERS[c.power]?.label}` : 'Configura el motor')),
    h('main', { class: 'view' }, content),
    h('nav', { class: 'tabs' }, nav.map(([id, ic, label]) =>
      h('button', { class: active === id ? 'on' : '', onclick: () => go(`#/${id}`) }, h('i', {}, ic), h('span', {}, label)))));
  window.scrollTo(0, 0);
}

// ── auth ──
async function authView() {
  const users = await ST.listUsers();
  let mode = users.length ? 'login' : 'register';
  const name = h('input', { placeholder: 'Usuario', autocomplete: 'username', autocapitalize: 'none', value: users[0] || '' });
  const pass = h('input', { type: 'password', placeholder: 'Contraseña (mín. 8)', autocomplete: 'current-password' });
  const btn = h('button', { class: 'primary big' });
  const sw = h('button', { class: 'link' });
  const paint = () => {
    btn.textContent = mode === 'login' ? 'Entrar' : 'Crear cuenta';
    sw.textContent = mode === 'login' ? '¿Nuevo? Crea tu cuenta' : 'Ya tengo cuenta';
    pass.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  };
  sw.onclick = () => { mode = mode === 'login' ? 'register' : 'login'; paint(); };
  const submit = async () => {
    try {
      S.session = mode === 'login' ? await ST.login(name.value, pass.value) : await ST.register(name.value, pass.value);
      S.data = await ST.loadData(S.session);
      if (!S.data.settings?.baseUrl) go('#/ajustes'); else go('#/crear');
      route();
    } catch (e) { toast(e.message, 'err'); }
  };
  btn.onclick = submit;
  pass.onkeydown = (e) => e.key === 'Enter' && submit();
  paint();
  $app.replaceChildren(h('div', { class: 'auth' },
    h('div', { class: 'logo' }, h('span', { class: 'dot big' }), h('h1', {}, 'ReelForge'), h('p', {}, 'Shorts y Reels animados con tu propio motor FreeLLMAPI')),
    h('div', { class: 'card' }, name, pass, btn, sw),
    users.length ? h('div', { class: 'chips' }, users.map((u) => h('button', { class: 'chip', onclick: () => { name.value = u; mode = 'login'; paint(); pass.focus(); } }, u))) : null,
    h('p', { class: 'fine' }, 'Tu cuenta, tu servidor y tu clave se guardan cifrados sólo en este teléfono. Ningún servidor de ReelForge los ve.')));
}

// ── create ──
function createView() {
  const topic = h('textarea', { rows: 3, placeholder: 'Ej.: Encontraron microplásticos en testículos humanos y caninos' });
  const source = h('textarea', { rows: 4, placeholder: 'Opcional: pega la noticia, el resumen del estudio o tus notas. La IA no inventará nada fuera de esto.' });
  const det = h('details', {}, h('summary', {}, 'Fuente o notas'), source);
  const go1 = async () => {
    if (!topic.value.trim()) return toast('Escribe el tema del video.');
    const c = cfg();
    const p = await busy('Escribiendo el guion…', (log) => SC.writeScript(c, topic.value.trim(), { source: source.value.trim(), log }));
    if (!p) return;
    const proj = { id: uid(), created: Date.now(), topic: topic.value.trim(), source: source.value.trim(), ...p, board: null, hooks: [], publish: null, voiceDur: 0 };
    S.data.projects.unshift(proj);
    await save();
    go(`#/p/${proj.id}/guion`);
  };
  const auto = async () => {
    if (!topic.value.trim()) return toast('Escribe el tema del video.');
    const c = cfg();
    const id = await busy('Creando el reel completo…', async (log) => {
      const p = await SC.writeScript(c, topic.value.trim(), { source: source.value.trim(), log });
      const proj = { id: uid(), created: Date.now(), topic: topic.value.trim(), source: source.value.trim(), ...p, hooks: [], publish: null, voiceDur: 0 };
      log('Guion listo. Planeando escenas…');
      proj.board = await SC.planScenes(c, proj, { log });
      if (isOn(c, 'publicar-redes')) { log('Escribiendo los textos para redes…'); proj.publish = await SC.publishTexts(c, proj, { log }).catch(() => null); }
      S.data.projects.unshift(proj);
      await save();
      return proj.id;
    });
    if (id) go(`#/p/${id}/video`);
  };
  const recent = S.data.projects.slice(0, 3);
  return h('section', {},
    h('h2', {}, 'Nuevo reel'),
    h('div', { class: 'card' }, h('label', {}, 'Tema'), topic, det,
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: go1 }, 'Escribir guion'), h('button', { class: 'ghost', onclick: auto }, '⚡ Todo automático'))),
    !cfg().baseUrl ? h('div', { class: 'note warn' }, 'Primero conecta tu servidor FreeLLMAPI en ', h('a', { href: '#/ajustes' }, 'Ajustes › Motor'), '.') : null,
    recent.length ? h('div', {}, h('h3', {}, 'Recientes'), recent.map(projectCard)) : null);
}

function projectCard(p) {
  const state = p.board ? (p.publish ? 'listo para publicar' : 'escenas listas') : 'guion';
  return h('button', { class: 'pcard', onclick: () => go(`#/p/${p.id}/${p.board ? 'video' : 'guion'}`) },
    h('b', {}, p.title || p.topic), h('small', {}, `${new Date(p.created).toLocaleDateString()} · ${state}`));
}

function projectsView() {
  const list = S.data.projects;
  return h('section', {}, h('h2', {}, 'Proyectos'),
    list.length ? list.map(projectCard) : h('p', { class: 'muted' }, 'Aún no hay proyectos. Crea el primero en «Crear».'));
}

// ── project ──
const TABS = [['guion', 'Guion'], ['escenas', 'Escenas'], ['voz', 'Voz'], ['video', 'Video'], ['publicar', 'Publicar']];

function syncBoard(p) {
  // After the script is edited the scenes follow the new phrases, keeping what still lines up.
  if (p.board && p.board.length !== SC.phrases(p).length) p.board = SC.normalizeBoard({ scenes: p.board }, p);
  else if (p.board) p.board = p.board.map((s, i) => ({ ...s, text: SC.phrases(p)[i] }));
}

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
  };
  for (const el of [title, hook, script, cta]) el.onchange = keep;
  const hooksBox = h('div', { class: 'hooks' }, (p.hooks || []).map((x) => hookOption(p, x, hook)));
  const c = cfg();
  return h('div', {},
    h('div', { class: 'card' }, field('Título', title), field('Gancho (frase 1)', hook),
      isOn(c, 'variaciones-hook') ? h('button', { class: 'ghost small', onclick: async () => {
        await keep();
        const list = await busy('Escribiendo variaciones del gancho…', (log) => SC.hookVariants(cfg(), p, { log }));
        if (!list) return;
        p.hooks = list; await save();
        hooksBox.replaceChildren(...list.map((x) => hookOption(p, x, hook)));
      } }, '🧪 Variaciones A/B del gancho') : null,
      hooksBox,
      field('Guion (una frase por línea)', script), field('Cierre (pregunta o invitación)', cta),
      h('p', { class: 'fine' }, `${SC.phrases(p).length} frases · ~${Math.round(SC.videoLength(SC.phraseTimes(p, p.voiceDur)))} s`)),
    h('div', { class: 'row' },
      h('button', { class: 'ghost', onclick: async () => {
        const np = await busy('Reescribiendo el guion…', (log) => SC.writeScript(cfg(), p.topic, { source: p.source, log }));
        if (!np) return;
        Object.assign(p, np); syncBoard(p); await save(); route();
      } }, '↻ Otro guion'),
      h('button', { class: 'primary', onclick: async () => { await keep(); go(`#/p/${p.id}/escenas`); } }, 'Siguiente: escenas ›')));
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
    const b = await busy('Planeando las escenas…', (log) => SC.planScenes(cfg(), p, { log }));
    if (!b) return;
    p.board = b; await save(); route();
  };
  if (!p.board) {
    return h('div', { class: 'empty' }, h('p', {}, 'La IA planea una escena por frase y la app la dibuja: ilustraciones que se trazan solas, contadores, comparaciones, listas, avisos y subtítulos karaoke.'),
      h('button', { class: 'primary big', onclick: plan }, `🎬 Planear escenas · potencia ${LLM.POWERS[cfg().power]?.label}`));
  }
  const kinds = ['hook', 'stat', 'icon', 'compare', 'list', 'process', 'warning', 'cta'];
  return h('div', {},
    preview(p, { compact: true }),
    h('div', { class: 'scenes' }, p.board.map((s, i) => {
      const head = h('input', { value: s.headline, onchange: async (e) => { s.headline = e.target.value; await save(); } });
      const icon = h('select', { onchange: async (e) => { s.icon = e.target.value; await save(); } }, ICON_NAMES.map((n) => h('option', { value: n, selected: n === s.icon }, n)));
      const kind = h('select', { disabled: i === 0 || i === p.board.length - 1, onchange: async (e) => { s.kind = e.target.value; p.board = SC.normalizeBoard({ scenes: p.board }, p); await save(); route(); } },
        kinds.map((k) => h('option', { value: k, selected: k === s.kind }, k)));
      return h('div', { class: 'scene' }, h('div', { class: 'sh' }, h('span', { class: 'n' }, i + 1), kind, icon), head, h('small', {}, s.text));
    })),
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: plan }, '↻ Replanear'), h('button', { class: 'primary', onclick: () => go(`#/p/${p.id}/voz`) }, 'Siguiente: voz ›')));
}

// ── live preview ──
function preview(p, { compact = false } = {}) {
  const c = cfg();
  const canvas = h('canvas', { width: W / 2, height: H / 2, class: compact ? 'pv compact' : 'pv' });
  const ctx = canvas.getContext('2d');
  ctx.scale(0.5, 0.5);
  const proj = { ...p, times: SC.phraseTimes(p, p.voiceDur) };
  const total = SC.videoLength(proj.times);
  const bar = h('input', { type: 'range', min: 0, max: total, step: 0.01, value: 0.6 });
  let t = 0.6, playing = false, raf = 0, last = 0, audio = null, audioUrl = null;
  const draw = () => drawFrame(ctx, proj, t, { theme: c.theme, power: c.power, closer: c.closer, handle: c.handle });
  const loop = (now) => {
    if (!playing) return;
    if (!canvas.isConnected) { stop(); return; }
    t = audio ? audio.currentTime : t + (now - last) / 1000;
    last = now;
    if (t >= total) { t = 0; if (audio) audio.currentTime = 0; }
    bar.value = t; draw();
    raf = requestAnimationFrame(loop);
  };
  const play = async () => {
    playing = true; btn.textContent = '❚❚'; last = performance.now();
    const blob = p.voiceDur ? await ST.loadVoice(S.session, p.id) : null;
    if (blob) {
      audioUrl ||= URL.createObjectURL(blob);
      audio ||= new Audio(audioUrl);
      // The voice starts 0.25 s in, like in the export.
      audio.currentTime = Math.max(0, t - 0.25);
      audio.play().catch(() => {});
    }
    raf = requestAnimationFrame(loop);
  };
  const stop = () => { playing = false; btn.textContent = '▶'; cancelAnimationFrame(raf); audio?.pause(); };
  const btn = h('button', { class: 'play', onclick: () => (playing ? stop() : play()) }, '▶');
  bar.oninput = () => { t = Number(bar.value); if (audio) audio.currentTime = Math.max(0, t - 0.25); draw(); };
  requestAnimationFrame(draw);
  return h('div', { class: 'pvwrap' }, canvas, h('div', { class: 'pvbar' }, btn, bar));
}

// ── voice ──
function voiceTab(p) {
  const status = h('p', { class: 'muted' }, p.voiceDur ? `Voz grabada · ${p.voiceDur.toFixed(1)} s` : 'Sin voz: el video usará sólo música y subtítulos.');
  const prompter = h('div', { class: 'prompter' }, SC.phrases(p).map((x) => h('p', {}, x)));
  let rec, chunks = [], stream, t0;
  const recBtn = h('button', { class: 'rec' }, '● Grabar voz');
  recBtn.onclick = async () => {
    if (rec?.state === 'recording') { rec.stop(); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch { return toast('Permite el micrófono para grabar la voz.', 'err'); }
    chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      recBtn.textContent = '● Grabar otra vez'; recBtn.classList.remove('on');
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      try {
        const buf = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
        p.voiceDur = buf.duration;
        await ST.saveVoice(S.session, p.id, blob);
        await save();
        status.textContent = `Voz grabada · ${p.voiceDur.toFixed(1)} s. Las escenas siguen su ritmo.`;
      } catch { toast('No se pudo leer la grabación. Intenta otra vez.', 'err'); }
    };
    rec.start();
    t0 = Date.now();
    recBtn.textContent = '■ Detener'; recBtn.classList.add('on');
    const tick = setInterval(() => { if (rec.state !== 'recording') return clearInterval(tick); status.textContent = `Grabando… ${((Date.now() - t0) / 1000).toFixed(0)} s`; }, 300);
  };
  return h('div', {},
    h('div', { class: 'card' }, h('h3', {}, 'Lee con calma, una frase tras otra'), prompter, h('div', { class: 'row center' }, recBtn), status,
      p.voiceDur ? h('button', { class: 'link', onclick: async () => { await ST.deleteVoice(S.session, p.id); p.voiceDur = 0; await save(); route(); } }, 'Quitar la voz') : null),
    h('p', { class: 'fine' }, 'Consejo: graba en un lugar sin eco, con el teléfono a un palmo de la boca. Las escenas y los subtítulos se reparten según lo que dura tu voz.'),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => go(`#/p/${p.id}/video`) }, 'Siguiente: video ›')));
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
    return;
  }
  const file = new File([blob], name, { type: blob.type });
  if (share && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }).catch(() => {}); return; }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
}

const fileName = (p) => `${(p.title || 'reel').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'reel'}.mp4`;

function videoTab(p) {
  if (!p.board) return h('div', { class: 'empty' }, h('p', {}, 'Primero planea las escenas.'), h('button', { class: 'primary', onclick: () => go(`#/p/${p.id}/escenas`) }, 'Ir a escenas'));
  const c = cfg();
  const music = h('input', { type: 'range', min: 0, max: 0.4, step: 0.02, value: p.music ?? 0.16, onchange: async (e) => { p.music = Number(e.target.value); await save(); } });
  const themes = h('div', { class: 'chips' }, Object.entries(THEMES).map(([id, th]) =>
    h('button', { class: `chip theme ${c.theme === id ? 'on' : ''}`, style: `--c:${th.accent}`, onclick: async () => { S.data.settings.theme = id; await save(); route(); } }, th.name)));
  const bar = h('div', { class: 'progress' }, h('i'));
  const exportIt = async (share) => {
    const blob = await busy('Exportando MP4…', async (log) => {
      const blobV = p.voiceDur ? await ST.loadVoice(S.session, p.id) : null;
      const voiceBuffer = blobV ? await new AudioContext().decodeAudioData(await blobV.arrayBuffer()) : null;
      const proj = { ...p, times: SC.phraseTimes(p, p.voiceDur) };
      return exportMp4(proj, { theme: c.theme, power: c.power, closer: c.closer, handle: c.handle, music: p.music ?? 0.16 }, {
        voiceBuffer, onProgress: (x) => { log(`${Math.round(x * 100)} %`); bar.firstChild.style.width = `${x * 100}%`; },
      });
    });
    if (!blob) return;
    p.exported = Date.now(); await save();
    await saveAndShare(blob, fileName(p), { share });
  };
  return h('div', {},
    preview(p),
    h('div', { class: 'card' }, h('label', {}, 'Estilo'), themes, h('label', {}, 'Volumen de la música'), music),
    !canExport() ? h('div', { class: 'note warn' }, 'Este navegador no puede exportar video. Usa la app de Android o Chrome actualizado.') : null,
    bar,
    h('div', { class: 'row' }, h('button', { class: 'ghost', onclick: () => exportIt(false) }, '⬇ Guardar MP4'), h('button', { class: 'primary', onclick: () => exportIt(true) }, '↗ Exportar y compartir')),
    h('button', { class: 'link', onclick: () => go(`#/p/${p.id}/publicar`) }, 'Textos para publicar ›'));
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
    const t = await busy('Escribiendo los textos de cada red…', (log) => SC.publishTexts(cfg(), p, { log }));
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
    h('button', { class: 'link danger', onclick: async () => {
      if (!confirm('¿Borrar este proyecto y su voz? No se puede deshacer.')) return;
      await ST.deleteVoice(S.session, p.id);
      S.data.projects = S.data.projects.filter((q) => q.id !== p.id); await save(); go('#/proyectos');
    } }, 'Borrar proyecto'));
}

// ── skills ──
function skillsView() {
  const c = cfg();
  const toggle = async (id, on) => {
    const cur = new Set(c.skills || SKILLS.map((s) => s.id));
    on ? cur.add(id) : cur.delete(id);
    S.data.settings.skills = [...cur]; await save();
  };
  return h('section', {}, h('h2', {}, 'Skills profesionales'),
    h('p', { class: 'muted' }, 'Reglas que la IA sigue en cada etapa. Todas vienen integradas y funcionan con tu FreeLLMAPI.'),
    Object.entries(STAGES).map(([stage, label]) => h('div', {}, h('h3', {}, label),
      SKILLS.filter((s) => s.stage === stage).map((s) => h('details', { class: 'skill' },
        h('summary', {}, h('span', { class: 'si' }, s.icon), h('div', {}, h('b', {}, s.name), h('small', {}, s.summary)),
          h('label', { class: 'switch', onclick: (e) => e.stopPropagation() }, h('input', { type: 'checkbox', checked: isOn(c, s.id), onchange: (e) => toggle(s.id, e.target.checked) }), h('i'))),
        h('pre', {}, s.rules))))));
}

// ── settings ──
function settingsView() {
  const c = cfg();
  const url = h('input', { value: c.baseUrl, placeholder: '192.168.1.50:31415  o  https://mi-servidor.com/v1', autocapitalize: 'none', inputmode: 'url' });
  const key = h('input', { type: 'password', value: c.apiKey, placeholder: 'Clave de tu FreeLLMAPI', autocomplete: 'off' });
  const model = h('input', { value: c.model, placeholder: 'auto  (o varios separados por coma)', autocapitalize: 'none' });
  const timeout = h('input', { type: 'number', min: 30, max: 600, value: c.timeout });
  const handle = h('input', { value: c.handle, placeholder: '@tucanal', autocapitalize: 'none' });
  const closer = h('input', { value: c.closer });
  const niche = h('input', { value: c.niche });
  const lang = h('select', {}, [['es', 'Español'], ['en', 'English']].map(([v, l]) => h('option', { value: v, selected: c.lang === v }, l)));
  let power = c.power;
  const powers = h('div', { class: 'seg' }, Object.entries(LLM.POWERS).map(([id, x]) =>
    h('button', { class: id === power ? 'on' : '', onclick: (e) => { power = id; powers.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.currentTarget.classList.add('on'); S.data.settings = { ...S.data.settings, power }; save().then(() => toast(`Potencia ${x.label}`)); } }, x.label)));
  const out = h('p', { class: 'muted' });
  const collect = () => ({
    ...S.data.settings,
    baseUrl: LLM.normalizeUrl(url.value), apiKey: key.value.trim(), model: model.value.trim() || 'auto', power,
    timeout: Math.max(30, Math.min(600, Number(timeout.value) || 150)), handle: handle.value.trim(), closer: closer.value.trim() || LLM.DEFAULT_SETTINGS.closer,
    niche: niche.value.trim() || LLM.DEFAULT_SETTINGS.niche, lang: lang.value,
  });
  const store = async () => {
    try { S.data.settings = collect(); } catch { return toast('La dirección del servidor no es válida.', 'err'); }
    url.value = S.data.settings.baseUrl;
    await save(); toast('Guardado');
  };
  return h('section', {}, h('h2', {}, 'Ajustes'),
    h('div', { class: 'card' }, h('h3', {}, 'Motor · FreeLLMAPI'),
      field('Dirección del servidor', url), field('Clave', key),
      h('button', { class: 'link', onclick: () => { key.type = key.type === 'password' ? 'text' : 'password'; } }, 'Mostrar / ocultar clave'),
      field('Modelos', model), field('Potencia', powers), field('Espera máxima por respuesta (s)', timeout),
      h('div', { class: 'row' },
        h('button', { class: 'ghost', onclick: async () => {
          await store();
          const r = await busy('Probando el motor…', () => LLM.testEngine(cfg()));
          if (r) out.textContent = `✔ Responde en ${(r.ms / 1000).toFixed(1)} s: «${r.reply}»`;
        } }, 'Probar conexión'),
        h('button', { class: 'primary', onclick: async () => {
          await store();
          const m = await busy('Buscando los modelos más fuertes…', async () => LLM.rankModels(await LLM.listModels(cfg())));
          if (!m) return;
          S.data.settings = { ...S.data.settings, model: m, power: 'maxima', timeout: 300 };
          await save(); toast('⚡ Máxima potencia activada'); route();
        } }, '⚡ Máxima potencia')),
      out),
    h('div', { class: 'card' }, h('h3', {}, 'Canal'), field('Tu cuenta', handle), field('Texto del botón final', closer), field('Nicho', niche), field('Idioma', lang)),
    h('button', { class: 'primary big', onclick: store }, 'Guardar'),
    h('details', { class: 'card help' }, h('summary', {}, '¿Cómo conecto mi FreeLLMAPI?'),
      h('ol', {},
        h('li', {}, 'Cada cuenta usa su propio servidor FreeLLMAPI con sus propias claves de proveedores (Groq, Gemini, Cerebras…), que se agregan en el panel de FreeLLMAPI.'),
        h('li', {}, 'Si FreeLLMAPI corre en tu PC, el teléfono debe poder llegar a él: en la misma red Wi-Fi usa la IP del PC (ej. 192.168.1.50:31415) con el servidor escuchando en la red, o publícalo con un túnel HTTPS (Cloudflare Tunnel, Tailscale).'),
        h('li', {}, 'También puedes instalar FreeLLMAPI en un servidor propio y poner aquí su dirección https.'),
        h('li', {}, 'Copia la clave de acceso de FreeLLMAPI en «Clave». Se guarda cifrada sólo en este teléfono.'))),
    h('div', { class: 'card' }, h('h3', {}, `Cuenta · ${S.session.id}`),
      h('div', { class: 'row' },
        h('button', { class: 'ghost', onclick: async () => { await ST.logout(); S.session = null; S.data = null; go('#/'); route(); } }, 'Cerrar sesión'),
        h('button', { class: 'ghost danger', onclick: async () => {
          if (!confirm('¿Borrar tu cuenta, tus ajustes y todos tus proyectos de este teléfono? No se puede deshacer.')) return;
          await ST.deleteAccount(S.session); S.session = null; S.data = null; route();
        } }, 'Borrar cuenta'))),
    h('p', { class: 'fine center' }, 'ReelForge Móvil 1.0 · código abierto'));
}

if ('serviceWorker' in navigator && !native() && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
boot();
