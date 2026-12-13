// 🎬 The stage: a small 3D world drawn on the 2D canvas. Sets, characters and cards have a place in space and a camera
// films them, so every shot really changes the angle. Pure function of time, like the rest of the renderer.
import { W, H, A, drawIcon, inkText, font, up, fitText, wrap, pill, counterText } from './renderer.js';
import { onColor } from './looks.js';
import { rng, shotAt, camera } from './director.js';

const TAU = Math.PI * 2, F = 1500, FLOOR = 320;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const out3 = (x) => 1 - Math.pow(1 - clamp(x), 3);
const in3 = (x) => Math.pow(clamp(x), 3);
const io = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const back = (x) => { x = clamp(x); return 1 + 2.7 * Math.pow(x - 1, 3) + 1.7 * Math.pow(x - 1, 2); };
const mix = (a, b, k) => a + (b - a) * k;

const rgb = (hex) => { const h = hex.length < 7 ? hex.replace(/[^#]/g, '$&$&') : hex; return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0); };
const rgba = (hex, a) => `rgba(${rgb(hex).join(',')},${a})`;
const tone = (a, b, k) => `#${rgb(a).map((v, i) => Math.round(mix(v, rgb(b)[i], k)).toString(16).padStart(2, '0')).join('')}`;

// ── space ──
class Space {
  constructor(ctx, cam, cx, cy) {
    this.ctx = ctx; this.cam = cam; this.cx = cx; this.cy = cy; this.q = [];
    [this.ca, this.sa] = [Math.cos(cam.yaw), Math.sin(cam.yaw)];
    [this.cp, this.sp] = [Math.cos(cam.pitch), Math.sin(cam.pitch)];
    [this.cr, this.sr] = [Math.cos(cam.roll), Math.sin(cam.roll)];
  }
  // World (x right, y down, z toward the viewer) → screen. null when it is behind the camera.
  at(x, y, z) {
    const c = this.cam, dx = x - c.x, dy = y - c.y, dz = z - c.z;
    const x1 = dx * this.ca - dz * this.sa, z1 = dx * this.sa + dz * this.ca;
    const y2 = dy * this.cp + z1 * this.sp, d = c.dist - (z1 * this.cp - dy * this.sp);
    if (d < 80) return null;
    const s = F / d, X = x1 * s, Y = y2 * s;
    return { x: this.cx + X * this.cr - Y * this.sr, y: this.cy + X * this.sr + Y * this.cr, s, d };
  }
  // What is far fades into the set; what brushes the lens fades out instead of covering the frame.
  fog(d, far = 4200) { return clamp((d - 260) / 380) * clamp(1.15 - d / far); }
  line(pts, close = false) {
    const c = this.ctx; let pen = false; c.beginPath();
    for (const p of pts) { const q = this.at(...p); if (!q) { pen = false; continue; } if (pen) c.lineTo(q.x, q.y); else c.moveTo(q.x, q.y); pen = true; }
    if (close) c.closePath();
  }
  face(pts, color) { if (pts.some((p) => !this.at(...p))) return; this.line(pts, true); this.ctx.fillStyle = color; this.ctx.fill(); }
  ring(y, r, n = 40, x = 0, z = 0) { this.line(Array.from({ length: n + 1 }, (_, i) => [x + r * Math.cos((i / n) * TAU), y, z + r * Math.sin((i / n) * TAU)])); }
  add(x, y, z, fn) { const p = this.at(x, y, z); if (p) this.q.push([p.d, () => fn(p)]); }
  // Draws `fn` on a flat card standing in the world, turned by ry/rx. n = how far it is pushed back along its normal.
  card(x, y, z, ry, rx, fn, n = 0) {
    const [cy, sy, cx, sx] = [Math.cos(ry), Math.sin(ry), Math.cos(rx), Math.sin(rx)];
    const N = [sy * cx, -sx, cy * cx];
    const o = [x - N[0] * n, y - N[1] * n, z - N[2] * n], u = [cy, 0, -sy], v = [sy * sx, cx, cy * sx];
    const p = this.at(...o), k = 40;
    const ends = [u, v].map((w) => [1, -1].map((g) => this.at(o[0] + w[0] * k * g, o[1] + w[1] * k * g, o[2] + w[2] * k * g)));
    if (!p || ends.flat().some((e) => !e)) return;
    const [[a, b], [c, d]] = ends, c2 = this.ctx;
    c2.save();
    c2.transform((a.x - b.x) / (2 * k), (a.y - b.y) / (2 * k), (c.x - d.x) / (2 * k), (c.y - d.y) / (2 * k), p.x, p.y);
    c2.globalAlpha *= clamp((p.d - 200) / 260);
    fn(c2, p); c2.restore();
  }
  flush() { this.q.sort((a, b) => b[0] - a[0]).forEach(([, f]) => f()); this.q = []; }
}

// A character: the icon as a thick cut-out that turns halfway toward the camera, so the angle is visible but readable.
const THICK = new Set(['glow', 'flat', 'split', 'neon', 'extrude', 'pixel']);
function actor(S, name, x, y, z, size, color, o = {}) {
  const { p = 1, alpha = 1, spin = 0, tilt = 0, sx = 1, sy = 1, solid = true, glow = true, face = 0.7 } = o;
  if (size < 6 || alpha <= 0.01) return;
  const ry = S.cam.yaw * face + spin, rx = S.cam.pitch * 0.75;
  S.add(x, y, z, () => {
    const c = S.ctx; c.save(); c.globalAlpha *= alpha;
    const draw = (col, gl) => (k) => { k.rotate(tilt); k.scale(sx, sy); drawIcon(k, name, 0, 0, size, p, col, gl); };
    if (solid && THICK.has(A.ink)) {
      const ink = A.ink, dark = tone(color, '#000000', 0.62);
      if (ink !== 'pixel') A.ink = 'flat';
      for (let i = 5; i > 0; i--) S.card(x, y, z, ry, rx, draw(dark, false), (i * size) / 62);
      A.ink = ink;
    }
    S.card(x, y, z, ry, rx, draw(color, glow));
    c.restore();
  });
}
function shadow(S, x, z, r, a, th) {
  const c = S.ctx; c.save(); S.ring(FLOOR, Math.max(1, r), 28, x, z); c.fillStyle = `rgba(0,0,0,${(th.light ? 0.16 : 0.38) * clamp(a)})`; c.fill(); c.restore();
}

// ── sets ──
const PLACE = {
  estudio(S, th, t, r) {
    const c = S.ctx; c.lineWidth = 4;
    [260, 420, 640, 920, 1300].forEach((q, i) => { c.strokeStyle = rgba(i % 2 ? th.accent : th.text, 0.34 - i * 0.05); S.ring(FLOOR, q); c.stroke(); });
    c.lineWidth = 7; c.strokeStyle = rgba(th.accent, 0.5);
    for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU + t * 0.12; S.line([[520 * Math.cos(a), FLOOR, 520 * Math.sin(a)], [560 * Math.cos(a), FLOOR, 560 * Math.sin(a)]]); c.stroke(); }
    for (let i = 0; i < 9; i++) { const a = r() * TAU, q = 900 + r() * 600, h = 300 + r() * 700, x = q * Math.cos(a), z = -Math.abs(q * Math.sin(a)) - 200; S.face([[x - 30, FLOOR, z], [x + 30, FLOOR, z], [x + 30, FLOOR - h, z], [x - 30, FLOOR - h, z]], rgba(i % 2 ? th.accent : th.glow2, 0.16)); }
  },
  cuerpo(S, th, t, r) {
    const c = S.ctx, flow = (t * 260) % 300;
    for (let z = -3600 + flow; z < 700; z += 300) {
      const p = S.at(0, 0, z); if (!p) continue;
      c.strokeStyle = rgba(th.accent, 0.42 * S.fog(p.d, 4600)); c.lineWidth = Math.min(46, 26 * p.s);
      const w = Math.round((z - flow) / 300);
      S.line(Array.from({ length: 31 }, (_, i) => { const a = (i / 30) * TAU, q = 700 + 46 * Math.sin(a * 3 + w * 1.7) + 24 * Math.sin(a * 5 + t); return [q * Math.cos(a), q * Math.sin(a) * 0.95, z]; })); c.stroke();
    }
    for (let i = 0; i < 26; i++) {
      const a = r() * TAU, q = 330 + r() * 290, v = 300 + r() * 420, z = ((r() * 4000 + t * v) % 4000) - 3400, sz = 34 + r() * 46, w = r() * 6;
      S.add(q * Math.cos(a), q * Math.sin(a), z, (p) => {
        c.save(); c.globalAlpha *= (p.d < S.cam.dist + 60 ? 0.22 : 0.75) * S.fog(p.d, 4400); c.translate(p.x, p.y); c.rotate(w + t * 0.7); const s = sz * p.s;
        c.fillStyle = tone(th.accent, th.bg, 0.3); c.beginPath(); c.ellipse(0, 0, s, s * 0.72, 0, 0, TAU); c.fill();
        c.fillStyle = tone(th.accent, th.bg, 0.55); c.beginPath(); c.ellipse(0, 0, s * 0.5, s * 0.32, 0, 0, TAU); c.fill(); c.restore();
      });
    }
  },
  ciudad(S, th, t, r) {
    const c = S.ctx; c.strokeStyle = rgba(th.text, 0.14); c.lineWidth = 3;
    for (let x = -1200; x <= 1200; x += 300) { S.line([[x, FLOOR, 500], [x, FLOOR, -2400]]); c.stroke(); }
    const b = Array.from({ length: 17 }, (_, i) => { const mid = i > 11; return { x: mid ? (r() - 0.5) * 1500 : (i % 2 ? 1 : -1) * (560 + r() * 900), z: mid ? -1500 - r() * 700 : -350 - r() * 1300, w: 220 + r() * 160, h: 420 + r() * (mid ? 1300 : 850), k: r() }; }).sort((p, q) => p.z - q.z);
    for (const o of b) {
      const { x, z, w, h } = o, d = w * 0.8, X0 = x - w / 2, X1 = x + w / 2, T = FLOOR - h, right = S.cam.yaw > 0 ? 1 : 0, sx = right ? X1 : X0;
      S.face([[sx, FLOOR, z], [sx, FLOOR, z - d], [sx, T, z - d], [sx, T, z]], tone(th.bg, th.accent, 0.42));
      S.face([[X0, T, z], [X1, T, z], [X1, T, z - d], [X0, T, z - d]], tone(th.bg, th.accent, 0.55));
      S.face([[X0, FLOOR, z], [X1, FLOOR, z], [X1, T, z], [X0, T, z]], tone(th.bg, th.accent, 0.22 + o.k * 0.08));
      for (let i = 0; i < 3; i++) for (let y = T + 50, j = 0; y < FLOOR - 70 && j < 7; y += 110, j++) { const wx = X0 + w * (0.16 + i * 0.26); if ((i * 7 + j * 3 + Math.floor(o.k * 9)) % 3) S.face([[wx, y, z], [wx + w * 0.16, y, z], [wx + w * 0.16, y + 56, z], [wx, y + 56, z]], rgba(th.text, 0.34)); }
    }
  },
  laboratorio(S, th, t) {
    const c = S.ctx;
    S.face([[-1000, FLOOR, -900], [1000, FLOOR, -900], [1000, FLOOR, 330], [-1000, FLOOR, 330]], rgba(th.text, th.light ? 0.09 : 0.1));
    S.face([[-1000, FLOOR, 330], [1000, FLOOR, 330], [1000, FLOOR + 70, 330], [-1000, FLOOR + 70, 330]], rgba(th.text, 0.18));
    c.strokeStyle = rgba(th.text, 0.16); c.lineWidth = 4;
    for (const y of [-420, -60]) { S.line([[-1300, y, -950], [1300, y, -950]]); c.stroke(); }
    ['flask', 'microscope', 'dna', 'pill', 'syringe', 'flask', 'cell', 'bottle'].forEach((n, i) => { const row = i % 2; actor(S, n, -1050 + i * 300, row ? -170 : 190, row ? -930 : -560, row ? 200 : 260, tone(th.text, th.bg, 0.45), { solid: false, glow: false, alpha: 0.55 }); });
    for (let i = 0; i < 8; i++) { const k = (t * 0.45 + i / 8) % 1; S.add(-450 + 60 * Math.sin(i * 2), 80 - k * 520, -560, (p) => { c.save(); c.globalAlpha *= 0.6 * (1 - k); c.strokeStyle = th.accent; c.lineWidth = 4; c.beginPath(); c.arc(p.x, p.y, (10 + i * 3) * p.s, 0, TAU); c.stroke(); c.restore(); }); }
  },
  naturaleza(S, th, t, r) {
    const c = S.ctx, g = tone(th.accent, th.bg, 0.45);
    c.strokeStyle = rgba(th.accent, 0.25); c.lineWidth = 4; [500, 900, 1400].forEach((q) => { S.ring(FLOOR, q); c.stroke(); });
    const trees = Array.from({ length: 18 }, (_, i) => { const a = Math.PI + (i / 17) * Math.PI, q = 720 + r() * 900; return [q * Math.cos(a) * 1.1, q * Math.sin(a) - 120, 380 + r() * 420]; }).sort((a, b) => a[1] - b[1]);
    trees.forEach(([x, z, h], i) => {
      const sway = 14 * Math.sin(t * 1.4 + i), w = h * 0.3, col = tone(g, th.bg, clamp(-z / 2600));
      S.face([[x - 14, FLOOR, z], [x + 14, FLOOR, z], [x + 14, FLOOR - h * 0.3, z], [x - 14, FLOOR - h * 0.3, z]], tone(th.text, th.bg, 0.6));
      [0.2, 0.45, 0.68].forEach((k, j) => S.face([[x - w * (1 - j * 0.24), FLOOR - h * k, z], [x + w * (1 - j * 0.24), FLOOR - h * k, z], [x + sway * (j + 1) * 0.5, FLOOR - h * (k + 0.38), z]], col));
    });
    for (let i = 0; i < 16; i++) { const x0 = (r() - 0.5) * 1800, z = -600 + r() * 1100, v = 120 + r() * 120, y = ((r() * 1400 + t * v) % 1400) - 1050; S.add(x0 + 90 * Math.sin(t + i), y, z, (p) => { c.save(); c.globalAlpha *= 0.7 * S.fog(p.d); c.translate(p.x, p.y); c.rotate(t * 1.5 + i); c.fillStyle = i % 2 ? th.accent : th.glow2; c.beginPath(); c.ellipse(0, 0, 16 * p.s, 7 * p.s, 0, 0, TAU); c.fill(); c.restore(); }); }
  },
  mar(S, th, t, r) {
    const c = S.ctx;
    for (let z = -2300; z <= 500; z += 170) {
      const pts = Array.from({ length: 23 }, (_, i) => { const x = -1650 + i * 150; return [x, FLOOR + 20 + 52 * Math.sin(x * 0.004 + z * 0.009 + t * 1.8) + 20 * Math.sin(x * 0.011 - t * 2.3), z]; });
      c.strokeStyle = rgba(z % 340 ? th.accent : th.glow2, 0.2 + 0.4 * clamp((z + 2300) / 2800)); c.lineWidth = 3 + 5 * clamp((z + 2300) / 2800); S.line(pts); c.stroke();
    }
    for (let i = 0; i < 22; i++) { const x = (r() - 0.5) * 1700, z = -900 + r() * 1300, v = 120 + r() * 200, y = FLOOR - ((r() * 1300 + t * v) % 1300), q = 10 + r() * 26; S.add(x + 24 * Math.sin(t * 2 + i), y, z, (p) => { c.save(); c.globalAlpha *= 0.6 * S.fog(p.d); c.strokeStyle = th.text; c.lineWidth = 3; c.beginPath(); c.arc(p.x, p.y, q * p.s, 0, TAU); c.stroke(); c.restore(); }); }
  },
  espacio(S, th, t, r) {
    const c = S.ctx;
    for (let i = 0; i < 100; i++) { const a = r() * TAU, b = (r() - 0.5) * 2.6, q = 900 + r() * 2200, p = S.at(q * Math.cos(a) * Math.cos(b), q * Math.sin(b), q * Math.sin(a) * Math.cos(b)); if (!p) continue; c.fillStyle = rgba(i % 5 ? th.text : th.accent, 0.8 * clamp(1.4 - p.d / 4600)); c.beginPath(); c.arc(p.x, p.y, Math.min(9, 5 * p.s), 0, TAU); c.fill(); }
    [[-820, -420, -900, 210, th.accent], [900, 180, -1300, 300, th.glow2], [520, -700, -1700, 170, th.text]].forEach(([x, y, z, q, col], i) => { const p = S.at(x, y, z); if (!p) return; const s = q * p.s; c.save(); c.globalAlpha *= 0.75; c.fillStyle = tone(col, th.bg, 0.35); c.beginPath(); c.arc(p.x, p.y, s, 0, TAU); c.fill(); c.clip(); c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.arc(p.x + s * 0.4, p.y + s * 0.3, s, 0, TAU); c.fill(); c.restore(); if (i === 1) { c.strokeStyle = rgba(th.text, 0.5); c.lineWidth = 10 * p.s; c.beginPath(); c.ellipse(p.x, p.y, s * 1.7, s * 0.42, -0.35, 0, TAU); c.stroke(); } });
    c.strokeStyle = rgba(th.accent, 0.4); c.lineWidth = 3; [430, 700].forEach((q) => { S.ring(FLOOR - 60, q); c.stroke(); });
  },
  red(S, th, t, r) {
    const c = S.ctx, n = Array.from({ length: 30 }, () => { const a = r() * TAU, b = (r() - 0.5) * 2, q = 560 + r() * 800; return [q * Math.cos(a), q * Math.sin(b) * 0.8, q * Math.sin(a) - 250]; });
    c.lineWidth = 3;
    for (let i = 0; i < n.length; i++) for (let j = i + 1; j < n.length; j++) {
      const d = Math.hypot(n[i][0] - n[j][0], n[i][1] - n[j][1], n[i][2] - n[j][2]); if (d > 560) continue;
      c.strokeStyle = rgba(th.text, 0.22); S.line([n[i], n[j]]); c.stroke();
      if ((i + j) % 3 === 0) { const k = (t * 0.8 + i * 0.37) % 1, p = S.at(...n[i].map((v, m) => mix(v, n[j][m], k))); if (p) { c.fillStyle = th.accent; c.beginPath(); c.arc(p.x, p.y, 9 * p.s, 0, TAU); c.fill(); } }
    }
    n.forEach((o, i) => { const p = S.at(...o); if (!p) return; c.fillStyle = rgba(i % 3 ? th.glow2 : th.accent, 0.9 * S.fog(p.d)); c.beginPath(); c.arc(p.x, p.y, (i % 3 ? 14 : 24) * p.s, 0, TAU); c.fill(); });
    c.strokeStyle = rgba(th.text, 0.12); for (let x = -1200; x <= 1200; x += 240) { S.line([[x, FLOOR, 400], [x, FLOOR, -1900]]); c.stroke(); S.line([[-1200, FLOOR, x - 700], [1200, FLOOR, x - 700]]); c.stroke(); }
  },
};

// ── actions ──
// The instant of the impact, if the action has one: the camera shakes because something hit.
const hitTime = (action, dur) => ({ cae: 0.42, choca: Math.min(0.95, dur * 0.4), rompe: dur * 0.5, entra: Math.min(1.1, dur * 0.45) })[action];
const burst = (S, x, y, z, k, color, r, n = 16, far = 520) => {
  if (k <= 0 || k >= 1) return;
  for (let i = 0; i < n; i++) { const a = r() * TAU, b = (r() - 0.5) * 2.4, q = far * (0.4 + r() * 0.6) * out3(k), s = 8 + r() * 18; S.add(x + q * Math.cos(a) * Math.cos(b), y + q * Math.sin(b) + 240 * k * k, z + q * Math.sin(a) * Math.cos(b), (p) => { const c = S.ctx; c.save(); c.globalAlpha *= 1 - k; c.fillStyle = color; c.translate(p.x, p.y); c.rotate(i + k * 6); c.fillRect((-s * p.s) / 2, (-s * p.s) / 2, s * p.s, s * p.s); c.restore(); }); }
};
const wave = (S, y, k, color, far = 900) => { if (k <= 0 || k >= 1) return; const c = S.ctx; c.save(); c.globalAlpha *= 1 - k; c.strokeStyle = color; c.lineWidth = 16 * (1 - k) + 2; S.ring(y, 120 + far * out3(k)); c.stroke(); c.restore(); };

function perform(S, sc, d, lt, dur, t, th, color, size) {
  const c = S.ctx, r = rng(d.seed + 5), icon = sc.icon, two = d.icon2 || icon, other = tone(th.text, color, 0.15), p = clamp(0.3 + lt / 0.8); // already half drawn when the cut lands: no empty frames
  const hit = hitTime(d.action, dur), k = clamp(lt / dur), s = d.side;
  const hero = (o = {}, x = 0, y = 0, z = 0, q = size) => { shadow(S, x, z, q * 0.42, 1 - Math.abs(Math.min(0, y)) / 900, th); actor(S, icon, x, y, z, q, color, { p, ...o }); };
  switch (d.action) {
    case 'late': {
      // Two quick beats and a rest, like a heart; each one sends a wave along the floor.
      const T = 0.95, f = (lt % T) / T, b = Math.max(0, Math.sin(clamp(f / 0.16) * Math.PI)) + 0.6 * Math.max(0, Math.sin(clamp((f - 0.22) / 0.16) * Math.PI));
      wave(S, FLOOR, lt > T * 0.2 ? f : 0, color); hero({}, 0, 0, 0, size * (back(lt / 0.5) + 0.16 * b)); break;
    }
    case 'cae': {
      const a = lt - hit, y = a < 0 ? mix(-1500, 0, Math.pow(clamp(lt / hit), 2)) : -170 * Math.abs(Math.sin(clamp(a / 0.42) * Math.PI)) * (a < 0.42 ? 1 : 0) - 46 * Math.abs(Math.sin(clamp((a - 0.42) / 0.24) * Math.PI));
      const q = a >= 0 ? 0.3 * Math.exp(-a * 11) : -0.12; wave(S, FLOOR, a / 0.8, color, 1100); burst(S, 0, 260, 0, a / 0.8, color, r, 18);
      hero({ p: 1, sx: 1 + q, sy: 1 - q, tilt: a < 0 ? 0.5 * s * (1 - lt / hit) : 0 }, 0, y + q * 120); break;
    }
    case 'gira': hero({ spin: (1 - out3(lt / Math.min(1.8, dur * 0.8))) * TAU * 1.5 * s }); break;
    case 'multiplica': {
      const n = 22, e = clamp((lt - 0.45) / Math.max(0.8, dur * 0.62));
      for (let i = 0; i < n; i++) { const a = i * 2.4, q = 330 + i * 46, go = back((e * n - i) / 3); if (go <= 0) continue; const x = q * Math.cos(a) * go, z = (q * Math.sin(a) - 240) * go, y = (r() - 0.5) * 620 * go; actor(S, icon, x, y, z, size * (0.3 + r() * 0.22) * Math.min(1, go), i % 3 ? color : other, { solid: false, glow: false, tilt: (r() - 0.5) * 0.8 }); }
      hero({}, 0, 0, 0, size * (0.9 + 0.1 * Math.sin(lt * 12) * (1 - e))); break;
    }
    case 'rompe': {
      const a = lt - hit;
      if (a < 0) { const w = in3(lt / hit) * 16; hero({ tilt: 0.004 * w * Math.sin(lt * 60) }, w * Math.sin(lt * 71), w * 0.5 * Math.cos(lt * 83)); break; }
      const e = out3(a / 0.9), n = 3, cell = size / n; burst(S, 0, 0, 0, a / 0.9, color, r, 22, 800); wave(S, FLOOR, a / 0.8, color, 1200);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const ux = i - 1 + (r() - 0.5) * 0.5, uy = j - 1 + (r() - 0.5) * 0.5, uz = r() - 0.3, x = ux * (cell * 0 + 300 * e), y = uy * 230 * e - 60 * e + Math.min(70, 60 * a * a), z = uz * 380 * e, tr = (r() - 0.5) * 2.6 * e;
        S.add(x, y, z, () => S.card(x, y, z, S.cam.yaw * 0.5, S.cam.pitch * 0.75, (q) => {
          const ox = (i - 1) * cell, oy = (j - 1) * cell; q.translate(ox, oy); q.rotate(tr); q.beginPath(); q.rect(-cell / 2, -cell / 2, cell, cell); q.clip(); drawIcon(q, icon, -ox, -oy, size, 1, color, false);
        }));
      }
      break;
    }
    case 'crece': case 'encoge': {
      const e = io((lt - 0.3) / Math.max(0.8, dur * 0.6)), q = d.action === 'crece' ? mix(0.34, 1.32, e) : mix(1.3, 0.36, e), y = FLOOR - 40 - size * q * 0.5;
      // Small people on the floor: without a reference there is no size.
      [-330, 340, 470].forEach((x, i) => actor(S, 'person', x, FLOOR - 75, 130 - i * 90, 150, tone(th.text, th.bg, 0.2), { solid: false, glow: false, alpha: clamp(lt / 0.4) }));
      hero({}, 0, y, -60, size * q); break;
    }
    case 'viaja': {
      const e = out3(lt / Math.min(1.7, dur * 0.75)), path = (u) => [(1 - u) * 1000 * s + 120 * Math.sin(u * 5), (1 - u) * -420 + 70 * Math.sin(u * 7), (1 - u) * -2300], at = path(e);
      for (let i = 1; i < 26; i++) { const u = e - i * 0.028; if (u <= 0) break; const q = path(u); S.add(...q, (z) => { c.save(); c.globalAlpha *= (1 - i / 26) * 0.7; c.fillStyle = i % 3 ? color : other; c.beginPath(); c.arc(z.x, z.y, (16 - i * 0.45) * z.s, 0, TAU); c.fill(); c.restore(); }); }
      hero({ p: 1, tilt: (1 - e) * -0.5 * s }, ...at); break;
    }
    case 'choca': {
      const a = lt - hit, e = in3(lt / hit), rec = a > 0 ? Math.exp(-a * 3.2) * Math.sin(Math.min(Math.PI, a * 7)) : 0, gone = a > 0 ? out3(a / 1.2) : 0;
      hero({ tilt: -0.35 * rec * s, sx: 1 - 0.12 * rec }, -190 * rec * s);
      actor(S, two, a < 0 ? mix(1500, 250, e) * s : mix(250, 560, gone) * s, a < 0 ? mix(-420, -40, e) : -40 - 190 * Math.sin(gone * Math.PI * 0.8), a < 0 ? mix(500, 90, e) : mix(90, -160, gone), size * 0.52, other, { spin: 0, tilt: a < 0 ? lt * 5 * s : mix(3, 0.2, gone) * s });
      burst(S, 190 * s, -20, 80, a / 0.7, color, r, 20, 620); wave(S, FLOOR, a / 0.8, color); break;
    }
    case 'rodea': {
      const e = io(lt / Math.max(1, dur * 0.75)); hero();
      for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU + lt * 0.5 * s, q = mix(1500, 400, clamp(e * 1.25 - (i % 4) * 0.08)), y = (r() - 0.5) * 360; actor(S, two, q * Math.cos(a), y, q * Math.sin(a), size * 0.3, other, { solid: false, glow: false, tilt: 0.3 * Math.sin(i) }); }
      break;
    }
    case 'protege': {
      const g = out3((lt - 0.3) / 0.7), R = size * 0.82; hero();
      S.add(0, 0, R * 0.4, () => { c.save(); c.strokeStyle = color; c.lineWidth = 5; c.globalAlpha *= 0.75; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI + lt * 0.4; S.line(Array.from({ length: Math.max(2, Math.round(31 * g)) }, (_, j) => { const b = (j / 30) * TAU; return [R * Math.cos(b) * Math.cos(a), R * Math.sin(b), R * Math.cos(b) * Math.sin(a)]; })); c.stroke(); } const o = S.at(0, 0, 0); if (o) { c.globalAlpha *= 0.22 * g; c.fillStyle = color; c.beginPath(); c.arc(o.x, o.y, R * o.s, 0, TAU); c.fill(); } c.restore(); });
      if (d.icon2) for (let i = 0; i < 6; i++) { const u = (lt * 0.8 + i / 6) % 1, a = i * 1.05 + 0.4, q = u < 0.5 ? mix(1300, R + 70, u * 2) : mix(R + 70, 900, (u - 0.5) * 2); actor(S, two, q * Math.cos(a), -110 + 220 * Math.sin(i * 2) - (u > 0.5 ? 160 * (u - 0.5) : 0), q * Math.sin(a), size * 0.22, other, { solid: false, glow: false, tilt: u * 6, alpha: Math.min(1, u * 5, (1 - u) * 5) }); }
      break;
    }
    case 'entra': {
      const a = lt - hit, e = io(lt / hit), n = 5; hero({}, 0, 0, 0, size * (1 + (a > 0 ? 0.2 * Math.exp(-a * 5) : 0)));
      for (let i = 0; i < n; i++) { const u = clamp(e * 1.4 - i * 0.1); if (u >= 1) continue; actor(S, two, mix(900 + i * 130, 0, u) * s, mix(-260 + i * 130, 0, u), mix(760, 0, u), size * 0.34 * (1 - 0.7 * u), other, { solid: false, glow: false }); }
      if (a > 0) { actor(S, two, 0, 0, 60, size * 0.36 * back(a / 0.4), other, { solid: false, glow: false, alpha: 0.95 }); wave(S, FLOOR, a / 0.9, color); } break;
    }
    case 'orbita': {
      hero(); c.strokeStyle = rgba(color, 0.45); c.lineWidth = 4; S.ring(30, 470); c.stroke();
      for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + lt * 1.5 * s, g = back((lt - i * 0.12) / 0.5); actor(S, two, 470 * Math.cos(a), 30, 470 * Math.sin(a), size * 0.34 * Math.max(0, g), other, { solid: false, glow: false }); }
      break;
    }
    default: hero({ p: clamp(0.15 + lt / 1.2) }, 0, 0, 0, size * (0.6 + 0.4 * back(lt / 0.6)));
  }
}

