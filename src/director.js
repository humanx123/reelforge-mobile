// 🎥 The director: decides where each scene happens, what its character does, which shots film it and how it cuts to
// the next one. The AI (or the user) can set any of these; whatever is missing is chosen here from the words of the
// phrase, never repeating the previous scene. Pure functions: same reel + same take = same film.
import { ICON_NAMES } from './icons.js';

export const PLACES = { estudio: 'Estudio', cuerpo: 'Dentro del cuerpo', ciudad: 'Ciudad', laboratorio: 'Laboratorio', naturaleza: 'Naturaleza', mar: 'Mar', espacio: 'Espacio', red: 'Red de datos' };
export const ACTIONS = {
  aparece: 'Se dibuja', late: 'Late', cae: 'Cae y rebota', gira: 'Gira', multiplica: 'Se multiplica', rompe: 'Se rompe', crece: 'Crece', encoge: 'Se encoge', viaja: 'Llega de lejos',
  choca: 'Otro lo golpea', orbita: 'Otro lo orbita', rodea: 'Lo rodean', protege: 'Se protege', entra: 'Otro entra en él',
};
export const PAIRS = ['choca', 'orbita', 'rodea', 'protege', 'entra']; // need a second character
export const SHOTS = {
  dolly: 'Acercamiento', orbita: 'Órbita', grua: 'Grúa', cenital: 'Desde arriba', contrapicado: 'Desde abajo', travelling: 'Travelling lateral',
  macro: 'Primer plano', holandes: 'Plano inclinado', vuelo: 'Vuelo de entrada', retirada: 'Alejamiento',
};
export const CUTS = { barrido: 'Barrido', zoom: 'Zoom', arriba: 'Hacia arriba', llegada: 'Llegada', giro: 'Giro', forma: 'Círculo', persiana: 'Persiana', corte: 'Corte seco' };
const TITLES = ['golpe', 'cascada', 'letras', 'caja', 'voltea'];

