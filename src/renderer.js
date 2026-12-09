// Draws one frame of a reel on a 1080×1920 canvas at time t. It is a pure function of (project, t), so the same
// code drives the live preview and the frame-by-frame export. Every visual is original, simple geometry.
import { ICONS } from './icons.js';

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

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x) => 1 - Math.pow(1 - clamp(x), 3);
const back = (x) => { x = clamp(x); const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const prog = (lt, start, dur) => clamp((lt - start) / dur);

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function hash(str) {
  let h = 2166136261;
  for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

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

function drawIcon(ctx, name, cx, cy, size, p, color, glow = true) {
  const parts = prepareIcon(name);
  const strokes = parts.filter((x) => !x.fill);
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 200, size / 200);
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  if (glow) { ctx.shadowColor = color; ctx.shadowBlur = 28; }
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
    for (const f of parts.filter((x) => x.fill)) ctx.fill(f.path);
  }
  ctx.restore();
}

// ── text ──
function font(size, weight = 800) { return `${weight} ${size}px ${FONT}`; }
function wrap(ctx, text, maxW) {
  const lines = [];
  let line = '';
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}
function fitText(ctx, text, maxW, maxLines, size, minSize, weight = 900) {
  for (let s = size; s >= minSize; s -= 4) {
    ctx.font = font(s, weight);
    const lines = wrap(ctx, text, maxW);
    if (lines.length <= maxLines) return { lines, size: s };
  }
  ctx.font = font(minSize, weight);
  return { lines: wrap(ctx, text, maxW).slice(0, maxLines), size: minSize };
}
function headline(ctx, text, y, color, p, { size = 104, maxLines = 3 } = {}) {
  if (!text) return;
  const { lines, size: s } = fitText(ctx, text.toUpperCase(), 920, maxLines, size, 60);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => {
    const lp = ease(prog(p, i * 0.12, 0.6));
    ctx.globalAlpha = lp;
    ctx.fillStyle = color;
    ctx.shadowColor = color === '#ffffff' ? 'rgba(0,0,0,.6)' : color;
    ctx.shadowBlur = color === '#ffffff' ? 12 : 30;
    ctx.fillText(l, W / 2, y + i * s * 1.02 + (1 - lp) * 40);
  });
  ctx.restore();
  return y + lines.length * s * 1.02;
}
function pill(ctx, x, y, w, h, fill, stroke) {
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
function counterText(value, p) {
  const n = leadNumber(value);
  if (!Number.isFinite(n) || p >= 1) return value;
  const shown = Number.isInteger(n) ? Math.round(n * ease(p)) : (n * ease(p)).toFixed(1);
  return String(value).replace(/[\d.,]+/, String(shown));
}

function drawScene(ctx, sc, lt, dur, th, opts) {
  const color = MOOD[sc.mood] || th.accent;
  const enter = ease(prog(lt, 0, 0.5));
  const pulse = 1 + 0.025 * Math.sin(lt * 3);
  switch (sc.kind) {
    case 'hook': {
      const s = 430 * back(prog(lt, 0, 0.7)) * pulse;
      drawIcon(ctx, sc.icon, W / 2, 560, s, prog(lt, 0.05, 1.1), color);
      headline(ctx, sc.headline || sc.keyword || sc.text, 930, color, lt, { size: 120 });
      break;
    }
    case 'stat': {
      const p = prog(lt, 0.15, 1.2);
      ctx.save();
      ctx.lineWidth = 18;
      ctx.strokeStyle = 'rgba(255,255,255,.08)';
      ctx.beginPath(); ctx.arc(W / 2, 600, 300, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = color; ctx.shadowColor = color; ctx.shadowBlur = 30; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(W / 2, 600, 300, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ease(p)); ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const txt = counterText(sc.value, p);
      const { size } = fitText(ctx, txt, 500, 1, 220, 90, 900);
      ctx.font = font(size, 900);
      ctx.fillStyle = '#fff'; ctx.shadowColor = color; ctx.shadowBlur = 40;
      ctx.globalAlpha = enter;
      ctx.fillText(txt, W / 2, 600);
      ctx.restore();
      headline(ctx, sc.label || sc.headline, 1010, '#ffffff', lt - 0.4, { size: 76, maxLines: 2 });
      break;
    }
    case 'compare': {
      const cols = [[sc.a, W / 2 - 230, '#ffffff'], [sc.b, W / 2 + 230, color]];
      cols.forEach(([it, x, c], i) => {
        const p0 = prog(lt, i * 0.2, 0.8);
        drawIcon(ctx, it.icon, x, 330, 170, p0, c, i === 1);
        const bh = 360, by = 470;
        ctx.save();
        ctx.globalAlpha = ease(p0);
        pill(ctx, x - 55, by, 110, bh, 'rgba(255,255,255,.08)');
        const lv = bh * (it.level / 100) * ease(prog(lt, 0.4 + i * 0.2, 1));
        ctx.beginPath(); ctx.roundRect(x - 55, by + bh - lv, 110, lv, 26); ctx.fillStyle = c; ctx.shadowColor = c; ctx.shadowBlur = i ? 30 : 0; ctx.fill();
        ctx.shadowBlur = 0;
        ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = font(48, 800);
        wrap(ctx, it.label.toUpperCase(), 380).slice(0, 2).forEach((l, j) => ctx.fillText(l, x, by + bh + 70 + j * 54));
        ctx.restore();
      });
      ctx.save(); ctx.globalAlpha = enter; ctx.fillStyle = th.muted; ctx.font = font(52, 800); ctx.textAlign = 'center'; ctx.fillText('vs', W / 2, 660); ctx.restore();
      headline(ctx, sc.headline, 1095, '#ffffff', lt - 0.5, { size: 70, maxLines: 2 });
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
        ctx.globalAlpha = clamp(p);
        ctx.translate(W / 2, y); ctx.scale(0.8 + 0.2 * p, 0.8 + 0.2 * p); ctx.translate(-W / 2, -y);
        const w = 760, h = 124;
        pill(ctx, W / 2 - w / 2, y - h / 2, w, h, 'rgba(255,255,255,.07)', i === n - 1 && sc.kind === 'process' ? color : 'rgba(255,255,255,.18)');
        drawIcon(ctx, it.icon, W / 2 - w / 2 + 80, y, 78, prog(lt, 0.25 + i * 0.35, 0.7), color, false);
        ctx.fillStyle = '#fff'; ctx.font = font(52, 800); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(fitText(ctx, it.label.toUpperCase(), 560, 1, 52, 34, 800).lines[0], W / 2 - w / 2 + 150, y + 2);
        ctx.restore();
        if (sc.kind === 'process' && i < n - 1) {
          const ap = ease(prog(lt, 0.45 + i * 0.35, 0.3));
          ctx.save(); ctx.globalAlpha = ap; ctx.strokeStyle = color; ctx.lineWidth = 6; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(W / 2, y + 72); ctx.lineTo(W / 2, y + 72 + 56 * ap); ctx.moveTo(W / 2 - 18, y + 110); ctx.lineTo(W / 2, y + 128); ctx.lineTo(W / 2 + 18, y + 110); ctx.stroke(); ctx.restore();
        }
      });
      headline(ctx, sc.headline, 1060, '#ffffff', lt - 0.8, { size: 72, maxLines: 2 });
      break;
    }
    case 'warning': {
      const red = MOOD.alerta;
      const blink = 0.75 + 0.25 * Math.sin(lt * 6);
      ctx.save(); ctx.globalAlpha = blink;
      drawIcon(ctx, 'warning', W / 2, 560, 400 * back(prog(lt, 0, 0.6)), prog(lt, 0, 0.9), red);
      ctx.restore();
      headline(ctx, sc.headline || 'OJO', 930, '#ffffff', lt - 0.3, { size: 92 });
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
      ctx.shadowColor = th.accent; ctx.shadowBlur = 40 + 20 * Math.sin(lt * 4);
      pill(ctx, -w / 2, -h / 2, w, h, th.accent);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#111'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * 64 + 4));
      ctx.restore();
      if (opts.handle) {
        ctx.save(); ctx.globalAlpha = ease(prog(lt, 0.6, 0.5)); ctx.fillStyle = '#fff'; ctx.font = font(54, 800); ctx.textAlign = 'center';
        ctx.fillText(opts.handle.startsWith('@') ? opts.handle : `@${opts.handle}`, W / 2, 920); ctx.restore();
      }
      break;
    }
    default: {
      drawIcon(ctx, sc.icon, W / 2, 560, 400 * back(prog(lt, 0, 0.6)) * pulse, prog(lt, 0.05, 1), color);
      headline(ctx, sc.headline || sc.keyword, 930, '#ffffff', lt - 0.3, { size: 96 });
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
      ctx.fillStyle = isKw ? th.accent : '#fff';
      ctx.shadowColor = 'rgba(0,0,0,.85)'; ctx.shadowBlur = 14;
      ctx.fillText(w, x, y);
      x += ctx.measureText(w).width + space;
      wi++;
    }
    y += lh;
  }
  ctx.restore();
}

