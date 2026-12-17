import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knowledgeForPrompt, radarFreshness, daysBetween } from './knowledge.ts';

test('daysBetween', () => {
  assert.equal(daysBetween('2026-12-17', '2026-12-20'), 3);
});

test('knowledgeForPrompt: vacío, viejo y recortado', () => {
  assert.equal(knowledgeForPrompt(null, '2026-12-17'), '');
  assert.equal(knowledgeForPrompt({ fecha: '2026-10-01', texto: 'regla' }, '2026-12-17'), '');
  const p = knowledgeForPrompt({ fecha: '2026-12-17', texto: 'Regla 1: frase sobre clip, 8-11 s.' }, '2026-12-17');
  assert.match(p, /actualizado el 2026-12-17/);
  assert.match(p, /Regla 1/);
  const long = Array.from({ length: 400 }, (_, i) => `- regla ${i} con algo de texto`).join('\n');
  const q = knowledgeForPrompt({ fecha: '2026-12-17', texto: long }, '2026-12-17', 1000);
  assert.ok(q.includes('[…]'));
  assert.ok(q.length < 1500);
});

test('radarFreshness', () => {
  const ok = radarFreshness({ tendencias: '2026-12-17', patrones: '2026-12-13', conocimiento: '2026-12-16' }, '2026-12-17');
  assert.equal(ok.late, false);
  assert.equal(radarFreshness({ tendencias: '2026-12-14', patrones: '2026-12-13', conocimiento: '2026-12-17' }, '2026-12-17').late, true);
  assert.equal(radarFreshness({ tendencias: '2026-12-17', patrones: null, conocimiento: '2026-12-17' }, '2026-12-17').late, true);
});
