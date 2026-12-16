import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChunkEdits, chunkWords, isTranscript } from './transcript.ts';

const W = (text: string, start: number, end: number) => ({ text, start, end });
const words = [W('ahora', 0, 0.5), W('todos.', 0.5, 1.2), W('Hoy', 1.3, 1.5), W('os', 1.5, 1.6), W('quiero', 1.6, 2)];

test('chunkWords agrupa como el worker', () => {
  assert.deepEqual(chunkWords(words).map((c) => c.words.map((w) => w.text).join(' ')), ['ahora todos.', 'Hoy os quiero']);
});

test('misma cantidad de palabras: conserva los tiempos', () => {
  const out = applyChunkEdits(words, [{ index: 0, text: 'Hola todos.' }]);
  assert.deepEqual(out.slice(0, 2), [W('Hola', 0, 0.5), W('todos.', 0.5, 1.2)]);
  assert.equal(out.length, 5);
});

test('distinta cantidad: reparte el tiempo de la frase', () => {
  const out = applyChunkEdits(words, [{ index: 0, text: 'Hola a todos.' }]);
  assert.deepEqual(out.slice(0, 3), [W('Hola', 0, 0.4), W('a', 0.4, 0.8), W('todos.', 0.8, 1.2)]);
  assert.equal(out[3].text, 'Hoy');
});

test('texto vacío quita la frase; las llaves no pasan', () => {
  const out = applyChunkEdits(words, [{ index: 0, text: '  ' }, { index: 1, text: '{\\pos(1,1)}Hoy os quiero' }]);
  assert.deepEqual(out.map((w) => w.text), ['pos(1,1)Hoy', 'os', 'quiero']);
});

test('isTranscript', () => {
  assert.ok(isTranscript({ language: 'es', words }));
  assert.ok(!isTranscript({ words: [{ text: 'a' }] }));
  assert.ok(!isTranscript(null));
});
