import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gapsOf, checkAudio } from './audiocheck.mjs';
import { run, renderVariant } from './render.mjs';

let dir;
const f = (n) => path.join(dir, n);

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'qc-test-'));
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=5', '-c:v', 'libx264', f('clip.mp4')]);
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=20', f('musica.m4a')]);
  // Música con un hueco de 0,5 s en el segundo 2.
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=20', '-af', "volume='if(between(t,2,2.5),0,1)':eval=frame", f('hueco.m4a')]);
});
after(() => rm(dir, { recursive: true, force: true }));

test('huecos: tramos de ≥ 0,15 s bajo el umbral, sin contar el final', () => {
  const lv = [-10, -10, -50, -50, -50, -10, -50, -10, -50, -50, -50, -50, -50, -50, -50, -50, -50, -50];
  assert.deepEqual(gapsOf(lv, -40), [[0.1, 0.15]]); // el del final no cuenta (últimos 0,4 s)
  assert.deepEqual(gapsOf(lv, -40, 0.15, 0).at(-1), [0.4, 0.5]);
  assert.deepEqual(gapsOf([-10, -50, -10], -40), []);
});

test('de fondo con música: ✓; mudo a propósito: ✓ (solo pista, duración y picos)', async () => {
  await renderVariant({ input: f('clip.mp4'), output: f('musica.mp4'), kind: 'broll', music: f('musica.m4a') });
  const a = await checkAudio(f('musica.mp4'), { music: { file: f('musica.m4a'), startS: 0 } });
  assert.ok(a.ok, a.problems.join(' | '));
  await renderVariant({ input: f('clip.mp4'), output: f('mudo.mp4'), kind: 'broll', muted: true });
  const b = await checkAudio(f('mudo.mp4'), { muted: true });
  assert.ok(b.ok, b.problems.join(' | '));
  const c = await checkAudio(f('mudo.mp4')); // como si no fuera mudo a propósito: ✗
  assert.ok(!c.ok && c.problems.some((x) => /se cae/.test(x)));
});

test('✗ si la música tiene huecos o el vídeo no tiene audio', async () => {
  await renderVariant({ input: f('clip.mp4'), output: f('hueco.mp4'), kind: 'broll', music: f('hueco.m4a') });
  const r = await checkAudio(f('hueco.mp4'), { music: { file: f('hueco.m4a'), startS: 0 } });
  assert.ok(!r.ok);
  assert.ok(r.problems.some((x) => /música tiene huecos/.test(x)), r.problems.join(' | '));
  const s = await checkAudio(f('clip.mp4'));
  assert.deepEqual(s.problems, ['el vídeo no tiene pista de audio']);
});
