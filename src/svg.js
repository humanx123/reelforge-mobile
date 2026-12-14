// A small, safe SVG painter. It reads flat drawings (the app's own and the ones a model writes) into a list of shapes
// and paints them on a canvas. Only shapes, colours and transforms exist here: scripts, links, images and styles are
// ignored, so nothing in a drawing can run or load anything. The parser is pure, so it is tested without a browser.
const NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const nums = (s) => (String(s || '').match(NUM) || []).map(Number).filter(Number.isFinite);
const clampN = (x, a, b) => Math.max(a, Math.min(b, x));
export const MAX_SVG = 9000, MAX_SHAPES = 160;

// [a b c d e f], the same order canvas uses.
const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export function matrix(s) {
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, fn, args] of String(s || '').matchAll(/(translate|rotate|scale|matrix)\s*\(([^)]*)\)/g)) {
    const a = nums(args);
    if (fn === 'translate') m = mul(m, [1, 0, 0, 1, a[0] || 0, a[1] || 0]);
    else if (fn === 'scale') m = mul(m, [a[0] ?? 1, 0, 0, a[1] ?? a[0] ?? 1, 0, 0]);
    else if (fn === 'matrix' && a.length === 6) m = mul(m, a);
    else if (fn === 'rotate') {
      const r = ((a[0] || 0) * Math.PI) / 180, c = Math.cos(r), i = Math.sin(r), x = a[1] || 0, y = a[2] || 0;
      m = mul(mul(mul(m, [1, 0, 0, 1, x, y]), [c, i, -i, c, 0, 0]), [1, 0, 0, 1, -x, -y]);
    }
  }
  return m;
}
const COLOR = /^(#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d.,%\s/]+\)|hsla?\([\d.,%\s/deg]+\))$/i;
const color = (v, was) => { const s = String(v ?? '').trim(); if (!s) return was; if (s === 'none' || s === 'transparent') return ''; return COLOR.test(s) ? s : was || '#cbd5e1'; };

function dOf(tag, a) {
  const n = (k) => nums(a[k])[0] || 0;
  if (tag === 'path') return /^[\sMLHVCSQTAZ\d.,+\-e]*$/i.test(a.d || '') ? a.d : '';
  if (tag === 'circle' || tag === 'ellipse') {
    const x = n('cx'), y = n('cy'), rx = tag === 'circle' ? n('r') : n('rx'), ry = tag === 'circle' ? rx : n('ry');
    return rx > 0 && ry > 0 ? `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z` : '';
  }
  if (tag === 'rect') {
    const x = n('x'), y = n('y'), w = n('width'), h = n('height'), r = Math.max(0, Math.min(n('rx') || n('ry'), w / 2, h / 2));
    if (!(w > 0 && h > 0)) return '';
    return r ? `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z` : `M${x} ${y}h${w}v${h}h${-w}Z`;
  }
  if (tag === 'line') return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
  const p = nums(a.points);
  return p.length >= 4 ? `M${p.slice(0, p.length - (p.length % 2)).join(' ')}${tag === 'polygon' ? 'Z' : ''}` : '';
}

/** Flat list of shapes: {d, m, fill, stroke, w, cap, join, dash, o} or {text, …}. */
export function parseSvg(src) {
  const out = [], root = { fill: '#000', stroke: '', w: 1, cap: 'butt', join: 'miter', dash: [], o: 1, m: [1, 0, 0, 1, 0, 0], size: 40, anchor: 'start' };
  const stack = [root];
  let skip = 0, text = null;
  for (const [all, close, tag0, body, self, chars] of String(src || '').slice(0, 60000).matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>|([^<]+)/g)) {
    if (chars !== undefined) { if (text && !skip) text.text += chars; continue; }
    const tag = tag0.toLowerCase();
    if (['script', 'style', 'defs', 'foreignobject', 'image', 'use', 'clippath', 'mask', 'title', 'desc', 'animate', 'animatetransform'].includes(tag)) { if (!self && !all.endsWith('/>')) skip = Math.max(0, skip + (close ? -1 : 1)); continue; }
    if (skip) continue;
    if (close) { if (tag === 'text') text = null; if ((tag === 'g' || tag === 'svg') && stack.length > 1) stack.pop(); continue; }
    const a = {};
    for (const [, k, q1, q2, q3] of body.matchAll(/([^\s=>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) a[k.toLowerCase()] = q1 ?? q2 ?? q3;
    for (const [, k, v] of String(a.style || '').matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) a[k] ??= v.trim();
    const up = stack[stack.length - 1], one = (k, was) => (a[k] === undefined ? was : nums(a[k])[0] ?? was);
    const s = {
      fill: color(a.fill, up.fill), stroke: color(a.stroke, up.stroke), w: clampN(one('stroke-width', up.w), 0, 200),
      cap: ['round', 'square', 'butt'].includes(a['stroke-linecap']) ? a['stroke-linecap'] : up.cap, join: ['round', 'bevel', 'miter'].includes(a['stroke-linejoin']) ? a['stroke-linejoin'] : up.join,
      dash: a['stroke-dasharray'] === undefined ? up.dash : nums(a['stroke-dasharray']).filter((x) => x >= 0).slice(0, 6), o: up.o * clampN(one('opacity', 1), 0, 1),
      m: a.transform ? mul(up.m, matrix(a.transform)) : up.m, size: clampN(one('font-size', up.size), 6, 400), anchor: a['text-anchor'] || up.anchor,
    };
    if (tag === 'g' || tag === 'svg') { if (!self) stack.push(s); continue; }
    if (out.length >= MAX_SHAPES) continue;
    if (tag === 'text') { text = { ...s, x: one('x', 0), y: one('y', 0), text: '' }; out.push(text); if (self) text = null; continue; }
    if (!['path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon'].includes(tag)) continue;
    const fo = clampN(one('fill-opacity', 1), 0, 1), so = clampN(one('stroke-opacity', 1), 0, 1), d = dOf(tag, a);
    if (d) out.push({ ...s, d, fill: tag === 'line' ? '' : s.fill, fo, so });
  }
  return out.filter((x) => x.d || x.text?.trim());
}

// What a model drew is only used when it is a real drawing: enough shapes, inside the box and not one flat colour.
export function goodSvg(src) {
  if (typeof src !== 'string' || src.length < 60 || src.length > MAX_SVG) return false;
  const list = parseSvg(src).filter((x) => x.d);
  if (list.length < 3 || new Set(list.flatMap((x) => [x.fill, x.stroke]).filter(Boolean)).size < 2) return false;
  const far = list.filter((x) => nums(x.d.match(/^M[^a-z]*/i)?.[0]).some((n) => Math.abs(n) > 420));
  return far.length <= list.length * 0.2;
}

const cache = new Map();
export function paintSvg(ctx, src, font = 'sans-serif') {
  let list = cache.get(src);
  if (!list) {
    list = parseSvg(src).map((x) => ({ ...x, path: x.d ? new Path2D(x.d) : null }));
    if (cache.size > 400) cache.clear();
    cache.set(src, list);
  }
  for (const x of list) {
    ctx.save();
    ctx.transform(...x.m);
    const o = ctx.globalAlpha * x.o;
    if (x.path) {
      if (x.fill) { ctx.globalAlpha = o * x.fo; ctx.fillStyle = x.fill; ctx.fill(x.path); }
      if (x.stroke && x.w) { ctx.globalAlpha = o * x.so; ctx.strokeStyle = x.stroke; ctx.lineWidth = x.w; ctx.lineCap = x.cap; ctx.lineJoin = x.join; ctx.setLineDash(x.dash); ctx.stroke(x.path); }
    } else {
      ctx.globalAlpha = o; ctx.fillStyle = x.fill || '#fff'; ctx.font = `900 ${x.size}px ${font}`; ctx.textBaseline = 'alphabetic';
      ctx.textAlign = { middle: 'center', end: 'right' }[x.anchor] || 'left'; ctx.fillText(x.text.trim(), x.x, x.y);
    }
    ctx.restore();
  }
}
