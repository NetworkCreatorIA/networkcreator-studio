import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCuts, mapTime, remapWords, totalLength } from './cuts.ts';

const w = (start: number, end: number, text = 'x') => ({ start, end, text });

test('quita silencio inicial, pausas largas y deja aire', () => {
  const words = [w(1.0, 1.4), w(1.5, 1.9), w(3.0, 3.5), w(3.6, 4.0)];
  const segs = planCuts(words, 10);
  assert.deepEqual(segs, [{ start: 0.9, end: 2.0 }, { start: 2.9, end: 4.35 }]);
  assert.equal(totalLength(segs), 2.55);
});

test('pausas cortas no se cortan', () => {
  assert.deepEqual(planCuts([w(0, 0.5), w(0.8, 1.2)], 1.3), [{ start: 0, end: 1.3 }]);
});

test('sin palabras: el clip entero', () => {
  assert.deepEqual(planCuts([], 7.5), [{ start: 0, end: 7.5 }]);
});

test('mapTime y remapWords siguen a los cortes', () => {
  const segs = [{ start: 0.9, end: 2.0 }, { start: 2.9, end: 4.35 }];
  assert.equal(mapTime(segs, 0.5), 0);      // antes del primer tramo
  assert.equal(mapTime(segs, 1.0), 0.1);
  assert.equal(mapTime(segs, 2.5), 1.1);    // en el hueco → inicio del siguiente
  assert.equal(mapTime(segs, 3.0), 1.2);
  assert.equal(mapTime(segs, 9), 2.55);
  assert.deepEqual(remapWords([w(3.0, 3.5, 'hola')], segs), [w(1.2, 1.7, 'hola')]);
});
