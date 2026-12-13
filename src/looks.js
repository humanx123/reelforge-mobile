// Animation styles of the phone renderer. Each one is data (palette, font, how strokes and text are painted, how a
// scene enters) plus an optional backdrop and overlay drawn with plain canvas geometry. Everything is a pure function
// of time and a seed, so the preview and the export draw the same frames. All drawings are original.

const W = 1080, H = 1920, TAU = Math.PI * 2;
const SANS = 'system-ui, -apple-system, Roboto, "Segoe UI", sans-serif';
const HAND = 'casual, "Segoe Print", "Comic Sans MS", cursive, sans-serif';
const MONO = '"Roboto Mono", "Droid Sans Mono", Consolas, monospace';
const COND = '"Roboto Condensed", sans-serif-condensed, Impact, "Arial Narrow", sans-serif';
const SERIF = '"Noto Serif", Georgia, serif';

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const fill = (c, color) => { c.fillStyle = color; c.fillRect(0, 0, W, H); };
const vgrad = (c, stops) => { const g = c.createLinearGradient(0, 0, 0, H); stops.forEach(([o, x]) => g.addColorStop(o, x)); fill(c, g); };
const blob = (c, x, y, r, color) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, color); g.addColorStop(1, `${color.slice(0, 7)}00`); c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); };
const disc = (c, x, y, r, color) => { c.fillStyle = color; c.beginPath(); c.arc(x, y, Math.max(0, r), 0, TAU); c.fill(); };
const grid = (c, step, color, w = 2, off = 0) => { c.strokeStyle = color; c.lineWidth = w; c.beginPath(); for (let x = step / 2; x < W; x += step) { c.moveTo(x, 0); c.lineTo(x, H); } for (let y = off % step; y < H; y += step) { c.moveTo(0, y); c.lineTo(W, y); } c.stroke(); };
const stars = (c, seed, n, t, color = '#fff') => { const r = rng(seed); c.fillStyle = color; for (let i = 0; i < n; i++) { const x = r() * W, y = r() * H, s = 1 + r() * 3.5; c.globalAlpha = 0.35 + 0.5 * Math.abs(Math.sin(t * (0.5 + r()) + i)); c.beginPath(); c.arc(x, y, s, 0, TAU); c.fill(); } c.globalAlpha = 1; };
const specks = (c, seed, n, color, max = 3) => { const r = rng(seed); c.fillStyle = color; for (let i = 0; i < n; i++) { const s = 1 + r() * max; c.fillRect(r() * W, r() * H, s, s); } };
const rays = (c, x, y, n, a0, color) => { c.fillStyle = color; for (let i = 0; i < n; i += 2) { c.beginPath(); c.moveTo(x, y); c.arc(x, y, 2200, a0 + (i / n) * TAU, a0 + ((i + 1) / n) * TAU); c.closePath(); c.fill(); } };
const scan = (c, color, step = 6) => { c.fillStyle = color; for (let y = 0; y < H; y += step) c.fillRect(0, y, W, step / 2); };
const hill = (c, y, amp, seed, color, shadow) => {
  const r = rng(seed), n = 7, p = Array.from({ length: n + 1 }, () => y + (r() - 0.5) * 2 * amp);
  c.save(); if (shadow) { c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 34; c.shadowOffsetY = -8; }
  c.fillStyle = color; c.beginPath(); c.moveTo(-60, H + 60); c.lineTo(-60, p[0]);
  for (let i = 0; i < n; i++) { const x0 = -60 + (i * 1200) / n, x1 = -60 + ((i + 1) * 1200) / n; c.bezierCurveTo((x0 + x1) / 2, p[i], (x0 + x1) / 2, p[i + 1], x1, p[i + 1]); }
  c.lineTo(W + 60, H + 60); c.closePath(); c.fill(); c.restore();
};