// Small labels: plain, except in the comic style, whose white letters need their black border.
const say = (c, text, x, y, size) => (A.ink === 'outline' ? inkText(c, text, x, y, size, A.th.text) : c.fillText(text, x, y));

// ── titles ──
// Word by word, each scene with its own way in. They follow the angle of the camera a little.
function titles(ctx, text, y, color, lt, mode, th, cam, { size = 104, maxLines = 2, keyword = '' } = {}) {
  if (!text || lt <= 0) return;
  const label = up(text), f = fitText(ctx, label, 860, maxLines, size * (A.look.big || 1), 46), s = f.size, kw = up(keyword).split(/\s+/);
  ctx.save();
  ctx.translate(W / 2, y); ctx.rotate(cam.roll * 0.45); ctx.transform(Math.cos(cam.yaw * 0.5), Math.sin(cam.yaw * 0.5) * 0.17, 0, 1, 0, 0);
  ctx.font = font(s, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const sp = ctx.measureText(' ').width, base = ctx.globalAlpha; let n = 0;
  f.lines.forEach((line, li) => {
    const ws = line.split(' '), w = ws.map((x) => ctx.measureText(x).width), total = w.reduce((a, b) => a + b, 0) + sp * (ws.length - 1), ly = li * s * 1.12;
    if (mode === 'caja') {
      const e = out3((lt - li * 0.14) / 0.35); ctx.globalAlpha = base; ctx.fillStyle = color; ctx.fillRect(-total / 2 - 30, ly - s * 0.56, (total + 60) * e, s * 1.1);
      ctx.save(); ctx.beginPath(); ctx.rect(-total / 2 - 30, ly - s * 0.56, (total + 60) * e, s * 1.1); ctx.clip(); ctx.fillStyle = onColor(color.length === 7 ? color : th.accent); ctx.fillText(line, 0, ly + s * 0.03); ctx.restore(); return;
    }
    let x = -total / 2;
    ws.forEach((word, i) => {
      const a = lt - n * 0.11, e = out3(a / 0.38), cx = x + w[i] / 2; x += w[i] + sp; n++;
      if (a <= 0) return;
      const col = kw.includes(word) && color !== th.accent ? th.accent : color;
      ctx.save(); ctx.globalAlpha = base * clamp(a / 0.12);
      if (mode === 'letras') { const k = Math.ceil(clamp(a / 0.34) * word.length); ctx.textAlign = 'left'; inkText(ctx, word.slice(0, k), cx - w[i] / 2, ly, s, col); } else {
        ctx.translate(cx, ly);
        if (mode === 'golpe') { const q = 1 + 1.3 * Math.pow(1 - clamp(a / 0.26), 2); ctx.scale(q, q); ctx.rotate(0.1 * (1 - e)); } else if (mode === 'voltea') ctx.scale(1, Math.max(0.02, back(a / 0.42))); else ctx.translate(0, 130 * (1 - e));
        inkText(ctx, word, 0, 0, s, col);
      }
      ctx.restore();
    });
  });
  ctx.restore();
}

// ── scenes ──
const still = (o = {}) => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0.1, dist: 1500, roll: 0, ...o });
const shaken = (cam, lt, hit) => { if (hit === undefined || lt < hit) return cam; const a = lt - hit, q = 34 * Math.exp(-a * 7); return { ...cam, x: cam.x + q * Math.sin(a * 58), y: cam.y + q * Math.cos(a * 47), roll: cam.roll + q * 0.0009 * Math.sin(a * 51) }; };

