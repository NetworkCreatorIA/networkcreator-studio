import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { planSfx, sfxFiles, LIBRARY, SFX_DIR } from './sfx.mjs';
import { buildRenderArgs } from './render.mjs';

test('sfx: todos los archivos de la librería existen', () => {
  for (const n of Object.values(LIBRARY).flat()) assert.ok(existsSync(`${SFX_DIR}/${n}.mp3`), n);
});

test('planSfx: el sonido sale de lo que se ve', () => {
  assert.equal(planSfx({ kind: 'broll', layout: 'palabra', words: 6, durationS: 8, h: 1 })[0].cat, 'teclado');
  assert.ok(planSfx({ kind: 'broll', layout: 'palabra', words: 6, durationS: 8, h: 1 })[0].len > 0.6);
  assert.equal(planSfx({ kind: 'talking', layout: 'titular', durationS: 8, h: 1 })[0].cat, 'golpe');
  assert.deepEqual(planSfx({ kind: 'broll', layout: null, durationS: 8, h: 1 }), []);
});

test('planSfx: no todo suena, nunca 2 en medio segundo y como mucho 5 en 15 s', () => {
  const jumps = Array.from({ length: 40 }, (_, i) => 1.2 + i * 0.7);
  let total = 0;
  let sounded = 0;
  for (let h = 0; h < 50; h++) {
    const p = planSfx({ kind: 'talking', layout: null, jumps, durationS: 30, h });
    for (let i = 1; i < p.length; i++) assert.ok(p[i].at - p[i - 1].at >= 0.5);
    for (const e of p) assert.ok(p.filter((o) => o.at <= e.at && e.at - o.at < 15).length <= 5);
    total += jumps.length;
    sounded += p.length;
  }
  assert.ok(sounded / total < 0.5);
  // Franja / serif / lista: a veces en silencio, a veces whoosh.
  const soft = new Set();
  for (let h = 0; h < 40; h++) soft.add(planSfx({ kind: 'broll', layout: 'serif', durationS: 8, h }).length);
  assert.deepEqual([...soft].sort(), [0, 1]);
});

test('sfxFiles: nunca el mismo dos veces seguidas ni más de 2 por vídeo; niveles bajo la referencia', () => {
  const plan = Array.from({ length: 12 }, (_, i) => ({ cat: 'whoosh', at: i }));
  const fx = sfxFiles(plan, { ref: 'voz', refLufs: -16, h: 3 });
  const keys = fx.map((e) => `${e.file}@${e.rate}`);
  for (let i = 1; i < keys.length; i++) assert.notEqual(keys[i], keys[i - 1]);
  for (const k of new Set(keys)) assert.ok(keys.filter((x) => x === k).length <= 2);
  assert.equal(fx.length, 6); // 1 archivo x 3 tonos x 2 veces
  // whoosh (-15.2 LUFS) con voz a -16: ~23 dB por debajo (±3).
  for (const e of fx) assert.ok(e.gainDb <= -16 - 20 + 15.2 + 0.01 && e.gainDb >= -16 - 26 + 15.2 - 0.01, String(e.gainDb));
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
