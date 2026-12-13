import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOKS, contrast, onColor, resolve, enterScene } from '../src/looks.js';

test('cada estilo tiene nombre y su texto se lee sobre el fondo', () => {
  assert.ok(Object.keys(LOOKS).length >= 20);
  assert.equal(new Set(Object.values(LOOKS).map((l) => l.name)).size, Object.keys(LOOKS).length);
  for (const [k, l] of Object.entries(LOOKS)) {
    assert.ok(l.name && l.ink && l.enter, k);
    if (!l.p) continue;
    // The outline style paints its white text over a thick black border.
    if (l.ink !== 'outline') assert.ok(contrast(l.p[0], l.p[1]) >= 4.5, `${k}: texto`);
    if (l.ink !== 'outline') assert.ok(contrast(l.p[0], l.p[2]) >= 3, `${k}: acento ${contrast(l.p[0], l.p[2]).toFixed(1)}`);
    assert.ok(contrast(l.p[2], onColor(l.p[2])) >= 4.5, `${k}: botón`);
  }
});

test('sin estilo conocido se usa Limpio con el tema del usuario', () => {
  const th = { accent: '#ff5a2a', text: '#ffffff', bg: '#000000' };
  assert.equal(resolve('no-existe', th).accent, '#ff5a2a');
  assert.equal(resolve('suizo', th).light, true);
  assert.equal(enterScene(null, 'zoom', 2), 1);
});
