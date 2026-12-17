import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardHtml, wordTime, keywordIndex } from './board.mjs';
import { spaceEvents, animMusicGain, peakCutDb } from './animmix.mjs';
import { normalizePlan } from '../lib/animation.ts';

const timings = {
  duration: 9,
  lines: [
    { s: 0.5, e: 3, text: 'Nueve de cada diez personas', words: [{ w: 'Nueve', s: 0.5, e: 0.9 }, { w: 'de', s: 0.9, e: 1.1 }, { w: 'cada', s: 1.1, e: 1.4 }, { w: 'diez', s: 1.4, e: 1.8 }, { w: 'personas', s: 1.8, e: 2.4 }] },
    { s: 3.3, e: 5.5, text: 'Si paras, el dinero para.', words: [{ w: 'Si', s: 3.3, e: 3.5 }, { w: 'paras,', s: 3.5, e: 4 }, { w: 'el', s: 4, e: 4.2 }, { w: 'dinero', s: 4.2, e: 4.8 }, { w: 'para.', s: 4.8, e: 5.5 }] },
    { s: 5.8, e: 7.8, text: 'Envíaselo a alguien.', words: [{ w: 'Envíaselo', s: 5.8, e: 6.5 }, { w: 'a', s: 6.5, e: 6.7 }, { w: 'alguien.', s: 6.7, e: 7.8 }] },
  ],
};

test('tiempos de palabra y palabra clave', () => {
  assert.equal(wordTime(timings, 1, 'paras'), 3.5);
  assert.equal(wordTime(timings, 1, 'para'), 4.8);
  assert.equal(wordTime(timings, 0, 'nada'), null);
  assert.equal(keywordIndex(timings.lines[0].words, 'diez'), 3);
  assert.equal(keywordIndex(timings.lines[0].words, ''), 4); // sin clave: la palabra más larga
});

test('tablero: piezas, subtítulos, bucle y sonidos', () => {
  const plan = normalizePlan({
    escenas: [
      { frase: 1, clave: 'diez', rotulo: 'la mayoría', pieza: 'personas', en_palabra: 'Nueve', detalle: { total: 10, marcadas: 9 }, sonido: { categoria: 'pop', en_palabra: 'nueve' } },
      { frase: 2, clave: 'para.', pieza: 'reloj', en_palabra: 'paras', accion: 'parar', sonido: { categoria: 'error' } },
      { frase: 3, clave: 'Envíaselo', pieza: 'avion', en_palabra: 'Envíaselo' },
    ],
  }, timings.lines.map((l) => l.text));
  const b = boardHtml(plan, timings, { paleta: 'neon', subtitulos: 'karaoke', final: 'bucle' });
  assert.equal(b.duration, 9);
  assert.match(b.html, /window\.seek=function/);
  assert.match(b.html, /LA MAYORÍA/);
  assert.match(b.html, /class="wd kw" id="w0_3"/); // «diez» marcada una sola vez
  assert.equal((b.html.match(/class="wd kw"/g) ?? []).length, 3);
  assert.match(b.html, /"s":"loop"/);
  assert.ok(!/<script src=/.test(b.html), 'sin scripts de fuera');
  assert.deepEqual(b.events.map((e) => e.cat), ['pop', 'error']);
  const clara = boardHtml(plan, timings, { paleta: 'crema', subtitulos: 'palabra', final: 'frase' });
  assert.match(clara.html, /#F3EBDD/);
  assert.ok(!/"s":"loop"/.test(clara.html));
  assert.match(clara.html, /class="pw"/);
});

test('sonidos espaciados y música bajo la voz', () => {
  const ev = spaceEvents([{ cat: 'pop', at: 1 }, { cat: 'golpe', at: 1.2 }, { cat: 'pop', at: 2 }, { cat: 'tic', at: 3 }, { cat: 'tic', at: 4 }, { cat: 'brillo', at: 20 }], 10);
  assert.deepEqual(ev.map((e) => e.at), [1, 3]); // 1,2 s: medio segundo; 2 s: pop seguido; 4 s: tic seguido; 20 s: fuera
  assert.equal(animMusicGain(-16, -10), -24);
  assert.equal(animMusicGain(NaN, -10), -18);
  assert.equal(peakCutDb(-2), 0);
  assert.equal(peakCutDb(-0.8), 0.6);
  assert.equal(peakCutDb(0.5), 0.9);
});
