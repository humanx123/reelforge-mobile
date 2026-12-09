import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUrl, modelChain, rankModels, parseJson } from '../src/llm.js';
import { normalizeBoard, phrases, phraseTimes, storyboardPrompt, publishPrompt } from '../src/scenes.js';
import { SKILLS, skillBlock } from '../src/skills.js';

const p = { title: 'Pulpos', hook: 'Los pulpos tienen tres corazones.', script: 'Dos bombean sangre a las branquias.\nSu sangre es azul por la hemocianina.', cta: '¿Lo sabías?' };

test('dirección del servidor', () => {
  assert.equal(normalizeUrl('192.168.1.50'), 'http://192.168.1.50:31415/v1');
  assert.equal(normalizeUrl('192.168.1.50:31415'), 'http://192.168.1.50:31415/v1');
  assert.equal(normalizeUrl('https://ia.ejemplo.com'), 'https://ia.ejemplo.com/v1');
  assert.equal(normalizeUrl('https://ia.ejemplo.com/v1/'), 'https://ia.ejemplo.com/v1');
  assert.equal(normalizeUrl(''), '');
});

test('cadena de modelos y ranking', () => {
  assert.deepEqual(modelChain(' a, b ,'), ['a', 'b']);
  assert.deepEqual(modelChain(''), ['auto']);
  const r = rankModels([{ id: 'gemini-flash' }, { id: 'claude-opus-4-5' }, { id: 'gpt-oss-120b' }, { id: 'x', available: false }]);
  assert.equal(r, 'claude-opus-4-5, gpt-oss-120b, auto');
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
});

test('storyboard: una escena válida por frase', () => {
  const b = normalizeBoard({ scenes: [{ kind: 'stat', value: '99', keyword: 'inventada' }, { kind: 'stat', value: '9' }, { kind: 'compare', a: { label: 'x' } }, { kind: 'list' }] }, p);
  assert.equal(b.length, phrases(p).length);
  assert.equal(b[0].kind, 'hook');
  assert.equal(b[0].keyword, '');
  assert.equal(b[1].kind, 'icon'); // no number in the phrase
  assert.equal(b[2].kind, 'icon'); // compare without b
  assert.equal(b.at(-1).kind, 'cta');
});

test('tiempos siguen la voz', () => {
  const t = phraseTimes(p, 20);
  assert.equal(t.length, 4);
  assert.ok(Math.abs(t.at(-1).end - 19.85) < 0.01);
  assert.ok(t.every((x, i) => i === 0 || x.start >= t[i - 1].end - 1e-9));
});

test('las skills entran en los prompts y se pueden apagar', () => {
  assert.ok(SKILLS.length >= 10);
  assert.ok(storyboardPrompt(p, {}).includes('Escenas animadas'));
  assert.ok(!storyboardPrompt(p, { skills: [] }).includes('Escenas animadas'));
  assert.ok(publishPrompt(p, {}).includes('pinned'));
  assert.equal(skillBlock({ skills: [] }, 'guion'), '');
});
