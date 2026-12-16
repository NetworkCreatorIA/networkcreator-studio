import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSyncList, guessStyle, titleFromFile } from './music-sync.ts';

test('titleFromFile', () => {
  assert.equal(titleFromFile('Caleb_Arredondo_-_Feeling_Blue.mp3'), 'Caleb Arredondo - Feeling Blue');
  assert.equal(titleFromFile('sub/Dragonfly.mp3'), 'Dragonfly');
});

test('guessStyle: la carpeta manda, si no el título', () => {
  assert.equal(guessStyle('chill/BAD_PARENTING_FUNK.mp3'), 'chill');
  assert.equal(guessStyle('Épica/x.mp3'), 'epica');
  assert.equal(guessStyle('WE_ON_GO_CINEMATIC_BRASS_INTRO.mp3'), 'epica');
  assert.equal(guessStyle('Caleb_Arredondo_-_Feeling_Blue.mp3'), 'chill');
  assert.equal(guessStyle('synthwave_goose_-_blade_runner_2049.mp3'), 'lofi');
  assert.equal(guessStyle('BAD_PARENTING_FUNK_V2_Slowed.mp3'), 'energetica');
  assert.equal(guessStyle('cancion_nueva.mp3'), 'energetica');
});

test('cleanSyncList descarta lo que no es audio, rutas raras y duplicados', () => {
  const list = cleanSyncList([
    { name: 'a.mp3', size: 10 }, { name: 'a.mp3', size: 10 }, { name: 'b.txt', size: 5 },
    { name: '../x.mp3', size: 5 }, { name: '/etc/x.mp3', size: 5 }, { name: 'c.m4a', size: 0 }, { name: 'd.wav', size: 99 },
  ]);
  assert.deepEqual(list, [{ name: 'a.mp3', size: 10 }, { name: 'd.wav', size: 99 }]);
  assert.deepEqual(cleanSyncList('nada'), []);
});
