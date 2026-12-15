// What to say and what to show. The AI writes the script and plans one scene per phrase as a small JSON
// storyboard (free models do this well); the app's renderer draws it with a fixed, polished kit.
import { ICON_NAMES } from './icons.js';
import { skillBlock, isOn } from './skills.js';
import { askJson, POWERS, solo, strongest } from './llm.js';
import { planArt, reimagine, drawOne } from './artist.js';
import { LEAD, validMarks } from './sync.js';
import { PLACES, ACTIONS, SHOTS, CUTS, PAIRS, varied } from './director.js';
import { LOOKS } from './looks.js';
import { cleanOptions, budget, offBy, scriptBlock, lookBlock, boardBlock, fit } from './options.js';

export const KINDS = ['hook', 'stat', 'icon', 'compare', 'list', 'warning', 'process', 'cta'];
/** What each scene shows. «Animación» is the reel's own motion; the rest are full-screen formats that work in any style. */
export const SHOWS = {
  anim: 'Animación', titular: 'Titular grande', palabras: 'Palabra por palabra', cifra: 'Cifra gigante', pregunta: 'Pregunta',
  cita: 'Cita de la fuente', foto: 'Foto a pantalla completa', dato: 'Tarjeta de dato', pausa: 'Pausa con color',
};
export const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();

export const splitScript = (script) => String(script || '').split(/\r?\n|(?<=[.!?])\s+/).map((l) => l.trim()).filter(Boolean);
export const phrases = (p) => [p.hook, ...splitScript(p.script), p.cta].map((x) => String(x || '').trim()).filter(Boolean);
const wordsOf = (s) => String(s).split(/\s+/).filter(Boolean).length;

// When each phrase is on screen. With a recorded voice the phrases share its length by word count;
// without one they follow a natural speaking pace (about 2.7 words per second).
// `p.marks` (a voice recorded over the video, or the times ElevenLabs returns) puts each scene exactly on its phrase.
export function phraseTimes(p, voiceDuration = 0, opts = {}) {
  const base = naturalTimes(p, voiceDuration, opts);
  const fixed = (p.board || []).map((s) => secsOf(s));
  if (!fixed.some(Boolean)) return base;
  // A scene with its own seconds lasts that long. With a voice it never cuts the phrase short: the voice of that phrase
  // plays at the start of its scene (vs–ve say which part of the recording) and the rest of the scene is silent.
  let t = LEAD;
  return base.map((x, i) => {
    const nat = x.end - x.start, d = fixed[i] ? (voiceDuration ? Math.max(fixed[i], nat) : fixed[i]) : nat;
    const r = { text: x.text, start: t, end: t + d, ...(voiceDuration && { vs: x.start - LEAD, ve: x.end - LEAD }) };
    t += d;
    return r;
  });
}
/** Seconds a scene asked for by hand (0 = it follows its text). */
export const secsOf = (s) => { const n = Number(s?.secs); return Number.isFinite(n) && n >= 1 ? Math.min(30, Math.round(n * 2) / 2) : 0; };
/** Where the recorded voice should be at second `t` of the video, or null while it is silent. */
export function voiceAt(times, t, voiceDuration) {
  if (!times.some((x) => x.vs != null)) return t >= LEAD && t < LEAD + voiceDuration ? t - LEAD : null;
  const x = times.find((y) => t >= y.start && t < y.end);
  if (!x || x.vs == null) return null;
  const off = x.vs + (t - x.start);
  return off < x.ve ? off : null;
}
function naturalTimes(p, voiceDuration = 0, { pace = 2.7 } = {}) {
  const list = phrases(p);
  if (voiceDuration && validMarks(p.marks, list.length, voiceDuration)) {
    return list.map((text, i) => ({ text, start: LEAD + p.marks[i], end: LEAD + (p.marks[i + 1] ?? voiceDuration) }));
  }
  const w = list.map((x) => Math.max(2, wordsOf(x)));
  const total = w.reduce((a, b) => a + b, 0);
  const speech = voiceDuration > 2 ? voiceDuration - 0.4 : total / pace;
  let t = LEAD;
  return list.map((text, i) => {
    const d = (w[i] / total) * speech;
    const r = { text, start: t, end: t + d };
    t += d;
    return r;
  });
}
export const videoLength = (times) => (times.length ? times[times.length - 1].end + 1.6 : 6);

