// «Ilustrado»: the look of the Shorts made by hand. One deep background, a big two-colour headline, one drawing that
// acts out the sentence, word-by-word captions and a closing card. The model only fills in a small plan (which
// template, which drawings, which words); everything it cannot do well (layout, motion, timing) is fixed here.
import { PROPS, PALETTES, findProp } from './props.js';
import { paintSvg, goodSvg } from './svg.js';

const W = 1080, H = 1920, TAU = Math.PI * 2;
export const FONT = 'Nunito, "Nunito Sans", system-ui, -apple-system, Roboto, "Segoe UI", sans-serif';
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const prog = (t, a, d) => clamp((t - a) / d);
const out3 = (x) => 1 - (1 - clamp(x)) ** 3;
const inOut = (x) => { x = clamp(x); return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2; };
const back = (x) => { x = clamp(x); return x === 0 ? 0 : 1 + 3 * (x - 1) ** 3 + 2 * (x - 1) ** 2; };
const wave = (t, per) => Math.sin((t / per) * TAU);
const mix = (a, b, k) => a + (b - a) * k;

// ── templates the model can choose ──
// need: what must be there for the scene to make sense. Anything missing turns into a simpler template.
export const TEMPLATES = {
  solo: { need: ['a'], say: 'un solo dibujo grande actuando. fx: "ondas", "destellos", "alerta", "latido", "duerme", "lluvia" (cae "b" encima)' },
  contra: { need: ['a', 'b'], say: 'dos dibujos frente a frente. sign: "x" (no llega, se corta), ">" (uno causa al otro), "+", "=", "vs". ta y tb son etiquetas' },
  entra: { need: ['a', 'b'], say: '"a" viaja y se mete dentro de "b", que reacciona. tb = etiqueta de lo que lleva' },
  cambio: { need: ['a', 'b'], say: '"a" se transforma en "b" a media escena. ta y tb = antes y después' },
  choque: { need: ['a', 'b'], say: '"a" golpea a "b" y lo hace estallar' },
  escudo: { need: ['a', 'b'], say: '"a" ataca y un escudo protege a "b"' },
  rodea: { need: ['a', 'b'], say: 'muchos "b" pequeños llegan y rodean a "a". ta = etiqueta' },
  lupa: { need: ['a', 'b'], say: 'una lupa pasa sobre "a" y descubre "b" dentro. tb = nombre de lo hallado' },
  conteo: { need: ['a', 'n', 'm'], say: 'n dibujos iguales y m se encienden uno por uno ("5 de 6"). n máx. 24. Sólo con números que estén en el guion' },
  numero: { need: ['value'], say: 'la cifra enorme que cuenta hasta "value", con "a" arriba y ta = qué mide. Sólo cifras del guion' },
  barras: { need: ['ta', 'tb', 'la', 'lb'], say: 'dos barras que crecen: ta y tb = etiquetas, la y lb = altura de 5 a 100, a y b = dibujo de cada una' },
  pasos: { need: ['items'], say: 'cadena de 2 a 4 pasos con flechas. items = [{"d": dibujo, "t": máx. 2 palabras}]' },
  lista: { need: ['items'], say: '2 a 4 renglones que aparecen uno por uno. items = [{"d": dibujo, "t": máx. 4 palabras}]' },
  tiempo: { need: ['a', 'ta', 'tb'], say: '"a" recorre una línea de tiempo de ta a tb ("día 0", "6 meses")' },
  globo: { need: ['a', 'say'], say: '"a" habla en un globo. say = lo que dice o piensa, máx. 6 palabras. Ideal para preguntas y diálogo' },
};
export const FX = ['ondas', 'destellos', 'alerta', 'latido', 'duerme', 'lluvia'];
const SIGNS = ['x', '>', '+', '=', 'vs'];

// ── numbers the script really says: no invented figures on screen ──
const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const UNITS = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, mil: 1000, doble: 2, triple: 3, mitad: 50, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
export function saidNumbers(text) {
  const s = plain(text), set = new Set();
  for (const x of s.match(/\d+(?:[.,]\d+)*/g) || []) { set.add(x.replace(/[.,]/g, '')); for (const y of x.split(/[.,]/)) set.add(String(Number(y))); }
  const w = s.split(/[^a-z0-9]+/);
  w.forEach((x, i) => {
    if (!Object.hasOwn(UNITS, x)) return;
    const n = UNITS[x]; set.add(String(n));
    if (n >= 30 && n < 100 && w[i + 1] === 'y' && UNITS[w[i + 2]] < 10) set.add(String(n + UNITS[w[i + 2]]));
    if (w[i + 1] === 'mil' && n > 0) set.add(String(n * 1000));
  });
  return set;
}
export const grounded = (label, said) => (String(label || '').match(/\d+(?:[.,]\d+)*/g) || []).every((x) => said.has(x.replace(/[.,]/g, '')) || said.has(String(Number(x.replace(/,/g, '')))));

// ── the plan of one scene ──
const short = (s, words, chars) => String(s ?? '').replace(/[\r\n<>]+/g, ' ').trim().split(/\s+/).slice(0, words).join(' ').slice(0, chars).replace(/(\s+(m[aá]s|menos|de|del|la|el|los|las|un|una|y|o|en|con|por|para|que|a|al|su))+$/i, '').replace(/[,;:]$/, '');
const bare = (s) => String(s || '').replace(/[*_]/g, '');
const STOP = new Set('el la los las un una unos unas de del al a en y o u que se su sus lo le les con por para es son fue era ha han hay no si mas muy ya como pero sin sobre entre tu tus mi este esta esto ese esa eso cada todo todos toda todas cuando donde porque the of and to in is are'.split(' '));

/** A headline taken from the sentence when the model gave none. */
export function autoHead(text, keyword = '') {
  const clause = String(text).split(/[,.;:…!?¿¡—]+/).map((x) => x.trim()).find((x) => x.split(/\s+/).length >= 2) || String(text);
  let w = clause.split(/\s+/).slice(0, 5);
  while (w.length > 2 && STOP.has(plain(w[w.length - 1]))) w = w.slice(0, -1);
  const key = plain(keyword).split(/\s+/).filter(Boolean);
  let hit = w.findIndex((x) => key.some((k) => plain(x).includes(k)));
  if (hit < 0) hit = w.reduce((best, x, i) => (!STOP.has(plain(x)) && x.length >= w[best].length ? i : best), 0);
  return w.map((x, i) => (i === hit ? `*${x}*` : x)).join(' ');
}
// One highlight at least, and balanced marks.
function cleanHead(s, text, keyword) {
  let t = short(s, 8, 64).replace(/<\/?[a-z]+>/gi, '');
  for (const c of ['*', '_']) if ((t.split(c).length - 1) % 2) t = t.split(c).join('');
  t = t.replace(/\*\*/g, '*').replace(/__/g, '_');
  if (bare(t).split(/\s+/).filter(Boolean).length < 2) return autoHead(text, keyword);
  if (!/[*_]/.test(t)) { const w = t.split(' '), n = Math.ceil(w.length / 2); t = `${w.slice(0, w.length - n).join(' ')} *${w.slice(w.length - n).join(' ')}*`.trim(); }
  return t;
}

// The drawings a sentence talks about, in the order they appear.
export function propsIn(text) {
  const out = [];
  for (const w of plain(text).split(/[^a-z0-9]+/)) { if (w.length < 3 || STOP.has(w)) continue; const p = findProp(w); if (p && !out.includes(p)) out.push(p); }
  return out;
}

