import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCENT_HEX, FONT_SETS, INK_HEX, resolveLayout, cleanPhrase, parseStyle, layoutText, phraseWords, wrapWords, type LayoutKey } from './look.ts';
import { effectiveLayout, readingSeconds } from './textlayout.ts';

const workerPath = '../worker/style.mjs';

test('los colores de la app son los mismos que pinta el worker', async () => {
  const w = await import(workerPath);
  assert.deepEqual(w.ACCENTS, ACCENT_HEX);
  assert.deepEqual(w.INKS, INK_HEX);
  assert.deepEqual(Object.fromEntries(Object.entries(w.DISPLAY_FONTS).map(([k, v]) => [k, (v as { k: number }).k])), Object.fromEntries(Object.entries(FONT_SETS).map(([k, v]) => [k, v.big.k])));
  for (const l of ['bloque', 'serif', 'caja', 'franja'] as const) for (const f of [undefined, 'gruesa', 'impacto', 'elegante', 'editorial', 'negra', 'nativa', 'cita', 'ancha'] as const) {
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

test('lista (frase sobre clip): una idea por línea, la última remata, dentro de la zona', () => {
  const text = 'Llega 2027\nElimina a la gente negativa\nOlvida lo que no salió\nAcepta lo que no controlas\nEmpieza hoy';
  assert.equal(effectiveLayout(text, 'franja'), 'lista');
  assert.equal(effectiveLayout('Tu rutina\ndecide tu año', 'caja'), 'franja');
  for (const anchorY of [400, 860, 1220]) {
    const lines = layoutText({ text, layout: 'bloque', anchorY });
    assert.equal(lines.length, 5);
    assert.ok(lines.every((l) => l.kind === 'list'));
    assert.ok(lines.slice(0, -1).every((l) => l.parts.every((p) => !p.key)));
    assert.ok(lines[4].parts.every((p) => p.key));
    assert.ok(lines[0].y - lines[0].lh / 2 >= 380 && lines[4].y + lines[4].lh / 2 <= 1300, `y ${anchorY}`);
  }
  // 10 líneas: más pequeña, y sigue dentro.
  const ten = layoutText({ text: Array.from({ length: 10 }, (_, i) => `Paso ${i + 1} sin excusas`).join('\n'), layout: 'titular', anchorY: 1220 });
  assert.equal(ten.length, 10);
  assert.ok(ten[9].y + ten[9].lh / 2 <= 1300);
  assert.ok(Math.abs(readingSeconds(text) - 19 / 3) < 0.01);
});

test('nada cae bajo la interfaz de Instagram aunque el texto sea largo', () => {
  const long = 'Nadie te dice que la constancia gana al talento cuando nadie mira y todo cuesta';
  for (const layout of ['bloque', 'titular', 'serif'] as const) for (const anchorY of [400, 1220]) {
    const ls = layoutText({ text: long, layout, anchorY });
    assert.ok(ls[0].y - ls[0].lh / 2 >= 220, `${layout} ${anchorY} arriba`);
    const last = ls[ls.length - 1];
    assert.ok(last.y + last.lh / 2 <= 1540, `${layout} ${anchorY} abajo`);
  }
});

test('el .ass del worker pinta las mismas líneas que la vista previa', async () => {
  const w = await import(workerPath);
  const texts = ['Nadie te dice que\nla constancia gana al talento', 'Lo que nadie te cuenta del éxito', 'Llega 2027\nElimina lo que sobra\nEmpieza hoy'];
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
  assert.equal(cleanPhrase('x'.repeat(300)).length, 220);
  assert.equal(cleanPhrase(Array.from({ length: 14 }, (_, i) => `línea ${i}`).join('\n')).split('\n').length, 10);
});

test('parseStyle ignora valores que no existen', () => {
  assert.deepEqual(parseStyle({ accent: 'rosa', ink: 'crema' }), { accent: 'rosa', ink: 'crema' });
  assert.deepEqual(parseStyle({ font: 'impacto', position: 'abajo', accent: 'constructor' }), { font: 'impacto' });
  assert.deepEqual(parseStyle({ accent: 'fucsia', ink: 3 }), {});
  assert.deepEqual(parseStyle(null), {});
});