// ── prompts ──
// What separates a script people finish from one they skip, with one real example.
const QUALITY = `
Así suena un guion bueno (es sólo un ejemplo de calidad, no copies el tema):
Gancho: "Nacieron sordos. Una inyección les permitió oír."
Cuerpo: "Un gen dañado cortaba la señal entre el oído y el cerebro." / "Un virus modificado llevó la copia correcta hasta dentro del oído." / "De seis niños tratados, cinco recuperaron audición." / "Solo sirve para esta sordera genética, y el ensayo es pequeño."
- El gancho es un hecho concreto y sorprendente. Nada de "¿Sabías que…?", "Hoy te cuento" ni "Increíble".
- Cada frase cuenta UNA cosa que se puede dibujar: alguien o algo hace algo. Sujetos concretos y verbos de acción.
- Cada frase abre la pregunta que responde la siguiente. Palabras de la vida diaria; si usas un término técnico, explícalo ahí mismo.
- La última frase del cuerpo dice el límite o lo que falta saber. No exageres ni inventes cifras, nombres o estudios.
`;

// Weak spots the app can see by itself, so a correction is asked only when it is needed.
const CLICHE = /^¿?\s*(sabias que|hoy te|te has preguntado|en este video|prepárate|preparate|increible|imagina que)/;
const HYPE = /\b(revolucionari[oa]|alucinante|te volara la cabeza|no lo vas a creer|cambiara todo|milagros[oa])\b/;
const plainText = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export function scriptIssues(p) {
  const bad = [], list = splitScript(p.script);
  if (CLICHE.test(plainText(p.hook))) bad.push('El gancho empieza con una fórmula gastada: di el hecho más sorprendente directamente.');
  if (wordsOf(p.hook) > 16) bad.push(`El gancho tiene ${wordsOf(p.hook)} palabras: usa 12 o menos.`);
  const long = list.filter((x) => wordsOf(x) > 24);
  if (long.length) bad.push(`${long.length === 1 ? 'Una frase pasa' : `${long.length} frases pasan`} de 24 palabras: divídelas.`);
  if (HYPE.test(plainText([p.hook, p.script].join(' ')))) bad.push('Hay exageraciones: cámbialas por el dato concreto.');
  const first = list.map((x) => plainText(x).split(/\s+/)[0]), rep = first.find((x, i) => x && x === first[i - 1] && x === first[i - 2]);
  if (rep) bad.push(`Tres frases seguidas empiezan con «${rep}»: varía el arranque.`);
  return bad;
}
export const polishPrompt = (p, s, bad, options, source) => `Corrige este guion de video corto. Problemas encontrados:
${bad.map((x) => `- ${x}`).join('\n')}

${source ? `Fuente o notas del usuario (respétalas):\n${source}\n` : ''}${scriptBlock(options)}${QUALITY}
Guion actual: ${JSON.stringify({ title: p.title, hook: p.hook, script: p.script, cta: p.cta })}
Conserva el tema, los datos y el idioma. Responde SOLO con JSON: {"title": "", "hook": "", "script": "una frase por línea", "cta": ""}`;