/** Plan for a scene without one: from the older scene kinds (Cine) or from the words of the sentence. */
export function autoArt(sc, i = 0, n = 2) {
  const text = sc.text || '', found = propsIn(text), icon = findProp(sc.icon) || 'molecula', a = found[0] || icon, b = found[1] || (findProp(sc.icon2) !== a && findProp(sc.icon2)) || (icon !== a ? icon : '');
  const base = { head: i === n - 1 ? '' : cleanHead(sc.headline || '', text, sc.keyword), auto: true };
  if (i === n - 1) return { ...base, t: 'solo', a };
  if (sc.kind === 'stat' && sc.value) return { ...base, t: 'numero', value: sc.value, ta: sc.label || '', a };
  if (sc.kind === 'compare' && sc.a && sc.b) return { ...base, t: 'barras', ta: sc.a.label, tb: sc.b.label, la: sc.a.level, lb: sc.b.level, a: findProp(sc.a.icon), b: findProp(sc.b.icon) };
  if (['list', 'process'].includes(sc.kind) && sc.items?.length > 1) return { ...base, t: sc.kind === 'list' ? 'lista' : 'pasos', items: sc.items.map((x) => ({ d: findProp(x.label) || findProp(x.icon) || 'molecula', t: x.label })) };
  if (/^[¿—-]/.test(text.trim()) && text.length < 60) return { ...base, t: 'globo', a: 'persona_asombrada', say: short(text.replace(/^[—-]\s*/, ''), 7, 44) };
  if (sc.kind === 'warning') return { ...base, t: 'solo', a: a === 'alerta' || !found.length ? 'alerta' : a, fx: 'alerta' };
  if (b) return { ...base, t: ['entra', 'rodea', 'contra', 'lupa'][i % 4], a, b, sign: '>' };
  return { ...base, t: 'solo', a, fx: ['ondas', 'destellos', 'latido'][i % 3] };
}

/** Turns what the model wrote into a plan that can be drawn, or returns null. `said` = numbers present in the script. */
export function cleanArt(raw, sc, said = new Set(), draws = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const ref = (x) => { const k = String(x || '').replace(/^#/, '').trim(); return Object.hasOwn(draws, k) ? `#${k}` : findProp(k); };
  const tag = (x, w = 3, c = 24) => { const s = short(bare(x), w, c); return grounded(s, said) ? s : ''; };
  const art = { t: Object.hasOwn(TEMPLATES, raw.t) ? raw.t : 'solo', a: ref(raw.a), b: ref(raw.b), ta: tag(raw.ta), tb: tag(raw.tb) };
  const items = (Array.isArray(raw.items) ? raw.items : []).map((x) => ({ d: ref(x?.d) || ref(x?.t) || '', t: tag(x?.t, 4, 26) })).filter((x) => x.t || x.d).slice(0, 4);
  if (items.length > 1 && items.every((x) => x.d)) art.items = items;
  const num = (x, lo, hi) => { const v = Math.round(Number(x)); return Number.isFinite(v) && v >= lo && v <= hi ? v : undefined; };
  art.n = num(raw.n, 2, 24); art.m = num(raw.m, 0, 24); art.la = num(raw.la, 0, 100); art.lb = num(raw.lb, 0, 100);
  if (art.t === 'conteo' && !(said.has(String(art.n)) && (said.has(String(art.m)) || art.m === art.n) && art.m <= art.n)) { delete art.n; delete art.m; }
  const value = short(raw.value, 3, 12);
  if (/\d/.test(value) && grounded(value, said)) art.value = value;
  if (SIGNS.includes(raw.sign)) art.sign = raw.sign;
  if (FX.includes(raw.fx)) art.fx = raw.fx;
  const say = tag(raw.say, 7, 46); if (say) art.say = say;
  if (!art.a) art.a = propsIn(sc.text)[0] || '';
  const has = (k) => (k === 'items' ? !!art.items : k === 'n' || k === 'm' || k === 'la' || k === 'lb' ? art[k] !== undefined : !!art[k]);
  if (!TEMPLATES[art.t].need.every(has)) {
    if (!art.a) return null;
    art.t = art.b ? 'contra' : 'solo';
  }
  const head = grounded(raw.head, said) ? raw.head : '';
  art.head = cleanHead(head, sc.text, sc.keyword);
  for (const k of Object.keys(art)) if (art[k] === undefined || art[k] === '') delete art[k];
  if (raw.auto) art.auto = true;
  return art;
}
const has = (art, k) => (k === 'items' ? art.items?.length > 1 : ['n', 'm', 'la', 'lb'].includes(k) ? Number.isFinite(art[k]) : k === 'value' ? /\d/.test(art.value || '') : !!art[k]);
/** A plan edited by hand: whatever its template still lacks gets a sensible start. */
export function fillArt(art, sc) {
  const found = propsIn(sc.text), n = [...saidNumbers(sc.text)].map(Number).filter((x) => x > 1);
  const small = n.filter((x) => x <= 24).sort((a, b) => b - a), start = {
    a: found[0] || 'persona', b: found.find((x) => x !== art.a) || 'persona', items: () => [0, 1, 2].map((i) => ({ d: found[i] || ['foco', 'lupa', 'bien'][i], t: ['Primero', 'Después', 'Al final'][i] })),
    n: small[0] || 6, m: small[1] ?? Math.max(1, (small[0] || 6) - 1), value: String(sc.text.match(/\d+(?:[.,]\d+)*/)?.[0] || n[0] || 1), la: 30, lb: 85, ta: 'Antes', tb: 'Después', say: short(sc.text.replace(/^[—-]\s*/, ''), 6, 44),
  };
  const out = { ...art, t: Object.hasOwn(TEMPLATES, art.t) ? art.t : 'solo' };
  for (const k of TEMPLATES[out.t].need) if (!has(out, k)) out[k] = typeof start[k] === 'function' ? start[k]() : start[k];
  if (out.t === 'conteo') { out.n = clamp(Math.round(out.n), 2, 24); out.m = clamp(Math.round(out.m), 0, out.n); }
  return out;
}

/** Drawings written by the model for this reel, checked one by one. */
export function cleanDraws(raw) {
  const out = {};
  for (const [k, v] of Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}).slice(0, 8)) {
    const name = plain(k).replace(/[^a-z0-9]+/g, '_').slice(0, 24);
    if (name && goodSvg(v)) out[name] = v;
  }
  return out;
}

// What is weak in a set of scenes, in words the model can act on. Empty = nothing to correct.
export function critique(board, raw = []) {
  const bad = [];
  board.forEach((sc, i) => {
    const art = sc.art, last = i === board.length - 1, r = raw[i]?.art || raw[i] || {};
    if (last) return;
    const say = (x) => bad.push({ i, why: x });
    if (!art || art.auto) { say('no tiene un plan visual válido'); return; }
    if (r.t && r.t !== art.t) say(`la plantilla "${r.t}" quedó incompleta o usa cifras que el guion no dice`);
    for (const k of ['a', 'b']) if (r[k] && !art[k] && TEMPLATES[art.t]) say(`el dibujo "${String(r[k]).slice(0, 30)}" no existe en la lista`);
    if (plain(bare(art.head)).replace(/\W+/g, ' ').trim() === plain(sc.text).replace(/\W+/g, ' ').trim()) say('el titular repite la frase completa: resume la idea en 2 a 5 palabras');
    else if (bare(art.head).split(/\s+/).length > 6) say('el titular es muy largo: máximo 5 palabras');
    const prev = board[i - 1]?.art;
    if (prev && prev.t === art.t) say(`repite la plantilla "${art.t}" de la escena anterior`);
    if (prev && prev.a === art.a && prev.b === art.b) say('repite los mismos dibujos de la escena anterior');
  });
  return bad;
}