export function drawFrame(ctx, proj, t, opts = {}) {
  const th = THEMES[opts.theme] || THEMES.brasa;
  const times = proj.times || [];
  const seed = hash(proj.id || proj.title || 'reel');
  background(ctx, th, t, seed, opts.power);
  let idx = times.findIndex((x, i) => t < (times[i + 1]?.start ?? Infinity));
  if (idx < 0) idx = times.length - 1;
  const sc = proj.board?.[idx];
  if (!sc) return;
  const start = times[idx].start;
  const end = times[idx + 1]?.start ?? times[idx].end + 1.6;
  const lt = Math.max(0, t - start);
  const dur = end - start;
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
    g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(0.45, 'rgba(0,0,0,.25)'); g.addColorStop(1, 'rgba(0,0,0,.75)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  // Scenes fade out quickly before the next one comes in.
  const out = idx < times.length - 1 ? clamp((end - t) / 0.22) : 1;
  ctx.save();
  ctx.globalAlpha = out;
  drawScene(ctx, sc, lt, dur, th, opts);
  ctx.restore();
  ctx.globalAlpha = out;
  subtitles(ctx, sc, lt, times[idx].end - start, th);
  ctx.globalAlpha = 1;
  const total = (times[times.length - 1]?.end ?? 1) + 1.6;
  ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(0, H - 10, W, 10);
  ctx.fillStyle = th.accent; ctx.fillRect(0, H - 10, W * clamp(t / total), 10);
}
