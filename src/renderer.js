// Draws one frame of a reel on a 1080×1920 canvas at time t. It is a pure function of (project, t), so the same
// code drives the live preview and the frame-by-frame export. Every visual is original, simple geometry.
import { ICONS } from './icons.js';
import { LOOKS, resolve, enterScene, paintInk, onColor } from './looks.js';
import { direct, hash, rng } from './director.js';
import { limitsOf } from './options.js';
import { drawStage, cameraOf, cutMove, cutEnter, cutOver } from './stage.js';
import { drawIllustrated } from './illus.js';

export const W = 1080;
export const H = 1920;

export const THEMES = {
  brasa: { name: 'Brasa', bg: '#0b0709', glow: '#ff4a1c', glow2: '#7c3aed', accent: '#ff5a2a', text: '#ffffff', muted: '#a99' },
  oceano: { name: 'Océano', bg: '#040b12', glow: '#0ea5e9', glow2: '#14b8a6', accent: '#38bdf8', text: '#ffffff', muted: '#9ab' },
  neon: { name: 'Neón', bg: '#08060f', glow: '#a855f7', glow2: '#22d3ee', accent: '#c4f82a', text: '#ffffff', muted: '#a9b' },
  selva: { name: 'Selva', bg: '#050c07', glow: '#22c55e', glow2: '#eab308', accent: '#4ade80', text: '#ffffff', muted: '#9b9' },
  solar: { name: 'Solar', bg: '#0d0a04', glow: '#f59e0b', glow2: '#ef4444', accent: '#fbbf24', text: '#ffffff', muted: '#bba' },
};
const MOOD = { alerta: '#ff3b3b', calma: '#38bdf8', positivo: '#22c55e' };
const FONT = 'system-ui, -apple-system, Roboto, "Segoe UI", sans-serif';