// ── palette ──
const hashOf = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export const paletteOf = (p) => { const want = p.opts?.pal && p.opts.pal !== 'auto' ? p.opts.pal : p.pal; const k = Object.keys(PALETTES); return Object.hasOwn(PALETTES, want || '') ? want : k[hashOf(p.id || p.title || '') % k.length]; };

// ── drawing ──
const F = (size, w = 900) => `${w} ${size}px ${FONT}`;
let G; // { ctx, pal, art, draws, t, lt, dur }: set once per frame, so a frame stays a pure function of its time

function P(ref, x, y, s, { r = 0, o = 1, sx = 1, sy = 1 } = {}) {
  if (!ref || o <= 0.01 || s <= 0.01) return;
  const src = ref[0] === '<' ? ref : ref[0] === '#' ? G.draws[ref.slice(1)] : PROPS[ref];
  if (!src) return;
  const c = G.ctx;
  c.save(); c.translate(x, y); c.rotate((r * Math.PI) / 180); c.scale(s * sx, s * sy); c.globalAlpha *= o;
  paintSvg(c, src, FONT);
  c.restore();
}
function tagPill(text, x, y, { fill = G.pal.a2, ink = G.pal.stops[2], size = 50, o = 1, s = 1, r = 0, maxW = 620 } = {}) {
  if (!text || o <= 0.01 || s <= 0.01) return;
  const c = G.ctx;
  c.save(); c.font = F(size);
  while (c.measureText(text).width > maxW - 80 && size > 26) { size -= 2; c.font = F(size); }
  const w = c.measureText(text).width + 80, h = size * 1.9;
  c.translate(clamp(x, w / 2 + 40, W - 40 - w / 2), y); c.rotate((r * Math.PI) / 180); c.scale(s, s); c.globalAlpha *= o;
  c.beginPath(); c.roundRect(-w / 2, -h / 2, w, h, h / 2); c.fillStyle = fill; c.fill();
  c.fillStyle = ink; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, 0, size * 0.06);
  c.restore();
}
function label(text, x, y, { size = 50, fill = '#fff', maxW = 420, o = 1 } = {}) {
  if (!text || o <= 0.01) return;
  const c = G.ctx;
  c.save(); c.globalAlpha *= o; c.fillStyle = fill; c.textAlign = 'center'; c.textBaseline = 'middle';
  let L; do { c.font = F(size); L = wrap(c, text, maxW); size -= 3; } while ((L.length > 2 || L.some((l) => c.measureText(l).width > maxW)) && size > 26);
  L.slice(0, 2).forEach((l, i) => c.fillText(l, x, y + i * size * 1.15));
  c.restore();
}
function wrap(c, text, maxW) {
  const out = []; let line = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) { const t = line ? `${line} ${w}` : w; if (line && c.measureText(t).width > maxW) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line);
  return out;
}
const ringOf = (x, y, r, col, w, o) => { if (o <= 0 || r <= 0) return; const c = G.ctx; c.save(); c.globalAlpha *= o; c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); c.restore(); };
const disc = (x, y, r, col, o = 1) => { const c = G.ctx; c.save(); c.globalAlpha *= o; c.fillStyle = col; c.beginPath(); c.arc(x, y, Math.max(0, r), 0, TAU); c.fill(); c.restore(); };
function stroke(pts, col, w, { o = 1, dash, off = 0 } = {}) { const c = G.ctx; c.save(); c.globalAlpha *= o; c.strokeStyle = col; c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; if (dash) { c.setLineDash(dash); c.lineDashOffset = off; } c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); c.restore(); }
function burst(x, y, lt, at, col, n = 10, r0 = 150, r1 = 300) { const k = prog(lt, at, 0.5); if (k <= 0 || k >= 1) return; for (let i = 0; i < n; i++) { const a = (i / n) * TAU + 0.2, p = out3(k); stroke([[x + Math.cos(a) * mix(r0, r1, p), y + Math.sin(a) * mix(r0, r1, p)], [x + Math.cos(a) * mix(r0 + 60, r1 + 20, p), y + Math.sin(a) * mix(r0 + 60, r1 + 20, p)]], col, 14 * (1 - k) + 3, { o: 1 - k * 0.6 }); } }
function floorShadow(x, y, w, o = 0.28) { const c = G.ctx; c.save(); c.globalAlpha *= o; c.fillStyle = G.pal.stops[2]; c.beginPath(); c.ellipse(x, y, Math.max(0, w), w * 0.13, 0, 0, TAU); c.fill(); c.restore(); }
// Every drawing keeps breathing: nothing on screen is ever completely still.
const idle = (k = 0, amp = 1) => ({ dy: wave(G.t + k * 0.7, 1.7) * 9 * amp, r: wave(G.t + k, 2.3) * 2.2 * amp });
// The moment something happens: a little after the sentence starts, so the eye has read the headline.
const beat = (k = 0.42) => clamp(G.dur * k, 0.6, 2.4);

// A group of people is never the same face repeated.
const SKIN = [['#ffcf9f', '#5a3417'], ['#dba074', '#1f1512'], ['#ffdcb8', '#8a4a1f'], ['#e8b48a', '#2a1a3d'], ['#b97a4b', '#1f1512'], ['#ffcf9f', '#c98a2b']];
const crowd = (ref, i) => (/^persona/.test(ref) ? PROPS[ref].replaceAll('#ffcf9f', SKIN[i % 6][0]).replaceAll('#5a3417', SKIN[i % 6][1]) : ref);

