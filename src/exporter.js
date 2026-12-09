// Frame-by-frame export to MP4 with WebCodecs (H.264 + AAC when the phone supports it). Rendering is not
// real time, so even a slow phone gives a smooth 30 fps video. Audio = recorded voice + an original ambient bed.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { drawFrame, W, H } from './renderer.js';

const FPS = 30;

export function canExport() {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

// An original ambient bed: a slow chord pad with a soft pulse, made with Web Audio (no samples, no licenses).
const CHORDS = [[220, 277.18, 329.63], [196, 246.94, 293.66], [174.61, 220, 261.63], [196, 246.94, 329.63]];
export async function renderAudio(duration, voiceBuffer, { music = 0.16 } = {}) {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * rate), rate);
  const master = ctx.createGain();
  master.gain.value = 1;
  master.connect(ctx.destination);
  if (music > 0) {
    const bed = ctx.createGain();
    bed.gain.setValueAtTime(0, 0);
    bed.gain.linearRampToValueAtTime(music, 1.5);
    bed.gain.setValueAtTime(music, Math.max(1.6, duration - 1.5));
    bed.gain.linearRampToValueAtTime(0, duration);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    lp.connect(bed);
    bed.connect(master);
    const bar = 4;
    for (let t = 0, i = 0; t < duration; t += bar, i++) {
      for (const f of CHORDS[i % CHORDS.length]) {
        for (const det of [-4, 4]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = f;
          o.detune.value = det;
          const g = ctx.createGain();
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(0.05, t + 0.8);
          g.gain.linearRampToValueAtTime(0.0, t + bar + 0.6);
          o.connect(g).connect(lp);
          o.start(t);
          o.stop(Math.min(duration, t + bar + 0.7));
        }
      }
      for (let b = 0; b < bar * 2; b++) {
        const bt = t + b * 0.5;
        if (bt >= duration) break;
        const k = ctx.createOscillator();
        k.frequency.setValueAtTime(110, bt);
        k.frequency.exponentialRampToValueAtTime(40, bt + 0.18);
        const kg = ctx.createGain();
        kg.gain.setValueAtTime(b % 2 ? 0.08 : 0.16, bt);
        kg.gain.exponentialRampToValueAtTime(0.001, bt + 0.25);
        k.connect(kg).connect(bed);
        k.start(bt);
        k.stop(bt + 0.3);
      }
    }
  }
  if (voiceBuffer) {
    const src = ctx.createBufferSource();
    src.buffer = voiceBuffer;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 3;
    const vg = ctx.createGain();
    vg.gain.value = 1.15;
    src.connect(comp).connect(vg).connect(master);
    src.start(0.25);
  }
  return ctx.startRendering();
}

async function pickAudioCodec() {
  for (const [codec, mux] of [['mp4a.40.2', 'aac'], ['opus', 'opus']]) {
    try {
      if ((await AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 })).supported) return { codec, mux };
    } catch { /* not supported */ }
  }
  return null;
}
// Best encoder the phone offers: H.264 at 1080×1920, then H.264 at 720×1280 (many hardware encoders cap the
// height at 1088 in portrait), then VP9 in MP4 as the software fallback that every WebView ships.
async function pickVideoCodec() {
  const tries = [];
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42003e', 'avc1.42001f']) tries.push({ codec, mux: 'avc', w: W, h: H });
  for (const codec of ['avc1.64001f', 'avc1.4d001f', 'avc1.42001f']) tries.push({ codec, mux: 'avc', w: 720, h: 1280 });
  tries.push({ codec: 'vp09.00.40.08', mux: 'vp9', w: W, h: H });
  tries.push({ codec: 'vp09.00.31.08', mux: 'vp9', w: 720, h: 1280 });
  for (const t of tries) {
    for (const hardwareAcceleration of ['no-preference', 'prefer-software']) {
      try {
        const cfg = { codec: t.codec, width: t.w, height: t.h, bitrate: t.w === W ? 8e6 : 5e6, framerate: FPS, hardwareAcceleration };
        if ((await VideoEncoder.isConfigSupported(cfg)).supported) return { ...t, cfg };
      } catch { /* next */ }
    }
  }
  throw new Error('Este teléfono no puede codificar video desde la app. Actualiza Android System WebView.');
}

export async function exportMp4(proj, opts, { voiceBuffer, onProgress = () => {}, signal } = {}) {
  if (!canExport()) throw new Error('Este navegador no permite exportar video (WebCodecs). Usa la app de Android o Chrome actualizado.');
  const times = proj.times;
  const duration = (times[times.length - 1]?.end ?? 5) + 1.6;
  const frames = Math.ceil(duration * FPS);
  const vc = await pickVideoCodec();
  const ac = typeof AudioEncoder !== 'undefined' ? await pickAudioCodec() : null;
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: vc.mux, width: vc.w, height: vc.h, frameRate: FPS },
    ...(ac ? { audio: { codec: ac.mux, sampleRate: 48000, numberOfChannels: 2 } } : {}),
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let fail;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { fail = e; } });
  venc.configure({ ...vc.cfg, latencyMode: 'quality' });

  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  // Smaller encoders get a scaled copy of the full 1080×1920 frame.
  const mk = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
  const out = vc.w === W ? canvas : mk(vc.w, vc.h);
  const octx = out === canvas ? null : out.getContext('2d');
  if (octx) octx.imageSmoothingQuality = 'high';
  for (let i = 0; i < frames; i++) {
    if (signal?.aborted) { venc.close(); throw new Error('Exportación cancelada.'); }
    if (fail) throw fail;
    drawFrame(ctx, proj, i / FPS, opts);
    if (octx) octx.drawImage(canvas, 0, 0, vc.w, vc.h);
    const frame = new VideoFrame(out, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    venc.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
    frame.close();
    while (venc.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
    if (i % 10 === 0) { onProgress((i / frames) * (ac ? 0.9 : 1)); await new Promise((r) => setTimeout(r, 0)); }
  }
  await venc.flush();
  venc.close();

  if (ac) {
    onProgress(0.92);
    const buf = await renderAudio(duration, voiceBuffer, { music: opts.music ?? 0.16 });
    const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: (e) => { fail = e; } });
    aenc.configure({ codec: ac.codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 });
    const chunk = 4800;
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    for (let off = 0; off < buf.length; off += chunk) {
      const n = Math.min(chunk, buf.length - off);
      const planar = new Float32Array(n * 2);
      planar.set(L.subarray(off, off + n), 0);
      planar.set(R.subarray(off, off + n), n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((off / 48000) * 1e6), data: planar });
      aenc.encode(ad);
      ad.close();
    }
    await aenc.flush();
    aenc.close();
    if (fail) throw fail;
  }
  muxer.finalize();
  onProgress(1);
  return new Blob([target.buffer], { type: 'video/mp4' });
}