// Style of the frame being drawn. drawFrame sets it before anything is painted, so a frame stays a pure function.
export let A = { look: LOOKS.limpio, ink: 'glow', th: null, t: 0 };

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x) => 1 - Math.pow(1 - clamp(x), 3);
const back = (x) => { x = clamp(x); const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const prog = (lt, start, dur) => clamp((lt - start) / dur);

// ── icons → Path2D with their lengths, so they can draw themselves stroke by stroke ──
const iconCache = new Map();
let measurer;
function pathLength(d) {
  if (!measurer) {
    measurer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    measurer.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
    measurer.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
    document.body.append(measurer);
  }
  const p = measurer.firstChild;
  p.setAttribute('d', d);
  try { return p.getTotalLength() || 100; } catch { return 100; }
}
function shapeD(el) {
  const n = (a) => Number(el.getAttribute(a)) || 0;
  switch (el.tagName) {
    case 'path': return el.getAttribute('d');
    case 'circle': { const cx = n('cx'), cy = n('cy'), r = n('r'); return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`; }
    case 'ellipse': { const cx = n('cx'), cy = n('cy'), rx = n('rx'), ry = n('ry'); return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`; }
    case 'rect': {
      const x = n('x'), y = n('y'), w = n('width'), h = n('height'), r = Math.min(n('rx'), w / 2, h / 2);
      return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
    }
    case 'line': return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    default: return '';
  }
}
function prepareIcon(name) {
  if (iconCache.has(name)) return iconCache.get(name);
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${ICONS[name] || ICONS.atom}</svg>`, 'image/svg+xml');
  const parts = [...doc.documentElement.children].map((el) => {
    const d = shapeD(el);
    if (!d) return null;
    let path = new Path2D(d);
    const tr = (el.getAttribute('transform') || '').match(/rotate\(([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\)/);
    if (tr) {
      const [a, cx, cy] = tr.slice(1).map(Number);
      const out = new Path2D();
      out.addPath(path, new DOMMatrix().translate(cx, cy).rotate(a).translate(-cx, -cy));
      path = out;
    }
    return { path, fill: el.getAttribute('class') === 'f', len: pathLength(d) };
  }).filter(Boolean);
  iconCache.set(name, parts);
  return parts;
}

let tiny;
export function drawIcon(ctx, name, cx, cy, size, p, color, glow = true) {
  if (size < 2) return;
  if (A.ink === 'pixel') {
    // Drawn on a tiny canvas and enlarged without smoothing: real pixels, whatever the size.
    const n = Math.max(22, Math.round(size / 11));
    tiny ||= document.createElement('canvas');
    tiny.width = tiny.height = n;
    const c = tiny.getContext('2d', { willReadFrequently: true });
    strokesOf(c, name, n / 2, n / 2, n, p, color, false);
    const d = c.getImageData(0, 0, n, n);
    for (let i = 3; i < d.data.length; i += 4) d.data[i] = d.data[i] > 96 ? 255 : 0;
    c.putImageData(d, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tiny, cx - size / 2, cy - size / 2, size, size);
    ctx.restore();
    return;
  }
  strokesOf(ctx, name, cx, cy, size, p, color, glow);
}
function strokesOf(ctx, name, cx, cy, size, p, color, glow) {
  const parts = prepareIcon(name);
  const strokes = parts.filter((x) => !x.fill);
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 200, size / 200);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let extra = 0;
  const set = (c, x) => { ctx.strokeStyle = c; ctx.fillStyle = c; ctx.lineWidth = Math.max(1.5, 7 + x); extra = x; };
  paintInk(ctx, A.ink, color, A.th, A.t, set, () => {
    strokes.forEach((s, i) => {
      // Strokes draw one after another, slightly overlapped.
      const sp = clamp(p * (strokes.length * 0.6 + 0.4) - i * 0.6);
      if (sp <= 0) return;
      ctx.setLineDash([s.len * sp, s.len + 1]);
      ctx.stroke(s.path);
    });
    ctx.setLineDash([]);
    const fp = clamp((p - 0.75) / 0.25);
    if (fp > 0) {
      ctx.globalAlpha *= fp;
      for (const f of parts.filter((x) => x.fill)) { ctx.fill(f.path); if (extra > 4) ctx.stroke(f.path); }
    }
  }, { glow });
  ctx.restore();
}

// ── text ──
export function font(size, weight = 800) { return `${A.look.weight && weight > 600 ? A.look.weight : weight} ${size}px ${A.look.font || FONT}`; }
export const up = (s) => (A.look.lower ? String(s || '') : String(s || '').toUpperCase());
// One line of text in the ink of the style.
export function inkText(ctx, text, x, y, size, color) {
  let extra = 0;
  paintInk(ctx, A.ink, color, A.th, A.t, (c, e) => { ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = e; ctx.lineJoin = 'round'; extra = e; },
    () => { if (extra > 0.5) ctx.strokeText(text, x, y); ctx.fillText(text, x, y); }, { text: true, k: size / 110 });
}
export function wrap(ctx, text, maxW) {
  const lines = [];
  let line = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}
export function fitText(ctx, text, maxW, maxLines, size, minSize, weight = 900) {
  for (let s = size; s >= minSize; s -= 4) {
    ctx.font = font(s, weight);
    const lines = wrap(ctx, text, maxW);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxW)) return { lines, size: s };
  }
  ctx.font = font(minSize, weight);
  return { lines: wrap(ctx, text, maxW).slice(0, maxLines), size: minSize };
}
function headline(ctx, text, y, color, p, { size = 104, maxLines = 3 } = {}) {
  if (!text) return;
  const { lines, size: s } = fitText(ctx, up(text), 920, maxLines, size * (A.look.big || 1), 48);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const base = ctx.globalAlpha;
  lines.forEach((l, i) => {
    const lp = ease(prog(p, i * 0.12, 0.6));
    ctx.globalAlpha = base * lp;
    inkText(ctx, l, W / 2, y + i * s * 1.02 + (1 - lp) * 40, s, color);
  });
  ctx.restore();
  return y + lines.length * s * 1.02;
}
export function pill(ctx, x, y, w, h, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, h / 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 3; ctx.stroke(); }
}

// ── background ──
function background(ctx, th, t, seed, power) {
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, W, H);
  const gx = W / 2 + Math.sin(t * 0.35) * 160;
  const gy = 620 + Math.cos(t * 0.27) * 120;
  let g = ctx.createRadialGradient(gx, gy, 0, gx, gy, 900);
  g.addColorStop(0, `${th.glow}55`);
  g.addColorStop(1, `${th.glow}00`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const hx = W * 0.8 - Math.sin(t * 0.22) * 200;
  g = ctx.createRadialGradient(hx, 1300, 0, hx, 1300, 800);
  g.addColorStop(0, `${th.glow2}33`);
  g.addColorStop(1, `${th.glow2}00`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  if (power !== 'rapida') {
    ctx.strokeStyle = 'rgba(255,255,255,0.035)';
    ctx.lineWidth = 2;
    const off = (t * 12) % 90;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 90) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = -90 + off; y <= H; y += 90) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
    ctx.stroke();
  }
  const r = rng(seed);
  const n = power === 'maxima' ? 46 : 26;
  for (let i = 0; i < n; i++) {
    const x = r() * W, y0 = r() * H, sp = 10 + r() * 30, sz = 1.5 + r() * 3.5, ph = r() * 6;
    const y = (y0 - t * sp + H * 10) % H;
    ctx.globalAlpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(t * 1.5 + ph));
    ctx.fillStyle = i % 3 ? '#ffffff' : th.accent;
    ctx.beginPath();
    ctx.arc(x + Math.sin(t + ph) * 12, y, sz, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, W, H);
}

// ── scenes ──
const leadNumber = (v) => { const m = String(v).match(/[\d.,]+/); return m ? Number(m[0].replace(',', '.')) : NaN; };
export function counterText(value, p) {
  const n = leadNumber(value);
  if (!Number.isFinite(n) || p >= 1) return value;
  const shown = Number.isInteger(n) ? Math.round(n * ease(p)) : (n * ease(p)).toFixed(1);
  return String(value).replace(/[\d.,]+/, String(shown));
}

// Styles with their own palette keep it: only an alert changes color.
const sceneColor = (sc, th) => (th.own && sc.mood !== 'alerta' ? '' : MOOD[sc.mood]) || th.accent;

function drawScene(ctx, sc, lt, dur, th, opts) {
  const T = th.text;
  const color = sceneColor(sc, th);
  const enter = ease(prog(lt, 0, 0.5));
  const pulse = 1 + 0.025 * Math.sin(lt * 3);
  switch (sc.kind) {
    case 'hook': {
      const s = 430 * back(prog(lt, 0, 0.7)) * pulse;
      drawIcon(ctx, sc.icon, W / 2, 560, s, prog(lt, 0.05, 1.1), color);
      headline(ctx, sc.headline || sc.keyword || sc.text, 930, A.ink === 'outline' ? T : color, lt, { size: 120 });
      break;
    }
    case 'stat': {
      const p = prog(lt, 0.15, 1.2);
      ctx.save();
      ctx.lineWidth = 18;
      ctx.strokeStyle = th.panel;
      ctx.beginPath(); ctx.arc(W / 2, 600, 300, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = color; ctx.shadowColor = color; ctx.shadowBlur = th.light ? 0 : 30; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(W / 2, 600, 300, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ease(p)); ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const txt = counterText(sc.value, p);
      const { size } = fitText(ctx, txt, 500, 1, 220, 90, 900);
      ctx.font = font(size, 900);
      ctx.globalAlpha *= enter;
      inkText(ctx, txt, W / 2, 600, size, T);
      ctx.restore();
      headline(ctx, sc.label || sc.headline, 1010, T, lt - 0.4, { size: 76, maxLines: 2 });
      break;
    }
    case 'compare': {
      const cols = [[sc.a, W / 2 - 230, T], [sc.b, W / 2 + 230, color]];
      cols.forEach(([it, x, c], i) => {
        const p0 = prog(lt, i * 0.2, 0.8);
        drawIcon(ctx, it.icon, x, 330, 170, p0, c, i === 1);
        const bh = 360, by = 470;
        ctx.save();
        ctx.globalAlpha *= ease(p0);
        pill(ctx, x - 55, by, 110, bh, th.panel);
        const lv = bh * (it.level / 100) * ease(prog(lt, 0.4 + i * 0.2, 1));
        ctx.beginPath(); ctx.roundRect(x - 55, by + bh - lv, 110, lv, 26); ctx.fillStyle = c; ctx.shadowColor = c; ctx.shadowBlur = i && !th.light ? 30 : 0; ctx.fill();
        ctx.shadowBlur = 0;
        ctx.textAlign = 'center'; ctx.fillStyle = T; ctx.font = font(48, 800);
        wrap(ctx, up(it.label), 380).slice(0, 2).forEach((l, j) => ctx.fillText(l, x, by + bh + 70 + j * 54));
        ctx.restore();
      });
      ctx.save(); ctx.globalAlpha *= enter; ctx.fillStyle = th.muted; ctx.font = font(52, 800); ctx.textAlign = 'center'; ctx.fillText('vs', W / 2, 660); ctx.restore();
      headline(ctx, sc.headline, 1095, T, lt - 0.5, { size: 70, maxLines: 2 });
      break;
    }
    case 'list':
    case 'process': {
      const n = sc.items.length;
      const gap = sc.kind === 'process' ? 200 : 170;
      const y0 = 560 - ((n - 1) * gap) / 2;
      sc.items.forEach((it, i) => {
        const p = back(prog(lt, 0.15 + i * 0.35, 0.6));
        const y = y0 + i * gap;
        ctx.save();
        ctx.globalAlpha *= clamp(p);
        ctx.translate(W / 2, y); ctx.scale(0.8 + 0.2 * p, 0.8 + 0.2 * p); ctx.translate(-W / 2, -y);
        const w = 760, h = 124;
        pill(ctx, W / 2 - w / 2, y - h / 2, w, h, th.panel, i === n - 1 && sc.kind === 'process' ? color : th.edge);
        drawIcon(ctx, it.icon, W / 2 - w / 2 + 80, y, 78, prog(lt, 0.25 + i * 0.35, 0.7), color, false);
        ctx.fillStyle = T; ctx.font = font(52, 800); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(fitText(ctx, up(it.label), 560, 1, 52, 34, 800).lines[0], W / 2 - w / 2 + 150, y + 2);
        ctx.restore();
        if (sc.kind === 'process' && i < n - 1) {
          const ap = ease(prog(lt, 0.45 + i * 0.35, 0.3));
          ctx.save(); ctx.globalAlpha *= ap; ctx.strokeStyle = color; ctx.lineWidth = 6; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(W / 2, y + 72); ctx.lineTo(W / 2, y + 72 + 56 * ap); ctx.moveTo(W / 2 - 18, y + 110); ctx.lineTo(W / 2, y + 128); ctx.lineTo(W / 2 + 18, y + 110); ctx.stroke(); ctx.restore();
        }
      });
      headline(ctx, sc.headline, 1060, T, lt - 0.8, { size: 72, maxLines: 2 });
      break;
    }
    case 'warning': {
      const red = MOOD.alerta;
      const blink = 0.75 + 0.25 * Math.sin(lt * 6);
      ctx.save(); ctx.globalAlpha *= blink;
      drawIcon(ctx, 'warning', W / 2, 560, 400 * back(prog(lt, 0, 0.6)), prog(lt, 0, 0.9), red);
      ctx.restore();
      headline(ctx, sc.headline || 'OJO', 930, T, lt - 0.3, { size: 92 });
      break;
    }
    case 'cta': {
      drawIcon(ctx, sc.icon === 'question' ? 'question' : 'star', W / 2, 420, 220 * pulse, prog(lt, 0, 0.9), th.accent);
      const p = back(prog(lt, 0.25, 0.6));
      const text = opts.closer || 'Suscríbete';
      ctx.save();
      ctx.font = font(58, 900);
      const lines = wrap(ctx, text, 760).slice(0, 2);
      const h = 70 + lines.length * 64, w = 880;
      ctx.translate(W / 2, 720); ctx.scale(p, p);
      ctx.shadowColor = th.accent; ctx.shadowBlur = th.light ? 0 : 40 + 20 * Math.sin(lt * 4);
      pill(ctx, -w / 2, -h / 2, w, h, th.accent);
      ctx.shadowBlur = 0;
      ctx.fillStyle = onColor(th.accent); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * 64 + 4));
      ctx.restore();
      if (opts.handle) {
        ctx.save(); ctx.globalAlpha *= ease(prog(lt, 0.6, 0.5)); ctx.fillStyle = T; ctx.font = font(54, 800); ctx.textAlign = 'center';
        ctx.fillText(opts.handle.startsWith('@') ? opts.handle : `@${opts.handle}`, W / 2, 920); ctx.restore();
      }
      break;
    }
    default: {
      drawIcon(ctx, sc.icon, W / 2, 560, 400 * back(prog(lt, 0, 0.6)) * pulse, prog(lt, 0.05, 1), color);
      headline(ctx, sc.headline || sc.keyword, 930, T, lt - 0.3, { size: 96 });
    }
  }
}

// Karaoke subtitles: words light up as they are said; the scene's keyword is painted in the accent color.
function subtitles(ctx, sc, lt, dur, th) {
  const words = sc.text.split(/\s+/).filter(Boolean);
  const kw = new Set(String(sc.keyword || '').toLowerCase().split(/\s+/).filter(Boolean).map((w) => w.replace(/[^\p{L}\p{N}%]/gu, '')));
  ctx.save();
  const { lines, size } = fitText(ctx, sc.text, 920, 4, 64, 46, 800);
  ctx.font = font(size, 800);
  ctx.textBaseline = 'middle';
  const space = ctx.measureText(' ').width;
  const lh = size * 1.28;
  let y = 1390 - ((lines.length - 1) * lh) / 2 + 60;
  let wi = 0;
  const said = clamp(lt / Math.max(0.5, dur - 0.2)) * words.length;
  const appear = ease(prog(lt, 0, 0.3));
  for (const line of lines) {
    const lw = line.split(' ');
    const total = lw.reduce((a, w) => a + ctx.measureText(w).width, 0) + space * (lw.length - 1);
    let x = W / 2 - total / 2;
    for (const w of lw) {
      const on = wi < said;
      const isKw = kw.has(w.toLowerCase().replace(/[^\p{L}\p{N}%]/gu, ''));
      ctx.globalAlpha = appear * (on ? 1 : 0.38);
      ctx.fillStyle = isKw ? th.accent : th.text;
      if (A.ink === 'outline') { ctx.strokeStyle = '#111'; ctx.lineWidth = 14; ctx.lineJoin = 'round'; ctx.strokeText(w, x, y); } else { ctx.shadowColor = th.light ? th.bg : 'rgba(0,0,0,.85)'; ctx.shadowBlur = 14; }
      ctx.fillText(w, x, y);
      x += ctx.measureText(w).width + space;
      wi++;
    }
    y += lh;
  }
  ctx.restore();
}

const spoken = (x, start) => (x.ve != null ? x.ve - x.vs : x.end - start);
export function drawFrame(ctx, proj, t, opts = {}) {
  const at = sceneIndex(proj.times || [], t);
  if (proj.board?.[at]?.show && SHOW_DRAW[proj.board[at].show]) { drawShowFrame(ctx, proj, t, opts, at); return; }
  if (proj.motion === 'ilustrado') { drawIllustrated(ctx, proj, t, opts); return; }
  const look = LOOKS[opts.look] || LOOKS.limpio;
  const th = resolve(opts.look, THEMES[opts.theme] || THEMES.brasa);
  // Hand-made styles move on fewer frames, like stop-motion; subtitles always follow the voice.
  const tt = look.fps ? Math.floor(t * look.fps + 1e-6) / look.fps : t;
  A = { look, ink: look.ink, th, t: tt };
  const times = proj.times || [];
  const seed = hash(proj.id || proj.title || 'reel');
  let idx = times.findIndex((x, i) => t < (times[i + 1]?.start ?? Infinity));
  if (idx < 0) idx = times.length - 1;
  const start = times[idx]?.start ?? 0;
  const sc = proj.board?.[idx];
  const end = sc ? times[idx + 1]?.start ?? times[idx].end + 1.6 : 0;
  const lt = Math.max(0, t - start);
  const dur = end - start;
  const slt = Math.max(0, tt - start);
  // «Cine»: a stage with a moving camera. «Simple» keeps the flat drawings.
  const plan = sc && proj.motion !== 'simple' ? direct(proj.board, proj.id, proj.take, limitsOf(proj.opts)) : null;
  const d = plan?.[idx], nextCut = plan?.[idx + 1]?.cut;
  ctx.save();
  if (d) {
    // The backdrop turns and slides a little with the camera, always covering the frame.
    const cam = cameraOf(sc, d, slt, dur), roll = cam.roll * 0.35, dx = -Math.sin(cam.yaw) * 60, dy = Math.sin(cam.pitch) * 50;
    const z = Math.cos(roll) + 1.78 * Math.abs(Math.sin(roll)) + 0.13 + 60 / cam.dist;
    ctx.translate(W / 2 + dx, H / 2 + dy); ctx.rotate(roll); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2);
  }
  if (look.bg) look.bg(ctx, tt, seed, th, { idx: Math.max(0, idx), lt: Math.max(0, tt - start) }); else background(ctx, th, t, seed, opts.power);
  ctx.restore();
  if (!sc) return;
  // A photo from the phone behind the scene: slow zoom (Ken Burns) under a dark veil so text stays legible.
  const img = opts.images?.[idx];
  if (img) {
    const z = 1.06 + 0.08 * clamp(lt / Math.max(1, dur));
    const r = Math.max(W / img.width, H / img.height) * z;
    const iw = img.width * r, ih = img.height * r;
    ctx.save();
    ctx.globalAlpha = 0.62 * clamp(lt / 0.35) * (idx < times.length - 1 ? clamp((end - t) / 0.22) : 1);
    ctx.drawImage(img, (W - iw) / 2, (H - ih) / 2 - 40 * clamp(lt / Math.max(1, dur)), iw, ih);
    ctx.restore();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const veil = th.light ? [['255,255,255', .6], ['255,255,255', .5], ['255,255,255', .85]] : [['0,0,0', .55], ['0,0,0', .25], ['0,0,0', .75]];
    veil.forEach(([c, a], i) => g.addColorStop([0, 0.45, 1][i], `rgba(${c},${a})`));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  // Scenes fade out quickly before the next one comes in.
  const out = idx < times.length - 1 ? clamp((end - t) / 0.22) : 1;
  ctx.save();
  if (d) {
    const left = nextCut ? end - t : 9;
    // Styles with an electric entrance (flicker, glitch, steps) keep it; the rest come in with the cut.
    if (['flicker', 'glitch', 'steps'].includes(look.enter)) ctx.globalAlpha = enterScene(ctx, look.enter, slt);
    if (left < 0.1 && !['forma', 'persiana'].includes(nextCut)) ctx.globalAlpha *= clamp(left / 0.1);
    if (nextCut) cutMove(ctx, nextCut, left, d.flow);
    if (idx) cutEnter(ctx, d.cut, slt, d.flow);
    drawStage(ctx, sc, d, slt, dur, tt, th, sceneColor(sc, th), opts, proj.board, !!img);
    ctx.restore();
    const g = ctx.createLinearGradient(0, 1230, 0, 1680);
    [[0, 0], [0.3, 0.62], [0.7, 0.62], [1, 0]].forEach(([o, a]) => g.addColorStop(o, `${th.bg}${Math.round(a * 255).toString(16).padStart(2, '0')}`));
    ctx.fillStyle = g; ctx.fillRect(0, 1230, W, 450);
    if (nextCut && left < 0.2) cutOver(ctx, nextCut, left, 9, d.flow, th); else if (idx) cutOver(ctx, d.cut, 9, slt, d.flow, th);
  } else {
    ctx.globalAlpha = out * enterScene(ctx, look.enter, slt);
    drawScene(ctx, sc, slt, dur, th, opts);
    ctx.restore();
  }
  ctx.globalAlpha = out;
  if (!sc.mute) subtitles(ctx, sc, lt, spoken(times[idx], start), th);
  ctx.globalAlpha = 1;
  if (look.over) { ctx.save(); look.over(ctx, tt); ctx.restore(); }
  const total = (times[times.length - 1]?.end ?? 1) + 1.6;
  ctx.fillStyle = th.edge; ctx.fillRect(0, H - 10, W, 10);
  ctx.fillStyle = th.accent; ctx.fillRect(0, H - 10, W * clamp(t / total), 10);
}

// ── scene formats chosen by hand (SHOWS in scenes.js) ──
// They replace the animation of one scene with a full-screen format; voice, subtitles and timing stay the same.
const sceneIndex = (times, t) => { const i = times.findIndex((x, k) => t < (times[k + 1]?.start ?? Infinity)); return i < 0 ? times.length - 1 : i; };
const firstNumber = (s) => (String(s || '').match(/[-+]?\d[\d.,]*\s*(%|por ciento|millones|mil)?/i) || [''])[0].replace(/\s*por ciento/i, '%').trim();
function wordsPop(ctx, text, lt, dur, th, color) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const n = words.length, per = Math.max(0.18, (dur - 0.4) / Math.max(1, n));
  const shown = Math.min(n, Math.floor(lt / per) + 1);
  const i0 = Math.max(0, shown - 3);
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  words.slice(i0, shown).forEach((w, k, arr) => {
    const age = lt - (i0 + k) * per, cur = k === arr.length - 1;
    const sz = cur ? 150 : 92;
    const { size } = fitText(ctx, up(w), 960, 1, sz, 50, 900);
    ctx.globalAlpha = (cur ? 1 : 0.42) * clamp(age / 0.12);
    const s = cur ? back(prog(age, 0, 0.3)) : 1;
    ctx.save(); ctx.translate(W / 2, 760 + (k - arr.length + 1) * 150); ctx.scale(s, s);
    ctx.font = font(size, 900); inkText(ctx, up(w), 0, 0, size, cur ? color : th.text);
    ctx.restore();
  });
  ctx.restore();
}
const SHOW_DRAW = {
  titular: (ctx, sc, lt, dur, th, c) => { headline(ctx, sc.headline || sc.text, 640, c, lt, { size: 132, maxLines: 4 }); },
  palabras: (ctx, sc, lt, dur, th, c) => wordsPop(ctx, sc.text, lt, dur, th, c),
  cifra: (ctx, sc, lt, dur, th, c) => {
    const v = sc.value || firstNumber(sc.text) || sc.headline || '?';
    const p = prog(lt, 0.1, 1.1);
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const txt = counterText(v, p), { size } = fitText(ctx, txt, 940, 1, 300, 110, 900);
    ctx.font = font(size, 900); ctx.translate(W / 2, 640); const s = back(prog(lt, 0, 0.5)); ctx.scale(s, s);
    inkText(ctx, txt, 0, 0, size, c); ctx.restore();
    headline(ctx, sc.label || sc.headline, 900, th.text, lt - 0.4, { size: 72, maxLines: 2 });
  },
  pregunta: (ctx, sc, lt, dur, th, c) => {
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.globalAlpha *= 0.9;
    const s = back(prog(lt, 0, 0.6)) * (1 + 0.04 * Math.sin(lt * 4));
    ctx.translate(W / 2, 470); ctx.rotate(Math.sin(lt * 2) * 0.06); ctx.scale(s, s);
    ctx.font = font(380, 900); inkText(ctx, '?', 0, 0, 380, c); ctx.restore();
    headline(ctx, sc.headline || sc.text, 860, th.text, lt - 0.3, { size: 84, maxLines: 4 });
  },
  cita: (ctx, sc, lt, dur, th, c, proj) => {
    ctx.save(); ctx.textAlign = 'center'; ctx.globalAlpha *= ease(prog(lt, 0, 0.5));
    ctx.font = font(300, 900); ctx.fillStyle = c; ctx.fillText('\u201C', W / 2, 520); ctx.restore();
    const q = sc.quote || sc.headline || sc.text;
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const { lines, size } = fitText(ctx, q, 900, 5, 72, 42, 800);
    ctx.font = font(size, 800); ctx.fillStyle = th.text;
    lines.forEach((l, i) => { ctx.globalAlpha = ease(prog(lt, 0.2 + i * 0.12, 0.5)); ctx.fillText(l, W / 2, 640 + i * size * 1.25); });
    const src = sc.cite || proj.refs?.find((r) => r.use)?.short || proj.refs?.[0]?.short || '';
    if (src) {
      ctx.globalAlpha = ease(prog(lt, 0.7, 0.5)); ctx.font = font(36, 700); ctx.fillStyle = th.muted;
      wrap(ctx, src, 860).slice(0, 2).forEach((l, i) => ctx.fillText(l, W / 2, 660 + lines.length * size * 1.25 + 40 + i * 44));
    }
    ctx.restore();
  },
  foto: (ctx, sc, lt, dur, th, c, proj, img) => {
    if (!img) { headline(ctx, sc.headline || sc.text, 700, c, lt, { size: 110 }); return; }
    const z = 1.04 + 0.1 * clamp(lt / Math.max(1, dur));
    const r = Math.max(W / img.width, H / img.height) * z, iw = img.width * r, ih = img.height * r;
    ctx.save(); ctx.globalAlpha = clamp(lt / 0.3); ctx.drawImage(img, (W - iw) / 2, (H - ih) / 2, iw, ih); ctx.restore();
    const g = ctx.createLinearGradient(0, 1100, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.8)');
    ctx.fillStyle = g; ctx.fillRect(0, 1100, W, H - 1100);
    if (sc.headline) headline(ctx, sc.headline, 260, '#ffffff', lt - 0.2, { size: 80, maxLines: 2 });
  },
  dato: (ctx, sc, lt, dur, th, c) => {
    const p = back(prog(lt, 0, 0.55)), w = 900, hh = 560;
    ctx.save(); ctx.translate(W / 2, 680); ctx.scale(p, p);
    ctx.beginPath(); ctx.roundRect(-w / 2, -hh / 2, w, hh, 48); ctx.fillStyle = th.panel; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = c; ctx.stroke();
    ctx.fillStyle = c; ctx.beginPath(); ctx.roundRect(-w / 2 + 50, -hh / 2 + 50, 220, 64, 32); ctx.fill();
    ctx.fillStyle = onColor(c); ctx.font = font(38, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(up('Dato'), -w / 2 + 160, -hh / 2 + 84);
    const { lines, size } = fitText(ctx, sc.headline || sc.text, w - 120, 4, 76, 44, 900);
    ctx.font = font(size, 900); ctx.fillStyle = th.text; ctx.textAlign = 'left';
    lines.forEach((l, i) => ctx.fillText(l, -w / 2 + 60, -hh / 2 + 190 + i * size * 1.15));
    ctx.restore();
  },
  pausa: (ctx, sc, lt, dur, th, c) => {
    ctx.save(); ctx.fillStyle = c; ctx.globalAlpha = 0.9 * ease(prog(lt, 0, 0.4)); ctx.fillRect(0, 0, W, H); ctx.restore();
    if (sc.headline) { ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const { size } = fitText(ctx, up(sc.headline), 900, 1, 140, 60, 900); ctx.font = font(size, 900); ctx.fillStyle = onColor(c); ctx.globalAlpha = ease(prog(lt, 0.2, 0.4)); ctx.fillText(up(sc.headline), W / 2, 800); ctx.restore(); }
  },
};
function drawShowFrame(ctx, proj, t, opts, idx) {
  const look = LOOKS[opts.look] || LOOKS.limpio;
  const th = resolve(opts.look, THEMES[opts.theme] || THEMES.brasa);
  const tt = look.fps ? Math.floor(t * look.fps + 1e-6) / look.fps : t;
  A = { look, ink: look.ink, th, t: tt };
  const times = proj.times, sc = proj.board[idx], x = times[idx];
  const start = x.start, end = times[idx + 1]?.start ?? x.end + 1.6, dur = end - start, lt = Math.max(0, t - start);
  const seed = hash(proj.id || proj.title || 'reel');
  if (look.bg) look.bg(ctx, tt, seed, th, { idx, lt }); else background(ctx, th, t, seed, opts.power);
  const out = idx < times.length - 1 ? clamp((end - t) / 0.22) : 1;
  ctx.save(); ctx.globalAlpha = out;
  SHOW_DRAW[sc.show](ctx, sc, lt, dur, th, sceneColor(sc, th), proj, opts.images?.[idx]);
  ctx.restore();
  ctx.globalAlpha = out;
  if (!sc.mute && sc.show !== 'palabras') subtitles(ctx, sc, lt, spoken(x, start), th);
  ctx.globalAlpha = 1;
  if (look.over) { ctx.save(); look.over(ctx, tt); ctx.restore(); }
  const total = (times[times.length - 1]?.end ?? 1) + 1.6;
  ctx.fillStyle = th.edge; ctx.fillRect(0, H - 10, W, 10);
  ctx.fillStyle = th.accent; ctx.fillRect(0, H - 10, W * clamp(t / total), 10);
}
