import test from 'node:test';
import assert from 'node:assert/strict';
import * as SC from '../src/scenes.js';
import { merge, shortRef, fullRef, normDoi } from '../src/biblio.js';

const reel = () => {
  const p = { hook: 'Los tardígrados sobreviven al espacio.', script: 'Una proteína los protege.\nSe vuelve gel cuando hay estrés.\nAsí frenan el daño celular.', cta: 'Sígueme para más ciencia.' };
  p.board = SC.normalizeBoard({ scenes: SC.phrases(p).map((text) => ({ text, kind: 'icon', headline: text.split(' ')[1] })) }, p);
  return p;
};

test('mover una escena cambia el orden del guion y conserva gancho y cierre', () => {
  const p = reel();
  SC.moveScene(p, 2, -1);
  assert.deepEqual(SC.phrases(p), ['Los tardígrados sobreviven al espacio.', 'Se vuelve gel cuando hay estrés.', 'Una proteína los protege.', 'Así frenan el daño celular.', 'Sígueme para más ciencia.']);
  assert.equal(p.board[1].text, 'Se vuelve gel cuando hay estrés.');
  assert.equal(p.board[0].kind, 'hook');
  assert.equal(p.board.at(-1).kind, 'cta');
  // subir la primera o bajar la última no hace nada
  const before = JSON.stringify(p.board);
  SC.moveScene(p, 0, -1); SC.moveScene(p, 4, 1);
  assert.equal(JSON.stringify(p.board), before);
});

test('subir una escena al primer lugar la vuelve el gancho', () => {
  const p = reel();
  SC.moveScene(p, 1, -1);
  assert.equal(p.hook, 'Una proteína los protege.');
  assert.equal(p.board[0].kind, 'hook');
  assert.notEqual(p.board[1].kind, 'hook');
});

test('agregar y borrar escenas', () => {
  const p = reel();
  SC.addScene(p, 2, 'Nueva frase añadida aquí.', { show: 'titular' });
  assert.equal(p.board.length, 6);
  assert.equal(p.board[2].text, 'Nueva frase añadida aquí.');
  assert.equal(p.board[2].show, 'titular');
  assert.equal(SC.phrases(p)[2], 'Nueva frase añadida aquí.');
  SC.removeScene(p, 2);
  assert.equal(p.board.length, 5);
  assert.ok(!SC.phrases(p).includes('Nueva frase añadida aquí.'));
});

test('cambiar el guion con voz grabada avisa que la voz ya no coincide', () => {
  const p = { ...reel(), voiceDur: 12, marks: [0, 2, 4, 6, 8] };
  SC.moveScene(p, 1, 1);
  assert.equal(p.voiceStale, true);
  assert.equal(p.marks, null);
});

test('segundos fijos por escena, sin voz', () => {
  const p = reel();
  p.board[1].secs = 4;
  const t = SC.phraseTimes(p, 0);
  assert.equal(+(t[1].end - t[1].start).toFixed(2), 4);
  for (let i = 1; i < t.length; i++) assert.equal(+t[i].start.toFixed(4), +t[i - 1].end.toFixed(4));
  // sin segundos fijos todo queda igual que antes
  const q = reel();
  assert.deepEqual(SC.phraseTimes(q, 0), SC.phraseTimes({ ...q, board: null }, 0));
});

test('con voz, la escena nunca corta la frase y la voz se pausa en el hueco', () => {
  const p = reel();
  const nat = SC.phraseTimes(p, 10);
  p.board[2].secs = 6;
  p.board[3].secs = 1; // menos que su frase: se respeta la voz
  const t = SC.phraseTimes(p, 10);
  assert.ok(t[2].end - t[2].start >= 6 - 1e-9);
  assert.ok(Math.abs((t[3].end - t[3].start) - (nat[3].end - nat[3].start)) < 1e-9);
  assert.ok(t.every((x) => x.vs != null && x.ve > x.vs));
  // al inicio de la escena 2 suena su tramo; al final de la escena (hueco) no hay voz
  assert.ok(Math.abs(SC.voiceAt(t, t[2].start + 0.01, 10) - (t[2].vs + 0.01)) < 1e-9);
  assert.equal(SC.voiceAt(t, t[2].end - 0.01, 10), null);
});

test('voiceAt sin tramos sigue el retraso normal', () => {
  const p = reel();
  const t = SC.phraseTimes(p, 10);
  assert.equal(SC.voiceAt(t, 0.1, 10), null);
  assert.ok(Math.abs(SC.voiceAt(t, 1.25, 10) - 1) < 1e-9);
});

test('secsOf limita y redondea', () => {
  assert.equal(SC.secsOf({ secs: 0.4 }), 0);
  assert.equal(SC.secsOf({ secs: 3.3 }), 3.5);
  assert.equal(SC.secsOf({ secs: 99 }), 30);
  assert.equal(SC.secsOf({ secs: 'x' }), 0);
});

test('el tipo de escena se guarda y uno inválido se quita', () => {
  const p = reel();
  const b = SC.normalizeBoard({ scenes: p.board.map((s, i) => ({ ...s, show: i === 1 ? 'cifra' : i === 2 ? 'nada' : undefined })) }, p);
  assert.equal(b[1].show, 'cifra');
  assert.equal(b[2].show, undefined);
  assert.ok(Object.keys(SC.SHOWS).length >= 8);
});

test('bibliografía: une por DOI y cita corto', () => {
  const a = { src: 'OpenAlex', title: 'Labile assembly of a tardigrade protein induces biostasis', doi: '10.1002/pro.4941', year: 2024, journal: 'Protein Science', authors: ['Silvia Sanchez-Martinez', 'Kenny Nguyen'], cites: 30, abstract: 'x' };
  const b = { ...a, src: 'PubMed', pmid: '123', abstract: '', cites: 0 };
  const m = merge([[a], [b]]);
  assert.equal(m.length, 1);
  assert.equal(m[0].pmid, '123');
  assert.match(m[0].src, /OpenAlex · PubMed/);
  assert.equal(shortRef(a), 'Sanchez-Martinez et al., Protein Science (2024)');
  assert.match(fullRef(a), /https:\/\/doi\.org\/10\.1002\/pro\.4941$/);
  assert.equal(normDoi('https://doi.org/10.1002/PRO.4941'), '10.1002/pro.4941');
});