const DRAW = {
  solo() {
    const { art: A, lt, t, pal } = G, i = idle(), pop = back(prog(lt, 0.05, 0.5)), fx = A.fx;
    const red = fx === 'alerta', cy = 420;
    if (red) for (let k = 0; k < 3; k++) { const q = (t * 0.7 + k / 3) % 1; ringOf(540, cy, 220 + q * 260, '#ff5f6d', 16, (1 - q) * 0.8); }
    if (fx === 'destellos') { const c = G.ctx; c.save(); c.translate(540, cy); c.rotate(t * 0.25); c.fillStyle = pal.a1; c.globalAlpha *= 0.16 * pop; for (let k = 0; k < 12; k++) { c.rotate(TAU / 12); c.beginPath(); c.moveTo(0, 0); c.lineTo(-62, -470); c.lineTo(62, -470); c.fill(); } c.restore(); }
    if (fx === 'ondas' || !fx) for (const d of [-1, 1]) for (let k = 0; k < 3; k++) { const c = G.ctx; c.save(); c.globalAlpha *= pop * (0.2 + 0.8 * clamp(0.5 + 0.5 * wave(t - k * 0.16, 0.8))); c.strokeStyle = pal.a1; c.lineWidth = 18; c.lineCap = 'round'; c.beginPath(); const a = d > 0 ? 0 : Math.PI; c.arc(540 + d * 40, cy, 300 + k * 62, a - 0.42, a + 0.42); c.stroke(); c.restore(); }
    floorShadow(540, cy + 330, 220 * pop);
    const hit = beat(), kick = Math.sin(prog(lt, hit, 0.4) * Math.PI) * 0.14;
    const hb = fx === 'latido' ? Math.max(0, wave(t, 0.9)) ** 4 * 0.13 : 0, shake = red ? wave(t, 0.12) * 5 * (wave(t, 1.3) > 0 ? 1 : 0.2) : 0;
    P(A.a, 540 + shake, cy + i.dy, 1.72 * pop * (1 + kick + hb), { r: red ? shake * 0.5 : i.r });
    if (fx === 'lluvia' && A.b) for (let k = 0; k < 9; k++) { const q = (t * 0.45 + k * 0.618) % 1, x = 120 + ((k * 211) % 860); P(A.b, x, -40 + q * 860, 0.36, { r: t * 60 + k * 50, o: Math.min(1, q * 8, (1 - q) * 5) }); }
    else if (A.b) P(A.b, 820, 190 + idle(2).dy, 0.72 * back(prog(lt, hit, 0.45)), { r: 6 + idle(2).r });
    if (fx === 'duerme') for (let k = 0; k < 3; k++) { const q = (t * 0.4 + k / 3) % 1; label('z', 720 + q * 130, 270 - q * 200, { size: 60 + q * 60, fill: pal.a2, o: Math.sin(q * Math.PI) }); }
    if (hit < lt) burst(540, cy, lt, hit, pal.a1, 12, 290, 430);
    tagPill(A.ta, 540, 820, { s: back(prog(lt, hit, 0.4)) * (1 + 0.03 * wave(t, 0.8)) });
  },
  contra() {
    const { art: A, lt, t, pal } = G, sign = A.sign || 'vs', h = beat(0.3), y = 390, l = out3(prog(lt, 0, 0.45)), r = out3(prog(lt, 0.12, 0.45));
    P(A.a, mix(-200, 235, l), y + idle(0).dy, 1.16, { r: idle(0).r });
    const hurt = sign === 'x' ? 0.55 + 0.45 * (1 - prog(lt, h, 0.4)) : 1, gain = sign === '>' ? 1 + Math.sin(prog(lt, h + 0.35, 0.4) * Math.PI) * 0.16 : 1;
    P(A.b, mix(1280, 845, r), y + idle(1.4).dy, 1.16 * gain, { r: idle(1.4).r, o: hurt });
    if (sign === 'x') {
      stroke([[420, y], [486, y]], pal.a1, 24, { o: l }); stroke([[594, y], [660, y]], 'rgba(255,255,255,.3)', 24, { o: l });
      for (let k = 0; k < 2; k++) { const q = (lt * 0.8 + k * 0.5) % 1; disc(mix(410, 490, clamp(q / 0.5)), y + (q > 0.5 ? (q - 0.5) ** 2 * 900 : 0), 24, '#fff', q > 0.5 ? 1 - (q - 0.5) * 2 : l); }
      const s = back(prog(lt, 0.25, 0.35)) * (1 + 0.22 * Math.max(0, wave(t, 0.62)) ** 3) * 46;
      stroke([[540 - s, y - s], [540 + s, y + s]], '#ff5f6d', 26); stroke([[540 + s, y - s], [540 - s, y + s]], '#ff5f6d', 26);
    } else if (sign === '>') {
      const k = out3(prog(lt, 0.3, 0.4));
      stroke([[440, y], [mix(440, 628, k), y]], pal.a1, 24, { dash: [2, 42], off: -t * 130 });
      if (k > 0.9) stroke([[600, y - 44], [646, y], [600, y + 44]], pal.a1, 24);
    } else {
      const s = back(prog(lt, 0.3, 0.4));
      disc(540, y, 84 * s, pal.a1); label(sign, 540, y + 4, { size: sign === 'vs' ? 72 : 110, fill: pal.stops[2], o: clamp(s) });
    }
    if (A.ta || A.tb) { tagPill(A.ta, 250, 712, { s: back(prog(lt, 0.4, 0.4)), fill: pal.a1, size: 46, maxW: 460 }); tagPill(A.tb, 830, 712, { s: back(prog(lt, h + 0.1, 0.4)), fill: sign === 'x' ? '#ff5f6d' : pal.a2, ink: sign === 'x' ? '#fff' : pal.stops[2], size: 46, maxW: 460 }); }
  },
  entra() {
    const { art: A, lt, t, pal } = G, go = clamp(G.dur * 0.5, 0.9, 2.6), k = inOut(prog(lt, 0.35, go)), hit = 0.35 + go, i = idle(1);
    const punch = Math.sin(prog(lt, hit - 0.08, 0.45) * Math.PI);
    floorShadow(540, 790, 240);
    for (let q = 0; q < 2; q++) { const z = prog(lt, hit + q * 0.22, 0.9); if (z > 0) ringOf(540, 450, 260 + z * 230, pal.a2, 18 * (1 - z) + 2, 1 - z); }
    P(A.b, 540, 450 + i.dy, 1.75 * back(prog(lt, 0, 0.45)) * (1 + punch * 0.1), { r: i.r });
    // The path bends, like something swimming in.
    const x = mix(120, 540, k) + Math.sin(k * Math.PI) * 130, y = mix(90, 450, k) - Math.sin(k * Math.PI * 2) * 70, s = mix(0.72, 0.44, k) * back(prog(lt, 0.1, 0.35));
    for (let d = 1; d < 7; d++) { const q = Math.max(0, k - d * 0.045); if (k > 0.02 && k < 0.99) disc(mix(120, 540, q) + Math.sin(q * Math.PI) * 130, mix(90, 450, q) - Math.sin(q * Math.PI * 2) * 70, 13 - d * 1.5, pal.a1, 0.7 - d * 0.1); }
    P(A.a, x, y, s * (k === 1 ? 1 + 0.06 * wave(t, 0.7) : 1), { r: wave(t, 0.6) * 8 });
    burst(540, 450, lt, hit, pal.a1, 12, 280, 420);
    if (k < 0.97) tagPill(A.ta, x + 40, y - 120, { s: back(prog(lt, 0.25, 0.35)) * (1 - prog(k, 0.8, 0.17)), size: 40 });
    tagPill(A.tb, 540, 836, { s: back(prog(lt, hit + 0.1, 0.4)) });
  },
  cambio() {
    const { art: A, lt, t, pal } = G, h = beat(0.45), k = prog(lt, h, 0.32), y = 410, sq = 1 - Math.sin(k * Math.PI), i = idle();
    const bad = G.ctx; bad.save();
    if (k > 0.5) { bad.translate(540, y); bad.rotate(t * 0.22); bad.fillStyle = pal.a2; bad.globalAlpha *= 0.15; for (let q = 0; q < 12; q++) { bad.rotate(TAU / 12); bad.beginPath(); bad.moveTo(0, 0); bad.lineTo(-60, -460); bad.lineTo(60, -460); bad.fill(); } }
    bad.restore();
    floorShadow(540, 750, 220);
    const pre = lt > h - 0.5 && lt < h ? wave(t, 0.09) * 7 : 0;
    P(k < 0.5 ? A.a : A.b, 540 + pre, y + i.dy, 1.7 * back(prog(lt, 0, 0.45)) * (k >= 1 ? 1 + 0.12 * Math.sin(prog(lt, h + 0.32, 0.35) * Math.PI) : 1), { r: i.r, sx: Math.max(0.04, sq) });
    burst(540, y, lt, h + 0.12, pal.a1, 14, 280, 450);
    if (k < 0.5) tagPill(A.ta, 540, 826, { s: back(prog(lt, 0.2, 0.35)), fill: '#ff8d7e' }); else tagPill(A.tb, 540, 826, { s: back(prog(lt, h + 0.2, 0.4)) * (1 + 0.03 * wave(t, 0.8)) });
  },
  choque() {
    const { art: A, lt, pal } = G, h = beat(0.36), k = prog(lt, h - 0.4, 0.4), y = 430, after = prog(lt, h, 0.5), i = idle();
    const x = lt < h ? mix(mix(-200, 250, out3(prog(lt, 0, 0.4))), 470, k ** 3) : mix(470, 300, out3(after));
    floorShadow(x, 730, 130); floorShadow(800, 730, 150);
    const bx = 790 + out3(after) * 60, fall = out3(prog(lt, h + 0.02, 0.5));
    P(A.b, bx, y + i.dy + fall * 40, 1.25, { r: fall * 24 + (lt > h + 0.5 ? wave(G.t, 1.2) * 4 : 0), o: 1 - 0.35 * fall });
    P(A.a, x, y + idle(2).dy, 1.15, { r: lt < h ? -k * 14 : 0 });
    const e = prog(lt, h, 0.18), gone = prog(lt, h + 0.75, 0.35);
    P('explosion', 620, y - 20, 1.5 * back(e) * (1 - gone * 0.75), { r: wave(G.t, 0.5) * 6, o: 1 - gone });
    burst(620, y, lt, h, '#fff', 14, 220, 460);
    tagPill(A.ta, 270, 800, { s: back(prog(lt, 0.3, 0.35)), fill: pal.a1, size: 44, maxW: 460 }); tagPill(A.tb, 810, 800, { s: back(prog(lt, h + 0.3, 0.4)), size: 44, maxW: 460 });
  },
  escudo() {
    const { art: A, lt, t, pal } = G, y = 430;
    P(A.b, 800, y + idle(1).dy, 1.15 * back(prog(lt, 0, 0.45)), { r: idle(1).r });
    P(A.a, 210, y + idle(0).dy, 1.0 * back(prog(lt, 0.08, 0.45)), { r: wave(t, 0.5) * 4 });
    const per = 0.95, n = (lt - 0.5) / per, q = n - Math.floor(n), hit = lt > 0.5 ? Math.max(0, 1 - Math.abs(q - 0.6) * 9) : 0;
    const c = G.ctx; c.save(); c.globalAlpha *= out3(prog(lt, 0.25, 0.4)) * (0.8 + hit * 0.2); c.strokeStyle = pal.a2; c.lineWidth = 26 + hit * 14; c.lineCap = 'round'; c.beginPath(); c.arc(860, y, 350, Math.PI - 0.72, Math.PI + 0.72); c.stroke(); c.globalAlpha *= 0.25; c.lineWidth = 70; c.stroke(); c.restore();
    if (lt > 0.5) for (const dy of [-70, 60]) { const z = (q + (dy > 0 ? 0.35 : 0)) % 1, x = z < 0.6 ? mix(330, 480, z / 0.6) : mix(480, 390, (z - 0.6) / 0.4); disc(x, y + dy - (z > 0.6 ? (z - 0.6) * 240 : 0), 20, '#ff5f6d', z < 0.6 ? 1 : 1 - (z - 0.6) / 0.4); }
    tagPill(A.ta, 230, 780, { s: back(prog(lt, 0.4, 0.35)), fill: '#ff5f6d', ink: '#fff', size: 44, maxW: 440 }); tagPill(A.tb, 820, 780, { s: back(prog(lt, beat(), 0.4)), size: 44, maxW: 440 });
  },
  rodea() {
    const { art: A, lt, t, pal } = G, n = 9, y = 420, full = beat(0.6);
    P(A.a, 540, y + idle().dy, 1.35 * back(prog(lt, 0, 0.45)), { r: idle().r });
    for (let i = 0; i < n; i++) {
      const at = 0.25 + (i / n) * full, k = out3(prog(lt, at, 0.6)), a = (i / n) * TAU - 1.2 + t * 0.14, far = mix(820, 1, k);
      P(A.b, 540 + Math.cos(a) * (375 + far), y + Math.sin(a) * (335 + far * 0.8) + wave(t + i, 1.4) * 10, 0.5 * (0.6 + 0.4 * k), { r: wave(t + i * 0.4, 1.1) * 10, o: clamp(k * 2) });
    }
    ringOf(540, y, 262 + wave(t, 1) * 8, pal.a1, 8, 0.5 * prog(lt, full, 0.4));
    tagPill(A.ta || A.tb, 540, 856, { s: back(prog(lt, full, 0.4)) });
  },
  lupa() {
    const { art: A, lt, t, pal } = G, y = 410, k = inOut(prog(lt, 0.3, clamp(G.dur * 0.4, 0.7, 1.5))), x = mix(1260, 560, k) + (k === 1 ? wave(t, 2.1) * 46 : 0), ly = y - 10 + (k === 1 ? wave(t + 0.5, 1.6) * 22 : 0), R = 190;
    P(A.a, 540, y + idle().dy, 1.95 * back(prog(lt, 0, 0.45)));
    const c = G.ctx;
    c.save(); c.beginPath(); c.arc(x, ly, R, 0, TAU); c.fillStyle = pal.stops[1]; c.fill(); c.clip(); c.globalAlpha *= 0.22; P(A.a, 540 - (x - 540) * 0.6, y, 3.2); c.globalAlpha /= 0.22;
    for (let i = 0; i < 3; i++) P(A.b, x + [0, -105, 112][i], ly + [0, 78, -66][i], [0.86, 0.42, 0.42][i], { r: wave(t + i, 1.2) * 8 });
    c.restore();
    c.save(); c.strokeStyle = pal.a1; c.lineWidth = 46; c.lineCap = 'round'; c.beginPath(); c.moveTo(x + R * 0.78, ly + R * 0.78); c.lineTo(x + R * 1.52, ly + R * 1.52); c.stroke(); c.lineWidth = 28; c.beginPath(); c.arc(x, ly, R + 8, 0, TAU); c.stroke(); c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 12; c.beginPath(); c.arc(x, ly, R - 26, Math.PI * 1.08, Math.PI * 1.42); c.stroke(); c.restore();
    tagPill(A.tb || A.ta, 540, 846, { s: back(prog(lt, clamp(G.dur * 0.4, 0.7, 1.5) + 0.35, 0.4)) });
  },
  conteo() {
    const { art: A, lt, t, pal } = G, n = A.n, m = A.m, cols = n <= 3 ? n : n <= 4 ? 2 : n <= 9 ? 3 : n <= 12 ? 4 : n <= 15 ? 5 : 6, rows = Math.ceil(n / cols), gap = Math.min(900 / cols, 720 / rows), s = (gap / 400) * 0.92, span = clamp(G.dur * 0.5, 0.6, 2.4);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / cols), inRow = row === rows - 1 ? n - row * cols : cols, x = 540 + ((i % cols) - (inRow - 1) / 2) * gap, y = 420 + (row - (rows - 1) / 2) * gap;
      const on = i < m, at = 0.45 + (i / Math.max(1, m)) * span, k = on ? prog(lt, at, 0.18) : 0, pop = back(prog(lt, i * 0.03, 0.35));
      disc(x, y, gap * 0.44 * pop, k > 0.5 ? '#2dbf6c' : pal.stops[2], k > 0.5 ? 1 : 0.55);
      P(crowd(A.a, i), x, y + (on && k ? wave(t + i * 0.2, 0.9) * 4 : 0), s * pop * (1 + 0.16 * Math.sin(k * Math.PI)), { o: on ? mix(0.4, 1, k) : 0.4 });
      if (k > 0) { const r = gap * 0.13 * back(k), cx = x + gap * 0.31, cy = y - gap * 0.31; disc(cx, cy, r, pal.a1); stroke([[cx - r * 0.45, cy], [cx - r * 0.1, cy + r * 0.36], [cx + r * 0.46, cy - r * 0.34]], pal.stops[2], r * 0.26); }
    }
    const done = clamp(Math.floor(((lt - 0.45) / span) * Math.max(1, m)) + 1, 0, m);
    tagPill(`${lt < 0.45 ? 0 : done} de ${n}`, 540, 870, { s: back(prog(lt, 0.3, 0.35)) * (done === m ? 1 + 0.04 * wave(t, 0.8) : 1), fill: pal.a1, size: 56 });
  },
  numero() {
    const { art: A, lt, t, pal } = G, c = G.ctx, k = out3(prog(lt, 0.15, clamp(G.dur * 0.45, 0.7, 1.6))), end = 0.15 + clamp(G.dur * 0.45, 0.7, 1.6);
    const raw = A.value.match(/\d+(?:[.,]\d+)*/)?.[0] || '0', dec = /^\d+[.,]\d{1,2}$/.test(raw), n = dec ? Number(raw.replace(',', '.')) : Number(raw.replace(/[.,]/g, ''));
    const shown = k >= 1 ? raw : dec ? (n * k).toFixed(1) : Math.round(n * k).toLocaleString('en-US').replace(/,/g, raw.match(/[.,]/)?.[0] || '');
    const hasA = !!A.a, y = hasA ? 560 : 400;
    if (hasA) P(A.a, 540, 200 + idle().dy, 1.12 * back(prog(lt, 0, 0.45)) * (1 + Math.sin(prog(lt, end, 0.4) * Math.PI) * 0.15), { r: idle().r });
    for (let q = 0; q < 2; q++) { const z = prog(lt, end + q * 0.2, 0.9); if (z > 0) ringOf(540, y, 210 + z * 280, pal.a1, 16 * (1 - z) + 2, 1 - z); }
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
    let size = 330; do { c.font = F(size); size -= 10; } while (c.measureText(A.value).width > 900 && size > 120);
    c.translate(540, y); const s = back(prog(lt, 0.08, 0.4)) * (1 + Math.sin(prog(lt, end, 0.35) * Math.PI) * 0.12); c.scale(s, s);
    c.lineJoin = 'round'; c.strokeStyle = pal.stops[2]; c.lineWidth = 34; const txt = A.value.replace(raw, shown); c.strokeText(txt, 0, 0); c.fillStyle = pal.a1; c.fillText(txt, 0, 0); c.restore();
    tagPill(A.ta, 540, y + 232, { s: back(prog(lt, beat(0.3), 0.4)) * (1 + 0.02 * wave(t, 0.9)) });
  },
  barras() {
    const { art: A, lt, t, pal } = G, c = G.ctx, base = 720, full = 430, at = [0.25, beat(0.36)];
    [[A.a, A.ta, A.la, 300, '#ff6f7d'], [A.b, A.tb, A.lb, 780, pal.a2]].forEach(([d, l, v, x, col], i) => {
      const k = out3(prog(lt, at[i], 0.8)), hgt = Math.max(24, (full * Math.max(5, v)) / 100) * k, pop = back(prog(lt, i * 0.12, 0.4));
      c.save(); c.globalAlpha *= clamp(pop); c.beginPath(); c.roundRect(x - 92, base - full - 18, 184, full + 36, 92); c.fillStyle = pal.stops[2]; c.globalAlpha *= 0.65; c.fill(); c.globalAlpha /= 0.65; c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 7; c.stroke();
      c.beginPath(); c.roundRect(x - 74, base - hgt, 148, hgt, Math.min(74, hgt / 2)); c.fillStyle = col; c.fill(); c.restore();
      if (d) P(d, x, base - hgt - 4 + wave(t + i, 1.4) * 7 - 60, 0.62 * pop, { r: wave(t + i, 1.9) * 5 });
      label(l, x, base + 84, { size: 52, maxW: 440, o: prog(lt, at[i], 0.3), fill: i ? pal.a2 : '#ffb3ab' });
    });
  },
  pasos() {
    const { art: A, lt, t, pal } = G, n = A.items.length, two = n === 4, span = clamp(G.dur * 0.62, 0.8, 3);
    const pos = two ? [[290, 190], [790, 190], [790, 610], [290, 610]] : n === 3 ? [[190, 380], [540, 380], [890, 380]] : [[270, 390], [810, 390]], s = two ? 0.82 : n === 3 ? 0.82 : 1.2;
    A.items.forEach((it, i) => {
      const at = 0.1 + (i / n) * span, k = back(prog(lt, at, 0.4)), [x, y] = pos[i], R = s * 188;
      if (i) { const [px, py] = pos[i - 1], d = Math.hypot(x - px, y - py), ux = (x - px) / d, uy = (y - py) / d, r0 = R + 14, e = out3(prog(lt, at - 0.2, 0.3)), q = mix(r0, d - r0, e);
        if (e > 0 && d > 2 * r0 + 10) { stroke([[px + ux * r0, py + uy * r0], [px + ux * q, py + uy * q]], pal.a1, 16); if (e > 0.9) stroke([[x - ux * (r0 + 26) - uy * 26, y - uy * (r0 + 26) + ux * 26], [x - ux * r0, y - uy * r0], [x - ux * (r0 + 26) + uy * 26, y - uy * (r0 + 26) - ux * 26]], pal.a1, 16); }
        else if (e > 0.5) { const mx = (px + x) / 2, my = (py + y) / 2; stroke([[mx - 14, my - 26], [mx + 14, my], [mx - 14, my + 26]], pal.a1, 16); } }
      const now = lt >= at && (i === n - 1 || lt < 0.1 + ((i + 1) / n) * span);
      disc(x, y, R * k, now ? pal.a1 : pal.stops[2], now ? 0.28 : 0.5);
      P(it.d, x, y + wave(t + i * 0.5, 1.6) * 6, s * 0.82 * k * (now ? 1.07 : 1), { r: wave(t + i, 2) * 3 });
      label(it.t, x, y + R + 46, { size: 46, maxW: n === 3 ? 330 : 440, o: prog(lt, at + 0.1, 0.25), fill: now ? pal.a1 : '#fff' });
    });
  },
  lista() {
    const { art: A, lt, t, pal } = G, c = G.ctx, n = A.items.length, gap = n === 4 ? 205 : 250, h = gap - 34, span = clamp(G.dur * 0.62, 0.7, 3);
    A.items.forEach((it, i) => {
      const at = 0.1 + (i / n) * span, k = out3(prog(lt, at, 0.42)), y = 410 + (i - (n - 1) / 2) * gap, dx = (1 - k) * (i % 2 ? 1000 : -1000), now = lt >= at && (i === n - 1 || lt < 0.1 + ((i + 1) / n) * span);
      if (!k) return;
      c.save(); c.translate(dx, 0); c.beginPath(); c.roundRect(90, y - h / 2, 900, h, 44); c.fillStyle = pal.stops[2]; c.globalAlpha *= 0.6; c.fill(); c.globalAlpha /= 0.6; if (now) { c.strokeStyle = pal.a1; c.lineWidth = 9; c.stroke(); }
      P(it.d, 90 + h * 0.62, y + wave(t + i, 1.5) * 4, (h / 340) * 0.86 * (now ? 1.08 : 1), { r: wave(t + i, 2) * 4 });
      c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = now ? pal.a1 : '#fff'; let size = 66; do { c.font = F(size); size -= 3; } while (c.measureText(it.t).width > 860 - h * 1.25 && size > 30); c.fillText(it.t, 90 + h * 1.25, y + 4); c.restore();
    });
  },
  tiempo() {
    const { art: A, lt, t, pal } = G, y = 600, x0 = 150, x1 = 930, k = inOut(prog(lt, 0.35, clamp(G.dur * 0.6, 0.9, 3))), x = mix(x0, x1, k), o = prog(lt, 0.05, 0.3);
    stroke([[x0, y], [x1, y]], 'rgba(255,255,255,.28)', 22, { o }); stroke([[x0, y], [x, y]], pal.a1, 22, { o });
    for (let i = 0; i < 7; i++) { const tx = mix(x0, x1, i / 6); disc(tx, y, x >= tx - 2 ? 23 : 17, x >= tx - 2 ? pal.a1 : '#fff', (x >= tx - 2 ? 1 : 0.5) * o); }
    const hop = Math.abs(Math.sin(k * Math.PI * 6)) * 34 * (k < 1 ? 1 : 0), end = prog(lt, 0.35 + clamp(G.dur * 0.6, 0.9, 3), 0.4);
    P(A.a, mix(230, 850, k), y - 262 - hop + (k === 1 ? idle().dy : 0), 1.12 * back(prog(lt, 0, 0.45)) * (1 + Math.sin(end * Math.PI) * 0.14), { r: k < 1 ? wave(t, 0.35) * 5 : idle().r });
    label(A.ta, 190, y + 92, { size: 54, maxW: 340, o }); label(A.tb, 890, y + 92, { size: 54, maxW: 340, fill: k === 1 ? pal.a1 : '#fff', o });
    if (A.b) P(A.b, 540, 170 + idle(2).dy, 0.6 * back(prog(lt, 0.5, 0.4)));
  },
  globo() {
    const { art: A, lt, t, pal } = G, c = G.ctx, s = back(prog(lt, 0.3, 0.42)), i = idle();
    floorShadow(400, 850, 200);
    P(A.a, 400, 620 + i.dy, 1.42 * back(prog(lt, 0, 0.4)), { r: i.r });
    if (A.b) P(A.b, 850, 700 + idle(2).dy, 0.8 * back(prog(lt, beat(), 0.4)), { r: idle(2).r });
    c.save(); c.translate(560, 340); c.scale(s, s); c.rotate(wave(t, 2.6) * 0.012); c.translate(-560, -340);
    c.fillStyle = '#fff'; c.beginPath(); c.roundRect(180, 20, 780, 290, 70); c.fill(); c.beginPath(); c.moveTo(480, 290); c.lineTo(470, 410); c.lineTo(620, 290); c.fill();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = pal.stops[1];
    let size = 92, L; do { c.font = F(size); L = wrap(c, A.say, 660); size -= 4; } while ((L.length > 2 || L.some((l) => c.measureText(l).width > 680)) && size > 36);
    const total = A.say.length, seen = Math.ceil(prog(lt, 0.45, clamp(G.dur * 0.35, 0.4, 1.3)) * total); let used = 0;
    L.forEach((l, j) => { const w = c.measureText(l).width; c.textAlign = 'left'; c.fillText(l.slice(0, Math.max(0, seen - used)), 570 - w / 2, 168 + (j - (L.length - 1) / 2) * size * 1.14); used += l.length + 1; });
    c.restore();
  },
};