function splitScene(ctx, sc, d, lt, dur, t, th, color) {
  const flat = d.seed % 2 === 0, e = out3(lt / 0.5), grow = io((lt - dur * 0.5) / 0.6), m = mix(0.5, 0.4, grow);
  [[sc.a, -1, th.glow2, th.text], [sc.b, 1, th.accent, color]].forEach(([it, g, tint, col], i) => {
    ctx.save(); ctx.beginPath();
    const off = (1 - e) * 1100 * g;
    if (flat) { const y = 1250 * m, pts = i ? [[0, y + 70], [W, y - 70], [W, 1290], [0, 1290]] : [[0, 0], [W, 0], [W, y - 70], [0, y + 70]]; ctx.translate(off, 0); pts.forEach((p, j) => (j ? ctx.lineTo(...p) : ctx.moveTo(...p))); } else { const x = W * m, pts = i ? [[x + 110, 0], [W, 0], [W, H], [x - 110, H]] : [[0, 0], [x + 110, 0], [x - 110, H], [0, H]]; ctx.translate(0, off); pts.forEach((p, j) => (j ? ctx.lineTo(...p) : ctx.moveTo(...p))); }
    ctx.closePath(); ctx.clip(); ctx.fillStyle = rgba(tint, i ? 0.34 : 0.2); ctx.fillRect(0, 0, W, H);
    const cx = flat ? (i ? 350 : 730) : i ? (W * m + W) / 2 : (W * m) / 2, cy = flat ? (i ? (1250 * m + 1250) / 2 : 1250 * m * 0.62) : 660;
    const cam = still({ yaw: g * mix(0.85, 0.3, out3(lt / dur)), pitch: i ? -0.05 : 0.28, dist: mix(1900, 1450, out3(lt / (dur * 0.7))) });
    const S = new Space(ctx, cam, cx, cy); ctx.lineWidth = 4; [240, 380].forEach((q) => { ctx.strokeStyle = rgba(col, 0.4); S.ring(230, q); ctx.stroke(); });
    const q = (flat ? 300 : 330) * (0.75 + it.level / 220) * (i ? 1 + 0.2 * grow : 1 - 0.14 * grow);
    actor(S, it.icon, 0, 0, 0, q * back((lt - 0.15 - i * 0.2) / 0.5), col, { p: clamp((lt - 0.15) / 0.8) }); S.flush();
    const lab = out3((lt - 0.4 - i * 0.2) / 0.4); ctx.globalAlpha *= lab; ctx.fillStyle = th.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const f = fitText(ctx, up(it.label), flat ? 420 : i ? 520 : 400, 2, 62, 38); ctx.font = font(f.size, 900);
    if (th.light === false) { ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 12; }
    const lx = flat ? (i ? 780 : 300) : cx, ly = flat ? cy : 960; f.lines.forEach((l, j) => say(ctx, l, lx, ly + (j - (f.lines.length - 1) / 2) * f.size * 1.1 + (1 - lab) * 50, f.size));
    ctx.restore();
  });
  ctx.save(); ctx.strokeStyle = th.text; ctx.lineWidth = 10 * e; ctx.beginPath(); if (flat) { ctx.moveTo(0, 1250 * m + 70); ctx.lineTo(W * e, 1250 * m + 70 - 140 * e); } else { ctx.moveTo(W * m + 110, 0); ctx.lineTo(W * m + 110 - 220 * e, H * e); } ctx.stroke(); ctx.restore();
  titles(ctx, sc.headline, flat ? 1180 : 300, color, lt - 0.7, 'caja', th, still(), { size: 72, maxLines: 2 });
}

