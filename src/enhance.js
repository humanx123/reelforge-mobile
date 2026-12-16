// ✨ Mejorar la voz grabada.
//  · En el celular, sin IA ni internet: filtro de graves, compresor y volumen parejo (WebAudio).
//  · Con la PC conectada (ReelForge de escritorio, «📱 Conectar celular»): la IA local voice-enhance
//    (quitar ruido / quitar eco, sin internet) o el ElevenLabs configurado en la PC (aislar voz /
//    pasar a tu voz de ElevenLabs). Las claves de ElevenLabs se quedan en la PC: aquí sólo viaja el audio.
import { CapacitorHttp, Capacitor } from '@capacitor/core';
import { lan } from './net.js';

export const PC_METHODS = [
  ['isolate', '💻 IA local · quitar ruido y fondo'],
  ['dereverb', '💻 IA local · quitar eco'],
  ['el-isolate', '🎧 ElevenLabs · aislar voz'],
  ['el-voice', '🗣 ElevenLabs · pasar a mi voz'],
];

// http://192.168.1.50:31416/v1 → http://192.168.1.50:31416
export const relayBase = (c) => (c?.pc && c.baseUrl ? c.baseUrl.replace(/\/v1\/?$/, '') : '');

export async function req(url, { method = 'GET', body, key, ms = 8000 } = {}) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${key}` };
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.request({ url, method, headers, data: body, connectTimeout: 5000, readTimeout: ms });
    return { status: r.status, data: typeof r.data === 'string' ? JSON.parse(r.data || '{}') : r.data };
  }
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...lan(url), method, headers, body: body ? JSON.stringify(body) : undefined, signal: c.signal });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  } finally { clearTimeout(t); }
}

// What the PC can do right now: { methods: {isolate: bool, …}, warnings } or throws with a readable message.
export async function pcStatus(c) {
  const base = relayBase(c);
  if (!base) throw new Error('Conecta tu PC en Ajustes › Mi PC.');
  let r;
  try { r = await req(`${base}/reelforge/voice`, { key: c.apiKey, ms: 60000 }); }
  catch { throw new Error('No encuentro tu PC. Abre ReelForge en la PC y revisa que estén en la misma Wi-Fi.'); }
  if (r.status === 404) throw new Error('Actualiza ReelForge en la PC a la versión 0.3.0 o más nueva.');
  if (r.status !== 200) throw new Error(r.data?.error || `La PC respondió ${r.status}.`);
  return r.data;
}

const toB64 = (blob) => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1]); f.onerror = rej; f.readAsDataURL(blob); });
export const fromB64 = (b64, type) => { const s = atob(b64); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return new Blob([a], { type }); };

export async function pcEnhance(c, method, blob) {
  const base = relayBase(c);
  if (!base) throw new Error('Conecta tu PC en Ajustes › Mi PC.');
  if (blob.size > 38 * 1024 * 1024) throw new Error('La grabación es demasiado larga para mandarla a la PC.');
  let r;
  try { r = await req(`${base}/reelforge/voice/enhance?method=${encodeURIComponent(method)}`, { method: 'POST', key: c.apiKey, body: { audio: await toB64(blob), mime: blob.type || 'audio/webm' }, ms: 15 * 60e3 }); }
  catch { throw new Error('Se perdió la conexión con la PC mientras mejoraba la voz.'); }
  if (r.status !== 200 || !r.data?.audio) throw new Error(r.data?.error || `La PC respondió ${r.status}.`);
  return { blob: fromB64(r.data.audio, r.data.mime || 'audio/mpeg'), label: r.data.label, warnings: r.data.warnings || [], attribution: r.data.attribution || '' };
}

// Quick on-phone cleanup: cuts rumble under 85 Hz, evens the level with a compressor and brings the peak to −1 dB.
// No AI: it does not remove noise, it only makes the voice clearer and steadier.
export async function quickClean(blob) {
  const src = await decode(blob);
  const rate = src.sampleRate;
  const ctx = new OfflineAudioContext(1, src.length, rate);
  const node = ctx.createBufferSource(); node.buffer = src;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 85; hp.Q.value = 0.7;
  const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 3200; presence.gain.value = 2.5; presence.Q.value = 0.9;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -24; comp.knee.value = 12; comp.ratio.value = 3.5; comp.attack.value = 0.005; comp.release.value = 0.2;
  node.connect(hp).connect(presence).connect(comp).connect(ctx.destination);
  node.start();
  const out = await ctx.startRendering();
  const d = out.getChannelData(0);
  let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  const g = peak > 0 ? Math.min(8, 0.89 / peak) : 1;
  for (let i = 0; i < d.length; i++) d[i] *= g;
  return { blob: wav(d, rate), label: 'Limpieza rápida en el celular', warnings: [], attribution: 'filtros del celular (sin IA)' };
}

// 🎚 The AI voice studio: measures, the AI decides with the voice skills, and this device applies it (voice.worker.js).
// `ask(prompt)` → JSON from the person's AI, or null to work with the fixed rules.
export async function studio(blob, { ask = null, log = () => {}, seconds = 0, ...opts } = {}) {
  const buf = await decode(blob, 48000);
  // Same length as the original take, also when another engine returned a few milliseconds more or less.
  const samples = new Float32Array(seconds ? Math.round(seconds * buf.sampleRate) : buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0, n = Math.min(d.length, samples.length); i < n; i++) samples[i] += d[i] / buf.numberOfChannels; }
  const w = new Worker(new URL('./voice.worker.js', import.meta.url), { type: 'module' });
  try {
    const r = await new Promise((res, rej) => {
      w.onerror = (e) => rej(new Error(e.message || 'Este teléfono no pudo abrir el estudio de voz.'));
      w.onmessage = async ({ data: d }) => {
        if (d.type === 'log') log(d.text);
        else if (d.type === 'done') res(d.result);
        else if (d.type === 'error') rej(new Error(d.error));
        else if (d.type === 'ask') {
          try { w.postMessage({ type: 'answer', value: await ask(d.prompt) }); } catch (e) { w.postMessage({ type: 'answer', error: e.message || String(e) }); }
        }
      };
      w.postMessage({ type: 'run', samples, rate: buf.sampleRate, ai: !!ask, opts, model: new URL('voz/dfn3.bin', document.baseURI).href }, [samples.buffer]);
    });
    return { ...r, samples: undefined, duration: r.samples.length / buf.sampleRate, blob: wav(r.samples, buf.sampleRate) };
  } finally { w.terminate(); }
}

// Any recording or download as plain samples. The offline context needs no closing and does not touch the speaker.
export async function decode(blob, rate = 44100) {
  return new OfflineAudioContext(1, 1, rate).decodeAudioData(await blob.arrayBuffer());
}

export function wav(samples, rate) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}