function backdrop(ctx, pal, t, seed) {
  const [a, b, c] = pal.stops, g = ctx.createRadialGradient(540, 840, 0, 540, 840, 1250);
  g.addColorStop(0, a); g.addColorStop(0.46, b); g.addColorStop(1, c);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const r = (i, k) => ((seed % 997) * (i + 3) * k * 0.6180339) % 1;
  ctx.save();
  if (pal.deco === 'burbujas') for (let i = 0; i < 18; i++) { const q = (t * (0.03 + r(i, 3) * 0.04) + r(i, 7)) % 1; ctx.globalAlpha = 0.16; ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(r(i, 1) * W + Math.sin(t + i) * 20, H + 60 - q * (H + 120), 10 + r(i, 5) * 34, 0, TAU); ctx.stroke(); }
  else if (pal.deco === 'ondas') { ctx.strokeStyle = '#fff'; ctx.lineWidth = 7; ctx.globalAlpha = 0.07; for (let i = 0; i < 9; i++) { ctx.beginPath(); for (let x = -80; x <= W + 80; x += 40) ctx[x < 0 && x === -80 ? 'moveTo' : 'lineTo'](x, 120 + i * 215 + Math.sin(x / 130 + t * (i % 2 ? 0.8 : -0.8)) * 34); ctx.stroke(); } }
  else if (pal.deco === 'trozos') for (let i = 0; i < 24; i++) { ctx.save(); ctx.globalAlpha = 0.2; ctx.fillStyle = ['#22d3ee', '#facc15', '#f87171', '#a3e635'][i % 4]; ctx.translate(r(i, 1) * W, (r(i, 7) * H - t * (14 + i) + H * 10) % H); ctx.rotate(t * 0.4 + i); ctx.beginPath(); ctx.roundRect(-14, -11, 18 + (i % 4) * 7, 16 + (i % 3) * 7, 5); ctx.fill(); ctx.restore(); }
  else if (pal.deco === 'estrellas') for (let i = 0; i < 42; i++) { ctx.globalAlpha = 0.15 + 0.5 * (0.5 + 0.5 * Math.sin(t * 2 + i * 1.7)); ctx.fillStyle = '#e9ddff'; ctx.beginPath(); ctx.arc(r(i, 1) * W, r(i, 7) * H, 3 + (i % 4), 0, TAU); ctx.fill(); }
  else { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; for (let i = 0; i < 7; i++) { const q = (i / 7 + t * 0.035) % 1; ctx.globalAlpha = 0.13 * Math.sin(q * Math.PI); ctx.beginPath(); ctx.arc(540, 860, 190 + q * 900, 0, TAU); ctx.stroke(); } }
  ctx.restore();
}