// More narration for a script that already exists: the new lines say where they go.
export const MORE = {
  contexto: 'contexto y explicación: por qué pasa, cómo funciona, qué significa para quien lo ve',
  dialogo: 'diálogo: preguntas que haría quien mira y respuestas cortas, escritas como raya de diálogo («—¿Y duele? —No.»), una intervención por línea',
  ejemplo: 'un ejemplo o comparación de la vida diaria que aclare la idea',
  datos: 'detalles de los datos que ya están en la fuente o en el guion; si no hay más datos, explica los que hay',
};
export const morePrompt = (p, s, kind, n) => `Amplía la narración de este video corto con ${n} ${n === 1 ? 'frase nueva' : 'frases nuevas'} de ${MORE[kind] || MORE.contexto}.
Idioma: ${s.lang === 'en' ? 'inglés' : 'español'}. Título: ${p.title}
${p.source ? `Fuente o notas del usuario (respétalas):\n${p.source}\n` : ''}Guion numerado:
${splitScript(p.script).map((x, i) => `${i + 1}. ${x}`).join('\n')}
${skillBlock(s, 'guion')}
Reglas: cada frase de 6 a 18 palabras, tono de plática, sin repetir lo ya dicho. No inventes cifras, nombres ni estudios. Deben leerse con naturalidad entre las frases que las rodean.
Responde SOLO con JSON: {"lines": [{"after": número de la frase tras la que va (0 = al inicio), "text": "…"}]}`;

export function scriptPrompt(topic, s, { source = '', options } = {}) {
  const b = budget(options);
  return `Eres guionista de un canal de ${s.niche || 'divulgación'} en YouTube Shorts, Instagram Reels y TikTok. Escribe en ${s.lang === 'en' ? 'inglés' : 'español'} el guion de un video vertical.

Tema: ${topic}
${source ? `Fuente o notas del usuario (respétalas):\n${source}\n` : ''}${skillBlock(s, 'guion')}${skillBlock(s, 'hook')}${scriptBlock(options)}${QUALITY}
Responde SOLO con JSON:
{"title": "título interno, máx. 60 caracteres",
 "hook": "primera frase, el gancho",
 "script": "el cuerpo: ${b.body} ${b.body === 1 ? 'frase' : 'frases, cada una en su propia línea'}",
 "cta": "última frase: una pregunta o invitación corta, máx. ${b.cta} palabras"${lookBlock(options)}}`;
}

// The models count badly, so the app measures the script and asks for exactly the missing or extra words.
export function lengthPrompt(p, s, options, source = '') {
  const b = budget(options), n = phrases(p).reduce((a, x) => a + wordsOf(x), 0), more = n < b.words;
  return `Este guion de video corto debe durar ${b.seconds} segundos y ${more ? 'se queda corto' : 'se pasa'}: tiene ${n} palabras y necesita entre ${b.min} y ${b.max}.
${more ? `Agrega unas ${b.words - n} palabras con explicación, contexto o consecuencias que ya estén en el tema o en la fuente. No inventes cifras ni estudios.` : `Quita unas ${n - b.words} palabras: elimina lo menos importante sin perder el dato central ni el sentido.`}
Mantén el gancho, el tema y el idioma. El cuerpo queda en ${b.body} ${b.body === 1 ? 'frase' : 'frases'} de unas ${b.per} palabras.
${source ? `Fuente o notas del usuario (respétalas):\n${source}\n` : ''}${scriptBlock(options)}
Guion actual: ${JSON.stringify({ title: p.title, hook: p.hook, script: p.script, cta: p.cta })}

Responde SOLO con JSON: {"title": "", "hook": "", "script": "una frase por línea", "cta": ""}`;
}

export function hooksPrompt(p, s, n) {
  return `Escribe ${n} ganchos alternativos para este video corto. Cada uno es una primera frase distinta.
Título: ${p.title}
Gancho actual: ${p.hook}
Guion: ${p.script}
${skillBlock(s, 'hook')}
Responde SOLO con JSON: {"hooks": [{"text": "…", "trigger": "curiosidad|contradicción|especificidad|pregunta|negación|historia|riesgo"}]}`;
}

