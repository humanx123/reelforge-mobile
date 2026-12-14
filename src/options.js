// What the person chooses before the AI writes: how long, which look, which animations and which shots. The same
// choices go into the script prompt and the storyboard prompt, and are enforced afterwards in code. Nothing chosen in
// a group means «the AI decides». Pure data and functions.
import { ACTIONS, SHOTS, CUTS, PLACES } from './director.js';
import { LOOKS } from './looks.js';
import { PALETTES } from './props.js';

export const SECONDS = [15, 30, 45, 60, 90];
export const MIN_SECONDS = 10, MAX_SECONDS = 120;
export const PACES = {
  calma: { name: 'Tranquilo', hint: 'Frases largas, pocas escenas', per: 13 },
  normal: { name: 'Normal', hint: 'Equilibrado', per: 10 },
  rapido: { name: 'Rápido', hint: 'Frases cortas, muchas escenas', per: 7 },
};
// Families of animation in plain words. Each one allows some actions of the character or some kinds of scene.
export const ANIMS = {
  personajes: { name: 'Personajes que interactúan', icon: '🎭', actions: ['choca', 'orbita', 'rodea', 'protege', 'entra'] },
  transforma: { name: 'Transformaciones', icon: '💥', actions: ['rompe', 'multiplica', 'crece', 'encoge'] },
  movimiento: { name: 'Movimiento', icon: '🌀', actions: ['aparece', 'late', 'cae', 'gira', 'viaja'] },
  datos: { name: 'Datos y comparaciones', icon: '📊', kinds: ['stat', 'compare'] },
  pasos: { name: 'Listas y pasos', icon: '📋', kinds: ['list', 'process'] },
};
export const DEFAULTS = { seconds: 30, pace: 'normal', look: 'auto', theme: '', motion: 'cine', pal: 'auto', anims: [], shots: [], places: [], cuts: [] };
export const MOTIONS = { ilustrado: '🎨 Ilustrado', cine: '🎥 Cine 3D', simple: '✏️ Simple' };

const pick = (list, table) => [...new Set(Array.isArray(list) ? list : [])].filter((k) => Object.hasOwn(table, k));
export function cleanOptions(o) {
  const x = { ...DEFAULTS, ...(o || {}) }, s = Math.round(Number(x.seconds));
  return {
    seconds: Number.isFinite(s) && s > 0 ? Math.max(MIN_SECONDS, Math.min(MAX_SECONDS, s)) : DEFAULTS.seconds,
    pace: Object.hasOwn(PACES, x.pace) ? x.pace : 'normal',
    look: Object.hasOwn(LOOKS, x.look) ? x.look : 'auto',
    theme: typeof x.theme === 'string' ? x.theme : '',
    motion: Object.hasOwn(MOTIONS, x.motion || '') ? x.motion : 'cine',
    pal: Object.hasOwn(PALETTES, x.pal || '') ? x.pal : 'auto',
    anims: pick(x.anims, ANIMS), shots: pick(x.shots, SHOTS), places: pick(x.places, PLACES), cuts: pick(x.cuts, CUTS),
  };
}

// The only values the director may use. A missing list means no limit.
export function limitsOf(o) {
  if (!o) return {};
  const { anims, shots, places, cuts } = cleanOptions(o), out = {};
  if (anims.length) {
    const acts = anims.flatMap((k) => ANIMS[k].actions || []);
    out.actions = acts.length ? acts : ANIMS.movimiento.actions;
    out.kinds = ['hook', 'icon', 'warning', 'cta', ...anims.flatMap((k) => ANIMS[k].kinds || [])];
  }
  if (shots.length) out.shots = shots;
  if (places.length) out.places = places;
  if (cuts.length) out.cuts = cuts;
  return out;
}

// What the AI proposed outside the choices is dropped here; the director fills each gap with an allowed one.
export function fit(board, o) {
  const lim = limitsOf(o);
  return board.map((sc) => {
    const s = { ...sc };
    if (lim.kinds && !lim.kinds.includes(s.kind)) s.kind = 'icon';
    if (lim.actions && !lim.actions.includes(s.action)) delete s.action;
    if (lim.places && !lim.places.includes(s.place)) delete s.place;
    if (lim.cuts && !lim.cuts.includes(s.cut)) delete s.cut;
    if (lim.shots && s.shots) { s.shots = s.shots.filter((x) => lim.shots.includes(x)); if (!s.shots.length) delete s.shots; }
    return s;
  });
}