function cardsScene(ctx, sc, d, lt, dur, t, th, color, place) {
  const n = sc.items.length, step = (dur * 0.74) / n, i = Math.min(n - 1, Math.floor(lt / step)), wide = io((lt - dur * 0.74) / 0.5), g = d.side;
  const X = (j) => (j - (n - 1) / 2) * mix(640, 500, wide), ry = (j) => (j % 2 ? -0.42 : 0.42);
  const e = i ? io((lt - i * step) / 0.42) : 1, tx = i ? mix(X(i - 1), X(i), e) : X(0);
  const cam = still({ x: mix(tx, 0, wide), yaw: mix((i ? mix(ry(i - 1), ry(i), e) : mix(1, ry(0), out3(lt / 0.6))) * 0.75, 0.12 * g, wide), pitch: mix(0.06, 0.2, wide), dist: mix(mix(1500, 1230, clamp((lt - i * step) / step)), ((n - 1) * 500 + 520) * 1.52, wide), roll: mix(i % 2 ? -0.05 : 0.05, 0, wide) });
  const S = new Space(ctx, cam, W / 2, 800); place(S);
  sc.items.forEach((it, j) => {
    const a = lt - j * step + 0.12, on = clamp(a / 0.35), x = X(j), z = -60 * Math.abs(j - (n - 1) / 2), y = (1 - back(a / 0.5)) * 260;
    shadow(S, x, z, 230, 0.7, th);
    S.add(x, 0, z, () => S.card(x, y, z, ry(j) * mix(1, 0.4, wide), 0, (c) => {
      c.globalAlpha *= 0.25 + 0.75 * on; c.beginPath(); c.roundRect(-240, -300, 480, 600, 44); c.fillStyle = tone(th.bg, th.text, 0.1); c.fill(); c.lineWidth = 7; c.strokeStyle = j === i || wide > 0.3 ? color : rgba(th.text, 0.3); c.stroke();
      c.fillStyle = color; c.beginPath(); c.arc(-182, -242, 36, 0, TAU); c.fill(); c.fillStyle = onColor(color); c.font = font(44, 900); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(j + 1), -182, -239);
      drawIcon(c, it.icon, 0, -40, 290 * Math.max(0.05, back(a / 0.5)), clamp(a / 0.8), color, false);
      const f = fitText(c, up(it.label), 410, 2, 58, 34); c.font = font(f.size, 900); c.fillStyle = th.text; f.lines.forEach((l, q) => say(c, l, 0, 205 + (q - (f.lines.length - 1) / 2) * f.size * 1.08, f.size));
    }));
  });
  S.flush(); titles(ctx, sc.headline, 280, th.text, lt - 0.15, d.title, th, cam, { size: 82, keyword: sc.keyword });
}