export function storyboardPrompt(p, s) {
  const list = phrases(p);
  return `Eres director de arte de un canal de ${s.niche || 'divulgación'} en Shorts. Dirige un video vertical: una escena por frase. La app tiene un escenario 3D con cámara; tú eliges qué se ve, dónde ocurre, qué hace el personaje y desde qué ángulo se filma.

Título: ${p.title}
Frases (la 1 es el gancho y la última el cierre):
${list.map((x, i) => `${i + 1}. ${x}`).join('\n')}

Tipos ("kind"):
- "hook": frase 1. Palabra clave enorme + ilustración.
- "stat": hay un número en la frase. "value" = el número tal cual ("100%", "3 de 4", "2×"), "label" = qué mide (máx. 4 palabras).
- "icon": una idea concreta con un icono.
- "compare": contrasta dos cosas. "a" y "b" = {"label": máx. 3 palabras, "icon", "level": 0-100}.
- "list": enumera 2 o 3 cosas. "items" = [{"label": máx. 3 palabras, "icon"}].
- "warning": riesgo o aviso.
- "process": causa → efecto o pasos. "items" = 3 pasos [{"label", "icon"}].
- "cta": la última frase.

Dirección de cada escena:
- "place" (dónde ocurre): ${Object.keys(PLACES).join(', ')}.
- "action" (qué le pasa al icono principal): ${Object.entries(ACTIONS).map(([k, v]) => `${k} = ${v.toLowerCase()}`).join('; ')}.
- "icon2": segundo personaje. Obligatorio con ${PAIRS.join(', ')}.
- "shots": 2 o 3 tomas distintas en orden: ${Object.entries(SHOTS).map(([k, v]) => `${k} = ${v.toLowerCase()}`).join('; ')}.
- "cut" (cómo entra la escena): ${Object.keys(CUTS).join(', ')}.

Iconos válidos: ${ICON_NAMES.join(', ')}.
${skillBlock(s, 'escenas')}${boardBlock(p.opts)}
Reglas: "keyword" = 1 a 3 palabras LITERALES de la frase; "headline" máx. 4 palabras; "mood" = "alerta", "asombro", "calma" o "positivo".${s.power === 'maxima' ? '\nBusca la metáfora visual más clara y memorable de cada frase.' : ''}

Responde SOLO con JSON: {"scenes": [{"kind","keyword","headline","icon","value","label","a","b","items","mood","place","action","icon2","shots","cut"}, …]} con exactamente ${list.length} escenas.`;
}

export function reviewPrompt(p, s, board) {
  const list = phrases(p);
  return `Revisa como director creativo exigente este storyboard de un Short. Corrige escenas repetitivas (mismo lugar, acción o toma que la anterior), acciones que no cuentan lo que dice la frase, iconos que no corresponden, keywords que no son literales, cifras inventadas y titulares flojos (máx. 4 palabras). Mantén ${list.length} escenas y el formato.
Frases:
${list.map((x, i) => `${i + 1}. ${x}`).join('\n')}
Iconos válidos: ${ICON_NAMES.join(', ')}.
${skillBlock(s, 'escenas')}${boardBlock(p.opts)}
Storyboard: ${JSON.stringify({ scenes: board })}
Responde SOLO con el JSON corregido: {"scenes": [...]}`;
}

export function publishPrompt(p, s) {
  return `Escribe los textos para publicar este video corto en cada red.
Título: ${p.title}
Guion completo: ${phrases(p).join(' ')}
Cuenta: ${s.handle || '(sin cuenta)'}
${skillBlock(s, 'publicar')}
Responde SOLO con JSON:
{"youtube": {"title": "", "description": "", "hashtags": []},
 "instagram": {"caption": "", "hashtags": []},
 "tiktok": {"caption": "", "hashtags": []},
 "facebook": {"title": "", "caption": "", "hashtags": []}${isOn(s, 'cta-comunidad') ? ',\n "pinned": "comentario fijado"' : ''}}`;
}

// Phrases that are heard but not written on screen. Kept by their words, so moving a line keeps its choice.
export const isHidden = (p, text) => !!p.hidden?.length && p.hidden.includes(norm(text));
export function setHidden(p, text, on) {
  const k = norm(text), list = new Set(p.hidden || []);
  if (on) list.add(k); else list.delete(k);
  const alive = new Set(phrases(p).map(norm));
  p.hidden = [...list].filter((x) => alive.has(x));
  if (!p.hidden.length) delete p.hidden;
  p.board?.forEach((sc) => { if (isHidden(p, sc.text)) sc.mute = true; else delete sc.mute; });
}

