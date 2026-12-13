// 🎬 Grabar la voz mientras corre el video, y que las animaciones sigan esa voz.
// p.marks = segundo de la grabación en que empieza cada frase.
export const LEAD = 0.25; // the voice enters this long after the video starts (preview and export)

// Loudness every 20 ms.
export function levels(samples, rate, win = 0.02) {
  const n = Math.max(1, Math.round(rate * win));
  const out = new Float32Array(Math.ceil(samples.length / n));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    const a = i * n, b = Math.min(samples.length, a + n);
    for (let j = a; j < b; j++) s += samples[j] * samples[j];
    out[i] = Math.sqrt(s / Math.max(1, b - a));
  }
  return out;
}
// Under this it is silence: a share of the voice's own level, a bit higher in a noisy room.
const limit = (lv) => {
  const s = [...lv].sort((a, b) => a - b);
  const loud = s[Math.floor(s.length * 0.9)] || 0, floor = s[Math.floor(s.length * 0.05)] || 0;
  return Math.max(loud * 0.12, Math.min(floor * 2.2, loud * 0.4), 1e-3);
};

// Where the voice really begins and ends, with a little air. null = nobody spoke.
export function voiceSpan(lv, win = 0.02) {
  const th = limit(lv);
  // Several loud windows in a row: the tap on the screen is a click, not speech.
  const speech = (i) => lv[i] > th && lv[i + 1] > th && lv[i + 2] > th;
  let a = 0; while (a < lv.length && !speech(a)) a++;
  let b = lv.length - 3; while (b > a && !speech(b)) b--;
  if (a >= b) return null;
  return [Math.max(0, a * win - 0.12), Math.min(lv.length * win, (b + 3) * win + 0.3)];
}

// Moves each mark to the end of the nearest real pause, so the scene changes exactly when the phrase begins.
export function snapMarks(marks, lv, { reach = 0.8, win = 0.02, minPause = 0.14 } = {}) {
  const th = limit(lv);
  const runs = [];
  for (let i = 0; i < lv.length; i++) {
    if (lv[i] > th) continue;
    let j = i; while (j < lv.length && lv[j] <= th) j++;
    if ((j - i) * win >= minPause && j < lv.length) runs.push({ a: i * win, b: j * win });
    i = j;
  }
  const out = [marks[0]];
  for (let i = 1; i < marks.length; i++) {
    const m = marks[i], prev = out[i - 1];
    let best = null, score = 0;
    for (const r of runs) {
      const at = r.b - 0.06;
      const d = m >= r.a && m <= r.b ? 0 : Math.min(Math.abs(m - r.a), Math.abs(m - r.b));
      if (d > reach || at <= prev + 0.3) continue;
      // Long pauses close to the mark win: a breath inside a phrase is short.
      const s = Math.min(0.8, r.b - r.a) * (1 - d / (reach * 1.15));
      if (s > score) { score = s; best = at; }
    }
    out.push(Math.max(prev + 0.3, best ?? m));
  }
  return out;
}

export const validMarks = (marks, n, secs) => Array.isArray(marks) && marks.length === n && n > 0
  && marks.every((m, i) => Number.isFinite(m) && m >= 0 && m < secs && (i === 0 || m > marks[i - 1]));

// One phrase earlier or later, never crossing its neighbours.
export function nudge(marks, i, d, secs) {
  const lo = i ? marks[i - 1] + 0.3 : 0, hi = (marks[i + 1] ?? secs) - 0.3;
  return marks.map((m, k) => (k === i ? Math.round(Math.max(lo, Math.min(hi, m + d)) * 100) / 100 : m));
}

// The clock of a take. «follow»: scenes run on their own times. «lead»: each scene waits for the reader's tap.
export class TakeClock {
  constructor(times, mode) { this.times = times.map((x) => ({ ...x })); this.mode = mode; this.i = 0; this.marks = [0]; }
  get last() { return this.i >= this.times.length - 1; }
  at(secs) {
    const t = secs + LEAD, T = this.times;
    if (this.mode === 'follow') while (!this.last && t >= T[this.i + 1].start) { this.i++; this.marks.push(T[this.i].start - LEAD); }
    // Waiting for the tap: the next scene keeps moving away so this one stays on screen.
    else if (!this.last && t > T[this.i + 1].start - 0.4) this.#push(t + 0.4 - T[this.i + 1].start);
    return t;
  }
  #push(d) { for (let k = this.i + 1; k < this.times.length; k++) { this.times[k].start += d; this.times[k].end += d; } }
  next(secs) {
    if (this.last || secs - this.marks[this.i] < 0.3) return false;
    const T = this.times;
    this.#push(secs + LEAD - T[this.i + 1].start);
    T[this.i].end = Math.min(T[this.i].end, secs + LEAD);
    this.i++; this.marks.push(secs);
    return true;
  }
  // Phrases never reached share what is left, so there is always one mark per phrase.
  finish(secs) {
    const m = this.marks.filter((x) => x < secs);
    const from = m[m.length - 1] ?? 0, left = this.times.length - m.length;
    for (let k = 1; k <= left; k++) m.push(from + ((secs - from) * k) / (left + 1));
    return m;
  }
}
