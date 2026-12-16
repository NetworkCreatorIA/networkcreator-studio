import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { planSfx, sfxFiles, themeOf, LIBRARY } from './sfx.mjs';
import { buildRenderArgs } from './render.mjs';

// Librería de mentira: 4 archivos por categoría.
const CATS = ['golpe', 'whoosh', 'whoosh-suave', 'deslizar', 'pop', 'teclado', 'escritura', 'papel', 'dinero', 'tic', 'exito', 'error', 'brillo', 'latido'];
const lib = Object.fromEntries(CATS.map((c) => [c, [1, 2, 3, 4].map((i) => ({ file: `/x/${c}-${i}.mp3`, lufs: -18 }))]));

test('sfx: todos los archivos de la librería existen y hay variedad', () => {
  for (const f of Object.values(LIBRARY).flat()) assert.ok(existsSync(f.file), f.file);
  assert.ok(Object.keys(LIBRARY).length >= 15);
  assert.ok(LIBRARY.whoosh.length >= 8 && LIBRARY.golpe.length >= 8 && LIBRARY.dinero.length >= 8);
});

test('themeOf: lo que se dice → sonido con lógica', () => {
  assert.equal(themeOf('dinero'), 'dinero');
  assert.equal(themeOf('euros'), 'dinero');
  assert.equal(themeOf('tiempo'), 'tic');
  assert.equal(themeOf('conseguí'), 'exito');
  assert.equal(themeOf('cuenta', 'atrás'), 'cuenta-atras');
  assert.equal(themeOf('marca'), null); // «mar» no vale dentro de otra palabra
  assert.equal(themeOf('ganas'), null);
  assert.equal(themeOf('que'), null);
  assert.equal(themeOf('15', 'días'), 'cuenta-atras');
  assert.equal(themeOf('15', 'personas'), null);
});

test('planSfx: el sonido sale de lo que se ve', () => {
  const t = planSfx({ kind: 'broll', layout: 'palabra', text: 'hoy empieza todo de nuevo', durationS: 8, h: 1, library: lib });
  assert.ok(['teclado', 'escritura'].includes(t[0].cat) && t[0].len > 0.6);
  assert.equal(planSfx({ kind: 'talking', layout: 'titular', durationS: 8, h: 1, library: lib })[0].cat, 'golpe');
  assert.deepEqual(planSfx({ kind: 'broll', layout: null, durationS: 8, h: 1, library: lib }), []);
  const cats = new Set();
  for (let h = 0; h < 30; h++) for (const e of planSfx({ kind: 'broll', layout: 'lista', text: 'a / b / c', durationS: 8, h, library: lib })) cats.add(e.cat);
  assert.deepEqual([...cats], ['papel']);
});

test('planSfx: clip de fondo, la frase manda (dinero → dinero)', () => {
  for (let h = 0; h < 10; h++) {
    const p = planSfx({ kind: 'broll', layout: 'titular', text: 'El dinero no se persigue', durationS: 8, h, library: lib });
    assert.equal(p[0].cat, 'dinero');
  }
});

test('planSfx: hablando, suena lo que dice cuando lo dice', () => {
  const spoken = 'hoy os cuento cómo gané mi primer dinero sin perder tiempo'.split(' ').map((text, i) => ({ text, start: 1 + i * 0.6 }));
  const p = planSfx({ kind: 'talking', layout: null, spoken, durationS: 12, h: 2, library: lib });
  const byCat = Object.fromEntries(p.map((e) => [e.cat, e.at]));
  assert.ok(Math.abs(byCat.exito - (1 + 4 * 0.6 - 0.02)) < 0.01); // «gané»
  // Como mucho 3 temáticos y separados 2,5 s.
  assert.ok(p.length <= 3);
  for (let i = 1; i < p.length; i++) assert.ok(p[i].at - p[i - 1].at >= 2.5);
});

test('planSfx: transiciones alternadas, no todo suena, nunca 2 en medio segundo, máx. 5 en 15 s', () => {
  const jumps = Array.from({ length: 40 }, (_, i) => 1.2 + i * 0.7);
  let total = 0;
  let sounded = 0;
  for (let h = 0; h < 50; h++) {
    const p = planSfx({ kind: 'talking', layout: null, jumps, durationS: 30, h, library: lib });
    for (let i = 1; i < p.length; i++) {
      assert.ok(p[i].at - p[i - 1].at >= 0.5);
    }
    for (const e of p) assert.ok(p.filter((o) => o.at >= e.at && o.at - e.at < 15).length <= 5);
    total += jumps.length;
    sounded += p.length;
  }
  assert.ok(sounded / total < 0.5);
  // La misma transición no se repite seguida (antes del filtro de silencio).
  const p = planSfx({ kind: 'talking', jumps: [2, 4, 6, 8, 10, 12], durationS: 14, h: 0, library: lib });
  assert.ok(p.every((e) => ['whoosh', 'whoosh-suave', 'deslizar'].includes(e.cat)));
});

test('sfxFiles: no repite archivo mientras haya otros, nunca seguido; niveles bajo la referencia', () => {
  const plan = Array.from({ length: 8 }, (_, i) => ({ cat: 'whoosh', at: i }));
  const fx = sfxFiles(plan, { ref: 'voz', refLufs: -16, h: 3, library: lib });
  const files = fx.map((e) => e.file);
  assert.equal(new Set(files.slice(0, 4)).size, 4); // los 4 primeros, todos distintos
  for (let i = 1; i < files.length; i++) assert.notEqual(files[i], files[i - 1]);
  const keys = fx.map((e) => `${e.file}@${e.rate}`);
  assert.equal(new Set(keys).size, keys.length); // si repite archivo, con otro tono
  for (const e of fx) assert.ok(e.gainDb <= -16 - 22 + 18 + 3.01 && e.gainDb >= -16 - 22 + 18 - 3.01, String(e.gainDb));
  const g = sfxFiles([{ cat: 'golpe', at: 0 }], { ref: 'musica', refLufs: -14, h: 1, library: lib })[0];
  assert.ok(g.gainDb >= -14 - 10 + 18 - 3.01 && g.gainDb <= -14 - 10 + 18 + 3.01);
});

test('render: los efectos entran como entradas y se mezclan con la música', () => {
  const args = buildRenderArgs({
    input: 'in.mp4', output: 'out.mp4', kind: 'broll', music: 'm.mp3', durationS: 8,
    sfx: [{ file: '/sfx/pop.mp3', at: 1.5, len: 0, rate: 1.08, gainDb: -20 }, { file: '/sfx/x.mp3', at: 50, gainDb: 0 }],
  });
  const g = args[args.indexOf('-filter_complex') + 1];
  assert.equal(args.filter((a) => a === '-i').length, 3); // el efecto de los 50 s no cabe
  assert.match(g, /\[2:a\].*asetrate=51840.*volume=-20\.00dB,adelay=1500\|1500\[fx0\]/);
  assert.match(g, /\[amain\]\[fx0\]amix=inputs=2:duration=first:normalize=0\[a\]/);
});
