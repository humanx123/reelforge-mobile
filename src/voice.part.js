// One stretch of the recording, cleaned in its own thread (see spread() in voicelab/dfn.js).
import { denoiser } from './voicelab/dfn.js';

onmessage = async ({ data: d }) => {
  try {
    const out = await denoiser(() => d.files, (p) => postMessage({ p }))(d.samples, d.rate, d.dB);
    postMessage({ out }, [out.buffer]);
  } catch (e) { postMessage({ error: e.message || String(e) }); }
};