// ── storyboard cleanup ──
const pickIcon = (name, text) => {
  const n = String(name || '').trim();
  if (ICON_NAMES.includes(n)) return n;
  const t = norm(`${n} ${text}`);
  const guess = [['virus', /virus|infecc|sarampion|gripe/], ['bacteria', /bacteri|microb/], ['brain', /cerebr|neuron|mente/], ['heart', /corazon|cardi|sangre/],
    ['gut', /intestin|digest/], ['dna', /adn|gen|dna/], ['pill', /medic|pastill|farmac/], ['bottle', /plastic|botell/], ['male', /testic|esperm|fertil/],
    ['dog', /perro|canin/], ['warning', /riesgo|peligro|cuidado/], ['microscope', /estudio|investig|cientific/], ['earth', /planeta|tierra|mundo/]];
  return (guess.find(([, re]) => re.test(t)) || ['atom'])[0];
};

export function normalizeBoard(raw, p) {
  const list = phrases(p);
  const src = Array.isArray(raw?.scenes) ? raw.scenes : Array.isArray(raw) ? raw : [];
  return list.map((text, i) => {
    const s = src[i] && typeof src[i] === 'object' ? src[i] : {};
    let kind = KINDS.includes(s.kind) ? s.kind : 'icon';
    if (i === 0) kind = 'hook';
    else if (i === list.length - 1) kind = 'cta';
    else if (kind === 'hook' || kind === 'cta') kind = 'icon';
    const kw = String(s.keyword || '').trim();
    const keyword = kw && norm(text).includes(norm(kw)) ? kw : '';
    const value = String(s.value || '').trim().slice(0, 12);
    if (kind === 'stat' && (!value || !norm(text).includes(norm(value).split(' ')[0]))) kind = 'icon';
    const item = (x) => ({ label: String(x?.label || '').trim().slice(0, 28), icon: pickIcon(x?.icon, x?.label || text), level: Math.max(4, Math.min(100, Number(x?.level) || 50)) });
    const items = (Array.isArray(s.items) ? s.items : []).map(item).filter((x) => x.label).slice(0, 3);
    if ((kind === 'list' || kind === 'process') && items.length < 2) kind = 'icon';
    const a = s.a?.label ? item(s.a) : null;
    const b = s.b?.label ? item(s.b) : null;
    if (kind === 'compare' && !(a && b)) kind = 'icon';
    return {
      kind, text, keyword, value, items, a, b,
      headline: String(s.headline || keyword || '').trim().split(/\s+/).slice(0, 5).join(' ').replace(/[:,;]$/, '').slice(0, 42),
      label: String(s.label || '').trim().slice(0, 40),
      icon: pickIcon(s.icon, text),
      mood: ['alerta', 'asombro', 'calma', 'positivo'].includes(s.mood) ? s.mood : (kind === 'warning' ? 'alerta' : 'asombro'),
      ...(PLACES[s.place] && { place: s.place }),
      ...(ACTIONS[s.action] && { action: s.action }),
      ...(ICON_NAMES.includes(s.icon2) && { icon2: s.icon2 }),
      ...(Array.isArray(s.shots) && s.shots.some((x) => SHOTS[x]) && { shots: [...new Set(s.shots.filter((x) => SHOTS[x]))].slice(0, 3) }),
      ...(CUTS[s.cut] && { cut: s.cut }),
      ...(typeof s.img === 'string' && s.img && { img: s.img }),
      ...(s.art && typeof s.art === 'object' && { art: s.art }),
      ...(isHidden(p, text) && { mute: true }),
      ...(secsOf(s) && { secs: secsOf(s) }),
      ...(SHOWS[s.show] && s.show !== 'anim' && { show: s.show }),
    };
  });
}