export function hash(str) {
  let h = 2166136261;
  for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const PLACE_WORDS = [
  ['laboratorio', /laborator|estudio|investiga|cientific|experiment|microscop|vacuna|farmac|medicament/],
  ['cuerpo', /cuerpo|sangre|celula|cerebr|neuron|intestin|corazon|pulmon|organo|infecc|virus|bacteri|musculo|hormon|dormi|sueno/],
  ['mar', /\bmar(es)?\b|oceano|agua|pez|peces|pulpo|ballena|tiburon|\brios?\b/],
  ['espacio', /espacio|planeta|estrella|galaxi|luna|\bsol\b|universo|asteroide|cohete|marte/],
  ['naturaleza', /bosque|planta|arbol|animal|perro|gato|insecto|mosquito|abeja|suelo|semilla|fruta/],
  ['ciudad', /ciudad|personas|gente|poblacion|pais|mundo|calle|casa|trabaj|hospital/],
  ['red', /dato|internet|algoritmo|inteligencia artificial|\bia\b|computador|celular|codigo|digital|\bred(es)?\b/],
];
const ACTION_WORDS = [
  ['protege', /proteg|defien|escudo|inmun|previen|evita/],
  ['rompe', /romp|destru|dana|mata|muer|explot|quiebr|ataca/],
  ['multiplica', /multiplic|millones|miles|muchos|muchas|propag|contagi|reproduc|copia|cientos/],
  ['encoge', /reduc|disminu|menos|baja|pierd|encog|desaparec|peque/],
  ['crece', /aument|crec|mayor|enorme|gigant|sube|acumul|grande/],
  ['entra', /entra|penetr|invade|llega a|atraviesa|dentro de/],
  ['late', /late\b|latid|corazon|bombea|pulso|ritmo|siente/],
  ['viaja', /viaj|llega|recorr|cruza|huye|corre/],
  ['cae', /\bcae|golpe|impact|de repente|sorpres/],
  ['gira', /gira|cambi|transform|vuelta|orbita/],
];
const byWords = (table, text) => table.find(([, re]) => re.test(text))?.[0];

// A second character named in the phrase, so both can act together.
const ACTORS = [['virus', /virus|sarampion|gripe/], ['bacteria', /bacteri|microb/], ['brain', /cerebr|neuron|mente/], ['heart', /corazon/], ['gut', /intestin/], ['dna', /\badn\b|genes|genetic/],
  ['pill', /pastill|farmac|medicament|antibiotic/], ['syringe', /vacuna|inyec/], ['bottle', /plastic|botell/], ['drop', /sangre|gota/], ['water', /agua/], ['food', /comida|aliment/], ['person', /persona|gente|humano/],
  ['dog', /perro/], ['mosquito', /mosquito/], ['leaf', /planta|hoja/], ['sun', /\bsol\b|calor/], ['sleep', /sueno|dormi/], ['cell', /celula/], ['lungs', /pulmon|respir/], ['money', /dinero|cuesta|pago/]];
const second = (text, first) => ACTORS.find(([n, re]) => n !== first && ICON_NAMES.includes(n) && re.test(text))?.[0];

// `only` holds the lists the person chose in «Crear» (places, actions, shots, cuts). They limit what is chosen here;
// what a scene already says is kept, because the person can change any scene by hand.
export function direct(board, id = '', take = 0, only = {}) {
  const within = (pool, list) => { const ok = list ? pool.filter((x) => list.includes(x)) : pool; return ok.length ? ok : pool; };
  const can = (x, list) => !list || list.includes(x);
  const base = (hash(id || 'reel') + (take | 0) * 7919) >>> 0;
  const r = rng(base);
  for (let i = 0; i < 5; i++) r();
  const flow = r() < 0.75 ? -1 : 1; // the film's current: every sideways cut goes the same way
  const usedShots = [], usedActions = [], usedTitles = [];
  let lastPlace = '', lastCut = '';
  // The least used option, at random among ties, skipping the ones just seen.
  const fresh = (pool, used, gap) => {
    const recent = used.slice(-gap);
    const ok = pool.filter((x) => !recent.includes(x));
    const n = (x) => used.filter((y) => y === x).length;
    const list = ok.length ? ok : pool;
    const min = Math.min(...list.map(n));
    const best = list.filter((x) => n(x) === min);
    return best[Math.floor(r() * best.length)];
  };
  return (board || []).map((sc, i) => {
    const text = plain(sc.text), last = i === board.length - 1;
    const icon2 = (ICON_NAMES.includes(sc.icon2) && sc.icon2) || second(text, sc.icon) || '';

    let place = PLACES[sc.place] ? sc.place : '';
    if (!place) {
      const guess = byWords(PLACE_WORDS, text);
      place = guess && guess !== lastPlace && can(guess, only.places) && !(take && r() < 0.4) ? guess : fresh(within(Object.keys(PLACES), only.places), [lastPlace], 1);
    }
    lastPlace = place;

    let action = ACTIONS[sc.action] ? sc.action : '';
    if (!action) {
      const guess = byWords(ACTION_WORDS, text);
      // By chance, only actions that claim nothing: breaking, growing or invading need words that say so.
      const neutral = ['late', 'cae', 'gira', 'viaja', 'aparece', ...(icon2 ? ['orbita', 'rodea'] : [])];
      action = guess && can(guess, only.actions) && !usedActions.slice(-2).includes(guess) && (icon2 || !PAIRS.includes(guess)) ? guess
        : can('crece', only.actions) && only.actions && !neutral.some((x) => only.actions.includes(x)) && !usedActions.slice(-1).includes('crece') ? 'crece' // the mildest transformation, every other scene
        : fresh(within(neutral, only.actions), usedActions, 3);
    }
    if (PAIRS.includes(action) && !icon2 && action !== 'protege') action = 'late';
    usedActions.push(action);

    // Three shots ready; how many are used depends on how long the phrase lasts.
    const shots = (Array.isArray(sc.shots) ? sc.shots : []).filter((x) => SHOTS[x]).slice(0, 3);
    const pool = within(Object.keys(SHOTS), only.shots), want = Math.max(1, Math.min(3, Math.max(pool.length, shots.length)));
    if (i === 0 && !shots.length && pool.includes('vuelo')) shots.push('vuelo');
    while (shots.length < want) {
      const left = pool.filter((x) => !shots.includes(x)), far = left.filter((x) => x !== 'vuelo'); // the fly-in is for the opening
      if (!left.length) break;
      shots.push(fresh(far.length ? far : left, [...usedShots, ...shots], 4));
    }
    usedShots.push(...shots.slice(0, 2));

    let cut = CUTS[sc.cut] ? sc.cut : '';
    if (!cut) {
      const usual = last ? 'forma' : sc.kind === 'stat' ? 'llegada' : sc.kind === 'warning' ? 'corte' : '';
      if (only.cuts) cut = usual && can(usual, only.cuts) ? usual : fresh(only.cuts, [lastCut], 1);
      else if (usual) cut = usual;
      else cut = r() < 0.5 && lastCut !== 'barrido' ? 'barrido' : fresh(['zoom', 'arriba', 'giro', 'persiana', 'barrido'], [lastCut], 1);
    }
    lastCut = cut;

    const title = i === 0 ? 'golpe' : fresh(TITLES, usedTitles, 2);
    usedTitles.push(title);
    return { place, action, icon2, shots, cut, title, flow, top: i > 0 && r() < 0.45, side: r() < 0.5 ? -1 : 1, seed: (base + i * 101) >>> 0 };
  });
}

// Free models like to repeat their favourite answer: drop what equals the scene before, and the director fills it in.
export function varied(board) {
  return board.map((sc, i) => {
    const prev = board[i - 1], out = { ...sc };
    if (!prev) return out;
    for (const k of ['place', 'action', 'cut']) if (out[k] && out[k] === prev[k]) delete out[k];
    if (out.shots?.length && out.shots[0] === prev.shots?.[0]) { out.shots = out.shots.slice(1); if (!out.shots.length) delete out.shots; }
    return out;
  });
}

// ── camera ──
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const out3 = (x) => 1 - Math.pow(1 - clamp(x), 3);

// Which shot is filming at this moment. Short phrases get one, long ones up to three, cut on a word.
export function shotAt(shots, lt, dur, words = 0) {
  const n = Math.min(Math.max(1, shots.length), dur < 2.1 ? 1 : dur < 4 ? 2 : 3);
  const at = [0, ...Array.from({ length: n - 1 }, (_, i) => {
    const f = (i + 1) / n;
    return dur * (words > n ? Math.round(f * words) / words : f);
  })];
  let i = 0;
  while (i < n - 1 && lt >= at[i + 1]) i++;
  const end = at[i + 1] ?? dur;
  return { name: shots[i] || 'dolly', i, n, lt: lt - at[i], len: Math.max(0.1, end - at[i]) };
}

// Camera of a shot: yaw and pitch in radians (pitch > 0 looks down), distance, target and roll.
// It travels fast at first and keeps moving until the cut: the picture never waits.
export function camera(name, lt, len, side = 1) {
  const e = 0.72 * out3(lt / Math.min(1.1, len * 0.8)) + 0.28 * clamp(lt / len);
  const m = (a, b) => a + (b - a) * e, s = side;
  const c = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0.1, dist: 1500, roll: 0 };
  switch (name) {
    case 'orbita': return { ...c, yaw: m(-0.85, 0.5) * s, pitch: 0.2, dist: m(1750, 1500) };
    case 'grua': return { ...c, pitch: m(0.95, 0.14), yaw: m(0.5, 0.15) * s, dist: m(2300, 1450) };
    case 'cenital': return { ...c, pitch: m(1.2, 0.95), yaw: m(-0.2, 0.55) * s, dist: m(2150, 1650), y: 60 };
    case 'contrapicado': return { ...c, pitch: m(-0.25, -0.2), yaw: m(0.55, 0.2) * s, dist: m(1500, 1180), y: -50 };
    case 'travelling': return { ...c, x: m(-520, 110) * s, yaw: m(0.3, -0.12) * s, pitch: 0.08, dist: 1380 };
    case 'macro': return { ...c, x: m(110, -35) * s, yaw: m(0.3, 0.08) * s, pitch: 0.05, dist: m(1120, 930) };
    case 'holandes': return { ...c, roll: m(0.24, 0.12) * s, yaw: m(-0.6, -0.3) * s, pitch: 0.16, dist: m(1900, 1400) };
    case 'vuelo': return { ...c, pitch: m(0.42, 0.07), yaw: m(0.7, 0.1) * s, dist: m(5200, 1400) };
    case 'retirada': return { ...c, pitch: m(0, 0.3), yaw: m(0.1, -0.35) * s, dist: m(820, 1900) };
    default: return { ...c, yaw: m(0.28, 0.04) * s, pitch: m(0.2, 0.07), dist: m(2500, 1280) };
  }
}
