// How the «Ilustrado» reels are planned with the user's own engine. A strong example and a fixed set of templates teach the
// model what a good scene is; the code measures the answer and asks again only for the scenes that came out weak.
import { complete, askJson, solo, POWERS } from './llm.js';
import { skillBlock } from './skills.js';
import { PROP_NAMES, PALETTES, PROPS, findProp } from './props.js';
import { TEMPLATES, templateHelp, cleanArt, cleanDraws, autoArt, critique, saidNumbers } from './illus.js';
import { ANIMS, cleanOptions } from './options.js';

// Kinds of scene that fit what the person chose under «Tipos de animación».
const BY_ANIM = { personajes: ['contra', 'choque', 'escudo', 'rodea', 'entra', 'globo'], transforma: ['cambio', 'choque', 'entra'], movimiento: ['solo', 'entra', 'tiempo', 'rodea', 'lupa'], datos: ['conteo', 'numero', 'barras'], pasos: ['pasos', 'lista', 'tiempo'] };

const EXAMPLE = `Ejemplo de calidad (tema: terapia génica para la sordera). Frases → escenas:
1. "Nacieron sordos. Una inyección les permitió oír." → {"head":"Nacieron sordos. *Ahora oyen*","t":"cambio","a":"persona_seria","b":"persona","ta":"no oía","tb":"1 inyección","keyword":"sordos"}
2. "Un gen dañado cortaba la señal entre el oído y el cerebro." → {"head":"La señal *no llegaba*","t":"contra","a":"oido","b":"cerebro","sign":"x","tb":"gen dañado","keyword":"gen dañado"}
3. "Un virus modificado llevó la copia correcta hasta dentro del oído." → {"head":"Un virus *mensajero*","t":"entra","a":"virus_bueno","b":"oido","ta":"gen sano","tb":"copia correcta","keyword":"copia correcta"}
4. "De seis niños tratados, cinco recuperaron audición." → {"head":"*5 de 6* niños","t":"conteo","a":"persona","n":6,"m":5,"keyword":"cinco"}
5. "Solo sirve para esta sordera, y el ensayo es pequeño." → {"head":"Una llave, *una cerradura*","t":"contra","a":"llave","b":"candado","sign":"=","keyword":"Solo"}
Por qué funciona: cada dibujo ACTÚA la frase, el titular agrega una idea en vez de repetirla, y ninguna escena se parece a la anterior.`;

const fields = `Campos de cada escena:
- "head": titular de 2 a 5 palabras. Pon *entre asteriscos* la parte fuerte. No copies la frase.
- "t": plantilla. "a" y "b": nombres de dibujos. El resto, sólo lo que pida la plantilla.
- "ta", "tb": etiquetas de máximo 3 palabras. "keyword": 1 a 3 palabras LITERALES de la frase.`;

export function illusPrompt(p, s, list) {
  const o = cleanOptions(p.opts), like = [...new Set(o.anims.flatMap((k) => BY_ANIM[k] || []))];
  return `Eres director de arte de animaciones cortas de ${s.niche || 'divulgación'}. Para cada frase del guion decide UNA metáfora visual clara que se entienda sin sonido. La app dibuja y anima; tú eliges qué se ve.

Título: ${p.title}
Frases (la 1 es el gancho; la última es el cierre y lleva su propia tarjeta):
${list.map((x, i) => `${i + 1}. ${x}`).join('\n')}

Plantillas ("t"):
${templateHelp()}

Dibujos disponibles: ${PROP_NAMES.join(', ')}.
Si la idea pide algo que no está en la lista, invéntale un nombre corto, úsalo en la escena y descríbelo en "nuevos" (máximo 3, sólo si de verdad hace falta).

${fields}

${EXAMPLE}
${skillBlock(s, 'escenas')}${like.length ? `\nEl usuario eligió animaciones de: ${o.anims.map((k) => ANIMS[k].name.toLowerCase()).join(', ')}. Usa sobre todo estas plantillas: ${like.join(', ')}.\n` : ''}
Reglas:
- Nunca repitas plantilla en dos escenas seguidas ni el mismo par de dibujos.
- La escena 1 debe detener el dedo: lo más sorprendente del tema, en grande.
- Números sólo si la frase los dice. No inventes cifras.
- Usa el dibujo que nombra la frase; si es abstracta, usa una metáfora concreta (llave y candado, balanza, reloj, foco).
- "pal" (colores de todo el video) según el tema: ${Object.entries(PALETTES).map(([k, v]) => `${k} (${v.name})`).join(', ')}.

Responde SOLO con JSON: {"pal":"…","nuevos":[{"name":"…","what":"qué se ve, en una frase"}],"scenes":[${list.length} escenas en orden]}`;
}