// ── duration ──
// Same pace the app uses to time a reel without voice: 2.7 words per second, 0.25 s before and 1.6 s of ending.
export const WPS = 2.7, EDGES = 1.85;
export function budget(o) {
  const { seconds, pace } = cleanOptions(o);
  const words = Math.max(18, Math.round((seconds - EDGES) * WPS));
  const total = Math.max(4, Math.round(words / PACES[pace].per));
  return { seconds, words, min: Math.round(words * 0.92), max: Math.round(words * 1.08), body: total - 2, per: PACES[pace].per, hook: seconds < 25 ? 8 : 12, cta: seconds < 25 ? 6 : 10 };
}
export const offBy = (secs, target) => Math.abs(secs - target) > Math.max(2.5, target * 0.12);

// ── what the prompts say ──
const named = (keys, table) => keys.map((k) => table[k]?.name || table[k]).join(', ').toLowerCase();
export function scriptBlock(o) {
  const c = cleanOptions(o), b = budget(c), lim = limitsOf(c);
  return `
Opciones elegidas por el usuario (mandan sobre cualquier otra regla):
- Duración: ${b.seconds} segundos. Gancho + cuerpo + cierre suman entre ${b.min} y ${b.max} palabras. Cuéntalas.
- Ritmo ${PACES[c.pace].name.toLowerCase()}: el cuerpo tiene ${b.body} ${b.body === 1 ? 'frase' : 'frases'} de unas ${b.per} palabras. Cada frase será una escena animada.
- Gancho de máximo ${b.hook} palabras y cierre de máximo ${b.cta}.${c.look === 'auto' || c.motion === 'ilustrado' ? '' : `\n- Estilo visual: «${LOOKS[c.look].name}». El tono de las frases combina con ese estilo.`}${c.anims.length ? `\n- Animaciones que se verán: ${named(c.anims, ANIMS)}. Escribe frases que se puedan mostrar así${lim.actions ? ` (acciones disponibles: ${named(lim.actions, ACTIONS)})` : ''}.${c.anims.includes('datos') ? ' Usa una cifra o una comparación sólo si es cierta y la conoces.' : ''}${c.anims.includes('pasos') ? ' Incluye una frase que enumere 2 o 3 cosas, o que cuente pasos.' : ''}${c.anims.includes('personajes') ? ' Nombra a los dos protagonistas de cada acción.' : ''}` : ''}${c.places.length ? `\n- Ocurre en: ${named(c.places, PLACES)}.` : ''}${c.shots.length ? `\n- Tomas de cámara: ${named(c.shots, SHOTS)}. Escribe detalles que luzcan con ellas.` : ''}
- La narración nunca menciona el estilo, la cámara, las animaciones ni la duración.
`;
}
export const lookBlock = (o) => (cleanOptions(o).look === 'auto' && cleanOptions(o).motion !== 'ilustrado'
  ? `,\n "look": "el estilo visual que mejor le va al tema, uno de: ${Object.entries(LOOKS).map(([k, L]) => `${k} (${L.name})`).join(', ')}"` : '');

export function boardBlock(o) {
  if (!o) return '';
  const c = cleanOptions(o), lim = limitsOf(c), L = [];
  if (c.look !== 'auto') L.push(`- Estilo visual: «${LOOKS[c.look].name}». Elige iconos y lugares que combinen.`);
  L.push(`- Ritmo ${PACES[c.pace].name.toLowerCase()}.`);
  if (lim.kinds) L.push(`- "kind" sólo puede ser: ${lim.kinds.join(', ')}.`);
  if (lim.actions) L.push(`- "action" sólo puede ser: ${lim.actions.join(', ')}. Úsalas todas si la frase lo permite.`);
  if (lim.shots) L.push(`- "shots" sólo puede usar: ${lim.shots.join(', ')}.`);
  if (lim.places) L.push(`- "place" sólo puede ser: ${lim.places.join(', ')}.`);
  if (lim.cuts) L.push(`- "cut" sólo puede ser: ${lim.cuts.join(', ')}.`);
  return `\nOpciones elegidas por el usuario (mandan sobre cualquier otra regla):\n${L.join('\n')}\n`;
}

// One line that says what was chosen.
export function summary(o) {
  const c = cleanOptions(o);
  if (c.motion === 'ilustrado') return [`${c.seconds} s`, `ritmo ${PACES[c.pace].name.toLowerCase()}`, 'Ilustrado', c.pal === 'auto' ? 'la IA elige los colores' : PALETTES[c.pal].name].join(' · ');
  return [`${c.seconds} s`, `ritmo ${PACES[c.pace].name.toLowerCase()}`, c.look === 'auto' ? 'la IA elige el estilo' : LOOKS[c.look].name,
    c.anims.length ? c.anims.map((k) => ANIMS[k].name.toLowerCase()).join(' + ') : 'todas las animaciones',
    c.motion === 'simple' ? 'sin cámara' : c.shots.length ? `${c.shots.length} ${c.shots.length === 1 ? 'toma' : 'tomas'}` : 'todas las tomas'].join(' · ');
}
