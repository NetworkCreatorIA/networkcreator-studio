import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanHandle, cleanTopics, countWords, isProfileComplete, profileForPrompt, validateProfile } from './profile.ts';

const desc30 = Array.from({ length: 30 }, (_, i) => `palabra${i}`).join(' ');

test('countWords cuenta palabras con acentos y números', () => {
  assert.equal(countWords('  Hola, ¿qué tal? Viajo 3 veces al año  '), 8);
  assert.equal(countWords(''), 0);
});

test('validateProfile pide mínimo 30 palabras, temática y tono', () => {
  assert.deepEqual(validateProfile({ content_description: desc30, topics: ['Viajes'], tone: 'cercano' }), []);
  const e = validateProfile({ content_description: 'muy corto', topics: [], tone: 'raro' });
  assert.equal(e.length, 3);
  assert.match(e[0], /llevas 2/);
});

test('cleanTopics quita duplicados y deja 5 como máximo', () => {
  assert.deepEqual(cleanTopics(['Viajes', ' viajes ', 'Fe y Dios', 'a', 'b', 'c', 'd']), ['Viajes', 'Fe y Dios', 'a', 'b', 'c']);
  assert.deepEqual(cleanTopics('nope'), []);
});

test('cleanHandle acepta @usuario y enlaces, rechaza basura', () => {
  assert.equal(cleanHandle('@Network.Creator'), 'network.creator');
  assert.equal(cleanHandle('https://www.instagram.com/marc_nf/?hl=es'), 'marc_nf');
  assert.equal(cleanHandle('hola que tal'), null);
  assert.equal(cleanHandle(''), null);
});

test('isProfileComplete y profileForPrompt', () => {
  const p = { content_description: desc30, topics: ['Viajes', 'Motivación'], tone: 'inspirador' };
  assert.ok(isProfileComplete(p));
  assert.ok(!isProfileComplete({ ...p, topics: [] }));
  const txt = profileForPrompt(p);
  assert.match(txt, /Temáticas: Viajes, Motivación/);
  assert.match(txt, /Inspirador y emocional/);
});

import { aboutLevel } from './profile.ts';

test('"Cuéntame quién eres": entra en el prompt y el medidor sube con las palabras', () => {
  const base = { content_description: 'x', topics: ['Viajes'], tone: 'cercano' };
  assert.ok(!profileForPrompt(base).includes('Quién es'));
  const txt = profileForPrompt({ ...base, about: 'Empecé vendiendo en un mercadillo de Andorra.' });
  assert.match(txt, /Quién es y su historia/);
  assert.match(txt, /mercadillo de Andorra/);
  assert.equal(profileForPrompt({ ...base, about: 'a'.repeat(15000) }).includes('a'.repeat(12001)), false);
  assert.equal(aboutLevel(0).pct, 0);
  assert.ok(aboutLevel(300).pct > aboutLevel(30).pct);
  assert.equal(aboutLevel(5000).pct, 100);
  assert.equal(aboutLevel(5000).next, null);
  assert.deepEqual(validateProfile({ ...base, content_description: 'palabra '.repeat(40), about: 'x'.repeat(20001) }).length, 1);
});