function roadScene(ctx, sc, d, lt, dur, t, th, color, place) {
  const n = sc.items.length, g = d.side, N = sc.items.map((_, j) => [(j % 2 ? 1 : -1) * 270 * g, -40 * j, -j * 760]), step = (dur * 0.76) / n;
  const i = Math.min(n - 1, Math.floor(lt / step)), e = i ? io((lt - i * step) / 0.5) : 1, wide = io((lt - dur * 0.76) / 0.55);
  const on = i ? N[i - 1].map((v, m) => mix(v, N[i][m], e)) : N[0], mid = N[0].map((v, m) => (v + N[n - 1][m]) / 2);
  const cam = still({ x: mix(on[0], mid[0], wide), y: mix(on[1], mid[1], wide), z: mix(on[2], mid[2], wide), yaw: mix((i % 2 ? 0.45 : -0.45) * g * (i ? 2 * e - 1 : 1) * 0.8, 0.5 * g, wide), pitch: mix(0.14, 0.62, wide), dist: mix(mix(1500, 1250, clamp((lt - i * step) / step)), 1350 + n * 340, wide) });
  const S = new Space(ctx, cam, W / 2, 780); place(S);
  const at = (u) => { const j = Math.min(n - 2, Math.floor(u)), f = u - j, b = io(f); return [mix(N[j][0], N[j + 1][0], b), FLOOR - 30, mix(N[j][2], N[j + 1][2], f)]; };
  const go = clamp((i ? i - 1 + e : 0) + wide, 0, n - 1);
  ctx.lineCap = 'round'; ctx.lineWidth = 12; ctx.strokeStyle = rgba(th.text, 0.22); S.line(Array.from({ length: 41 }, (_, k) => at((k / 40) * (n - 1)))); ctx.stroke();
  if (go > 0) { ctx.strokeStyle = color; S.line(Array.from({ length: 41 }, (_, k) => at((k / 40) * go))); ctx.stroke(); }
  const q = at(go); S.add(...q, (p) => { ctx.fillStyle = th.text; ctx.beginPath(); ctx.arc(p.x, p.y, 20 * p.s, 0, TAU); ctx.fill(); });
  sc.items.forEach((it, j) => {
    const a = lt - j * step + (j ? -0.15 : 0.1), k = back(a / 0.5), [x, y, z] = N[j]; if (k <= 0) return;
    shadow(S, x, z, 170, k, th); actor(S, it.icon, x, y - 60, z, 340 * k, j === n - 1 ? color : tone(color, th.text, 0.35), { p: clamp(a / 0.7) });
    S.add(x, y + 190, z + 30, () => S.card(x, y + 190, z + 30, cam.yaw * 0.7, cam.pitch * 0.8, (c) => { const f = fitText(c, up(it.label), 420, 2, 56, 34); c.font = font(f.size, 900); c.textAlign = 'center'; c.textBaseline = 'middle'; const w = Math.max(...f.lines.map((l) => c.measureText(l).width)) + 56, hh = f.lines.length * f.size * 1.1 + 30; c.globalAlpha *= clamp(a / 0.3); c.beginPath(); c.roundRect(-w / 2, -hh / 2, w, hh, 22); c.fillStyle = tone(th.bg, th.text, 0.12); c.fill(); c.lineWidth = 4; c.strokeStyle = color; c.stroke(); c.fillStyle = th.text; f.lines.forEach((l, m) => say(c, l, 0, (m - (f.lines.length - 1) / 2) * f.size * 1.1 + 3, f.size)); }));
  });
  S.flush(); titles(ctx, sc.headline, 270, th.text, lt - 0.2, d.title, th, cam, { size: 78, keyword: sc.keyword });
}