export const drawPrompt = (name, what) => `Dibuja "${name}" como ilustración plana y amable para una animación infantil-científica: formas grandes, redondeadas, sin degradados ni texto.
${what ? `Debe verse: ${what}\n` : ''}
Reglas técnicas:
- Sólo elementos <g>, <path>, <circle>, <ellipse> y <rect> con fill, stroke, stroke-width y stroke-linecap.
- El centro del dibujo es 0,0 y todo cabe entre -165 y 165 en ambos ejes. Debe llenar ese espacio.
- De 8 a 30 formas, 3 a 6 colores vivos que resalten sobre fondo oscuro, con una sombra y un brillo simples.

Así se ve el estilo (una lupa y un cerebro):
${PROPS.lupa}
${PROPS.cerebro}

Responde SOLO con el SVG, empezando en <svg viewBox="-170 -170 340 340">.`;

export const fixPrompt = (p, list, scenes, bad, s) => `Estas escenas de una animación corta necesitan corrección. Reescribe SÓLO las indicadas, con una metáfora visual más clara.

Guion:
${list.map((x, i) => `${i + 1}. ${x}`).join('\n')}

Escenas actuales: ${JSON.stringify(scenes.map((x, i) => ({ n: i + 1, ...x })))}

Problemas:
${bad.map((x) => `- Escena ${x.i + 1}: ${x.why}.`).join('\n')}

Plantillas:
${templateHelp()}
Dibujos disponibles: ${PROP_NAMES.join(', ')}.

${fields}
${skillBlock(s, 'escenas')}
Números sólo si la frase los dice. Responde SOLO con JSON: {"scenes":[{"n": número de escena, …}]}`;

const NEW_DRAWS = { rapida: 0, alta: 2, maxima: 4 };
const key = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 24);

// Asks for the drawings the library does not have. A drawing that is not good enough is simply left out.
async function drawMissing(cfg, raw, scenes, opts) {
  const told = new Map((Array.isArray(raw.nuevos) ? raw.nuevos : []).map((x) => [key(x?.name), String(x?.what || '').slice(0, 200)]));
  const used = scenes.flatMap((x) => [x?.a, x?.b, ...(Array.isArray(x?.items) ? x.items.map((y) => y?.d) : [])]).filter((x) => typeof x === 'string').map(key).filter((x) => x && !findProp(x));
  const want = [...new Set([...used, ...[...told.keys()].filter((k) => used.includes(k))])].slice(0, NEW_DRAWS[cfg.power] ?? 2), out = {};
  for (const name of want) {
    opts.log(`Dibujando «${name.replace(/_/g, ' ')}»…`);
    try {
      const text = await complete(cfg, drawPrompt(name.replace(/_/g, ' '), told.get(name)), { ...opts, temperature: 0.6 });
      const svg = text.match(/<svg[\s\S]*<\/svg>/i)?.[0] || text.match(/<g[\s\S]*<\/g>/i)?.[0] || '';
      Object.assign(out, cleanDraws({ [name]: svg }));
    } catch (e) { if (opts.signal?.aborted) throw e; opts.log(`Dibujo omitido: ${e.message}`); }
  }
  return out;
}