// p: [background, text, accent, second color]. Without p the style keeps the color theme chosen by the user.
// ink: how icons and titles are painted. enter: how a scene comes in. fps: animates on fewer frames (stop-motion).
export const LOOKS = {
  limpio: { name: 'Limpio', ink: 'glow', enter: 'none' },
  neon: {
    name: 'Letrero neón', ink: 'neon', enter: 'flicker', bg(c, t, s, th) {
      fill(c, '#0c0910'); c.strokeStyle = 'rgba(255,255,255,.045)'; c.lineWidth = 3; c.beginPath();
      for (let y = 0, i = 0; y < H; y += 64, i++) { c.moveTo(0, y); c.lineTo(W, y); for (let x = i % 2 ? 80 : 0; x < W; x += 160) { c.moveTo(x, y); c.lineTo(x, y + 64); } } c.stroke();
      blob(c, 540, 640, 900, `${th.accent}3a`); blob(c, 540, 1480, 700, `${th.glow2}33`);
    },
  },
  cinetica: {
    name: 'Tipografía cinética', font: COND, ink: 'flat', enter: 'whip', big: 1.3, bg(c, t, s, th, sc) {
      fill(c, th.bg); const k = sc.idx % 3, e = 1 - Math.pow(1 - Math.min(1, sc.lt / 0.5), 4); c.fillStyle = `${th.accent}26`;
      if (k === 0) c.fillRect(0, 0, W * e, 250); else if (k === 1) c.fillRect(W - 210 * e, 0, 210, H); else { c.beginPath(); c.moveTo(0, H); c.lineTo(0, H - 820 * e); c.lineTo(W, H - 320 * e); c.lineTo(W, H); c.fill(); }
      c.fillStyle = th.accent; c.fillRect(70, 150, 12, 150 * e);
    },
  },
  suizo: {
    name: 'Cartel suizo', p: ['#f3f1ea', '#141414', '#d7141a', '#141414'], ink: 'flat', enter: 'slide', bg(c, t, s, th, sc) {
      fill(c, th.bg); grid(c, 180, 'rgba(0,0,0,.05)'); const e = 1 - Math.pow(1 - Math.min(1, sc.lt / 0.6), 3);
      c.fillStyle = th.accent; if (sc.idx % 2) c.fillRect(0, 0, 90 * e, H); else { c.beginPath(); c.moveTo(W, 0); c.lineTo(W - 380 * e, 0); c.lineTo(W, 380 * e); c.fill(); }
    },
  },
  minimal: { name: 'Líneas en B/N', p: ['#000000', '#ffffff', '#ffffff', '#888888'], ink: 'thin', enter: 'fade', weight: 500, bg(c, t) { fill(c, '#000'); c.strokeStyle = '#fff3'; c.lineWidth = 2; c.beginPath(); c.moveTo(540, H); c.lineTo(540, H - 180 - 40 * Math.sin(t)); c.stroke(); disc(c, 540, H - 190 - 40 * Math.sin(t), 7, '#fff'); } },
  comic: {
    name: 'Cómic', p: ['#ffd21f', '#ffffff', '#ff3b30', '#2667ff'], font: COND, ink: 'outline', enter: 'pop', bg(c, t) {
      fill(c, '#ffc400'); rays(c, 540, 620, 28, t * 0.12, '#ffdd55'); c.fillStyle = 'rgba(214,60,0,.28)';
      for (let y = 1100; y < H; y += 36) for (let x = (y / 36) % 2 ? 18 : 0; x < W; x += 36) { c.beginPath(); c.arc(x, y, 14 * ((y - 1080) / 840), 0, TAU); c.fill(); }
    },
  },
  pizarra: {
    name: 'Pizarra de gis', p: ['#24473b', '#f6f3e6', '#ffe08a', '#9fd8ff'], font: HAND, lower: true, ink: 'chalk', enter: 'fade', bg(c, t, s) {
      vgrad(c, [[0, '#2b5446'], [1, '#1d3a30']]); const r = rng(s); c.lineCap = 'round'; for (let i = 0; i < 26; i++) { c.strokeStyle = 'rgba(255,255,255,.025)'; c.lineWidth = 60 + r() * 90; const y = r() * H; c.beginPath(); c.moveTo(r() * 400, y); c.lineTo(500 + r() * 600, y + (r() - 0.5) * 300); c.stroke(); }
      specks(c, s, 260, 'rgba(255,255,255,.13)'); c.strokeStyle = '#8a5a33'; c.lineWidth = 34; c.strokeRect(0, 0, W, H);
    },
  },
  libreta: {
    name: 'Libreta a pluma', p: ['#fbf8ee', '#1d2a5e', '#d62839', '#1d4ed8'], font: HAND, lower: true, ink: 'sketch', enter: 'rise', fps: 8, bg(c) {
      fill(c, '#fbf8ee'); c.strokeStyle = '#a9c8e8'; c.lineWidth = 3; c.beginPath(); for (let y = 150; y < H; y += 78) { c.moveTo(0, y); c.lineTo(W, y); } c.stroke(); c.strokeStyle = '#e88a94'; c.beginPath(); c.moveTo(96, 0); c.lineTo(96, H); c.stroke(); for (const y of [240, 960, 1680]) disc(c, 46, y, 19, '#d8d3c2');
    },
  },
  crayon: {
    name: 'Crayón infantil', p: ['#fff4d6', '#5a3420', '#c2410c', '#2f9e44'], font: HAND, lower: true, ink: 'crayon', enter: 'rise', fps: 8, bg(c, t, s) {
      fill(c, '#fff4d6'); const a = Math.floor(t * 4) * 0.05; c.strokeStyle = '#ffb100'; c.lineCap = 'round'; c.lineWidth = 14; c.beginPath(); c.arc(920, 190, 74, 0, TAU); for (let i = 0; i < 10; i++) { const q = a + (i / 10) * TAU; c.moveTo(920 + 104 * Math.cos(q), 190 + 104 * Math.sin(q)); c.lineTo(920 + 146 * Math.cos(q), 190 + 146 * Math.sin(q)); } c.stroke();
      hill(c, 1730, 34, s, '#a9d98a'); specks(c, s, 400, 'rgba(120,70,20,.10)', 5);
    },
  },
  papel: {
    name: 'Papel recortado', p: ['#f7c59f', '#2b2118', '#c9302c', '#004e89'], ink: 'sticker', enter: 'drop', fps: 10, bg(c, t, s) {
      vgrad(c, [[0, '#ffe3c2'], [1, '#f7b98b']]); c.save(); c.shadowColor = 'rgba(0,0,0,.3)'; c.shadowBlur = 26; c.shadowOffsetY = 10; disc(c, 880, 230, 110, '#fff3d6'); c.restore();
      hill(c, 1500 + 8 * Math.sin(t), 60, s, '#ffd9b0', true); hill(c, 1640 + 10 * Math.sin(t + 1), 50, s + 7, '#f3a671', true); hill(c, 1790, 40, s + 13, '#8fb996', true); specks(c, s, 320, 'rgba(90,50,20,.08)', 4);
    },
  },
  acuarela: {
    name: 'Acuarela', p: ['#fbf7f0', '#27364a', '#b5446e', '#3d7ea6'], font: SERIF, lower: true, ink: 'wash', enter: 'fade', bg(c, t, s) {
      fill(c, '#fbf7f0'); const r = rng(s), cs = ['#f4a6b870', '#8ecae670', '#ffd16660', '#95d5b260']; for (let i = 0; i < 9; i++) { const x = r() * W, y = r() * H, q = 240 + r() * 260; for (let k = 0; k < 3; k++) blob(c, x + (r() - 0.5) * 140, y + (r() - 0.5) * 140 + 10 * Math.sin(t * 0.5 + i), q * (1 - k * 0.2), cs[i % 4]); }
      specks(c, s, 500, 'rgba(60,60,80,.06)', 4);
    },
  },
  arcade: {
    name: 'Arcade 8 bits', p: ['#10082b', '#ffffff', '#ffe14d', '#ff3d81'], font: MONO, ink: 'pixel', enter: 'steps', fps: 12, bg(c, t, s) {
      fill(c, '#10082b'); const r = rng(s); for (let i = 0; i < 70; i++) { const q = r() < 0.2 ? 16 : 8, y = (r() * H + t * (30 + r() * 90)) % H; c.fillStyle = ['#ffffff', '#5cf2ff', '#ff3d81'][i % 3]; c.globalAlpha = 0.3 + r() * 0.5; c.fillRect(Math.floor((r() * W) / 8) * 8, Math.floor(y / 8) * 8, q, q); } c.globalAlpha = 1;
      for (let x = 0, i = 0; x < W; x += 60, i++) { c.fillStyle = i % 2 ? '#7a3cff' : '#5a22d6'; c.fillRect(x, H - 120, 60, 60); c.fillStyle = i % 2 ? '#3f179e' : '#4a1cb5'; c.fillRect(x, H - 60, 60, 60); }
    },
    over(c) { scan(c, 'rgba(0,0,0,.14)', 8); },
  },
  terminal: {
    name: 'Terminal', p: ['#020a05', '#d2ffe0', '#33ff77', '#0f8f45'], font: MONO, ink: 'glow', enter: 'steps', fps: 15, bg(c, t, s) {
      fill(c, '#020a05'); const r = rng(s); c.font = `700 34px ${MONO}`; c.textAlign = 'left'; for (let i = 0; i < 22; i++) { const x = i * 50 + 8, v = 120 + r() * 240, o = r() * H; for (let k = 0; k < 14; k++) { c.globalAlpha = 0.17 * (1 - k / 14); c.fillStyle = '#33ff77'; c.fillText(Math.floor(i * 7 + k * 3 + t * 3) % 2 ? '1' : '0', x, (o + t * v - k * 42 + H * 3) % H); } } c.globalAlpha = 1;
    },
    over(c, t) { scan(c, 'rgba(0,0,0,.22)'); c.fillStyle = 'rgba(80,255,140,.05)'; c.fillRect(0, (t * 420) % H, W, 120); },
  },
  synthwave: {
    name: 'Synthwave', p: ['#180b36', '#ffffff', '#ff5fd2', '#33e1ff'], font: COND, ink: 'glow', enter: 'zoom', bg(c, t, s) {
      vgrad(c, [[0, '#0d0524'], [0.6, '#4a1470'], [0.78, '#b32c83'], [0.781, '#12062b'], [1, '#12062b']]); stars(c, s, 60, t);
      c.save(); c.globalAlpha = 0.4; const g = c.createLinearGradient(0, 1080, 0, 1500); g.addColorStop(0, '#ffd24a'); g.addColorStop(1, '#ff3f9a'); c.fillStyle = g; for (let y = 0; y < 420; y += 42) { const b = 42 - (y / 420) * 24, q = 1080 + y; const dx = Math.sqrt(Math.max(0, 420 * 420 - (420 - y) ** 2)); c.fillRect(540 - dx, q, dx * 2, b); } c.restore();
      c.strokeStyle = '#ff5fd2aa'; c.lineWidth = 3; c.beginPath(); for (let i = -14; i <= 14; i++) { c.moveTo(540 + i * 40, 1498); c.lineTo(540 + i * 260, H); } for (let i = 0; i < 9; i++) { const q = (i + (t * 0.9) % 1) / 9; c.moveTo(0, 1498 + 422 * q * q); c.lineTo(W, 1498 + 422 * q * q); } c.stroke();
    },
  },
  vhs: {
    name: 'VHS', p: ['#0e0e16', '#ffffff', '#ffe45c', '#00e5ff'], font: MONO, ink: 'split', enter: 'glitch', bg(c, t, s) { vgrad(c, [[0, '#1b1b33'], [1, '#0b0b12']]); blob(c, 300, 500, 700, '#ff2d7533'); blob(c, 850, 1300, 700, '#00d5ff2b'); specks(c, s + Math.floor(t * 12), 260, 'rgba(255,255,255,.14)', 4); },
    over(c, t) { scan(c, 'rgba(0,0,0,.2)'); const y = (t * 260) % (H + 300) - 150; c.fillStyle = 'rgba(255,255,255,.07)'; c.fillRect(0, y, W, 46); c.fillRect(0, y + 60, W, 8); c.font = `700 40px ${MONO}`; c.textAlign = 'left'; c.fillStyle = '#ffffffbb'; c.fillText(`PLAY ▶ 00:${String(Math.floor(t)).padStart(2, '0')}`, 64, 110); },
  },
  retro70: {
    name: 'Retro años 70', p: ['#f6e3c0', '#3d2314', '#c8441b', '#1f6f6b'], font: SERIF, lower: true, ink: 'flat', enter: 'zoom', bg(c, t) {
      fill(c, '#f6e3c0'); rays(c, 540, 600, 24, t * 0.06, '#f9edd4'); ['#c8441b', '#e58a1f', '#f0b93a', '#1f6f6b'].forEach((x, i) => { c.strokeStyle = x; c.lineWidth = 44; c.beginPath(); c.arc(0, H, 420 - i * 46 + 6 * Math.sin(t + i), -Math.PI / 2, 0); c.stroke(); c.beginPath(); c.arc(W, 0, 340 - i * 46 + 6 * Math.sin(t + i), Math.PI / 2, Math.PI); c.stroke(); });
    },
  },
  plano: {
    name: 'Plano técnico', p: ['#0b3a75', '#ffffff', '#9fe0ff', '#ffd166'], font: MONO, ink: 'thin', enter: 'fade', bg(c, t) {
      fill(c, '#0b3a75'); grid(c, 45, 'rgba(255,255,255,.06)', 1.5); grid(c, 180, 'rgba(255,255,255,.13)', 2); c.strokeStyle = '#ffffffaa'; c.lineWidth = 3; c.strokeRect(50, 50, W - 100, H - 100);
      c.save(); c.setLineDash([22, 14]); c.lineDashOffset = -t * 20; c.strokeStyle = '#9fe0ff66'; c.beginPath(); c.arc(540, 560, 330, 0, TAU); c.moveTo(540, 190); c.lineTo(540, 930); c.moveTo(170, 560); c.lineTo(910, 560); c.stroke(); c.restore();
    },
  },
  tresd: {
    name: 'Bloques 3D', p: ['#4527a0', '#ffffff', '#ffd54a', '#25104f'], ink: 'extrude', enter: 'flip', bg(c, t, s) {
      vgrad(c, [[0, '#6a3de8'], [1, '#2c1470']]); const r = rng(s), q = 74; for (let i = 0; i < 12; i++) { const x = r() * W, y = (i % 2 ? 1500 : 60) + r() * 360 + 14 * Math.sin(t * 1.2 + i), k = 0.5 + r() * 0.8, a = q * k; const f = (pts, col) => { c.fillStyle = col; c.beginPath(); pts.forEach(([u, v], j) => (j ? c.lineTo(x + u * a, y + v * a) : c.moveTo(x + u * a, y + v * a))); c.closePath(); c.fill(); }; c.globalAlpha = 0.55; f([[0, -1], [0.87, -0.5], [0, 0], [-0.87, -0.5]], '#b79bff'); f([[-0.87, -0.5], [0, 0], [0, 1], [-0.87, 0.5]], '#7a52e0'); f([[0.87, -0.5], [0, 0], [0, 1], [0.87, 0.5]], '#4b27a8'); } c.globalAlpha = 1;
    },
  },
  cristal: {
    name: 'Cristal', p: ['#0e1430', '#ffffff', '#8be9ff', '#ff7ac6'], ink: 'glow', enter: 'rise', bg(c, t) {
      vgrad(c, [[0, '#1a1f4d'], [1, '#0a0e24']]); blob(c, 260 + 90 * Math.sin(t * 0.5), 420, 560, '#7c5cffbb'); blob(c, 860 + 80 * Math.cos(t * 0.4), 820, 520, '#ff5fa2aa'); blob(c, 420, 1420 + 70 * Math.sin(t * 0.6), 620, '#19b5fe99');
      c.save(); c.beginPath(); c.roundRect(60, 190, W - 120, 1080, 70); const g = c.createLinearGradient(0, 190, W, 1270); g.addColorStop(0, 'rgba(255,255,255,.20)'); g.addColorStop(0.5, 'rgba(10,14,40,.28)'); g.addColorStop(1, 'rgba(255,255,255,.10)'); c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 3; c.stroke(); c.restore();
    },
  },
  espacio: {
    name: 'Espacio', p: ['#03040f', '#ffffff', '#ffb454', '#7aa2ff'], ink: 'glow', enter: 'zoom', bg(c, t, s) {
      vgrad(c, [[0, '#070a22'], [1, '#02030a']]); blob(c, 200, 1500, 700, '#5b3bd633'); blob(c, 900, 300, 600, '#1d6fd633'); stars(c, s, 150, t);
      c.strokeStyle = 'rgba(255,255,255,.14)'; c.lineWidth = 2; [[400, 0.5, 26, '#ff8f5a'], [480, -0.32, 38, '#7aa2ff'], [570, 0.22, 20, '#ffe08a']].forEach(([r, v, q, col], i) => { c.beginPath(); c.ellipse(540, 580, r, r * 0.92, 0, 0, TAU); c.stroke(); const a = t * v + i * 2.1, x = 540 + r * Math.cos(a), y = 580 + r * 0.92 * Math.sin(a); disc(c, x, y, q, col); disc(c, x + q * 0.3, y + q * 0.25, q * 0.75, 'rgba(0,0,0,.28)'); });
    },
  },
  microscopio: {
    name: 'Microscopio', p: ['#03161a', '#ffffff', '#7dffb2', '#4cc9f0'], ink: 'glow', enter: 'zoom', bg(c, t, s) {
      fill(c, '#020c0f'); c.save(); c.beginPath(); c.arc(540, 900, 860, 0, TAU); c.clip(); vgrad(c, [[0, '#0d4a4a'], [1, '#06282f']]); const r = rng(s); for (let i = 0; i < 22; i++) { const x = r() * W + 30 * Math.sin(t * 0.5 + i), y = r() * H + 26 * Math.cos(t * 0.4 + i * 2), q = 34 + r() * 80; c.globalAlpha = 0.28; c.fillStyle = i % 3 ? '#4cf0c0' : '#4cc9f0'; c.beginPath(); c.ellipse(x, y, q, q * (0.8 + 0.1 * Math.sin(t + i)), i, 0, TAU); c.fill(); c.globalAlpha = 0.5; disc(c, x + q * 0.15, y, q * 0.3, '#04343a'); } c.restore();
    },
  },
};
export const lookKeys = () => Object.keys(LOOKS);