function statScene(ctx, sc, d, lt, dur, t, th, color, place, cam) {
  const pct = String(sc.value).match(/^\D*(\d+(?:[.,]\d+)?)\s*%/), of = String(sc.value).match(/^(\d+)\s*(?:de(?: cada)?|of|\/)\s*(\d+)$/i), p = out3((lt - 0.15) / Math.min(1.4, dur * 0.6));
  const v = pct ? Number(pct[1].replace(',', '.')) : 0, big = (txt, y, size, z = null) => { ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const f = fitText(ctx, txt, 900, 1, size, 90); ctx.font = font(f.size, 900); const b = 1 + 0.5 * Math.pow(1 - clamp(lt / 0.3), 2); ctx.translate(W / 2, y); ctx.rotate(cam.roll * 0.4); ctx.scale(b, b); ctx.globalAlpha *= clamp(lt / 0.15); inkText(ctx, txt, 0, 0, f.size, z || color); ctx.restore(); };
  if ((pct && v >= 1 && v <= 100) || (of && Number(of[2]) <= 12 && Number(of[1]) <= Number(of[2]))) {
    // The proportion itself, counted one by one: 100 spheres, or as many characters as the phrase says.
    const n = pct ? 100 : Number(of[2]), lit = Math.round((pct ? v : Number(of[1])) * p), cols = pct ? 10 : Math.min(4, n), rows = Math.ceil(n / cols), gap = pct ? 104 : 270;
    const c2 = { ...cam, pitch: Math.max(0.42, cam.pitch), roll: cam.roll * 0.5, x: 0, y: 200, yaw: cam.yaw * 0.8, dist: clamp(cam.dist, 1500, 2300) + (pct ? 150 : rows * 120) }, S = new Space(ctx, c2, W / 2, 770); place(S);
    for (let i = 0; i < n; i++) {
      const x = ((i % cols) - (cols - 1) / 2) * gap, z = (Math.floor(i / cols) - (rows - 1) / 2) * gap, on = i < lit, a = clamp((lt - (i / n) * 0.5) / 0.3); if (a <= 0) continue;
      if (pct) S.add(x, FLOOR - 40 - (on ? 46 : 0), z, (q) => { const s = 40 * q.s * back(a); ctx.fillStyle = on ? color : tone(th.bg, th.text, 0.26); ctx.beginPath(); ctx.arc(q.x, q.y, Math.max(0, s), 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.beginPath(); ctx.arc(q.x - s * 0.3, q.y - s * 0.32, Math.max(0, s * 0.24), 0, TAU); ctx.fill(); });
      else actor(S, sc.icon, x, FLOOR - 120 - (on ? 40 : 0), z, 220 * back(a), on ? color : tone(th.bg, th.text, 0.35), { solid: on, glow: on });
    }
    S.flush(); big(counterText(sc.value, p), 330, 230); titles(ctx, sc.label || sc.headline, 1150, th.text, lt - 0.4, d.title, th, cam, { size: 72, maxLines: 2 }); return;
  }
  // Any other number: a giant block in the middle of the set, with its subject spread behind it.
  const S = new Space(ctx, { ...cam, x: clamp(cam.x, -90, 90), dist: Math.max(1220, cam.dist) }, W / 2, 640), r = rng(d.seed + 9); place(S);
  for (let i = 0; i < 14; i++) { const a = i * 2.4, q = 480 + i * 60, g = back((lt - 0.2 - i * 0.05) / 0.4); actor(S, sc.icon, q * Math.cos(a), (r() - 0.6) * 700, -300 - Math.abs(q * Math.sin(a)), (110 + r() * 110) * Math.max(0, g), tone(color, th.bg, 0.25), { solid: false, glow: false, tilt: (r() - 0.5) * 0.7 }); }
  const txt = counterText(sc.value, p), f = fitText(ctx, up(sc.value), 760, 1, 340, 90);
  S.add(0, 0, 0, () => { const ry = cam.yaw * 0.55, rx = cam.pitch * 0.75, go = (col) => (c) => { c.scale(back(lt / 0.5), back(lt / 0.5)); c.font = font(f.size, 900); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = col; c.fillText(txt, 0, 0); }; if (lt <= 0.02) return; for (let i = 8; i > 0; i--) S.card(0, 0, 0, ry, rx, go(tone(color, '#000000', 0.6)), i * 9); S.card(0, 0, 0, ry, rx, (c) => { c.scale(back(lt / 0.5), back(lt / 0.5)); c.font = font(f.size, 900); c.textAlign = 'center'; c.textBaseline = 'middle'; inkText(c, txt, 0, 0, f.size, color); }); });
  S.flush(); titles(ctx, sc.label || sc.headline, 1040, th.text, lt - 0.4, d.title, th, cam, { size: 80, maxLines: 2 });
}

function endScene(ctx, sc, d, lt, dur, t, th, opts, place, board) {
  const cam = still({ yaw: mix(0.6, -0.15, out3(lt / 1.2)) * d.side, pitch: mix(0.5, 0.2, out3(lt / 1.2)), dist: mix(2600, 1650, out3(lt / 0.9)) });
  const S = new Space(ctx, cam, W / 2, 700); place(S);
  // Everyone who appeared in the film comes back to say goodbye.
  const cast = [...new Set(board.flatMap((s) => (s.items?.length ? s.items.map((x) => x.icon) : [s.icon])))].filter((x) => x && x !== 'question').slice(0, 8);
  cast.forEach((n, i) => { const a = (i / cast.length) * TAU + lt * 0.55 * d.flow, g = back((lt + 0.1 - i * 0.06) / 0.5); actor(S, n, 430 * Math.cos(a), -330 + 70 * Math.sin(a), 330 * Math.sin(a), 230 * Math.max(0, g), i % 2 ? tone(th.text, th.accent, 0.2) : th.accent, { solid: false, glow: false }); });
  S.flush();
  const p = back((lt - 0.05) / 0.45), text = opts.closer || 'Suscríbete', w = 880;
  ctx.save(); ctx.font = font(62, 900); const lines = wrap(ctx, text, 760).slice(0, 2), h = 78 + lines.length * 68, press = lt > 1.1 ? Math.exp(-(lt - 1.1) * 6) * Math.sin(Math.min(Math.PI, (lt - 1.1) * 12)) : 0;
  ctx.translate(W / 2, 720); ctx.transform(1, Math.sin(cam.yaw) * 0.14, 0, 1, 0, 0); ctx.scale(Math.max(0.001, p) * (1 - 0.08 * press), Math.max(0.001, p) * (1 - 0.08 * press));
  pill(ctx, -w / 2, -h / 2 + 16, w, h, tone(th.accent, '#000000', 0.55)); ctx.translate(0, 12 * Math.max(0, press)); pill(ctx, -w / 2, -h / 2, w, h, th.accent);
  ctx.fillStyle = onColor(th.accent); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * 68 + 4)); ctx.restore();
  if (opts.handle) { ctx.save(); ctx.globalAlpha *= out3((lt - 0.6) / 0.4); ctx.font = font(54, 900); ctx.textAlign = 'center'; inkText(ctx, opts.handle.startsWith('@') ? opts.handle : `@${opts.handle}`, W / 2, 940, 54, th.text); ctx.restore(); }
}

