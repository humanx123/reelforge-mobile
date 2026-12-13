import test from 'node:test';
import assert from 'node:assert/strict';
import * as SY from '../src/sync.js';
import * as EL from '../src/eleven.js';
import * as SC from '../src/scenes.js';

const p = { hook: 'Uno dos tres.', script: 'Cuatro cinco seis.\nSiete ocho nueve.', cta: '¿Y tú?' };
const rate = 8000;
// Speech = tone, pauses = almost silence.
const voice = (parts) => { const a = []; for (const [s, on] of parts) for (let i = 0; i < s * rate; i++) a.push((on ? 0.4 : 0.002) * Math.sin(i * 0.4)); return Float32Array.from(a); };

test('marks put every scene on its phrase; bad marks fall back to the even split', () => {
  const t = SC.phraseTimes({ ...p, marks: [0, 2, 5, 8] }, 10);
  assert.deepEqual(t.map((x) => x.start), [0.25, 2.25, 5.25, 8.25]);
  assert.equal(t[3].end, 10.25);
  for (const marks of [[0, 2, 5], [0, 5, 2, 8], [0, 2, 5, 11], null]) {
    assert.ok(Math.abs(SC.phraseTimes({ ...p, marks }, 10)[3].end - 9.85) < 1e-6);
  }
});

test('snap moves marks to the real pause and trimming finds the voice', () => {
  const lv = SY.levels(voice([[0.5, 0], [2, 1], [0.5, 0], [2, 1], [0.4, 0], [2, 1], [1, 0]]), rate);
  const m = SY.snapMarks([0, 2.7, 5.6], lv);
  assert.ok(Math.abs(m[1] - 2.94) < 0.05, m[1]);
  assert.ok(Math.abs(m[2] - 5.34) < 0.05, m[2]);
  const [a, b] = SY.voiceSpan(lv);
  assert.ok(Math.abs(a - 0.38) < 0.05 && Math.abs(b - 7.7) < 0.05, `${a} ${b}`);
  assert.equal(SY.voiceSpan(SY.levels(new Float32Array(rate), rate)), null);
});

test('lead clock holds the scene until the tap; follow clock moves alone', () => {
  const times = SC.phraseTimes(p, 0);
  const lead = new SY.TakeClock(times, 'lead');
  for (let s = 0; s < 6; s += 0.05) lead.at(s);
  assert.equal(lead.i, 0);
  assert.ok(lead.times[1].start > 6.2);
  assert.ok(lead.next(6));
  assert.equal(lead.next(6.1), false);
  lead.at(7); lead.next(8); lead.at(9); lead.next(9.5);
  assert.equal(lead.last, true);
  assert.deepEqual(lead.finish(11), [0, 6, 8, 9.5]);
  const fol = new SY.TakeClock(times, 'follow');
  for (let s = 0; s < 20; s += 0.05) fol.at(s);
  fol.finish(20).forEach((m, i) => assert.ok(Math.abs(m - (times[i].start - 0.25)) < 1e-9));
  const early = new SY.TakeClock(times, 'lead');
  early.next(1);
  assert.ok(SY.validMarks(early.finish(4), 4, 4));
});

test('nudge never crosses the neighbours', () => {
  assert.deepEqual(SY.nudge([0, 2, 5], 1, 0.1, 8), [0, 2.1, 5]);
  assert.deepEqual(SY.nudge([0, 2, 5], 1, 9, 8), [0, 4.7, 5]);
});

test('ElevenLabs: stage directions, phrase starts and clear errors', () => {
  const list = SC.phrases(p);
  for (const model of ['eleven_v3', 'eleven_multilingual_v2']) {
    const { text, at } = EL.speechText(list, model, 'es');
    at.forEach((k, i) => assert.ok(text.slice(k).startsWith(list[i])));
    assert.equal(/\[/.test(text), model === 'eleven_v3');
    const st = [...text].map((_, i) => i * 0.05);
    assert.deepEqual(EL.marksFrom(at, { character_start_times_seconds: st }, text), at.map((k, i) => (i ? k * 0.05 : 0)));
    assert.equal(EL.marksFrom(at, { character_start_times_seconds: [0] }, text), null);
  }
  assert.match(EL.explain(401, '{"detail":{"status":"quota_exceeded"}}'), /créditos/);
  assert.match(EL.explain(401, '{"detail":{"status":"missing_permissions"}}'), /permiso/);
  assert.match(EL.explain(401, '{}'), /clave/);
});

test('ElevenLabs: the request goes to the right place with the right body', async () => {
  const calls = [];
  globalThis.CapacitorWebFetch = async (url, o) => {
    calls.push({ url, o });
    const { text } = JSON.parse(o.body);
    return new Response(JSON.stringify({ audio_base64: btoa('abc'), alignment: { character_start_times_seconds: [...text].map((_, i) => i / 10) } }));
  };
  try {
    const r = await EL.speak({ key: 'k', voice: 'v1', model: 'eleven_v3' }, SC.phrases(p), 'es');
    assert.equal(r.blob.size, 3);
    assert.equal(r.marks.length, 4);
  } finally { delete globalThis.CapacitorWebFetch; }
  assert.match(calls[0].url, /^https:\/\/api\.elevenlabs\.io\/v1\/text-to-speech\/v1\/with-timestamps/);
  assert.equal(JSON.parse(calls[0].o.body).language_code, 'es');
});
