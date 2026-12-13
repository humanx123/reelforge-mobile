// The whole voice job runs here so the screen never freezes. The AI question goes back to the page, which owns the key.
import { studio } from './voicelab/lab.js';
import { spread } from './voicelab/dfn.js';
import wasmUrl from './voicelab/df.wasm?url';

let waiting = null;
const bytes = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('No pude cargar el limpiador de ruido. Revisa tu internet e intenta otra vez.'); return new Uint8Array(await r.arrayBuffer()); };
const ask = (prompt) => new Promise((res, rej) => { waiting = { res, rej }; postMessage({ type: 'ask', prompt }); });

// Several threads at once, without taking every core away from the phone.
const THREADS = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
let files = null;
async function clean(x, rate, dB, model, log) {
  if (!files) { const [wasm, m] = await Promise.all([bytes(wasmUrl), bytes(model)]); files = { wasm, model: m }; }
  const done = [];
  return spread(x, THREADS, (i, samples) => new Promise((res, rej) => {
    const w = new Worker(new URL('./voice.part.js', import.meta.url), { type: 'module' });
    const end = (f, v) => { w.terminate(); f(v); };
    w.onerror = (e) => end(rej, new Error(e.message || 'No pude abrir el limpiador de ruido.'));
    w.onmessage = ({ data: m }) => {
      if (m.error) end(rej, new Error(m.error));
      else if (m.out) end(res, m.out);
      else { done[i] = m.p; log(`Quitando el ruido con DeepFilterNet3… ${Math.round(100 * Math.min(...done.map((p) => p || 0)))} %`); }
    };
    w.postMessage({ samples, rate, dB, files }, [samples.buffer]);
  }));
}

onmessage = async ({ data: d }) => {
  if (d.type === 'answer') { const w = waiting; waiting = null; if (d.error) w?.rej(new Error(d.error)); else w?.res(d.value); return; }
  try {
    const log = (text) => postMessage({ type: 'log', text });
    const denoise = (x, rate, dB) => clean(x, rate, dB, d.model, log);
    const r = await studio(d.samples, d.rate, { ...d.opts, ask: d.ai ? ask : null, denoise, log });
    postMessage({ type: 'done', result: r }, [r.samples.buffer]);
  } catch (e) { postMessage({ type: 'error', error: e.message || String(e) }); }
};