function tapes(ctx, lt, t, th, color) {
  [[235, -0.07, 1], [1235, 0.05, -1]].forEach(([y, a, g], i) => {
    ctx.save(); ctx.translate(W / 2 + (1 - out3((lt - i * 0.12) / 0.4)) * 1500 * g, y); ctx.rotate(a); ctx.fillStyle = color; ctx.fillRect(-750, -38, 1500, 76); ctx.beginPath(); ctx.rect(-750, -38, 1500, 76); ctx.clip(); ctx.fillStyle = '#111111';
    for (let x = -900 + ((t * 130 * g) % 120 + 120) % 120; x < 900; x += 120) { ctx.beginPath(); ctx.moveTo(x, 38); ctx.lineTo(x + 60, 38); ctx.lineTo(x + 120, -38); ctx.lineTo(x + 60, -38); ctx.fill(); } ctx.restore();
  });
}

// The camera filming at this moment, also used to move the backdrop with it.
export function cameraOf(sc, d, lt, dur) {
  const s = shotAt(d.shots, lt, dur, sc.text.split(/\s+/).length);
  return camera(s.name, s.lt, s.len, s.i % 2 ? -d.side : d.side);
}

export function drawStage(ctx, sc, d, lt, dur, t, th, color, opts, board, hasPhoto) {
  // With a photo of the user behind, the photo is the set.
  const place = (S) => { if (hasPhoto) return; ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; PLACE[d.place](S, th, t, rng(d.seed)); ctx.restore(); };
  if (sc.kind === 'compare') return splitScene(ctx, sc, d, lt, dur, t, th, color);
  if (sc.kind === 'list') return cardsScene(ctx, sc, d, lt, dur, t, th, color, place);
  if (sc.kind === 'process') return roadScene(ctx, sc, d, lt, dur, t, th, color, place);
  if (sc.kind === 'cta') return endScene(ctx, sc, d, lt, dur, t, th, opts, place, board);
  const cam = cameraOf(sc, d, lt, dur);
  if (sc.kind === 'stat') return statScene(ctx, sc, d, lt, dur, t, th, color, place, cam);
  const view = shaken(cam, lt, hitTime(d.action, dur)), text = sc.headline || sc.keyword, top = d.top && !!text && sc.kind !== 'warning';
  const S = new Space(ctx, view, W / 2, top ? 830 : 610); place(S);
  // Some scenes write the keyword as a huge sign standing behind the character, inside the set.
  const sign = up(sc.keyword || '');
  if (sign && sign.length <= 12 && d.seed % 5 < 2) S.add(0, -120, -520, () => S.card(0, -120, -520, 0, 0, (c) => {
    const f = fitText(c, sign, 1500, 1, 520, 160); c.font = font(f.size, 900); c.textAlign = 'center'; c.textBaseline = 'middle';
    c.globalAlpha *= 0.3 * clamp(lt / 0.2); c.fillStyle = th.text; c.fillText(f.lines[0], (1 - out3(lt / dur)) * 260 * d.side, 0);
  }));
  perform(S, sc, d, lt, dur, t, th, color, 540); S.flush();
  if (sc.kind === 'warning') tapes(ctx, lt, t, th, color);
  const ink = sc.kind === 'hook' && A.ink !== 'outline' ? color : th.text;
  return titles(ctx, text || (sc.kind === 'warning' ? 'OJO' : ''), top ? 290 : 1010, d.title === 'caja' ? color : ink, lt - (sc.kind === 'hook' ? 0.05 : 0.18), d.title, th, cam, { size: sc.kind === 'hook' ? 126 : 104, maxLines: 2, keyword: sc.keyword });
}

