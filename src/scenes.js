// What to say and what to show. The AI writes the script and plans one scene per phrase as a small JSON
// storyboard (free models do this well); the app's renderer draws it with a fixed, polished kit.
import { ICON_NAMES } from './icons.js';
import { skillBlock, isOn } from './skills.js';
import { askJson, POWERS } from './llm.js';
import { LEAD, validMarks } from './sync.js';
import { PLACES, ACTIONS, SHOTS, CUTS, PAIRS, varied } from './director.js';
import { LOOKS } from './looks.js';
import { cleanOptions, budget, offBy, scriptBlock, lookBlock, boardBlock, fit } from './options.js';

export const KINDS = ['hook', 'stat', 'icon', 'compare', 'list', 'warning', 'process', 'cta'];
export const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();

export const splitScript = (script) => String(script || '').split(/\r?\n|(?<=[.!?])\s+/).map((l) => l.trim()).filter(Boolean);
export const phrases = (p) => [p.hook, ...splitScript(p.script), p.cta].map((x) => String(x || '').trim()).filter(Boolean);
const wordsOf = (s) => String(s).split(/\s+/).filter(Boolean).length;

// When each phrase is on screen. With a recorded voice the phrases share its length by word count;
// without one they follow a natural speaking pace (about 2.7 words per second).
// `p.marks` (a voice recorded over the video, or the times ElevenLabs returns) puts each scene exactly on its phrase.
export function phraseTimes(p, voiceDuration = 0, { pace = 2.7 } = {}) {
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
export function scriptPrompt(topic, s, { source = '', options } = {}) {
  const b = budget(options);
  return `Eres guionista de un canal de ${s.niche || 'divulgación'} en YouTube Shorts, Instagram Reels y TikTok. Escribe en ${s.lang === 'en' ? 'inglés' : 'español'} el guion de un video vertical.

Tema: ${topic}
${source ? `Fuente o notas del usuario (respétalas):\n${source}\n` : ''}${skillBlock(s, 'guion')}${skillBlock(s, 'hook')}${scriptBlock(options)}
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
  const raw = await askJson(cfg, scriptPrompt(topic, cfg, { ...opts, options }), opts);
  const first = readScript(raw, { title: topic });
  if (!first.hook || !first.script) throw new Error('El modelo no escribió un guion completo. Intenta otra vez.');
  const p = await fitLength(cfg, first, options, opts);
  const look = options.look === 'auto' ? raw.look : options.look;
  return { ...p, ...(typeof look === 'string' && Object.hasOwn(LOOKS, look) && { look }), opts: options };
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

export async function planScenes(cfg, p, { log = () => {}, signal } = {}) {
  log('Planeando escenas…');
  let board = normalizeBoard(await askJson(cfg, storyboardPrompt(p, cfg), { log, signal }), p);
  const reviews = POWERS[cfg.power]?.reviews ?? 1;
  for (let i = 0; i < reviews; i++) {
    log(`Revisión de dirección ${i + 1}/${reviews}…`);
    try { board = normalizeBoard(await askJson(cfg, reviewPrompt(p, cfg, board), { log, signal }), p); } catch (e) { log(`Revisión omitida: ${e.message}`); }
  }
  return varied(fit(board, p.opts));
}

export async function publishTexts(cfg, p, opts = {}) {
  return askJson(cfg, publishPrompt(p, cfg), opts);
}
