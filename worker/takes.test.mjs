import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, probe } from './render.mjs';
import { assembleTakes, assembleArgs } from './takes.mjs';

const VOICE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'voz-espeak.m4a');

test('assembleArgs: lee solo el tramo bueno de cada toma', () => {
  const a = assembleArgs([{ file: 'a.mov', start: 1.2, end: 4 }, { file: 'b.mov', start: 0, end: 2 }], 'o.mp4');
  assert.deepEqual(a.slice(a.indexOf('-ss'), a.indexOf('-ss') + 6), ['-ss', '1.2', '-t', '2.8', '-i', 'a.mov']);
  assert.match(a[a.indexOf('-filter_complex') + 1], /concat=n=2:v=1:a=1\[v\]\[a\]/);
});

test('assembleTakes: pega tomas de distinto tamaño en un vertical 1080x1920', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'takes-test-'));
  try {
    const t1 = path.join(dir, 't1.mp4');
    const t2 = path.join(dir, 't2.mov');
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=720x1280:r=30', '-i', VOICE, '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', t1]);
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=25', '-f', 'lavfi', '-i', 'sine=f=300:sample_rate=44100', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', t2]);
    const out = path.join(dir, 'm.mp4');
    await assembleTakes([{ file: t1, start: 0.5, end: 3.5 }, { file: t2, start: 0, end: 2 }], out);
    const m = await probe(out);
    assert.equal(m.width, 1080);
    assert.equal(m.height, 1920);
    assert.ok(m.hasAudio);
    assert.ok(Math.abs(m.durationS - 5) < 0.2, String(m.durationS));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