/** Returns { board, draws, pal }. `base` gives each scene its common fields (text, keyword…). */
export async function planArt(cfg, p, list, base, { log = () => {}, signal } = {}) {
  const opts = { log, signal }, said = saidNumbers(list.join(' ')), last = list.length - 1;
  log('Imaginando cada escena…');
  const raw = await askJson(cfg, illusPrompt(p, cfg, list), opts);
  cfg = solo(cfg); // drawings and corrections: one strong model is enough
  let scenes = (Array.isArray(raw.scenes) ? raw.scenes : []).slice(0, list.length).map((x) => (x && typeof x === 'object' ? { ...x, ...(x.art || {}) } : {}));
  while (scenes.length < list.length) scenes.push({});
  let draws = (NEW_DRAWS[cfg.power] ?? 2) ? await drawMissing(cfg, raw, scenes, opts) : {};
  const build = (src) => base(src).map((sc, i) => {
    // Unknown names find the drawing made for them.
    const named = (x) => (typeof x === 'string' && draws[key(x)] ? `#${key(x)}` : x), x = src[i];
    const art = i === last ? null : cleanArt({ ...x, a: named(x.a), b: named(x.b), items: Array.isArray(x.items) ? x.items.map((y) => ({ ...y, d: named(y?.d) })) : x.items }, sc, said, draws);
    return { ...sc, art: art || autoArt(sc, i, list.length) };
  });
  let board = build(scenes), bad = critique(board, scenes);
  for (let i = 0; i < (POWERS[cfg.power]?.reviews ?? 1) && bad.length; i++) {
    log(`Mejorando ${new Set(bad.map((x) => x.i)).size} escenas…`);
    try {
      const fix = await askJson(cfg, fixPrompt(p, list, scenes, bad, cfg), opts), ask = new Set(bad.map((x) => x.i)), next = [...scenes];
      for (const x of Array.isArray(fix.scenes) ? fix.scenes : []) { const n = Number(x?.n) - 1; if (ask.has(n)) next[n] = x; }
      const b2 = build(next), bad2 = critique(b2, next);
      if (bad2.length < bad.length) { scenes = next; board = b2; bad = bad2; }
    } catch (e) { if (signal?.aborted) throw e; log(`Corrección omitida: ${e.message}`); }
  }
  // Whatever is still repeated changes place by code.
  for (let i = 1; i < last; i++) { const a = board[i].art, b = board[i - 1].art; if (a.t === b.t && a.b && ['contra', 'entra', 'rodea', 'lupa'].includes(a.t)) a.t = ['contra', 'entra', 'rodea', 'lupa'].find((t) => t !== b.t && t !== board[i + 1]?.art?.t); }
  const kept = new Set(JSON.stringify(board).match(/#[a-z0-9_]+/g) || []);
  draws = Object.fromEntries(Object.entries(draws).filter(([k]) => kept.has(`#${k}`)));
  return { board, draws, pal: Object.hasOwn(PALETTES, raw.pal || '') ? raw.pal : '' };
}

/** New ideas for some scenes of a planned reel. Returns { arts: {index: plan}, draws } */
export async function reimagine(cfg, p, list, idx, { log = () => {}, signal, why = 'quien hace el video quiere otra idea, distinta de la actual' } = {}) {
  const opts = { log, signal }, said = saidNumbers(list.join(' ')), now = p.board.map((x) => ({ ...(x.art || {}), keyword: x.keyword }));
  const raw = await askJson(cfg, fixPrompt(p, list, now, idx.map((i) => ({ i, why })), cfg), opts), got = list.map(() => ({})), arts = {};
  cfg = solo(cfg);
  for (const [j, x] of (Array.isArray(raw.scenes) ? raw.scenes : []).entries()) { const n = Number(x?.n) - 1, i = idx.includes(n) ? n : idx[j]; if (i !== undefined) got[i] = { ...x, ...(x?.art || {}) }; }
  const draws = { ...(p.draws || {}), ...((NEW_DRAWS[cfg.power] ?? 2) ? await drawMissing(cfg, raw, idx.map((i) => got[i]), opts) : {}) };
  const named = (x) => (typeof x === 'string' && draws[key(x)] ? `#${key(x)}` : x);
  for (const i of idx) {
    const x = got[i], art = cleanArt({ ...x, a: named(x.a), b: named(x.b), items: Array.isArray(x.items) ? x.items.map((y) => ({ ...y, d: named(y?.d) })) : x.items }, p.board[i], said, draws);
    if (art && x.t) arts[i] = art;
  }
  if (!Object.keys(arts).length) throw new Error('La IA no dio una idea que se pueda dibujar. Intenta otra vez.');
  return { arts, draws };
}

/** One new drawing for this reel. Returns { name, svg }. */
export async function drawOne(cfg, what, { log = () => {}, signal } = {}) {
  const name = key(what).split('_').slice(0, 3).join('_') || 'dibujo';
  for (let i = 0; i < 2; i++) {
    log(i ? 'Dibujando otra vez…' : 'Dibujando…');
    const text = await complete(cfg, drawPrompt(name.replace(/_/g, ' '), String(what).slice(0, 200)), { log, signal, temperature: 0.6 });
    const svg = cleanDraws({ [name]: text.match(/<svg[\s\S]*<\/svg>/i)?.[0] || '' })[name];
    if (svg) return { name, svg };
  }
  throw new Error('El modelo no logró un dibujo usable. Descríbelo con otras palabras o conecta un modelo más fuerte.');
}
