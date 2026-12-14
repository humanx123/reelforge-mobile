import test from 'node:test';
import assert from 'node:assert/strict';
import * as SC from '../src/scenes.js';
import * as IL from '../src/illus.js';
import * as MU from '../src/music.js';
import * as LLM from '../src/llm.js';
import { PROPS, PALETTES, findProp } from '../src/props.js';
import { goodSvg, parseSvg } from '../src/svg.js';

const S = { baseUrl: 'http://127.0.0.1:1/v1', apiKey: 'k', model: 'm', power: 'alta', lang: 'es', skills: [] };
const reply = (x) => new Response(JSON.stringify({ choices: [{ message: { content: typeof x === 'string' ? x : JSON.stringify(x) } }] }));
// Answers by what is asked, so the order of the calls does not matter.
const engine = (rules) => { const asked = []; globalThis.fetch = async (_, q) => { const t = JSON.parse(q.body).messages.at(-1).content; asked.push(t); const hit = rules.find(([re]) => re.test(t)); assert.ok(hit, `sin respuesta para: ${t.slice(0, 80)}`); return reply(typeof hit[1] === 'function' ? hit[1](t) : hit[1]); }; return asked; };
const reel = (x = {}) => ({ id: 'r1', title: 'Oír otra vez', hook: 'Nacieron sordos. Una inyección les permitió oír.'.replace('. ', ', '), script: 'Un gen dañado cortaba la señal.\nUn virus modificado llevó la copia correcta.\nDe 6 niños tratados, 5 recuperaron audición.', cta: '¿Te la pondrías?', motion: 'ilustrado', board: null, voiceDur: 0, ...x });
const good = { pal: 'violeta', scenes: [
  { head: 'Nacieron sordos. *Ahora oyen*', t: 'cambio', a: 'persona_seria', b: 'persona', keyword: 'sordos' },
  { head: 'La señal *no llegaba*', t: 'contra', a: 'oido', b: 'cerebro', sign: 'x', keyword: 'gen dañado' },
  { head: 'Un virus *mensajero*', t: 'entra', a: 'virus_bueno', b: 'oido' },
  { head: '*5 de 6* niños', t: 'conteo', a: 'persona', n: 6, m: 5 }, {}] };

test('un buen plan se usa tal cual, con una sola llamada', async () => {
  const p = reel(), asked = engine([[/director de arte/, good]]);
  p.board = await SC.planScenes(S, p);
  assert.equal(asked.length, 1); assert.equal(p.pal, 'violeta');
  assert.deepEqual(p.board.slice(0, 4).map((s) => s.art.t), ['cambio', 'contra', 'entra', 'conteo']);
  assert.deepEqual([p.board[3].art.n, p.board[3].art.m], [6, 5]); assert.equal(p.board[1].keyword, 'gen dañado');
});

test('sólo se corrigen las escenas flojas, y una cifra inventada nunca llega al video', async () => {
  const weak = structuredClone(good); weak.scenes[2] = { head: 'Cura al 97%', t: 'numero', value: '97%', a: 'virus_bueno' };
  const p = reel(), asked = engine([[/director de arte/, weak], [/necesitan corrección/, { scenes: [{ n: 3, ...good.scenes[2] }] }]]);
  p.board = await SC.planScenes(S, p);
  assert.equal(asked.length, 2); assert.match(asked[1], /- Escena 3:/); assert.doesNotMatch(asked[1], /- Escena 2:/);
  assert.equal(p.board[2].art.t, 'entra'); assert.ok(!JSON.stringify(p.board).includes('97'));
});

test('con respuestas inútiles el reel se dibuja igual', async () => {
  for (const bad of [{}, { scenes: 'x' }, { scenes: [null, 3, { t: 'constructor', a: '__proto__' }] }]) {
    const p = reel(); engine([[/./, bad]]);
    p.board = await SC.planScenes({ ...S, power: 'rapida' }, p);
    assert.equal(p.board.length, 5);
    for (const s of p.board.slice(0, -1)) { const a = IL.fillArt(s.art, s); assert.ok(Object.hasOwn(IL.TEMPLATES, a.t)); if (a.a) assert.ok(PROPS[a.a], a.a); }
  }
});

test('lo que falta en la biblioteca lo dibuja el modelo, y un SVG peligroso o vacío se descarta', async () => {
  const svg = `<svg viewBox="-170 -170 340 340">${'<circle cx="0" cy="0" r="90" fill="#f80"/><rect x="-40" y="-40" width="80" height="80" fill="#fff"/><path d="M-90 0L90 0L0 90Z" fill="#08f"/>'.repeat(3)}</svg>`;
  assert.ok(goodSvg(svg)); assert.ok(!goodSvg('<svg><script>alert(1)</script></svg>')); assert.equal(parseSvg('<svg onload="x()"></svg>').length, 0);
  const plan = structuredClone(good); plan.scenes[1].a = 'medusa azul'; plan.nuevos = [{ name: 'medusa azul', what: 'una medusa' }];
  for (const [draw, ok] of [[svg, true], ['<svg></svg>', false]]) {
    const p = reel(); engine([[/director de arte/, plan], [/^Dibuja/, draw], [/necesitan corrección/, { scenes: [] }]]);
    p.board = await SC.planScenes(S, p);
    assert.equal(!!p.draws?.medusa_azul, ok); assert.equal(p.board[1].art.a === '#medusa_azul', ok);
  }
});

