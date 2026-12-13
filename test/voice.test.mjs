import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { studio, measure, normalizePlan, rulesPlan, VOICE_SKILLS } from '../src/voicelab/lab.js';
import { denoiser, spread } from '../src/voicelab/dfn.js';
import { candidates, space, lan } from '../src/net.js';
import { SKILLS, enabledSkills, isOn, SKILLS_BATCH } from '../src/skills.js';

const R = 48000;
// Something voice-like: a buzzing tone with syllables and pauses, plus hiss.
function take(secs = 4, noise = 0.004) {
  const x = new Float32Array(secs * R); let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < x.length; i++) {
    const t = i / R, talk = t % 1 < 0.7 ? Math.abs(Math.sin(Math.PI * 4 * t)) : 0;
    let v = 0; for (let h = 1; h < 20; h++) v += Math.sin(2 * Math.PI * 140 * h * t) / h;
    x[i] = v * 0.05 * talk + rnd() * noise;
  }
  return x;
}

test('el estudio conserva la duración, sube el volumen y nunca satura', async () => {
  const x = take(), r = await studio(x, R, {});
  assert.equal(r.samples.length, x.length);
  assert.ok(r.after.lufs > r.before.lufs + 3 && r.after.lufs < -12, `${r.before.lufs} → ${r.after.lufs}`);
  assert.ok(r.samples.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.86));
  assert.equal(r.ai, false);
  assert.ok(r.plan.why.length);
});

test('la IA decide con las skills y sus valores quedan dentro de los límites', async () => {
  const prompts = [];
  const r = await studio(take(), R, { skills: VOICE_SKILLS, ask: async (p) => { prompts.push(p); return { denoise: 9999, lufs: 5, presence: -400, why: ['Quito el ruido.'] }; } });
  assert.equal(r.ai, true);
  assert.ok(prompts[0].includes(VOICE_SKILLS[0].rules.split('\n')[0]));
  assert.ok(r.plan.denoise <= 70 && r.plan.lufs <= -12);
  assert.ok(r.samples.every((v) => Math.abs(v) <= 0.86));
});

test('si la IA falla o contesta basura se usan las reglas', async () => {
  const r = await studio(take(), R, { skills: VOICE_SKILLS, ask: async () => { throw new Error('sin cupo'); } });
  assert.equal(r.ai, false); assert.match(r.note, /sin cupo/);
  const base = rulesPlan(measure(take(), R));
  assert.equal(normalizePlan({ denoise: 'mucho' }, base).denoise, base.denoise);
});

test('silencio y tomas cortas no rompen nada', async () => {
  for (const n of [R, R / 4]) assert.ok((await studio(new Float32Array(n), R, {})).samples.every(Number.isFinite));
});

test('DeepFilterNet3 quita ruido sin mover la voz en el tiempo', async () => {
  const files = { wasm: readFileSync(new URL('../src/voicelab/df.wasm', import.meta.url)), model: readFileSync(new URL('../public/voz/dfn3.bin', import.meta.url)) };
  const x = new Float32Array(2 * R); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * 0.05;
  const y = await denoiser(() => files)(x, R, 100);
  assert.equal(y.length, x.length);
  const rms = (a) => Math.sqrt(a.subarray(R).reduce((s, v) => s + v * v, 0) / R);
  assert.ok(20 * Math.log10(rms(x) / (rms(y) || 1e-9)) > 20);
});

test('repartir en hilos devuelve la misma grabación', async () => {
  const x = take(30), y = await spread(x, 4, async (_, part) => part);
  let worst = 0; for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(x[i] - y[i]));
  assert.ok(worst < 1e-6);
});

test('IP → direcciones que se prueban', () => {
  assert.deepEqual(candidates('192.168.1.50'), ['http://192.168.1.50:31416/v1', 'http://192.168.1.50:31415/v1']);
  assert.deepEqual(candidates('192.168.1.50:31415'), ['http://192.168.1.50:31415/v1']);
  assert.deepEqual(candidates(' https://x.trycloudflare.com/ '), ['https://x.trycloudflare.com/v1']);
  assert.equal(space('127.0.0.1'), 'loopback'); assert.equal(space('10.0.0.2'), 'local'); assert.equal(space('8.8.8.8'), '');
  assert.deepEqual(lan('http://192.168.1.50/v1'), {});
});

test('las skills de voz llegan encendidas a quien ya usaba la app', () => {
  const ids = VOICE_SKILLS.map((s) => s.id);
  assert.ok(ids.every((id) => SKILLS.some((s) => s.id === id)));
  assert.ok(ids.every((id) => isOn({ skills: ['x'], skillsSeen: true }, id)));
  assert.ok(ids.every((id) => !isOn({ skills: ['x'], skillsSeen: SKILLS_BATCH }, id)));
  assert.equal(enabledSkills({}).length, SKILLS.length);
});
