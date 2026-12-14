import test from 'node:test';
import assert from 'node:assert/strict';
import { complete, askJson, strongest, solo, rankModels, forgetRank } from '../src/llm.js';
import { patchServer } from '../termux/parches.mjs';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const says = (content) => json(200, { choices: [{ message: { content } }] });
async function serve({ models, chat }, run) {
  const old = globalThis.fetch, asked = [];
  forgetRank();
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).endsWith('/models')) return json(200, { data: models });
    const { model } = JSON.parse(init.body); asked.push(model); return chat(model, asked.length);
  };
  try { return [await run(), asked]; } finally { globalThis.fetch = old; forgetRank(); }
}
const models = [{ id: 'auto' }, { id: 'fusion', available: true }, { id: 'claude-opus-4-5', owned_by: 'freellmapi' }, { id: 'deepseek-v4', owned_by: 'freellmapi', execution_status: 'ready' }, { id: 'gpt-oss-120b' }];
const cfg = { baseUrl: 'http://127.0.0.1:31415/v1', apiKey: 'x', model: 'auto', power: 'alta' };

test('el agente va primero y después los modelos más fuertes', async () => {
  const ask = (c) => serve({ models }, () => strongest({ ...cfg, ...c })).then(([x]) => x.model);
  assert.equal(await ask({}), 'fusion, deepseek-v4, gpt-oss-120b, auto');
  assert.equal(await ask({ model: 'mio, auto' }), 'fusion, mio, auto'); // saved by «Máxima potencia»
  assert.equal(await ask({ fusion: false }), 'deepseek-v4, gpt-oss-120b, auto');
  assert.equal(await ask({ power: 'rapida' }), 'auto');
  assert.equal(await ask({ model: 'uno' }), 'uno');
  const [old] = await serve({ models: models.slice(3) }, () => strongest(cfg));
  assert.equal(old.model, 'deepseek-v4, gpt-oss-120b, auto');
  assert.equal(solo({ model: 'fusion, a, auto' }).model, 'a, auto');
  assert.equal(solo({ model: 'a' }).model, 'a');
});

test('el nombre Opus de FreeLLMAPI no cuenta como modelo, uno real sí', () => {
  assert.equal(rankModels(models), 'deepseek-v4, gpt-oss-120b, auto');
  assert.equal(rankModels([{ id: 'claude-opus-4-5', owned_by: 'freellmapi', execution_status: 'ready' }]), 'claude-opus-4-5, auto');
});

test('si fusion falla sigue el siguiente modelo, sin esperar', async () => {
  for (const status of [400, 413, 429, 502]) {
    const t = Date.now();
    const [out, asked] = await serve({ models, chat: (m) => (m === 'fusion' ? json(status, { error: { message: 'no' } }) : says('bien')) }, () => complete({ ...cfg, model: 'fusion, a, auto' }, 'hola'));
    assert.equal(out, 'bien'); assert.deepEqual(asked, ['fusion', 'a']); assert.ok(Date.now() - t < 2000);
  }
});

test('un JSON roto del juez se repite con un solo modelo', async () => {
  const [out, asked] = await serve({ models, chat: (m) => says(m === 'fusion' ? 'Claro, aquí tienes' : '{"a":1}') }, () => askJson({ ...cfg, model: 'fusion, a, auto' }, 'hola'));
  assert.deepEqual(out, { a: 1 }); assert.deepEqual(asked, ['fusion', 'a']);
});

test('el parche del servidor avisa si FreeLLMAPI cambió', () => {
  assert.throws(() => patchServer('otra cosa'), /ya no encaja/);
});
