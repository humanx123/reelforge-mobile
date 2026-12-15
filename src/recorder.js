// Full-screen take: the reel plays, the phrase to read is below it and the microphone records.
import { W, H } from './renderer.js';
import { TakeClock, LEAD } from './sync.js';

const make = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });

// Resolves { blob, marks } or null when the user cancels.
export async function recordOverVideo({ times, mode, draw, images = [], music = null }) {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch { throw new Error('Permite el micrófono para grabar la voz.'); }

  const box = make('div', 'take');
  const canvas = Object.assign(make('canvas', ''), { width: W / 2, height: H / 2 });
  const ctx = canvas.getContext('2d'); ctx.scale(0.5, 0.5);
  const top = make('div', 'tk-top'), dot = make('b', '', 'Prepárate'), cancel = make('button', 'link', 'Cancelar');
  const count = make('div', 'tk-count', '3');
  const now = make('p', 'tk-now'), then = make('p', 'tk-next');
  const btn = make('button', 'rec', 'Empieza en 3…'); btn.disabled = true;
  const stage = make('div', 'tk-stage'), read = make('div', 'tk-read');
  top.append(dot, cancel); stage.append(canvas, count); read.append(now, then); box.append(top, stage, read, btn);
  document.body.append(box);

  const clock = new TakeClock(times, mode);
  const texts = times.map((x) => x.text);
  const waits = () => mode === 'lead' && !clock.last;
  let shown = -1;
  const words = () => {
    if (shown === clock.i) return;
    shown = clock.i;
    now.textContent = texts[shown];
    then.textContent = texts[shown + 1] ? `Sigue: ${texts[shown + 1]}` : 'Última frase';
    btn.textContent = waits() ? 'Siguiente frase ›' : '■ Terminar';
    btn.classList.toggle('on', !waits());
  };
  draw(ctx, clock.times, LEAD + 0.6, images);
  now.textContent = texts[0];
  then.textContent = texts[1] ? `Sigue: ${texts[1]}` : '';

  return new Promise((resolve, reject) => {
    const chunks = [];
    const rec = new MediaRecorder(stream);
    let t0 = 0, raf = 0, timer = 0, keep = true, marks = null, song = null;
    const secs = () => (performance.now() - t0) / 1000;
    const close = () => {
      cancelAnimationFrame(raf); clearInterval(timer);
      try { song?.stop(); } catch { /* already stopped */ }
      music?.ctx?.close?.().catch(() => {});
      stream.getTracks().forEach((t) => t.stop());
      window.removeEventListener('hashchange', abort);
      document.removeEventListener('visibilitychange', hidden);
      box.remove();
    };
    const finish = () => { if (rec.state !== 'recording' || marks) return; marks = clock.finish(secs()); btn.disabled = true; rec.stop(); };
    const abort = () => { keep = false; if (rec.state === 'recording') rec.stop(); else { close(); resolve(null); } };
    // A call or another app in front: keep what was read so far.
    const hidden = () => { if (document.hidden) { if (rec.state === 'recording') finish(); else abort(); } };
    const frame = () => {
      if (rec.state !== 'recording') return;
      const s = secs(), t = clock.at(s);
      words();
      draw(ctx, clock.times, t, images);
      dot.textContent = `● ${Math.floor(s)} s · ${clock.i + 1}/${texts.length}`;
      if (s > 175) { finish(); return; } // Shorts end at 3 minutes
      raf = requestAnimationFrame(frame);
    };
    const tap = () => { if (rec.state === 'recording' && waits()) { clock.next(secs()); words(); } };
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onerror = () => { close(); reject(new Error('El micrófono dejó de responder. Intenta otra vez.')); };
    rec.onstop = () => { close(); resolve(keep ? { blob: new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), marks: marks || clock.finish(secs()) } : null); };
    // The reel's music plays softly while you read: the final video mixes it again under the clean voice.
    const play = () => {
      if (!music?.ctx || !music.buffer) return;
      music.ctx.resume?.().catch(() => {});
      const g = music.ctx.createGain(); g.gain.value = music.gain ?? 0.08;
      song = music.ctx.createBufferSource(); song.buffer = music.buffer; song.loop = true;
      song.connect(g).connect(music.ctx.destination); song.start();
    };
    rec.onstart = () => { play(); t0 = performance.now(); btn.disabled = false; dot.classList.add('live'); frame(); };
    stage.onclick = tap; read.onclick = tap;
    btn.onclick = () => (waits() ? tap() : finish());
    cancel.onclick = abort;
    window.addEventListener('hashchange', abort);
    document.addEventListener('visibilitychange', hidden);
    let n = 3;
    timer = setInterval(() => {
      n--;
      if (n) { count.textContent = n; btn.textContent = `Empieza en ${n}…`; return; }
      clearInterval(timer); count.remove(); rec.start();
    }, 1000);
  });
}
