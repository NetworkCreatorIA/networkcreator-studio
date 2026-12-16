import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GRID_W, GRID_H, zoneScores, choosePosition, grabFrames, busyness, stillFrames } from './placement.mjs';

const calm = { detail: 2, motion: 1, mean: 90 };
const busy = { detail: 30, motion: 20, mean: 120 };

test('choosePosition: va a la franja tranquila', () => {
  for (let h = 0; h < 6; h++) {
    assert.equal(choosePosition({ arriba: busy, centro: busy, abajo: calm }, h), 'abajo');
    assert.equal(choosePosition({ arriba: calm, centro: busy, abajo: busy }, h), 'arriba');
  }
});

test('choosePosition: si hay varias buenas, reparte entre ellas', () => {
  const got = new Set();
  for (let h = 0; h < 6; h++) got.add(choosePosition({ arriba: calm, centro: calm, abajo: busy }, h));
  assert.deepEqual([...got].sort(), ['arriba', 'centro']);
});

test('busyness: letra clara sobre zona muy blanca se castiga; letra negra sobre negro también', () => {
  const sky = { detail: 2, motion: 1, mean: 245 };
  const night = { detail: 2, motion: 1, mean: 10 };
  assert.ok(busyness(sky, true) > busyness(calm, true) + 10);
  assert.equal(busyness(sky, false), busyness({ ...sky, mean: 120 }, false));
  assert.ok(busyness(night, false) > busyness(calm, false) + 10);
});

test('zoneScores: detecta detalle y movimiento por franjas', () => {
  // Arriba con rayas que cambian; centro y abajo lisos.
  const frames = [0, 1].map((k) => {
    const f = new Uint8Array(GRID_W * GRID_H).fill(100);
    for (let y = 0; y < 60; y++) for (let x = 0; x < GRID_W; x++) f[y * GRID_W + x] = (x + k) % 2 ? 220 : 30;
    return f;
  });
  const z = zoneScores(frames);
  assert.ok(z.arriba.detail > 50 && z.arriba.motion > 50);
  assert.equal(z.abajo.detail, 0);
  assert.equal(choosePosition(z, 0), choosePosition(z, 1));
  assert.notEqual(choosePosition(z, 0), 'arriba');
});

const run = (cmd, args) => new Promise((res, rej) => {
  const p = spawn(cmd, args, { stdio: 'ignore' });
  p.on('error', rej);
  p.on('close', (c) => (c === 0 ? res() : rej(new Error(`${cmd} ${c}`))));
});

test('con un vídeo real: mucho movimiento arriba y en el centro → abajo', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-place-'));
  try {
    const file = path.join(dir, 'clip.mp4');
    await run('ffmpeg', ['-y', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=0x204060:s=1080x1920:d=3:r=30',
      '-f', 'lavfi', '-i', 'testsrc2=s=1080x1000:d=3:r=30',
      '-filter_complex', '[0][1]overlay=0:0', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    const frames = await grabFrames(file, 3);
    assert.ok(frames.length >= 6);
    const z = zoneScores(frames);
    for (let h = 0; h < 4; h++) assert.equal(choosePosition(z, h), 'abajo');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('stillFrames: 3 JPEG pequeños del clip para que la IA lo vea', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-stills-'));
  try {
    const file = path.join(dir, 'clip.mp4');
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:d=4:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
    const stills = await stillFrames(file, 4);
    assert.equal(stills.length, 3);
    for (const b of stills) {
      assert.equal(b[0], 0xff); assert.equal(b[1], 0xd8); // JPEG
      assert.ok(b.length < 100_000);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('choosePosition: nunca encima de la cara', async () => {
  const { faceOverlap } = await import('./placement.mjs');
  const calm = { detail: 1, motion: 0, mean: 120 };
  const face = { top: 650, bottom: 1080 }; // cara en el centro
  assert.ok(faceOverlap('centro', face) > 0.9);
  for (let h = 0; h < 6; h++) assert.notEqual(choosePosition({ arriba: calm, centro: calm, abajo: calm }, h, { face }), 'centro');
  // Aunque el centro sea lo más tranquilo.
  const busy = { detail: 30, motion: 10, mean: 120 };
  assert.notEqual(choosePosition({ arriba: busy, centro: calm, abajo: busy }, 0, { face }), 'centro');
});
