import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DIRECT, directOf, keyProblem, rankGpt, connectDirect } from '../src/direct.js';
import { complete } from '../src/llm.js';
import { candidates } from '../src/net.js';
import { parseConnect } from '../src/pair.js';

const KEY = `sk-ant-api03-${'x'.repeat(30)}`;
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function sse(text, stop = 'end_turn') {
  const ev = [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ];
  return new Response(ev.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
}
async function withFetch(fn, run) {
  const old = globalThis.fetch, calls = [];
  globalThis.fetch = async (url, init = {}) => { const c = { url: String(url), headers: new Headers(init.headers), body: init.body ? JSON.parse(init.body) : null }; calls.push(c); return fn(c); };
  try { return [await run().catch((e) => e), calls]; } finally { globalThis.fetch = old; }
}
const claude = { baseUrl: DIRECT.claude.baseUrl, apiKey: KEY, model: 'claude-opus-5-5', power: 'maxima' };

test('el motor directo se reconoce por la dirección', () => {
  assert.equal(directOf('https://api.anthropic.com/v1'), 'claude');
  assert.equal(directOf('https://api.openai.com/v1'), 'chatgpt');
  assert.equal(directOf('http://127.0.0.1:3001/v1'), '');
  assert.equal(directOf('https://api.openai.com.example.org/v1'), '');
  assert.equal(directOf(''), '');
});

test('claves equivocadas se explican antes de enviarlas', () => {
  assert.equal(keyProblem('claude', KEY), '');
  assert.match(keyProblem('claude', `sk-ant-oat01-${'x'.repeat(30)}`), /suscripción/);
  assert.match(keyProblem('claude', `sk-proj-${'x'.repeat(30)}`), /sk-ant-/);
  assert.equal(keyProblem('chatgpt', `sk-proj-${'x'.repeat(30)}`), '');
  assert.match(keyProblem('chatgpt', KEY), /OpenAI/);
  assert.match(keyProblem('chatgpt', 'corta'), /completa/);
});

test('modelos de OpenAI: el más nuevo y completo primero', () => {
  assert.deepEqual(rankGpt(['gpt-4o', 'gpt-5-mini', 'gpt-5.2-pro', 'gpt-5.2', 'gpt-5.2-2025-12-11', 'gpt-4o-audio-preview', 'gpt-5.2-codex', 'whisper-1', 'gpt-image-1', 'gpt-5.2-chat-latest', 'gpt-4-0613']),
    ['gpt-5.2', 'gpt-5.2-pro', 'gpt-5-mini', 'gpt-4o']);
});

test('Claude: petición, esfuerzo según la potencia y respuesta', async () => {
  const [out, calls] = await withFetch(() => sse('Hola'), () => complete(claude, 'Di hola'));
  assert.equal(out, 'Hola');
  const c = calls[0];
  assert.match(c.url, /^https:\/\/api\.anthropic\.com\/v1\/messages/);
  assert.equal(c.headers.get('authorization'), `Bearer ${KEY}`);
  assert.equal(c.headers.get('anthropic-dangerous-direct-browser-access'), 'true');
  assert.equal(c.body.output_config.effort, 'high');
  assert.equal(c.body.fallbacks, 'default');
  assert.ok(!('temperature' in c.body));
  const [, haiku] = await withFetch(() => sse('Hola'), () => complete({ ...claude, model: 'claude-haiku-5-5' }, 'x'));
  assert.ok(!('fallbacks' in haiku[0].body));
});

test('Claude: errores claros y sin reintentos inútiles', async () => {
  const err = (type, message) => ({ type: 'error', error: { type, message } });
  let [e, calls] = await withFetch(() => json(401, err('authentication_error', 'invalid x-api-key')), () => complete(claude, 'x'));
  assert.match(e.message, /no es válida/); assert.equal(calls.length, 1);
  [e] = await withFetch(() => json(400, err('invalid_request_error', 'Your credit balance is too low')), () => complete(claude, 'x'));
  assert.match(e.message, /saldo/);
  [e] = await withFetch(() => sse('', 'refusal'), () => complete(claude, 'x'));
  assert.match(e.message, /prefirió no responder/);
});

test('ChatGPT: petición y errores', async () => {
  const cfg = { baseUrl: DIRECT.chatgpt.baseUrl, apiKey: `sk-${'y'.repeat(30)}`, model: 'gpt-5.2' };
  const [out, calls] = await withFetch(() => json(200, { choices: [{ message: { content: 'Hola' } }] }), () => complete(cfg, 'x'));
  assert.equal(out, 'Hola');
  assert.equal(calls[0].url, 'https://api.openai.com/v1/chat/completions');
  assert.ok(!('temperature' in calls[0].body));
  const [e, again] = await withFetch(() => json(429, { error: { code: 'insufficient_quota', message: 'quota' } }), () => complete(cfg, 'x'));
  assert.match(e.message, /saldo/); assert.equal(again.length, 1);
});

test('al conectar se comprueba la clave y se ofrecen los modelos', async () => {
  const page = (ids) => json(200, { data: ids.map((id) => ({ type: 'model', id, display_name: id, created_at: '2026-01-01T00:00:00Z' })), has_more: false, first_id: null, last_id: null });
  const [c] = await withFetch(() => page(['claude-sonnet-5-5', 'claude-haiku-5-5']), () => connectDirect('claude', KEY));
  assert.deepEqual(c.map((x) => x[0]), ['claude-sonnet-5-5', 'claude-haiku-5-5']);
  const [g] = await withFetch(() => page(['gpt-5.2', 'gpt-5.2-mini', 'tts-1']), () => connectDirect('chatgpt', `sk-${'y'.repeat(30)}`));
  assert.deepEqual(g.map((x) => x[0]), ['gpt-5.2', 'gpt-5.2-mini']);
});

test('servidor del teléfono: dirección y enlace de Termux', () => {
  assert.equal(candidates('127.0.0.1')[0], 'http://127.0.0.1:3001/v1');
  assert.equal(candidates('192.168.1.5')[0], 'http://192.168.1.5:31416/v1');
  const k = `freellmapi-${'a'.repeat(32)}`;
  assert.deepEqual(parseConnect(`reelforge://conectar?h=127.0.0.1:3002&k=${k}`), { host: '127.0.0.1:3002', key: k });
  assert.equal(parseConnect(`reelforge://conectar?h=203.0.113.9:80&k=${k}`), null); // never somebody else's server
  assert.equal(parseConnect('reelforge://conectar?h=127.0.0.1:3002&k=x'), null);
  assert.equal(parseConnect('https://example.com'), null);
});

test('el instalador lleva la huella del paquete publicado', () => {
  const sha = createHash('sha256').update(readFileSync(new URL('../public/termux/servidor.tgz', import.meta.url))).digest('hex');
  const sh = readFileSync(new URL('../public/termux.sh', import.meta.url), 'utf8');
  assert.ok(sh.includes(`SHA256=${sha}`));
  assert.ok(!sh.includes('\r'));
});

test('el comando de los botones es el mismo en la app, en Android y en el instalador', () => {
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const java = read('android/app/src/main/java/io/github/humanx123/reelforge/TermuxPlugin.java').match(/INSTALL = "([^"]+)"/)[1];
  const js = read('src/main.js').match(/TERMUX_CMD = '([^']+)'/)[1];
  assert.equal(java, `${js} -s -- --botones`);
  assert.ok(read('public/termux.sh').includes('--botones)'));
});

test('ningún manejador de teclado cancela las teclas al devolver false', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /onkey(down|press|up)\s*[=:]\s*\(?\w*\)?\s*=>\s*[^{\s]/);
});
