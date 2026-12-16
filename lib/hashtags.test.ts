import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeHashtags, buildCaption, cleanHashtag } from './hashtags.ts';

test('limpia acentos, símbolos y mayúsculas', () => {
  assert.equal(cleanHashtag('##Educación Financiera!'), '#educacionfinanciera');
  assert.equal(cleanHashtag('  España '), '#espana');
  assert.equal(cleanHashtag('!!!'), '');
});

test('devuelve exactamente 5, sin duplicados', () => {
  const tags = normalizeHashtags(['#Viajes', 'viajes', 'POV', '#travel', 'avion', 'aventura', 'extra']);
  assert.deepEqual(tags, ['#viajes', '#pov', '#travel', '#avion', '#aventura']);
});

test('null si no hay 5 válidos', () => {
  assert.equal(normalizeHashtags(['#a', '#b', '#a', '!!', '#c']), null);
});

test('el caption exige 5 hashtags', () => {
  assert.throws(() => buildCaption('Hola', ['#a']));
  assert.equal(buildCaption(' Hola ', ['#a', '#b', '#c', '#d', '#e']), 'Hola\n\n#a #b #c #d #e');
});
