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
