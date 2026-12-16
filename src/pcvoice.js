// 🎙 Voces de VoiceStudio de la PC: el celular las lista y le pide a la PC la narración por el mismo enlace de
// «Mi PC» (la PC tiene VoiceStudio abierto). El celular no guarda claves ni necesita nada más: sólo viaja el texto
// y vuelve el MP3. Si la PC no tiene VoiceStudio o no está encendida, se muestra el motivo y nada se rompe.
import * as EN from './enhance.js';

export const PC_VOICE_MAX = 2000; // caracteres por pedido (el mismo límite que la PC)

export async function pcVoices(c) {
  const base = EN.relayBase(c);
  if (!base) throw new Error('Conecta tu PC en Ajustes › Mi PC.');
  let r;
  try { r = await EN.req(`${base}/reelforge/voice/pc`, { key: c.apiKey, ms: 15000 }); }
  catch { throw new Error('No encuentro tu PC. Abre ReelForge en la PC y revisa que estén en la misma Wi-Fi.'); }
  if (r.status === 404) throw new Error('Actualiza ReelForge en la PC a la versión más nueva.');
  if (r.status !== 200) throw new Error(r.data?.error || `La PC respondió ${r.status}.`);
  return Array.isArray(r.data?.voices) ? r.data.voices : [];
}

// Texto de la narración: las frases unidas con pausa, como las lee la voz de ElevenLabs.
export function narrationOf(list) {
  const parts = (list || []).map((s) => String(s || '').replace(/\s+/g, ' ').trim().replace(/[.!?…:;,]+$/, '')).filter(Boolean);
  return parts.length ? `${parts.join('. ')}.` : '';
}

// MP3 del texto con la voz elegida, leído en la PC.
export async function pcSpeak(c, voice, text) {
  const base = EN.relayBase(c);
  if (!base) throw new Error('Conecta tu PC en Ajustes › Mi PC.');
  if (!voice) throw new Error('Elige una voz de VoiceStudio.');
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) throw new Error('No hay texto que narrar.');
  if (t.length > PC_VOICE_MAX) throw new Error(`El guion es muy largo para la voz de la PC (máximo ${PC_VOICE_MAX} caracteres).`);
  let r;
  try { r = await EN.req(`${base}/reelforge/voice/pc/hablar`, { method: 'POST', key: c.apiKey, body: { voice, text: t }, ms: 180000 }); }
  catch { throw new Error('Se perdió la conexión con la PC mientras creaba la voz.'); }
  if (r.status !== 200 || !r.data?.audio) throw new Error(r.data?.error || `La PC respondió ${r.status}.`);
  return { blob: EN.fromB64(r.data.audio, r.data.mime || 'audio/mpeg') };
}
