import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { narrationOf, pcVoices, pcSpeak, PC_VOICE_MAX } from '../src/pcvoice.js';

// Relay simulado de la PC (no llama a VoiceStudio real ni gasta nada).
function fakeRelay(seen) {
  const srv = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
      if (req.headers.authorization !== 'Bearer clave-prueba') { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end('{"error":"Vuelve a conectar el celular con la PC."}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/reelforge/voice/pc') return res.end(JSON.stringify({ voices: [{ id: 'perfil-ana', name: 'Ana' }] }));
      if (req.url === '/reelforge/voice/pc/hablar') return res.end(JSON.stringify({ audio: Buffer.from('ID3mp3').toString('base64'), mime: 'audio/mpeg' }));
      res.writeHead(404); res.end('{}');
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

const conRelay = (srv) => ({ pc: { pc: 'PC-PRUEBA' }, baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, apiKey: 'clave-prueba' });

test('narrationOf une las frases con pausa, sin signos repetidos', () => {
  assert.equal(narrationOf(['Hola mundo!', ' ¿Qué tal? ', 'Adiós...']), 'Hola mundo. ¿Qué tal. Adiós.');
  assert.equal(narrationOf([]), '');
  assert.equal(narrationOf(['  ', null]), '');
});

test('pcVoices lista los perfiles de VoiceStudio de la PC', async () => {
  const seen = [];
  const srv = await fakeRelay(seen);
  try {
    assert.deepEqual(await pcVoices(conRelay(srv)), [{ id: 'perfil-ana', name: 'Ana' }]);
    assert.equal(seen.at(-1).url, '/reelforge/voice/pc');
    assert.equal(seen.at(-1).auth, 'Bearer clave-prueba');
  } finally { srv.close(); }
});

test('pcSpeak manda sólo el texto y el perfil, y devuelve el MP3', async () => {
  const seen = [];
  const srv = await fakeRelay(seen);
  try {
    const r = await pcSpeak(conRelay(srv), 'perfil-ana', 'Hola   mundo');
    assert.equal(await r.blob.text(), 'ID3mp3');
    assert.equal(r.blob.type, 'audio/mpeg');
    const sent = JSON.parse(seen.at(-1).body);
    assert.deepEqual(sent, { voice: 'perfil-ana', text: 'Hola mundo' });
  } finally { srv.close(); }
});

test('sin PC conectada, sin perfil o con guion demasiado largo, falla antes de la red', async () => {
  await assert.rejects(pcVoices({}), /Conecta tu PC/);
  await assert.rejects(pcSpeak({}, 'x', 'y'), /Conecta tu PC/);
  await assert.rejects(pcSpeak({ pc: { pc: 'p' }, baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k' }, '', 'hola'), /Elige una voz/);
  await assert.rejects(pcSpeak({ pc: { pc: 'p' }, baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k' }, 'v', 'a'.repeat(PC_VOICE_MAX + 1)), /muy largo/);
});

test('un relay que no contesta o rechaza la clave da un mensaje legible', async () => {
  await assert.rejects(pcVoices({ pc: { pc: 'p' }, baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k' }), /No encuentro tu PC/);
  const srv = await fakeRelay([]);
  try {
    await assert.rejects(pcSpeak({ ...conRelay(srv), apiKey: 'mala' }, 'perfil-ana', 'hola'), /Vuelve a conectar/);
  } finally { srv.close(); }
});
