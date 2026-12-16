import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCENT_HEX, FONT_K, INK_HEX, resolveLayout, cleanPhrase, parseStyle, layoutText, phraseWords, wrapWords, type LayoutKey } from './look.ts';

const workerPath = '../worker/style.mjs';

test('los colores de la app son los mismos que pinta el worker', async () => {
  const w = await import(workerPath);
  assert.deepEqual(w.ACCENTS, ACCENT_HEX);
  assert.deepEqual(w.INKS, INK_HEX);
  assert.deepEqual(Object.fromEntries(Object.entries(w.DISPLAY_FONTS).map(([k, v]) => [k, (v as { k: number }).k])), FONT_K);
  for (const l of ['bloque', 'serif', 'caja', 'franja'] as const) for (const f of [undefined, 'gruesa', 'impacto', 'elegante'] as const) {
    assert.equal(resolveLayout(l, f), w.resolveLayout(l, f));
  }
});

test('corte por sentido: los saltos de línea mandan', () => {
  const { words, breaks } = phraseWords('Tu rutina\ndecide tu año');
  assert.deepEqual(words, ['Tu', 'rutina', 'decide', 'tu', 'año']);
  assert.deepEqual(breaks, [2]);
  assert.deepEqual(wrapWords(words, 40, 4, breaks), [['Tu', 'rutina'], ['decide', 'tu', 'año']]);
  assert.deepEqual(phraseWords('Tu rutina / decide tu año').breaks, [2]);
});

test('titular (formato A): tres niveles, nunca todo igual', () => {
  const lines = layoutText({ text: 'Deja de esperar\nel momento perfecto', keyword: 'perfecto', layout: 'titular', anchorY: 860 });
  const kinds = lines.map((l) => l.kind);
  assert.ok(kinds.includes('big') && kinds.includes('small'));
  const big = lines.find((l) => l.kind === 'big')!;
  for (const l of lines.filter((x) => x.kind === 'small')) assert.ok(big.size > l.size * 2.5);
  // "el" antes de la palabra clave va como enlace en cursiva.
  assert.deepEqual(lines.filter((l) => l.kind === 'link').map((l) => l.parts[0].text), []);
  const withLink = layoutText({ text: 'Lo que nadie te cuenta del éxito', keyword: 'éxito', layout: 'titular', anchorY: 860 });
  assert.deepEqual(withLink.filter((l) => l.kind === 'link').map((l) => l.parts[0].text), ['del']);
});

test('franja (formato B): arriba, dentro de la franja y bajo la zona segura', () => {
  for (const t of ['Tu rutina\ndecide tu año', 'Nadie te dice que la constancia gana al talento de verdad nunca']) {
    const lines = layoutText({ text: t, layout: 'franja', anchorY: 1220 });
    assert.ok(lines.every((l) => l.kind === 'band'));
    assert.ok(lines[0].y - lines[0].lh / 2 >= 214, t);
    assert.ok(lines[lines.length - 1].y + lines[0].lh / 2 <= 400, t);
  }
  assert.equal(resolveLayout('caja'), 'franja');
});

test('el .ass del worker pinta las mismas líneas que la vista previa', async () => {
  const w = await import(workerPath);
  const texts = ['Nadie te dice que\nla constancia gana al talento', 'Lo que nadie te cuenta del éxito'];
  for (const text of texts) for (const layout of ['bloque', 'titular', 'palabra', 'franja', 'serif'] as LayoutKey[]) for (const font of ['gruesa', 'impacto'] as const) {
    const ass = w.brollAss({ text, accent: w.ACCENTS.amarillo, layout, font, position: 'centro', durationS: 5 }) as string;
    // y de cada línea en el .ass (\pos o fin de \move), sin la capa de brillo.
    const ys = ass.split('\n').filter((l) => l.startsWith('Dialogue: 1'))
      .map((l) => Number((/\\pos\(\d+,([\d.]+)\)/.exec(l) ?? /\\move\(\d+,[\d.]+,\d+,([\d.]+)/.exec(l))![1]));
    const mine = layoutText({ text, layout, anchorY: 860 }).map((l) => l.y);
    assert.deepEqual(ys, mine, `${layout} ${font}`);
    assert.ok(!/BorderStyle|,3,16,/.test(ass.split('[Events]')[1]), 'sin caja maciza');
  }
});

test('cleanPhrase quita lo que rompería el .ass y recorta', () => {
  assert.equal(cleanPhrase('  hola {\\b1} mundo  '), 'hola b1 mundo');
  assert.equal(cleanPhrase('Tu rutina  \n\n  decide tu año'), 'Tu rutina\ndecide tu año');
  assert.equal(cleanPhrase('x'.repeat(100)).length, 70);
});

test('parseStyle ignora valores que no existen', () => {
  assert.deepEqual(parseStyle({ accent: 'rosa', ink: 'crema' }), { accent: 'rosa', ink: 'crema' });
  assert.deepEqual(parseStyle({ font: 'impacto', position: 'abajo', accent: 'constructor' }), { font: 'impacto' });
  assert.deepEqual(parseStyle({ accent: 'fucsia', ink: 3 }), {});
  assert.deepEqual(parseStyle(null), {});
});

