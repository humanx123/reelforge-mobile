// 🗣 ElevenLabs directo desde el celular, con la clave del propio usuario.
// La clave se guarda cifrada con su cuenta y sólo viaja a api.elevenlabs.io.
const BASE = 'https://api.elevenlabs.io/v1';
// The native HTTP bridge does not handle binary replies well; ElevenLabs accepts browser calls, so use the plain fetch.
const http = (...a) => (globalThis.CapacitorWebFetch || globalThis.fetch).call(globalThis, ...a);

export const MODELS = [
  ['eleven_v3', 'v3 · la más expresiva'],
  ['eleven_multilingual_v2', 'Multilingual v2 · estable'],
  ['eleven_flash_v2_5', 'Flash v2.5 · rápida, gasta menos'],
];
export const DEFAULT_MODEL = 'eleven_v3';

export function explain(status, body) {
  const s = String(body || '');
  if (/quota_exceeded/.test(s)) return 'Tu cuenta de ElevenLabs se quedó sin créditos este mes.';
  if (/missing_permissions/.test(s)) return 'A tu clave de ElevenLabs le falta un permiso. Edítala en elevenlabs.io › API Keys y activa Text to Speech, Voices, Audio Isolation y Speech to Speech.';
  if (status === 402 || /paid_plan_required|payment_required/.test(s)) return 'El plan gratuito de ElevenLabs no permite usar esta voz por API. Elige una voz propia o mejora el plan.';
  if (status === 401) return 'ElevenLabs no aceptó la clave. Revísala en Ajustes › Voz con ElevenLabs.';
  if (/voice_not_found/.test(s)) return 'Esa voz ya no existe en tu cuenta de ElevenLabs. Elige otra.';
  if (status === 429) return 'ElevenLabs está saturado. Espera un momento e intenta otra vez.';
  let m = '';
  try { const d = JSON.parse(s).detail; m = typeof d === 'string' ? d : d?.message || ''; } catch { /* not JSON */ }
  return `ElevenLabs respondió ${status}${m ? `: ${m.slice(0, 140)}` : ''}.`;
}

async function call(path, key, { method = 'GET', json, form, ms = 180000 } = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    let r;
    try {
      r = await http(BASE + path, { method, signal: c.signal, body: json ? JSON.stringify(json) : form,
        headers: { 'xi-api-key': key, ...(json ? { 'Content-Type': 'application/json' } : {}) } });
    } catch { throw new Error(c.signal.aborted ? 'ElevenLabs tardó demasiado en responder.' : 'No pude conectar con ElevenLabs. Revisa tu internet.'); }
    if (!r.ok) throw Object.assign(new Error(explain(r.status, await r.text())), { status: r.status });
    return json || method === 'GET' ? await r.json() : await r.blob();
  } finally { clearTimeout(t); }
}

// Own voices (cloned, designed) first: they are the ones the free plan can use by API.
export async function voices(key) {
  const list = (await call('/voices', key, { ms: 20000 })).voices || [];
  return list.map((v) => ({ id: v.voice_id, name: v.name, own: ['cloned', 'professional', 'generated'].includes(v.category), sample: v.preview_url || '', accent: v.labels?.accent || v.labels?.language || '' }))
    .sort((a, b) => b.own - a.own || a.name.localeCompare(b.name));
}

// null when the key has no permission to read the account: it may still work for voices.
export async function credits(key) {
  try {
    const j = await call('/user/subscription', key, { ms: 20000 });
    return { left: Math.max(0, (j.character_limit || 0) - (j.character_count || 0)), limit: j.character_limit || 0 };
  } catch { return null; }
}

export function emotion(phrase, i, n) {
  const p = String(phrase);
  if (i === n - 1) return '[warmly]';
  if (/\b(no es|no uses|todav[ií]a no|ojo|pero|cuidado|riesgo|acud[ei]|m[eé]dic[oa]|consult[ae])\b/i.test(p)) return '[serious]';
  if (/\?\s*$/.test(p)) return '[curious]';
  if (i === 0) return '[excited]';
  return i % 2 ? '[intrigued]' : '[excited]';
}

// The text sent and the position of each phrase inside it. v3 reads the brackets as stage directions.
export function speechText(list, model, lang) {
  const v3 = /^eleven_v3/.test(model);
  let text = v3 && lang === 'es' ? '[Mexican Spanish accent] ' : '';
  const at = list.map((ph, i) => {
    if (i) text += '\n';
    if (v3) text += `${emotion(ph, i, list.length)} `;
    const k = text.length;
    text += /[.!?…]$/.test(ph) ? ph : `${ph}.`;
    return k;
  });
  return { text, at };
}

// Start of each phrase inside the audio, from the time of its first letter. null when the reply cannot be trusted.
export function marksFrom(at, alignment, text) {
  const st = alignment?.character_start_times_seconds;
  // The alignment counts characters, not UTF-16 units: an emoji is one there and two in a JS string.
  if (!Array.isArray(st) || st.length !== [...text].length) return null;
  // The first scene is on screen from the start, even if the voice breathes before speaking.
  const m = at.map((k, i) => (i ? st[[...text.slice(0, k)].length] : 0));
  return m.every((x, i) => Number.isFinite(x) && (i === 0 || x > m[i - 1])) ? m : null;
}

export async function speak({ key, voice, model = DEFAULT_MODEL }, list, lang = 'es') {
  if (!key) throw new Error('Agrega tu clave en Ajustes › Voz con ElevenLabs.');
  if (!voice) throw new Error('Elige una voz de ElevenLabs.');
  const v3 = /^eleven_v3/.test(model);
  const { text, at } = speechText(list, model, lang);
  const j = await call(`/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_128`, key, { method: 'POST', json: {
    text, model_id: model,
    voice_settings: v3 ? { stability: 0.5, similarity_boost: 0.8 } : { stability: 0.3, similarity_boost: 0.8, style: model.includes('flash') ? 0 : 0.55, use_speaker_boost: true },
    ...(model !== 'eleven_multilingual_v2' && { language_code: lang }),
  } });
  if (!j.audio_base64) throw new Error('ElevenLabs no devolvió audio.');
  const bytes = Uint8Array.from(atob(j.audio_base64), (ch) => ch.charCodeAt(0));
  return { blob: new Blob([bytes], { type: 'audio/mpeg' }), marks: marksFrom(at, j.alignment, text) };
}

// «isolate» removes the background; «voice» says the same recording with the chosen voice, keeping its rhythm.
export async function enhance({ key, voice }, method, blob) {
  const form = new FormData();
  form.append('audio', blob, 'voz.wav');
  if (method === 'isolate') {
    return { blob: await call('/audio-isolation', key, { method: 'POST', form }), label: 'ElevenLabs · aislar voz', attribution: 'ElevenLabs Voice Isolator', warnings: [] };
  }
  if (!voice) throw new Error('Elige una voz de ElevenLabs.');
  form.append('model_id', 'eleven_multilingual_sts_v2');
  form.append('remove_background_noise', 'true');
  return { blob: await call(`/voice-changer/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, key, { method: 'POST', form }), label: 'ElevenLabs · cambio de voz', attribution: 'ElevenLabs Voice Changer', warnings: [] };
}