// ── the whole pipeline ──
const readScript = (raw, was) => ({
  title: String(raw.title || was.title || '').trim().slice(0, 80),
  hook: String(raw.hook || was.hook || '').trim(),
  script: splitScript(Array.isArray(raw.script) ? raw.script.join('\n') : raw.script).join('\n'),
  cta: String(raw.cta || was.cta || '').trim(),
});
export async function writeScript(cfg, topic, opts = {}) {
  opts.log?.('Escribiendo el guion…');
  const options = cleanOptions(opts.options);
  cfg = await strongest(cfg);
  const raw = await askJson(cfg, scriptPrompt(topic, cfg, { ...opts, options }), opts);
  const first = readScript(raw, { title: topic });
  if (!first.hook || !first.script) throw new Error('El modelo no escribió un guion completo. Intenta otra vez.');
  const p = await fitLength(solo(cfg), await polish(solo(cfg), first, options, opts), options, opts);
  const look = options.look === 'auto' ? raw.look : options.look;
  return { ...p, ...(typeof look === 'string' && Object.hasOwn(LOOKS, look) && { look }), opts: options };
}

async function polish(cfg, p, options, opts) {
  const bad = cfg.power === 'rapida' ? [] : scriptIssues(p);
  if (!bad.length) return p;
  opts.log?.('Puliendo el guion…');
  try {
    const next = readScript(await askJson(cfg, polishPrompt(p, cfg, bad, options, opts.source), opts), p);
    return next.script && scriptIssues(next).length < bad.length ? next : p;
  } catch (e) { if (opts.signal?.aborted) throw e; return p; }
}

/** New lines placed inside the script. Returns { script, added } without touching the project. */
export async function moreLines(cfg, p, { kind = 'contexto', n = 2, ...opts } = {}) {
  const raw = await askJson(await strongest(cfg), morePrompt(p, cfg, kind, n), opts), was = splitScript(p.script), have = new Set(phrases(p).map(norm)), added = [];
  const extra = was.map(() => []); extra.push([]);
  for (const x of Array.isArray(raw.lines) ? raw.lines : []) {
    const at = Math.max(0, Math.min(was.length, Math.round(Number(x?.after ?? was.length)) || 0));
    for (const line of splitScript(x?.text ?? x)) { const k = norm(line); if (!k || have.has(k) || added.length >= n * 3) continue; have.add(k); added.push(line); extra[at].push(line); }
  }
  if (!added.length) throw new Error('La IA no escribió frases nuevas. Intenta otra vez.');
  return { script: [...extra[0], ...was.flatMap((x, i) => [x, ...extra[i + 1]])].join('\n'), added };
}

// Up to two corrections until the script lasts what was asked. The closest version wins, and a failed correction never
// loses the script that was already written.
export const scriptSeconds = (p) => videoLength(phraseTimes({ hook: p.hook, script: p.script, cta: p.cta }));
export async function fitLength(cfg, script, options, opts = {}) {
  let best = script;
  const gap = (x) => Math.abs(scriptSeconds(x) - options.seconds);
  for (let i = 0; i < (cfg.power === 'rapida' ? 1 : 2) && offBy(scriptSeconds(best), options.seconds); i++) {
    opts.log?.(`Dura ${Math.round(scriptSeconds(best))} s. Ajustando a ${options.seconds} s…`);
    try {
      const next = readScript(await askJson(cfg, lengthPrompt(best, cfg, options, opts.source), opts), best);
      if (next.script && gap(next) < gap(best)) best = next;
    } catch (e) { if (opts.signal?.aborted) throw e; opts.log?.(`Ajuste omitido: ${e.message}`); }
  }
  return best;
}

export async function hookVariants(cfg, p, opts = {}) {
  const n = Math.max(3, POWERS[cfg.power]?.hooks || 3);
  const raw = await askJson(cfg, hooksPrompt(p, cfg, n), opts);
  return (Array.isArray(raw.hooks) ? raw.hooks : []).map((h) => ({ text: String(h.text || h).trim(), trigger: String(h.trigger || '').trim() }))
    .filter((h) => h.text && h.text.length < 140).slice(0, n);
}