test('cada plantilla puede elegirse a mano y siempre queda completa', () => {
  const sc = { text: 'El virus entra en la célula.', keyword: 'virus' };
  for (const t of Object.keys(IL.TEMPLATES)) {
    const a = IL.fillArt({ t, head: 'x' }, sc);
    for (const k of IL.TEMPLATES[t].need) assert.ok(k === 'items' ? a.items.length > 1 : a[k] !== undefined && a[k] !== '', `${t}.${k}`);
    for (const k of ['a', 'b']) if (a[k]) assert.ok(PROPS[a[k]]);
  }
  assert.equal(findProp('constructor') || '', ''); assert.ok(Object.hasOwn(PALETTES, IL.paletteOf({ id: 'z', pal: 'nada' })));
});

test('más diálogo entra donde toca, se puede ocultar y las escenas que ya estaban no cambian', async () => {
  const p = reel(); engine([[/director de arte/, good]]); p.board = await SC.planScenes(S, p);
  const before = p.board.map((s) => JSON.stringify(s.art));
  engine([[/Amplía la narración/, { lines: [{ after: 1, text: '—¿Y eso duele? —Casi nada.' }, { after: 9, text: 'Un gen dañado cortaba la señal.' }] }]]);
  const r = await SC.moreLines(S, p, { kind: 'dialogo', n: 2 });
  assert.deepEqual(r.added, ['—¿Y eso duele?', '—Casi nada.']); // what was already said is not repeated
  p.script = r.script; for (const x of r.added) SC.setHidden(p, x, true);
  assert.deepEqual(SC.alignBoard(p), [2, 3]);
  assert.equal(p.board.length, 7); assert.deepEqual([0, 1, 4, 5].map((i) => JSON.stringify(p.board[i].art)), before.slice(0, 4));
  assert.deepEqual(p.board.map((s) => !!s.mute), [false, false, true, true, false, false, false]);
  assert.deepEqual(SC.phrases(p).length, SC.phraseTimes(p).length); // hidden lines are still narrated
  SC.setHidden(p, r.added[0], false); SC.setHidden(p, r.added[1], false); assert.ok(!p.hidden && p.board.every((s) => !s.mute));
  engine([[/necesitan corrección/, { scenes: [{ n: 3, t: 'globo', a: 'persona', say: '¿Y eso duele?' }, { n: 4, t: 'solo', a: 'bien' }] }]]);
  assert.equal(await SC.newIdeas(S, p, [2, 3]), 2); assert.equal(p.board[2].art.t, 'globo'); assert.equal(JSON.stringify(p.board[1].art), before[1]);
});

test('en automático se usan los modelos más fuertes que ofrece el servidor', async () => {
  LLM.forgetRank(); const used = [];
  globalThis.fetch = async (u, q) => { if (String(u).endsWith('/models')) return new Response(JSON.stringify({ data: ['llama-3.1-8b-instant', 'claude-sonnet-5', 'gemini-2.5-flash-lite'].map((id) => ({ id })) })); used.push(JSON.parse(q.body).model); return reply(good); };
  const p = reel(); p.board = await SC.planScenes({ ...S, model: 'auto' }, p);
  assert.match(used[0], /claude/); LLM.forgetRank();
});

test('la música se valida nota por nota y siempre hay una', async () => {
  const p = reel({ title: 'Alerta', hook: 'Brote grave', script: 'El virus es un peligro.\nHay riesgo.' });
  assert.equal(MU.moodOf(p), 'urgente'); assert.equal(MU.scoreOf(p).mood, 'urgente'); assert.equal(MU.scoreOf({ ...p, mood: 'calma' }).mood, 'calma');
  const ai = { mood: 'epico', name: 'Amanecer', bpm: 96, chords: ['Dm', 'Bb', 'F', 'C', 'H9'], melody: [0, null, 2, 3, 99, null, 1, 0], lead: 'cuerdas', kick: 'x.......x.......', snare: 'mal', hat: 7, peak: 0.7 };
  engine([[/compositor/, ai]]); const s = await MU.composeMusic(S, p, {});
  assert.deepEqual([s.by, s.mood, s.name, s.bpm, s.chords, s.lead], ['ia', 'epico', 'Amanecer', 96, ['Dm', 'Bb', 'F', 'C'], 'cuerdas']);
  assert.equal(Math.max(...s.melody), 7); for (const k of ['kick', 'snare', 'hat']) assert.match(s[k], /^[x.]{16}$/);
  engine([[/compositor/, { chords: ['nada'], melody: [] }]]); assert.equal((await MU.composeMusic(S, p, { mood: 'triste' })).by, 'app');
  for (const mood of Object.keys(MU.MOODS)) for (const d of [4, 31.7, 120]) {
    const list = MU.notes(MU.autoScore(p, mood), d); assert.ok(list.length > 5);
    for (const n of list) assert.ok(n.t >= 0 && n.t + n.d <= d + 1e-6 && n.f >= 0 && n.f < 5000 && Number.isFinite(n.v), JSON.stringify(n));
  }
});

test('the strongest models: Gemini Pro counts, small and non-chat ones do not', async () => {
  const { rankModels } = await import('../src/llm.js');
  const ids = ['gemini-2.5-flash', 'gpt-6-mini', 'gemini-3.1-pro-preview', 'openai/gpt-6:batch', 'google/gemini-3-pro-image', 'llama-3.3-70b', 'anthropic/claude-sonnet-5.5', 'auto'].map((id) => ({ id }));
  assert.equal(rankModels(ids, 4), 'anthropic/claude-sonnet-5.5, gemini-3.1-pro-preview, llama-3.3-70b, auto');
});