// ── cuts between scenes ──
// Both sides of a cut move along the same line at the same speed, so the eye never stops at the seam.
const OUT = 0.2, IN = 0.42;
export function cutMove(ctx, kind, left, flow) { return move(ctx, kind, in3(1 - left / OUT), flow, 1, left < OUT); }
export function cutEnter(ctx, kind, lt, flow) { return move(ctx, kind, 1 - out3(lt / IN), flow, -1, lt < IN); }
function move(ctx, kind, q, flow, dir, live) {
  if (!live || kind === 'forma' || kind === 'persiana') return;
  const leaving = dir > 0;
  ctx.translate(W / 2, 720);
  if (kind === 'barrido') { ctx.translate(flow * dir * 460 * q, 0); ctx.transform(1, 0, flow * -0.22 * q, 1, 0, 0); }
  else if (kind === 'arriba') ctx.translate(0, -dir * 420 * q);
  else if (kind === 'zoom') { const s = leaving ? 1 + 0.6 * q : 1 - 0.34 * q; ctx.scale(s, s); }
  else if (kind === 'llegada') { const s = leaving ? 1 - 0.3 * q : 1 + 0.55 * q; ctx.scale(s, s); }
  else if (kind === 'giro') { const s = leaving ? 1 + 0.35 * q : 1 - 0.22 * q; ctx.rotate(flow * dir * 0.5 * q); ctx.scale(s, s); }
  else if (kind === 'corte' && !leaving) ctx.scale(1 + 0.12 * q, 1 + 0.12 * q);
  ctx.translate(-W / 2, -720);
}
// Shapes and speed lines that cross the cut, drawn over everything but the subtitles.
export function cutOver(ctx, kind, left, lt, flow, th) {
  const a = left < OUT ? 1 - left / OUT : 0, b = lt < IN ? lt / IN : 1;
  if (!a && b >= 1) return;
  ctx.save();
  if (kind === 'forma') {
    const R = 1250; ctx.fillStyle = th.accent; ctx.beginPath();
    if (a) ctx.arc(W / 2, 720, R * in3(a) + 1, 0, TAU); else { ctx.rect(0, 0, W, H); ctx.arc(W / 2, 720, R * out3(b) + 1, 0, TAU, true); }
    ctx.fill();
  } else if (kind === 'persiana') {
    const n = 6, h = H / n; for (let i = 0; i < n; i++) { const k = a ? clamp(a * 1.6 - i * 0.1) : 1 - clamp(b * 1.6 - i * 0.1), w = W * io(k); ctx.fillStyle = i % 2 ? th.accent : tone(th.accent, '#000000', 0.25); ctx.fillRect((a ? flow < 0 : flow > 0) ? W - w : 0, i * h, w, h + 1); }
  } else if (kind === 'barrido' || kind === 'arriba') {
    const k = a || 1 - b, r = rng(77); ctx.fillStyle = rgba(th.text, 0.4 * k);
    for (let i = 0; i < 16; i++) { const p = r(), q = r(), l = 260 + r() * 500, g = (a ? a : 1 + b) * 900; if (kind === 'barrido') ctx.fillRect(((p * 2000 + flow * g) % 2000 + 2000) % 2000 - 500, q * 1250, l, 3 + r() * 6); else ctx.fillRect(p * W, ((q * 2400 - g) % 2400 + 2400) % 2400 - 500, 3 + r() * 6, l); }
  } else if (kind === 'corte' && !a && lt < 0.09) { ctx.fillStyle = `rgba(255,255,255,${0.55 * (1 - lt / 0.09)})`; ctx.fillRect(0, 0, W, H); }
  ctx.restore();
}