/** Plans the scenes and leaves in `p` what belongs to the whole reel (its own drawings and its palette). */
export async function planScenes(cfg, p, { log = () => {}, signal } = {}) {
  cfg = await strongest(cfg);
  if (p.motion === 'ilustrado') {
    const r = await planArt(cfg, p, phrases(p), (scenes) => normalizeBoard({ scenes: scenes.map(({ art, ...x }) => x) }, p), { log, signal });
    if (Object.keys(r.draws).length) p.draws = r.draws; else delete p.draws;
    if (r.pal) p.pal = r.pal;
    return r.board;
  }
  log('Planeando escenas…');
  let board = normalizeBoard(await askJson(cfg, storyboardPrompt(p, cfg), { log, signal }), p);
  const reviews = POWERS[cfg.power]?.reviews ?? 1;
  for (let i = 0; i < reviews; i++) {
    log(`Revisión de dirección ${i + 1}/${reviews}…`);
    try { board = normalizeBoard(await askJson(solo(cfg), reviewPrompt(p, cfg, board), { log, signal }), p); } catch (e) { log(`Revisión omitida: ${e.message}`); }
  }
  return varied(fit(board, p.opts));
}

/** After the script is edited, the scenes follow their own phrases: what still lines up keeps its scene. */
export function alignBoard(p) {
  if (!p.board) return [];
  const list = phrases(p), fresh = [];
  if (p.board.length === list.length) p.board = p.board.map((s, i) => ({ ...s, text: list[i] }));
  else {
    const free = new Map(p.board.map((s) => [norm(s.text), s]));
    p.board = normalizeBoard({ scenes: list.map((x, i) => { const s = free.get(norm(x)); free.delete(norm(x)); if (!s && i < list.length - 1) fresh.push(i); return s || {}; }) }, p);
  }
  p.board.forEach((sc) => { if (isHidden(p, sc.text)) sc.mute = true; else delete sc.mute; });
  return fresh;
}
/** Asks the AI for the drawing of some scenes only. */
export async function newIdeas(cfg, p, idx, opts = {}) {
  const r = await reimagine(await strongest(cfg), p, phrases(p), idx, opts);
  for (const [i, art] of Object.entries(r.arts)) p.board[i].art = art;
  if (Object.keys(r.draws).length) p.draws = r.draws;
  return Object.keys(r.arts).length;
}
export const newDrawing = async (cfg, what, opts) => drawOne(solo(await strongest(cfg)), what, opts);

export async function publishTexts(cfg, p, opts = {}) {
  return askJson(cfg, publishPrompt(p, cfg), opts);
}

// ── editing the order of the scenes ──
// Scenes are the phrases of the script: the first one is the hook and the last one the closing.
function setPhrases(p, list) {
  p.hook = list[0] || '';
  p.cta = list.length > 1 ? list[list.length - 1] : '';
  p.script = list.slice(1, -1).join('\n');
}
function rebuild(p, list, board) {
  setPhrases(p, list);
  p.board = board;
  alignBoard(p);
  p.board = normalizeBoard({ scenes: p.board }, p);
  // The recorded voice keeps its order: it no longer matches until it is made again.
  p.marks = null;
  if (p.voiceDur) p.voiceStale = true;
  return p.board;
}
export function moveScene(p, i, dir) {
  const list = phrases(p), j = i + dir;
  if (!p.board || j < 0 || j >= list.length || i < 0 || i >= list.length) return p.board;
  const board = p.board.map((s) => ({ ...s }));
  [list[i], list[j]] = [list[j], list[i]];
  [board[i], board[j]] = [board[j], board[i]];
  board.forEach((s, k) => { s.text = list[k]; if (k && k < list.length - 1 && ['hook', 'cta'].includes(s.kind)) s.kind = 'icon'; });
  return rebuild(p, list, board);
}
export function addScene(p, at, text, extra = {}) {
  const parts = splitScript(text);
  if (!parts.length) return p.board;
  const list = phrases(p), board = (p.board || []).map((s) => ({ ...s }));
  const pos = Math.max(0, Math.min(list.length, at));
  list.splice(pos, 0, ...parts);
  board.splice(pos, 0, ...parts.map((t) => ({ text: t, ...extra })));
  return rebuild(p, list, board);
}
export function removeScene(p, i) {
  const list = phrases(p);
  if (list.length <= 2 || i < 0 || i >= list.length) return p.board;
  const board = p.board.map((s) => ({ ...s }));
  list.splice(i, 1); board.splice(i, 1);
  return rebuild(p, list, board);
}
