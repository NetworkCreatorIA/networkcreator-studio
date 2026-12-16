import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentForecast } from './plan.ts';

test('10 clips en plan Básico = 100 vídeos = 10 días', () => {
  assert.deepEqual(contentForecast(10, 10), { clips: 10, videos: 100, days: 10 });
});

test('en Pro (20/día) los mismos clips duran la mitad', () => {
  assert.deepEqual(contentForecast(10, 20), { clips: 10, videos: 100, days: 5 });
});

test('sin plan no hay días', () => {
  assert.equal(contentForecast(5, 0).days, 0);
});