// Relative luminance, to choose readable text over a painted button.
export function lum(hex) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
export const onColor = (hex) => (contrast(hex, '#111111') >= contrast(hex, '#ffffff') ? '#111111' : '#ffffff');

// The palette a frame is drawn with: the style's own, or the user's color theme.
export function resolve(look, theme) {
  const L = LOOKS[look] || LOOKS.limpio;
  if (!L.p) return { ...theme, light: false, panel: 'rgba(255,255,255,.07)', edge: 'rgba(255,255,255,.18)' };
  const [bg, text, accent, second] = L.p;
  const light = lum(text) < 0.3;
  return { name: L.name, bg, glow: second, glow2: second, accent, text, muted: text, light, own: true, panel: light ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.12)', edge: light ? 'rgba(0,0,0,.25)' : 'rgba(255,255,255,.3)' };
}

// How a scene comes in: returns alpha and applies the transform around the middle of the frame.
export function enterScene(ctx, kind, lt, cy = 700) {
  const p = Math.min(1, Math.max(0, lt / 0.5)), e = 1 - Math.pow(1 - p, 3), q = 1 - e;
  if (p >= 1 || !kind || kind === 'none') return 1;
  ctx.translate(W / 2, cy);
  let a = Math.min(1, p * 2.5);
  if (kind === 'zoom') ctx.scale(0.6 + 0.4 * e, 0.6 + 0.4 * e);
  else if (kind === 'pop') { const b = 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2); ctx.scale(Math.max(0.01, b), Math.max(0.01, b)); ctx.rotate(-0.08 * q); }
  else if (kind === 'slide') ctx.translate(-420 * q, 0);
  else if (kind === 'whip') { ctx.translate(900 * q, 0); ctx.transform(1, 0, -0.4 * q, 1, 0, 0); }
  else if (kind === 'rise') ctx.translate(0, 160 * q);
  else if (kind === 'drop') { ctx.translate(0, -500 * q); ctx.rotate(0.1 * q); }
  else if (kind === 'flip') ctx.scale(Math.max(0.02, Math.sin((p * Math.PI) / 2)), 1);
  else if (kind === 'flicker') a = p < 0.15 ? 0.9 : p < 0.3 ? 0.15 : p < 0.5 ? 0.8 : p < 0.62 ? 0.3 : 1;
  else if (kind === 'glitch') { ctx.translate(Math.floor(p * 8) % 2 ? 60 * q : -60 * q, 0); a = Math.floor(p * 10) % 3 === 1 ? 0.5 : 1; }
  else if (kind === 'steps') a = Math.ceil(p * 4) / 4;
  ctx.translate(-W / 2, -cy);
  return a;
}

