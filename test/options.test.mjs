import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as OP from '../src/options.js';
import * as SC from '../src/scenes.js';
import { direct, shotAt, SHOTS, CUTS, PLACES } from '../src/director.js';
import { LOOKS } from '../src/looks.js';

const S = { niche: 'ciencia', lang: 'es', power: 'alta', baseUrl: 'http://x/v1', skills: null };
const words = (n, per = 10) => Array.from({ length: n }, (_, i) => `pal${i}${(i + 1) % per ? '' : '.'}`).join(' ');
const answers = (list) => { const asked = []; globalThis.fetch = async (_, q) => { asked.push(JSON.parse(q.body).messages[0].content); const a = list[Math.min(asked.length, list.length) - 1]; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(a) } }] })); }; return asked; };

test('las opciones inválidas vuelven a un valor seguro', () => {
  const o = OP.cleanOptions({ seconds: 9999, pace: 'x', look: 'constructor', anims: ['datos', 'toString', 'datos'], shots: 'macro', cuts: ['giro'] });
  assert.deepEqual([o.seconds, o.pace, o.look, o.anims, o.shots, o.cuts], [OP.MAX_SECONDS, 'normal', 'auto', ['datos'], [], ['giro']]);
  assert.equal(OP.cleanOptions({ seconds: '' }).seconds, 30); assert.equal(OP.cleanOptions({ seconds: 3 }).seconds, OP.MIN_SECONDS);
  assert.deepEqual(OP.limitsOf(undefined), {}); assert.deepEqual(OP.limitsOf({}), {});
});

test('el presupuesto de palabras da la duración pedida', () => {
  for (const seconds of [15, 30, 45, 60, 90, 120]) for (const pace of Object.keys(OP.PACES)) {
    const b = OP.budget({ seconds, pace });
    const secs = SC.scriptSeconds({ hook: words(8, 99), script: words(b.words - 14), cta: words(6, 99) });
    assert.ok(Math.abs(secs - seconds) < 1, `${seconds}: ${secs}`); assert.ok(b.body >= 2);
  }
  assert.ok(OP.budget({ seconds: 30, pace: 'rapido' }).body > OP.budget({ seconds: 30, pace: 'calma' }).body);
});

test('el guion se pide con duración, estilo, animaciones y tomas, y sin la regla vieja de 25 a 45 s', () => {
  const x = SC.scriptPrompt('tema', S, { options: { seconds: 60, look: 'vhs', anims: ['transforma', 'datos'], shots: ['macro'], places: ['mar'] } });
  for (const s of ['60 segundos', 'VHS', 'transformaciones', 'se multiplica', 'primer plano', 'mar']) assert.ok(x.includes(s), s);
  assert.ok(!/25 a 45|de 4 a 7/.test(x)); assert.ok(!x.includes('"look"'));
  assert.ok(SC.scriptPrompt('tema', S, {}).includes('"look"'));
});

test('un guion corto o largo se corrige hasta la duración pedida', async () => {
  const long = { title: 't', hook: words(8, 99), script: words(150), cta: words(6, 99) }, good = { ...long, script: words(62) };
  const asked = answers([{ ...long, look: 'papel' }, good]);
  const p = await SC.writeScript(S, 'tema', { options: { seconds: 30 } });
  assert.equal(asked.length, 2); assert.match(asked[1], /se pasa: tiene 164 palabras/); assert.ok(Math.abs(SC.scriptSeconds(p) - 30) < 1);
  assert.equal(p.look, 'papel'); assert.equal(p.opts.seconds, 30);
  answers([long, { hook: 'x' }, { script: words(400) }]); // useless corrections: the first script survives
  assert.equal((await SC.writeScript(S, 'tema', { options: { seconds: 30, look: 'vhs' } })).script, SC.splitScript(long.script).join('\n'));
});

test('el storyboard sólo usa lo elegido', async () => {
  const p = { id: 'a', title: 't', hook: 'El virus invade la célula', script: 'Un 30% mejora.\nEso daña las neuronas.\nLa bacteria se multiplica.', cta: '¿Tú qué opinas?', opts: { anims: ['transforma'], shots: ['macro', 'grua'], places: ['cuerpo', 'mar'], cuts: ['giro', 'zoom'] } };
  const sc = { kind: 'stat', value: '30%', icon: 'virus', place: 'ciudad', action: 'choca', shots: ['orbita', 'grua'], cut: 'persiana' };
  const asked = answers([{ scenes: [sc, sc, { ...sc, kind: 'icon', action: 'rompe' }, sc, sc] }]);
  p.board = await SC.planScenes(S, p);
  assert.ok(asked.every((x) => x.includes('"shots" sólo puede usar: macro, grua')));
  assert.equal(p.board[1].kind, 'icon'); assert.equal(p.board[2].action, 'rompe');
  for (let take = 0; take < 30; take++) for (const d of direct(p.board, 'a', take, OP.limitsOf(p.opts))) {
    assert.ok(['macro', 'grua'].includes(d.shots[0]) && d.shots.length <= 2); assert.ok(['cuerpo', 'mar'].includes(d.place)); assert.ok(['giro', 'zoom'].includes(d.cut));
  }
});

test('con una sola toma, lugar o corte el director no falla ni repite la toma dentro de la escena', () => {
  const b = ['uno', 'dos', 'tres'].map((text) => ({ kind: 'icon', text, icon: 'brain' }));
  for (const k of Object.keys(SHOTS)) { const d = direct(b, 'z', 1, { shots: [k] }); assert.ok(d.every((x) => x.shots.length === 1 && x.shots[0] === k)); assert.equal(shotAt(d[0].shots, 5, 6, 9).n, 1); }
  for (const k of Object.keys(CUTS)) assert.ok(direct(b, 'z', 0, { cuts: [k] }).every((x) => x.cut === k));
  for (const k of Object.keys(PLACES)) assert.ok(direct(b, 'z', 0, { places: [k] }).every((x) => x.place === k));
  assert.ok(direct([{ ...b[0], place: 'mar' }], 'z', 0, { places: ['red'] })[0].place === 'mar'); // a change made by hand wins
  assert.ok(Object.keys(LOOKS).every((look) => OP.summary({ look }).includes(LOOKS[look].name)));
});

test('si sólo se piden transformaciones y la IA no dio ninguna, al menos una de cada dos escenas transforma', () => {
  const b = Array.from({ length: 6 }, (_, i) => ({ kind: 'icon', text: `frase ${i}`, icon: 'brain' }));
  for (let take = 0; take < 20; take++) assert.equal(direct(b, 'z', take, OP.limitsOf({ anims: ['transforma'] })).filter((d) => d.action === 'crece').length, 3);
});
