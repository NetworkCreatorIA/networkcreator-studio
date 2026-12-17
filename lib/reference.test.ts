import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutStats, parseSceneTimes, copiesText } from './reference.ts';

test('cutStats', () => {
  assert.deepEqual(cutStats([], 10), { cuts: 0, cut_every_s: null, first_cut_s: null });
  assert.deepEqual(cutStats([2, 2.1, 4, 6, 9.95], 10), { cuts: 3, cut_every_s: 2.5, first_cut_s: 2 });
});

test('parseSceneTimes', () => {
  const s = '[Parsed_showinfo_1 @ 0x1] n:   0 pts:  61440 pts_time:2.002 duration\n[Parsed_showinfo_1] n:1 pts:1 pts_time:4.5 x';
  assert.deepEqual(parseSceneTimes(s), [2.002, 4.5]);
});

test('copiesText: 5 palabras seguidas del original = copia', () => {
  const orig = 'Me verán trabajando pero nunca me verán esperando a que llegue el momento';
  assert.equal(copiesText('Nunca me verán esperando a que nadie me salve', orig), true);
  assert.equal(copiesText('Me verás entrenando a las seis, nunca quejándote del frío', orig), false);
  assert.equal(copiesText('corto', orig), false);
});

import { prepareScript } from './animation.ts';
test('prepareScript: «Mándaselo» y «Guárdalo» cuentan como CTA (no se añade otro)', () => {
  assert.equal(prepareScript('Uno.\nMándaselo a ese amigo que quiere empezar.').lines.at(-1), 'Mándaselo a ese amigo que quiere empezar.');
  assert.equal(prepareScript('Uno dos tres.\nGuárdalo para luego.').lines.at(-1), 'Guárdalo para luego.');
});
