import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildRenderArgs, renderVariant, probe, run, wrapPhrase } from './render.mjs';

let dir;
const f = (name) => path.join(dir, name);

// Volumen máximo de la pista de audio en dB (-91 o menos = silencio).
async function maxVolume(file) {
  const { err } = await run('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
  const m = err.match(/max_volume: (-?[\d.]+|-inf) dB/);
  return m[1] === '-inf' ? -Infinity : Number(m[1]);
}

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'studio-test-'));
  // Clip horizontal de 4 s con "voz" (tono de 1 kHz bien alto).
  await run('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=4',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=4',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f('clip.mp4')]);
  // Música silenciosa: si sale sonido en el resultado, es el audio original.
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '2', f('silencio.m4a')]);
  // Música audible.
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', f('musica.m4a')]);
});

after(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('wrapPhrase no corta palabras y limita líneas', () => {
  assert.deepEqual(wrapPhrase('POV: por fin te vas de vacaciones'), ['POV: por fin te', 'vas de vacaciones']);
  assert.equal(wrapPhrase('a b c d e f g h i j k l m n o p q r s t u v w x y z '.repeat(4), 10).length, 4);
});

test('clip de fondo: el audio original desaparece (solo música)', async () => {
  const out = f('broll-silencio.mp4');
  await renderVariant({ input: f('clip.mp4'), output: out, kind: 'broll', music: f('silencio.m4a'), phrase: 'POV: por fin te vas' });
  const p = await probe(out);
  assert.equal(p.width, 1080);
  assert.equal(p.height, 1920);
  assert.ok(p.hasAudio);
  assert.ok(Math.abs(p.durationS - 4) < 0.2, `duración ${p.durationS}`);
  assert.ok((await maxVolume(out)) < -80, 'se oye el audio original del clip');
});

test('clip de fondo: suena la música, con color y ritmo rápido', async () => {
  const out = f('broll-musica.mp4');
  await renderVariant({ input: f('clip.mp4'), output: out, kind: 'broll', music: f('musica.m4a'), phrase: 'Nadie habla de esto', color: 'oscuro', pace: 'rapido' });
  const p = await probe(out);
  assert.ok(Math.abs(p.durationS - 4 / 1.15) < 0.2, `duración ${p.durationS}`);
  assert.ok((await maxVolume(out)) > -30, 'no se oye la música');
});

test('vídeo hablando: se mantiene la voz', async () => {
  const out = f('talking.mp4');
  await renderVariant({ input: f('clip.mp4'), output: out, kind: 'talking', phrase: 'Si ves esto' });
  assert.ok((await maxVolume(out)) > -30, 'se ha perdido la voz');
});

test('un clip de fondo sin música es un error', () => {
  assert.throws(() => buildRenderArgs({ input: 'a', output: 'b', kind: 'broll', durationS: 3 }), /música/);
});

test('el audio del clip de fondo nunca se mapea', () => {
  const args = buildRenderArgs({ input: 'a.mp4', output: 'b.mp4', kind: 'broll', music: 'm.mp3', durationS: 5 });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.ok(!graph.includes('[0:a]'));
});