// «Nacieron sordos. *Ahora oyen*»: two lines at most, marks turn into colour.
function heading(ctx, text, pal, lt, cy = 330) {
  let col = '#fff'; const words = [];
  for (const part of String(text).split(/([*_])/)) { if (part === '*') col = col === '#fff' ? pal.a1 : '#fff'; else if (part === '_') col = col === '#fff' ? pal.a2 : '#fff'; else for (const w of part.split(/\s+/).filter(Boolean)) words.push({ w, col, glue: /^[.,;:!?…]/.test(w) }); }
  ctx.save(); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const lay = (size) => {
    ctx.font = F(size); const sp = size * 0.24, L = [[]]; let x = 0;
    for (const o of words) { const w = ctx.measureText(o.w).width, gap = x && !o.glue ? sp : 0; if (x && !o.glue && x + gap + w > 940) { L.push([]); x = 0; } const at = x ? x + gap : 0; L[L.length - 1].push({ ...o, x: at, wd: w }); x = at + w; }
    return L;
  };
  let size = 100, L = lay(size); while ((L.length > 2 || L.some((l) => l.at(-1) && l.at(-1).x + l.at(-1).wd > 960)) && size > 52) L = lay((size -= 4));
  // Balanced lines read better than one long and one short.
  if (L.length === 2) { const all = L.flat(), wide = (a) => a.reduce((s, o) => s + o.wd + (o.glue ? 0 : size * 0.24), 0); let best = null; for (let i = 1; i < all.length; i++) { if (all[i].glue) continue; const m = Math.max(wide(all.slice(0, i)), wide(all.slice(i))); if (!best || m < best.m) best = { i, m }; } if (best) L = [all.slice(0, best.i), all.slice(best.i)].map((l) => { let x = 0; return l.map((o, j) => { if (j && !o.glue) x += size * 0.24; const at = x; x += o.wd; return { ...o, x: at }; }); }); }
  const k = prog(lt, 0.02, 0.45), s = mix(0.7, 1, back(k));
  ctx.translate(540, cy); ctx.scale(s, s); ctx.globalAlpha *= clamp(k * 3);
  ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 5;
  L.forEach((l, i) => { if (!l.length) return; const w = l.at(-1).x + l.at(-1).wd, y = (i - (L.length - 1) / 2) * size * 1.06; for (const o of l) { ctx.fillStyle = o.col; ctx.fillText(o.w, o.x - w / 2, y); } });
  ctx.restore();
}

