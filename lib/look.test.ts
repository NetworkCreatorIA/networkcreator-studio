import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCENT_HEX, INK_HEX, cleanPhrase, keywordIndex, parseStyle, splitWords, wrapWords } from './look.ts';

const workerPath = '../worker/style.mjs';

test('los colores de la app son los mismos que pinta el worker', async () => {
  const w = await import(workerPath);
  assert.deepEqual(w.ACCENTS, ACCENT_HEX);
  assert.deepEqual(w.INKS, INK_HEX);
});

test('la vista previa coloca el texto igual que el worker', async () => {
  const w = await import(workerPath);
  for (const t of ['Nadie te dice que la constancia gana al talento', 'POV: por fin entiendes cómo funciona Instagram', 'TRES errores al empezar']) {
    const words = splitWords(t);
    assert.equal(keywordIndex(words, null), w.pickKeyword(words));
    assert.equal(keywordIndex(words, 'instagram'), w.keywordIndex(words, 'instagram'));
    assert.deepEqual(wrapWords(words, 13), w.wrapWords(words, 13));
  }
});

test('cleanPhrase quita lo que rompería el .ass y recorta', () => {
  assert.equal(cleanPhrase('  hola {\\b1} mundo  '), 'hola b1 mundo');
  assert.equal(cleanPhrase('x'.repeat(100)).length, 70);
});

test('parseStyle ignora valores que no existen', () => {
  assert.deepEqual(parseStyle({ accent: 'rosa', ink: 'crema' }), { accent: 'rosa', ink: 'crema' });
  assert.deepEqual(parseStyle({ accent: 'fucsia', ink: 3 }), {});
  assert.deepEqual(parseStyle(null), {});
});

test('vista previa: misma altura y tamaño que el .ass del worker', async () => {
  const w = await import(workerPath);
  const { previewLines } = await import('./look.ts');
  const text = 'Nadie te dice que la constancia gana al talento';
  for (const layout of ['bloque', 'titular', 'serif', 'caja'] as const) {
    const ass = w.brollAss({ text, accent: w.ACCENTS.amarillo, layout, position: 'centro', durationS: 5 }) as string;
    // y de cada línea en el .ass (\pos o fin de \move), sin la capa de brillo.
    const ys = ass.split('\n').filter((l) => l.startsWith('Dialogue: 1'))
      .map((l) => Number((/\\pos\(\d+,([\d.]+)\)/.exec(l) ?? /\\move\(\d+,[\d.]+,\d+,([\d.]+)/.exec(l))![1]));
    const mine = previewLines({ text, layout, anchorY: 860 }).map((l) => l.y);
    assert.deepEqual(mine, ys, layout);
  }
});
