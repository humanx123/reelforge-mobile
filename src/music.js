// Background music that follows the mood of the reel. The AI writes a small score (chords, melody, rhythm, energy) and
// the app plays it with its own instruments: no samples and no licences. Without an answer from the AI, the same
// composer works from the mood of the words. The score and the notes are pure data, so they are tested without audio.
import { askJson } from './llm.js';

const S = (s) => s.split(' ');
// wave: the instrument of the melody. drums: 16 steps per bar (x = hit).
export const MOODS = {
  misterio: { name: 'Misterio', icon: '🕵️', bpm: 84, chords: [S('Am F Dm E'), S('Dm Bb Gm A')], lead: 'campana', kick: 'x.......x.......', snare: '................', hat: '....x.......x...', words: /secret|mister|ocult|descubr|nadie|extra[nñ]|desaparec|encontr/ },
  asombro: { name: 'Asombro', icon: '✨', bpm: 98, chords: [S('C G Am F'), S('F G Em Am')], lead: 'campana', kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', words: /increible|asombr|primera vez|logr|funcion|avance|ciencia|regener/ },
  alegre: { name: 'Alegre', icon: '😄', bpm: 116, chords: [S('C Am F G'), S('G D Em C')], lead: 'pluck', kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.', words: /divert|feliz|risa|amig|juega|curios|perr|gat|bebe/ },
  urgente: { name: 'Urgente', icon: '🚨', bpm: 124, chords: [S('Em C D Bm'), S('Am Am F E')], lead: 'synth', kick: 'x..x..x.x..x..x.', snare: '....x.......x...', hat: 'xxxxxxxxxxxxxxxx', words: /alerta|peligr|riesgo|urgent|brote|cuidado|virus|ataque|grave/ },
  calma: { name: 'Calma', icon: '🌙', bpm: 72, chords: [S('Cmaj7 Am7 Fmaj7 G'), S('Fmaj7 Em7 Dm7 C')], lead: 'piano', kick: 'x...............', snare: '................', hat: '................', words: /duerm|sueno|descans|calma|respir|relaj|noche|medit/ },
  epico: { name: 'Épico', icon: '🚀', bpm: 92, chords: [S('Am F C G'), S('Dm Bb F C')], lead: 'cuerdas', kick: 'x.....x.x.......', snare: '........x.....xx', hat: '................', words: /univers|espacio|planet|galaxi|histori|gigant|enorm|record|human/ },
  triste: { name: 'Emotivo', icon: '💧', bpm: 68, chords: [S('Am Em F C'), S('Em C G D')], lead: 'piano', kick: '................', snare: '................', hat: '................', words: /muri|muert|perdi|trist|llor|despedi|enferm|soled/ },
  futurista: { name: 'Futurista', icon: '🤖', bpm: 108, chords: [S('Am7 Fmaj7 Cmaj7 Em7'), S('Dm7 Am7 Bb F')], lead: 'synth', kick: 'x...x...x...x...', snare: '....x.......x..x', hat: '..x...x...x...x.', words: /robot|\bia\b|inteligencia artificial|futur|tecnolog|chip|crispr|edicion genetica/ },
};
export const LEADS = { campana: 'campanas', pluck: 'cuerda pulsada', synth: 'sintetizador', piano: 'piano suave', cuerdas: 'cuerdas' };

const plain = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const textOf = (p) => [p.title, p.hook, p.script].join(' ');
export function moodOf(p) {
  const t = plain(textOf(p)); let best = 'asombro', top = 0;
  for (const [k, m] of Object.entries(MOODS)) { const n = (t.match(new RegExp(m.words, 'g')) || []).length; if (n > top) { top = n; best = k; } }
  return best;
}

// ── chords ──
const NOTE = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
const QUAL = { '': [0, 4, 7], m: [0, 3, 7], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], 7: [0, 4, 7, 10], sus2: [0, 2, 7], sus4: [0, 5, 7], dim: [0, 3, 6], add9: [0, 4, 7, 14] };
export function chord(name) {
  const m = String(name || '').trim().match(/^([A-G][#b]?)(maj7|m7|sus2|sus4|dim|add9|m|7)?$/);
  return m && m[1] in NOTE ? { root: NOTE[m[1]], tones: QUAL[m[2] || ''] } : null;
}
const steps = (s, was) => { const x = String(s ?? '').toLowerCase().replace(/[^x.\-]/g, '').replace(/-/g, '.'); return x.length === 16 ? x : x.length === 8 ? x + x : was; };

/** A score made by the app alone: the mood's own palette, varied by the reel. */
export function autoScore(p, mood = moodOf(p), turn = 0) {
  const m = MOODS[mood] || MOODS.asombro, seed = hash(`${p.id || p.title}|${mood}|${turn}`);
  const r = (i) => ((seed >>> (i % 24)) % 97) / 97;
  // A motif of 8 notes and its answer: tones of the chord (0-2), neighbours (3-4) and rests.
  const motif = Array.from({ length: 16 }, (_, i) => (i % 8 === 0 || r(i * 3 + 1) > 0.42 ? Math.floor(r(i * 5 + 2) * 5) : null));
  return { mood, by: 'app', bpm: m.bpm + Math.round((r(3) - 0.5) * 10), chords: m.chords[seed % m.chords.length], melody: motif, lead: m.lead, kick: m.kick, snare: m.snare, hat: m.hat, peak: 0.6 };
}

/** What the AI wrote, with every part checked; a part that is not usable comes from the app's own score. */
export function cleanScore(raw, p, want = 'auto') {
  const mood = want !== 'auto' && MOODS[want] ? want : Object.hasOwn(MOODS, raw?.mood) ? raw.mood : moodOf(p), base = autoScore(p, mood);
  if (!raw || typeof raw !== 'object') return base;
  const list = (Array.isArray(raw.chords) ? raw.chords : []).map((c) => String(c).trim()).filter(chord).slice(0, 8);
  const mel = (Array.isArray(raw.melody) ? raw.melody : []).slice(0, 32).map((x) => (x === null || x === '' || x === '-' || !Number.isFinite(Number(x)) ? null : Math.max(0, Math.min(7, Math.round(Number(x))))));
  const bpm = Math.round(Number(raw.bpm)), peak = Number(raw.peak);
  if (list.length < 2 && mel.filter((x) => x !== null).length < 4) return base; // nothing musical in the answer
  return {
    mood, by: 'ia', bpm: bpm >= 56 && bpm <= 150 ? bpm : base.bpm, chords: list.length >= 2 ? list : base.chords,
    melody: mel.length >= 8 && mel.filter((x) => x !== null).length >= 4 ? mel : base.melody,
    lead: Object.hasOwn(LEADS, raw.lead) ? raw.lead : base.lead, kick: steps(raw.kick, base.kick), snare: steps(raw.snare, base.snare), hat: steps(raw.hat, base.hat),
    peak: peak >= 0.2 && peak <= 0.9 ? peak : 0.6, ...(raw.name && { name: String(raw.name).replace(/[<>\n]/g, ' ').trim().slice(0, 40) }),
  };
}
export const scoreOf = (p) => p.score || autoScore(p, p.mood && MOODS[p.mood] ? p.mood : undefined);

export const musicPrompt = (p, mood = 'auto') => `Eres compositor de música de fondo para videos cortos. Escribe una partitura instrumental original que acompañe la narración sin taparla. No imites ninguna canción conocida.

Título: ${p.title}
Guion: ${[p.hook, p.script, p.cta].join(' ')}
${mood === 'auto' ? `Elige el mood que mejor le va al guion: ${Object.keys(MOODS).join(', ')}.` : `Mood: ${mood}.`}

- "bpm": de 60 a 140, según la energía del guion.
- "chords": 4 a 8 acordes, uno por compás, en la misma tonalidad. Formatos: C, Am, F#m, Bb, Cmaj7, Dm7, G7, Asus2, Esus4, Bdim.
- "melody": 16 o 32 pasos de corchea. Cada paso es un número de 0 a 7 (grado sobre el acorde: 0 = raíz, 1 = tercera, 2 = quinta, 3 = octava, 4 a 7 = más agudo) o null = silencio. Deja al menos un tercio en silencio y repite un motivo con una variación.
- "lead": ${Object.entries(LEADS).map(([k, v]) => `"${k}" (${v})`).join(', ')}.
- "kick", "snare", "hat": texto de 16 caracteres, x = golpe y . = silencio. Los moods tranquilos casi no llevan batería.
- "peak": de 0.2 a 0.9, en qué momento del video está el clímax (donde se revela lo más importante).
- "name": un nombre corto para la pieza.

Responde SOLO con JSON: {"mood","name","bpm","chords":[],"melody":[],"lead","kick","snare","hat","peak"}`;

export async function composeMusic(cfg, p, { mood = p.mood || 'auto', log = () => {}, signal } = {}) {
  log('Componiendo la música de fondo…');
  try { return cleanScore(await askJson(cfg, musicPrompt(p, mood), { log, signal }), p, mood); } catch (e) {
    if (signal?.aborted) throw e;
    log(`Música de la app: ${e.message}`);
    return autoScore(p, mood === 'auto' ? undefined : mood);
  }
}

// ── notes ──
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
/** Every note of the piece: {t, d, f, v, i}. Starts sparse, grows to the peak and lands on the first chord. */
export function notes(score, duration) {
  const out = [], beat = 60 / score.bpm, bar = beat * 4, bars = Math.max(1, Math.ceil(duration / bar)), list = score.chords.map(chord).filter(Boolean);
  const put = (t, d, f, v, i) => { if (t < duration - 0.05) out.push({ t, d: Math.min(d, duration - t), f, v, i }); };
  for (let b = 0; b < bars; b++) {
    const last = b === bars - 1 && bars > 1, c = list[last ? 0 : b % list.length], t0 = b * bar, at = (b + 0.5) / bars;
    const energy = last ? 0.2 : Math.min(1, 0.45 + 0.55 * Math.max(0, 1 - Math.abs(at - score.peak) / 0.6)), low = 36 + ((c.root + 12 - 4) % 12) + 4, mid = 48 + c.root;
    for (const n of c.tones) put(t0, bar * 1.08, hz(mid + n + (mid + n < 53 ? 12 : 0)), 0.5, 'pad');
    if (b || last) { put(t0, last ? bar : beat * 1.6, hz(low), 0.9, 'bajo'); if (!last && energy > 0.6) { put(t0 + beat * 2.5, beat * 0.5, hz(low), 0.6, 'bajo'); put(t0 + beat * 3, beat * 0.9, hz(low + 7), 0.6, 'bajo'); } }
    for (let s = 0; s < 16 && !last; s++) {
      const t = t0 + (s * beat) / 4;
      if (score.kick[s] === 'x') put(t, 0.3, 50, 0.9, 'bombo');
      if (score.snare[s] === 'x' && b && energy > 0.55) put(t, 0.2, 0, 0.5, 'caja');
      if (score.hat[s] === 'x' && b) put(t, 0.05, 0, (s % 4 ? 0.14 : 0.24) * energy, 'platillo');
    }
    for (let s = 0; s < 8 && !last; s++) {
      const deg = score.melody[(b * 8 + s) % score.melody.length];
      if (deg === null || deg === undefined) continue;
      const tones = [...c.tones.slice(0, 3), 12, 12 + c.tones[1], 12 + c.tones[2], 24, 24 + c.tones[1]];
      put(t0 + (s * beat) / 2, score.lead === 'cuerdas' ? beat : beat * 0.9, hz(60 + c.root + tones[deg]), 0.35 + 0.3 * energy, score.lead);
    }
  }
  return out;
}

// ── sound ──
const beds = new Map();
/** The piece as audio, always at the same loudness. The same score is rendered only once. */
export function renderBed(duration, score, rate = 32000) {
  const key = JSON.stringify([Math.round(duration * 10), score]);
  if (!beds.has(key)) {
    if (beds.size > 3) beds.delete(beds.keys().next().value);
    const job = play(duration, score, rate);
    beds.set(key, job);
    job.catch(() => beds.delete(key));
  }
  return beds.get(key);
}
async function play(duration, score, rate) {
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * rate), rate), dry = ctx.createGain(), wet = ctx.createGain(), comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.ratio.value = 3; dry.connect(comp); comp.connect(ctx.destination);
  // A small hall made of noise that fades.
  const room = ctx.createConvolver(), ir = ctx.createBuffer(2, Math.ceil(rate * 1.6), rate);
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647) * 2 - 1; };
  for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = rnd() * (1 - i / d.length) ** 3; }
  room.buffer = ir; wet.gain.value = 0.22; wet.connect(room); room.connect(comp);
  const noise = ctx.createBuffer(1, rate, rate); { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd(); }
  const env = (n, a, peak, hold, rel) => { const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, n.t); g.gain.linearRampToValueAtTime(peak * n.v, n.t + a); g.gain.setValueAtTime(peak * n.v, n.t + Math.max(a, hold)); g.gain.exponentialRampToValueAtTime(0.0001, n.t + Math.max(a, hold) + rel); g.connect(dry); return g; };
  const osc = (n, type, f, to, end, det = 0) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, n.t); o.detune.value = det; o.connect(to); o.start(n.t); o.stop(Math.min(duration, n.t + end)); return o; };
  const filt = (type, f, to) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.connect(to); return x; };
  const hiss = (n, type, f, to, end) => { const s = ctx.createBufferSource(); s.buffer = noise; s.connect(filt(type, f, to)); s.start(n.t, 0, end); };
  const sound = (n) => {
    if (n.i === 'pad') { const g = env(n, n.d * 0.22, 0.07, n.d * 0.7, n.d * 0.4); g.connect(wet); const lp = filt('lowpass', 900, g); osc(n, 'sawtooth', n.f, lp, n.d * 1.15, -6); osc(n, 'sawtooth', n.f, lp, n.d * 1.15, 6); osc(n, 'sine', n.f, g, n.d * 1.15); }
    else if (n.i === 'bajo') { const g = env(n, 0.02, 0.3, n.d * 0.6, n.d * 0.4); osc(n, 'sine', n.f, g, n.d + 0.1); osc(n, 'triangle', n.f * 2, filt('lowpass', 500, g), n.d + 0.1); }
    else if (n.i === 'bombo') { const g = env(n, 0.004, 0.55, 0.03, 0.25); const o = osc(n, 'sine', 120, g, 0.32); o.frequency.exponentialRampToValueAtTime(44, n.t + 0.12); }
    else if (n.i === 'caja') { const g = env(n, 0.003, 0.3, 0.02, 0.16); g.connect(wet); hiss(n, 'bandpass', 1900, g, 0.22); osc(n, 'triangle', 190, g, 0.12); }
    else if (n.i === 'platillo') { const g = env(n, 0.002, 0.35, 0.008, 0.05); hiss(n, 'highpass', 7200, g, 0.08); }
    else if (n.i === 'campana') { const g = env(n, 0.005, 0.15, 0.02, 1.1); g.connect(wet); osc(n, 'sine', n.f * 2, g, 1.2); const h = ctx.createGain(); h.gain.value = 0.3; h.connect(g); osc(n, 'sine', n.f * 5.4, h, 0.4); }
    else if (n.i === 'pluck') { const g = env(n, 0.004, 0.26, 0.03, 0.34); g.connect(wet); osc(n, 'triangle', n.f, g, 0.45); osc(n, 'square', n.f, filt('lowpass', 1500, g), 0.2); }
    else if (n.i === 'synth') { const g = env(n, 0.01, 0.11, n.d * 0.35, 0.2); g.connect(wet); const lp = filt('lowpass', 1700, g); osc(n, 'sawtooth', n.f, lp, n.d + 0.2, -7); osc(n, 'square', n.f, lp, n.d + 0.2, 7); }
    else if (n.i === 'cuerdas') { const g = env(n, n.d * 0.3, 0.12, n.d * 0.7, n.d * 0.5); g.connect(wet); const lp = filt('lowpass', 2200, g); for (const d of [-9, 0, 9]) osc(n, 'sawtooth', n.f, lp, n.d * 1.3, d); }
    else { const g = env(n, 0.006, 0.28, 0.04, 0.9); g.connect(wet); osc(n, 'sine', n.f, g, 1); const h = ctx.createGain(); h.gain.value = 0.35; h.connect(g); osc(n, 'triangle', n.f * 2, h, 0.6); }
  };
  // Every note at once makes a graph that a phone renders very slowly: each two seconds are wired just before they sound.
  const all = notes(score, duration), STEP = 2, part = (k) => all.filter((n) => Math.floor(n.t / STEP) === k).forEach(sound);
  part(0);
  for (let k = 1; k * STEP < duration; k++) {
    if (!ctx.suspend) { part(k); continue; }
    ctx.suspend(k * STEP - 0.05).then(() => { part(k); return ctx.resume(); });
  }
  const buf = await ctx.startRendering(), L = buf.getChannelData(0), R = buf.getChannelData(1);
  let sum = 0, peak = 0; for (let i = 0; i < L.length; i++) { const x = Math.max(Math.abs(L[i]), Math.abs(R[i])); sum += L[i] * L[i]; if (x > peak) peak = x; }
  const g = Math.min(0.16 / (Math.sqrt(sum / L.length) || 1), 0.95 / (peak || 1)), fade = Math.min(L.length / 3, rate * 1.4);
  for (let i = 0; i < L.length; i++) { const k = g * Math.min(1, i / (rate * 0.35), (L.length - i) / fade); L[i] *= k; R[i] *= k; }
  return buf;
}
// Under a voice the music stays behind; alone it carries the video.
export const bedGain = (volume, hasVoice) => Math.min(1.2, volume * (hasVoice ? 1 : 5));
