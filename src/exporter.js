// Frame-by-frame export to MP4 with WebCodecs (H.264 + AAC when the phone supports it). Rendering is not
// real time, so even a slow phone gives a smooth 30 fps video. Audio = recorded voice + original music.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { drawFrame, W, H } from './renderer.js';
import { renderBed, bedGain } from './music.js';

const FPS = 30;

export function canExport() {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
}

// The voice over the reel's own music (see music.js), both original: no samples and no licences.
export async function renderAudio(duration, voiceBuffer, { music = 0.16, score, times } = {}) {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * rate), rate);
  const master = ctx.createGain();
  master.connect(ctx.destination);
  if (music > 0 && score) {
    const bed = ctx.createBufferSource(), g = ctx.createGain();
    bed.buffer = await renderBed(duration, score);
    g.gain.value = bedGain(music, !!voiceBuffer);
    bed.connect(g).connect(master);
    bed.start(0);
  }
  if (voiceBuffer) {
    const src = ctx.createBufferSource();
    src.buffer = voiceBuffer;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 3;
    const vg = ctx.createGain();
    vg.gain.value = 1.15;
    comp.connect(vg).connect(master);
    // Scenes with their own seconds: each phrase of the voice plays at the start of its scene.
    const parts = (times || []).filter((x) => x.vs != null && x.ve > x.vs);
    if (parts.length) {
      for (const x of parts) {
        const piece = ctx.createBufferSource();
        piece.buffer = voiceBuffer;
        piece.connect(comp);
        piece.start(x.start, x.vs, Math.min(x.ve, voiceBuffer.duration) - x.vs);
      }
    } else {
      src.connect(comp);
      src.start(0.25);
    }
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
    const buf = await renderAudio(duration, voiceBuffer, { music: opts.music ?? 0.16, score: opts.score, times });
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
