import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePairQr, hostOf } from '../src/pair.js';
import { parseFeed, parseManual, channelName } from '../src/channels.js';
import { idFor } from '../src/notify.js';

test('QR de emparejamiento', () => {
  assert.deepEqual(parsePairQr('reelforge://pair?h=192.168.1.193:31416,10.0.0.4:31416&c=123456'), { hosts: ['192.168.1.193:31416', '10.0.0.4:31416'], code: '123456' });
  assert.equal(parsePairQr('https://evil.example/pair?h=x&c=123456'), null);
  assert.equal(parsePairQr('reelforge://pair?h=1.2.3.4:31416&c=12'), null);
  assert.equal(hostOf('http://192.168.1.5/'), '192.168.1.5:31416');
  assert.equal(hostOf('192.168.1.5:9000'), '192.168.1.5:9000');
});

test('feed de YouTube', () => {
  const xml = `<feed><author><name>Ciencia &amp; Más</name></author><entry><title>Lo que nadie te dice</title><link rel="alternate" href="https://youtu.be/x"/><published>2026-11-01T10:00:00+00:00</published><media:starRating count="40"/><media:statistics views="12345"/></entry><entry><title>Otro</title><published>2026-10-01T00:00:00Z</published><media:statistics views="9"/></entry></feed>`;
  assert.equal(channelName(xml), 'Ciencia & Más');
  const v = parseFeed(xml);
  assert.equal(v.length, 2);
  assert.deepEqual({ t: v[0].title, d: v[0].date, n: v[0].views, l: v[0].likes }, { t: 'Lo que nadie te dice', d: '2026-11-01', n: 12345, l: 40 });
});

test('videos pegados a mano', () => {
  const v = parseManual('El café | 12.4K\nOtro video - 1200 vistas\nSin número');
  assert.deepEqual(v.map((x) => x.views), [12400, 1200, 0]);
  assert.equal(v[1].title, 'Otro video');
});

test('id de notificación estable', () => {
  assert.equal(idFor('abc'), idFor('abc'));
  assert.ok(idFor('abc') > 0 && idFor('abc') < 2 ** 31);
});