function captions(ctx, sc, art, pal, lt, dur, y = 1475) {
  const words = sc.text.split(/\s+/).filter(Boolean), strip = (w) => plain(w).replace(/[^a-z0-9%]/g, '');
  const hot = new Set([...String(sc.keyword || '').split(/\s+/), ...(String(art?.head || '').match(/[*_][^*_]+[*_]/g) || []).join(' ').replace(/[*_]/g, '').split(/\s+/)].map(strip).filter((w) => w.length > 2 && !STOP.has(w)));
  ctx.save(); ctx.textBaseline = 'middle';
  let size = 60, L; do { ctx.font = F(size, 800); L = wrap(ctx, sc.text, 920); size -= 2; } while (L.length > 3 && size > 42);
  size += 2; const sp = ctx.measureText(' ').width, lh = size * 1.24, said = clamp(lt / Math.max(0.5, dur - 0.2)) * words.length;
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 4;
  let n = 0;
  L.forEach((line, i) => {
    const lw = line.split(' '), total = lw.reduce((a, w) => a + ctx.measureText(w).width, 0) + sp * (lw.length - 1); let x = 540 - total / 2;
    for (const w of lw) { const on = clamp((said - n) * 2 + 0.3); ctx.globalAlpha = mix(0.42, 1, on); ctx.fillStyle = hot.has(strip(w)) && on > 0.5 ? pal.a1 : '#fff'; ctx.fillText(w, x, y + (i - (L.length - 1) / 2) * lh); x += ctx.measureText(w).width + sp; n++; }
  });
  ctx.restore();
}

