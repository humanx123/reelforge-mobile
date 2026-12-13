import { test } from 'node:test';
import assert from 'node:assert/strict';
import { direct, varied, shotAt, camera, SHOTS, PAIRS } from '../src/director.js';
import { normalizeBoard } from '../src/scenes.js';
import { enabledSkills, isOn, SKILLS } from '../src/skills.js';

const words = ['Tu cerebro se limpia cuando duermes', 'El virus invade la célula', 'Un 30% mejora', 'La bacteria se multiplica en el intestino', 'El cuerpo se protege', 'Eso daña las neuronas', 'Las plantas también lo hacen', '¿Tú qué opinas?'];
const board = words.map((text, i) => ({ kind: i ? (i === 2 ? 'stat' : i === 7 ? 'cta' : 'icon') : 'hook', text, icon: 'brain' }));

test('la dirección es la misma siempre y cambia con otra toma', () => {
  assert.deepEqual(direct(board, 'a', 0), direct(board, 'a', 0));
  assert.notDeepEqual(direct(board, 'a', 0), direct(board, 'a', 1));
});

test('dos escenas seguidas nunca repiten lugar, acción ni primera toma', () => {
  for (let k = 0; k < 60; k++) {
    const d = direct(board, `p${k}`, k % 4);
    for (let i = 1; i < d.length; i++) for (const f of [(x) => x.place, (x) => x.action, (x) => x.shots[0]]) assert.notEqual(f(d[i]), f(d[i - 1]), `${k}:${i}`);
    d.forEach((x) => { assert.equal(new Set(x.shots).size, 3); if (PAIRS.includes(x.action) && x.action !== 'protege') assert.ok(x.icon2); });
  }
});

test('se respeta lo que eligen la IA o el usuario y se ignora lo inválido', () => {
  const b = board.map((s) => ({ ...s })); Object.assign(b[3], { place: 'mar', action: 'rompe', shots: ['macro', 'nada', 'grua'], cut: 'giro' }); b[4].place = 'marte';
  const d = direct(b, 'a')[3];
  assert.deepEqual([d.place, d.action, d.cut, d.shots.slice(0, 2)], ['mar', 'rompe', 'giro', ['macro', 'grua']]);
  const p = { script: words.slice(1, 7), hook: words[0], cta: words[7] };
  const n = normalizeBoard({ scenes: [{}, { place: 'marte', action: 'late', img: 'foto1', shots: ['macro', 'x'] }] }, p);
  assert.deepEqual([n[1].place, n[1].action, n[1].img, n[1].shots], [undefined, 'late', 'foto1', ['macro']]);
});

test('la IA no puede repetir la escena anterior', () => {
  const v = varied([{ place: 'mar', action: 'late', shots: ['macro', 'grua'] }, { place: 'mar', action: 'late', shots: ['macro', 'grua'] }]);
  assert.deepEqual(v[1], { shots: ['grua'] });
});

test('las tomas cubren la escena entera y la cámara da números válidos', () => {
  const s = ['macro', 'grua', 'orbita'];
  assert.equal(shotAt(s, 0.5, 1.5).n, 1); assert.equal(shotAt(s, 3, 3.5, 7).name, 'grua'); assert.equal(shotAt(s, 5.9, 6, 12).name, 'orbita');
  for (const k of Object.keys(SHOTS)) for (const t of [0, 0.4, 2]) for (const v of Object.values(camera(k, t, 2, -1))) assert.ok(Number.isFinite(v), k);
});

test('las skills nuevas llegan encendidas a quien ya eligió las suyas', () => {
  assert.ok(isOn({ skills: [] }, 'direccion-camara'));
  assert.ok(!isOn({ skills: [], skillsSeen: true }, 'direccion-camara'));
  assert.equal(enabledSkills({}).length, SKILLS.length);
});

test('por azar nunca se elige una acción que contradiga la frase', () => {
  const b = Array.from({ length: 8 }, (_, i) => ({ kind: 'icon', text: `una idea tranquila ${i}`, icon: 'brain' }));
  for (let k = 0; k < 40; k++) for (const d of direct(b, `n${k}`)) assert.ok(['late', 'cae', 'gira', 'viaja', 'aparece', 'orbita', 'rodea'].includes(d.action), d.action);
  assert.equal(direct([{ kind: 'icon', text: 'eso daña las neuronas', icon: 'brain' }], 'x')[0].action, 'rompe');
});