// Paints one shape or line of text with the ink of the style. `draw(c)` must stroke/fill with the current colors;
// `set(color, extra)` sets them, where extra widens the line (outlines and tubes).
export function paintInk(ctx, ink, color, th, t, set, draw, { glow = true, text = false, k = 1 } = {}) {
  const boil = Math.floor(t * 6);
  const jig = (n) => [Math.sin(boil * 12.9 + n * 78.2) * 3 * k, Math.cos(boil * 39.3 + n * 11.1) * 3 * k];
  const at = (dx, dy, c, extra = 0, a = 1) => { ctx.save(); ctx.globalAlpha *= a; ctx.translate(dx, dy); set(c, extra); draw(ctx); ctx.restore(); };
  switch (ink) {
    case 'neon': {
      ctx.save(); ctx.shadowColor = color === '#ffffff' ? th.accent : color; ctx.shadowBlur = text ? 34 : 46; at(0, 0, color, text ? 0 : 5 * k); ctx.restore();
      return at(0, 0, '#ffffff', text ? 0 : -3 * k, text ? 0.72 : 0.95);
    }
    case 'chalk': [0, 1, 2].forEach((n) => at(...jig(n).map((v) => v * 0.5), color, -3 * k, n ? 0.45 : 0.8)); return undefined;
    case 'sketch': { at(...jig(1), color, -3 * k, 0.9); if (!text) at(...jig(2), color, -4 * k, 0.55); return undefined; }
    case 'crayon': [0, 1, 2, 3].forEach((n) => at(jig(n)[0], jig(n + 5)[1], color, n ? 1 * k : 4 * k, text ? (n ? 0.25 : 1) : 0.42)); return undefined;
    case 'sticker': { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.4)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 10; at(0, 0, '#ffffff', 24 * k); ctx.restore(); return at(0, 0, color, 4 * k); }
    case 'wash': { at(6 * k, 8 * k, color, 10 * k, 0.16); return at(0, 0, color, 0, 0.92); }
    case 'split': { at(-7 * k, 0, '#ff1f5a', 0, 0.75); at(7 * k, 0, '#00e5ff', 0, 0.75); return at(0, 0, color); }
    case 'outline': { at(9 * k, 11 * k, '#111111', 16 * k); at(0, 0, '#111111', 16 * k); return at(0, 0, color, 1 * k); }
    case 'extrude': { const n = text ? 10 : 12; for (let i = n; i > 0; i--) at(i * 1.6 * k, i * 2.2 * k, i === n ? '#00000066' : '#1c0b45', 4 * k); return at(0, 0, color, 4 * k); }
    case 'thin': return at(0, 0, color, text ? 0 : -3.5 * k);
    case 'flat': case 'pixel': return at(0, 0, color, text ? 0 : 3 * k);
    default: {
      ctx.save();
      if (glow) { ctx.shadowColor = color === '#ffffff' ? 'rgba(0,0,0,.6)' : color; ctx.shadowBlur = color === '#ffffff' ? 12 : 28; }
      at(0, 0, color); ctx.restore(); return undefined;
    }
  }
}
