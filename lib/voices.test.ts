import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VOICES, DEFAULT_VOICE, voiceForVariant, isOwnVoice, cleanLines, speechTokens, lineMatch, badLines, VOICE_CREDITS } from './voices.ts';

test('catálogo: 3 de hombre y 3 de mujer, Dave y Dora por defecto', () => {
  assert.equal(VOICES.filter((v) => v.gender === 'hombre').length, 3);
  assert.equal(VOICES.filter((v) => v.gender === 'mujer').length, 3);
  assert.equal(DEFAULT_VOICE.hombre, 'hombre-dave');
  assert.equal(DEFAULT_VOICE.mujer, 'mujer-dora');
  assert.deepEqual(VOICE_CREDITS.map((c) => c.voice), ['Mujer 2 · Sara']);
});

test('las 10 variantes rotan voces del género elegido, o usan la elegida', () => {
  const m = Array.from({ length: 10 }, (_, i) => voiceForVariant(i, { gender: 'mujer' }));
  assert.ok(m.every((v) => v.startsWith('mujer-')));
  assert.equal(new Set(m).size, 3);
  assert.equal(new Set(Array.from({ length: 10 }, (_, i) => voiceForVariant(i))).size, 6);
  assert.ok(Array.from({ length: 10 }, (_, i) => voiceForVariant(i, { voice: 'hombre-santa' })).every((v) => v === 'hombre-santa'));
  const own = 'propia:1b4e28ba-2fa1-11d2-883f-0016d3cca427';
  assert.ok(isOwnVoice(own));
  assert.equal(voiceForVariant(3, { voice: own }), own);
  assert.equal(voiceForVariant(0, { voice: 'famoso-x' }), 'hombre-dave');
});

test('el guion se limpia: una frase por línea, sin vacías ni símbolos', () => {
  assert.deepEqual(cleanLines('Hola **mundo**\n\n  —  \n<b>Adiós</b>'), ['Hola mundo', 'Adiós']);
});

test('números en letra y en cifra se comparan igual', () => {
  assert.deepEqual(speechTokens('nueve de cada diez'), ['9', 'de', 'cada', '10']);
  assert.deepEqual(speechTokens('veinticuatro horas'), ['24', 'horas']);
  assert.deepEqual(speechTokens('treinta y dos mil'), ['32000']);
  assert.deepEqual(speechTokens('el diez por ciento'), speechTokens('el 10%'));
  assert.equal(lineMatch('¿Sabías que nueve de cada diez personas cambian horas por dinero?', 'Sabías que 9 de cada 10 personas cambian horas por dinero'), 1);
});

test('control de la voz: marca solo la frase que no se oye bien', () => {
  const lines = [{ s: 0.5, e: 2, text: 'Tú ayudas a dos personas.' }, { s: 2.35, e: 4, text: 'Ellas ayudan a otras dos.' }];
  const heard = [
    { start: 0.5, end: 0.7, text: 'Tú' }, { start: 0.7, end: 1.1, text: 'ayudas' }, { start: 1.1, end: 1.2, text: 'a' }, { start: 1.2, end: 1.5, text: '2' }, { start: 1.5, end: 1.9, text: 'personas.' },
    { start: 2.4, end: 2.8, text: 'Ellas' }, { start: 2.8, end: 3.4, text: 'zonas' },
  ];
  assert.deepEqual(badLines(lines, heard), [1]);
});
