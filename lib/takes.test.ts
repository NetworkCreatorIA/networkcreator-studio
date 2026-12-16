import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordingOrder, fallbackOrder, checkOrder, trimWindow, mergeWords, similarity, takesReady, type TakeInfo } from './takes.ts';

const words = (text: string, from = 1) => text.split(' ').map((t, i) => ({ text: t, start: from + i * 0.4, end: from + i * 0.4 + 0.3 }));
const take = (id: string, text: string, o: Partial<TakeInfo> = {}): TakeInfo => ({
  id, fileName: null, recordedAt: null, createdAt: '2026-12-16T10:00:00Z', durationS: 10, words: text ? words(text) : [], ...o,
});

test('recordingOrder: metadatos, luego nombre con números naturales, luego subida', () => {
  const a = take('a', 'x', { recordedAt: '2026-12-16T10:05:00Z' });
  const b = take('b', 'x', { recordedAt: '2026-12-16T10:01:00Z' });
  assert.deepEqual(recordingOrder([a, b]).map((t) => t.id), ['b', 'a']);
  const c = take('c', 'x', { fileName: 'IMG_0103.MOV' });
  const d = take('d', 'x', { fileName: 'IMG_12.MOV' });
  assert.deepEqual(recordingOrder([c, d]).map((t) => t.id), ['d', 'c']);
});

test('fallbackOrder: quita la toma repetida (se queda la última) y la que no tiene voz', () => {
  const t1 = take('t1', 'hola soy marc y hoy os cuento cómo empecé', { fileName: '1.mov' });
  const t2 = take('t2', 'hola soy marc y hoy os cuento cómo empecé con esto', { fileName: '2.mov' });
  const t3 = take('t3', 'el primer año no gané nada de dinero', { fileName: '3.mov' });
  const t4 = take('t4', '', { fileName: '4.mov' });
  const o = fallbackOrder([t3, t1, t4, t2]);
  assert.deepEqual(o.map((s) => [s.id, s.skip]), [['t1', true], ['t2', false], ['t3', false], ['t4', true]]);
  assert.ok(similarity(t1.words, t2.words) > 0.9);
  assert.ok(similarity(t1.words, t3.words) < 0.2);
});

test('checkOrder: cada toma una vez y al menos una dentro', () => {
  const ids = ['a', 'b'];
  assert.deepEqual(checkOrder([{ id: 'b', skip: false }, { id: 'a', skip: true, why: 'repe' }], ids), [{ id: 'b', skip: false }, { id: 'a', skip: true, why: 'repe' }]);
  assert.equal(checkOrder([{ id: 'a', skip: false }], ids), null);
  assert.equal(checkOrder([{ id: 'a', skip: false }, { id: 'a', skip: false }], ids), null);
  assert.equal(checkOrder([{ id: 'a', skip: true }, { id: 'b', skip: true }], ids), null);
  assert.equal(checkOrder([{ id: 'a', skip: false }, { id: 'zz', skip: false }], ids), null);
});

test('trimWindow + mergeWords: sin silencios al principio y al final, tiempos seguidos', () => {
  const w1 = [{ text: 'hola', start: 2, end: 2.4 }, { text: 'qué', start: 2.5, end: 2.8 }];
  const w2 = [{ text: 'vamos', start: 0.5, end: 0.9 }];
  const p1 = { words: w1, ...trimWindow(w1, 6) };
  const p2 = { words: w2, ...trimWindow(w2, 3) };
  assert.deepEqual([p1.start, p1.end], [1.75, 3.2]);
  assert.deepEqual([p2.start, p2.end], [0.25, 1.3]);
  const m = mergeWords([p1, p2]);
  assert.deepEqual(m.map((w) => w.text), ['hola', 'qué', 'vamos']);
  assert.equal(m[0].start, 0.25);
  assert.equal(m[2].start, +(1.45 + 0.25).toFixed(3));
  assert.deepEqual(trimWindow([], 5), { start: 0, end: 5 });
});

test('takesReady: espera a que estén todas subidas y analizadas', () => {
  const t = (status: string) => ({ status, created_at: '2026-12-16T10:00:00Z' });
  assert.equal(takesReady({ takes_expected: 3 }, [t('ready'), t('ready')]), false);
  assert.equal(takesReady({ takes_expected: 2 }, [t('ready'), t('processing')]), false);
  assert.equal(takesReady({ takes_expected: 2 }, [t('ready'), t('failed')]), true);
  // Subida que no terminó: a los 30 min se monta lo que haya.
  assert.equal(takesReady({ takes_expected: null }, [t('ready')], Date.parse('2026-12-16T10:10:00Z')), false);
  assert.equal(takesReady({ takes_expected: null }, [t('ready')], Date.parse('2026-12-16T11:00:00Z')), true);
});