function closing(ctx, pal, mascot, opts, lt, t) {
  const words = String(opts.closer || 'Suscríbete para más ciencia viral').replace(/[*_]/g, '').trim().split(/\s+/), cut = Math.ceil(words.length / 2);
  heading(ctx, `${words.slice(0, cut).join(' ')} *${words.slice(cut).join(' ')}*`, pal, lt, 330);
  ctx.save(); ctx.translate(0, 450);
  floorShadow(540, 520, 150);
  P(mascot, 540, 310 - Math.abs(wave(t, 0.9)) * 24, 1.2 * back(prog(lt, 0.05, 0.45)), { r: wave(t, 1.8) * 3 });
  const s = back(prog(lt, 0.25, 0.4)) * (1 + 0.05 * wave(t, 0.9));
  ctx.save(); ctx.translate(540, 660); ctx.scale(s, s); ctx.beginPath(); ctx.roundRect(-270, -62, 540, 124, 62); ctx.fillStyle = '#ff2e3f'; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(-196, -28); ctx.lineTo(-146, 0); ctx.lineTo(-196, 28); ctx.fill(); ctx.font = F(60); ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillText('Suscríbete', 36, 4); ctx.restore();
  if (opts.handle) label(opts.handle.startsWith('@') ? opts.handle : `@${opts.handle}`, 540, 790, { size: 50, fill: pal.a1, maxW: 900, o: prog(lt, 0.5, 0.3) });
  ctx.restore();
}

// The closing card is hosted by the star of the reel; a worried face has cheered up by then.
const mascotOf = (board) => { const A = board[0].art || autoArt(board[0], 0, board.length), x = (A.t === 'cambio' && A.b) || A.a || 'persona'; return /^persona_/.test(x) || ['alerta', 'calavera', 'mal', 'explosion'].includes(x) ? 'persona' : x; };

const ENTER = [(q) => ({ s: mix(1.25, 1, q) }), (q) => ({ x: 900 * (1 - q) }), (q) => ({ y: 700 * (1 - q) }), (q) => ({ x: -900 * (1 - q) }), (q) => ({ s: mix(0.6, 1, q) })];

/** One frame of an illustrated reel. Same contract as drawFrame: only (project, t) decides what is painted. */
export function drawIllustrated(ctx, proj, t, opts = {}) {
  const pal = PALETTES[paletteOf(proj)], times = proj.times || [], board = proj.board;
  let idx = times.findIndex((x, i) => t < (times[i + 1]?.start ?? Infinity));
  if (idx < 0) idx = times.length - 1;
  const start = times[idx]?.start ?? 0, lt = Math.max(0, idx ? t - start : t), last = idx === times.length - 1;
  const end = times[idx + 1]?.start ?? (times[idx]?.end ?? 0) + 1.6, dur = Math.max(0.5, end - start);
  ctx.save();
  backdrop(ctx, pal, t, hashOf(proj.id || proj.title || 'reel'));
  const img = opts.images?.[idx];
  if (img) {
    const r = Math.max(W / img.width, H / img.height) * (1.05 + 0.08 * clamp(lt / dur)), w = img.width * r, h = img.height * r;
    ctx.save(); ctx.globalAlpha = 0.5 * clamp(lt / 0.35); ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); ctx.restore();
    ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = pal.stops[2]; ctx.fillRect(0, 0, W, H); ctx.restore();
  }
  const sc = board?.[idx];
  if (sc) {
    const art = fillArt(sc.art || autoArt(sc, idx, board.length), sc);
    G = { ctx, pal, art, draws: proj.draws || {}, t, lt, dur };
    const q = idx ? out3(prog(lt, 0, 0.32)) : 1, e = ENTER[idx % 5](q);
    ctx.save();
    ctx.translate(540 + (e.x || 0), 900 + (e.y || 0)); ctx.scale(e.s || 1, e.s || 1); ctx.translate(-540, -900);
    ctx.globalAlpha = idx ? clamp(prog(lt, 0, 0.16)) : 1;
    if (last) closing(ctx, pal, mascotOf(board), opts, lt, t);
    else {
      heading(ctx, art.head || autoHead(sc.text, sc.keyword), pal, idx ? lt : lt + 0.3);
      ctx.save(); ctx.translate(0, 450); (DRAW[art.t] || DRAW.solo)(); ctx.restore();
    }
    ctx.restore();
    if (!sc.mute) captions(ctx, sc, last ? null : art, pal, Math.max(0, t - start), times[idx].ve != null ? times[idx].ve - times[idx].vs : times[idx].end - start);
    if (last && proj.credit) { ctx.save(); ctx.globalAlpha = 0.85 * prog(lt, 0.4, 0.4); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = F(30, 800); wrap(ctx, `Fuente: ${proj.credit}`, 860).slice(0, 3).forEach((l, i) => ctx.fillText(l, 540, 1605 + i * 38)); ctx.restore(); }
  }
  const total = (times.at(-1)?.end ?? 1) + 1.6;
  ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(0, H - 12, W, 12);
  ctx.fillStyle = pal.a1; ctx.fillRect(0, H - 12, W * clamp(t / total), 12);
  ctx.restore();
}

// ── what the prompt says ──
export const templateHelp = () => Object.entries(TEMPLATES).map(([k, v]) => `- "${k}": ${v.say}.`).join('\n');
