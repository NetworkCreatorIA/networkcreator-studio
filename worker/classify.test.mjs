import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyClip, decide } from './classify.mjs';
import { run } from './render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// Voz sintética en español (espeak-ng) de ~17 s.
const VOICE = path.join(here, 'fixtures', 'voz-espeak.m4a');
let dir;
const f = (n) => path.join(dir, n);

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'studio-classify-'));
  // Vídeo con alguien "hablando": imagen + la voz.
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15:duration=17',
    '-i', VOICE, '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f('hablando.mp4')]);
  // Clip de fondo con sonido ambiente/música (sin voz).
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15:duration=8',
    '-f', 'lavfi', '-i', 'aevalsrc=0.3*sin(2*PI*220*t)*sin(2*PI*2*t)+0.2*sin(2*PI*330*t)+0.05*random(0):s=44100:d=8',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f('fondo.mp4')]);
  // Clip sin pista de audio.
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15:duration=3',
    '-c:v', 'libx264', f('mudo.mp4')]);
  // Fondo largo con una voz de solo 2 s (p. ej. alguien de fondo): no es "hablando".
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', '18', f('silencio.wav')]);
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', f('silencio.wav'), '-ss', '0', '-t', '2', '-i', VOICE,
    '-filter_complex', '[1:a]adelay=8000[v];[0:a][v]amix=inputs=2:duration=first:normalize=0[a]', '-map', '[a]', f('voz-suelta.wav')]);
});

after(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('alguien hablando a cámara → talking', async () => {
  const r = await classifyClip(f('hablando.mp4'));
  assert.equal(r.kind, 'talking', JSON.stringify(r));
});

test('música / ambiente sin voz → broll', async () => {
  const r = await classifyClip(f('fondo.mp4'));
  assert.equal(r.kind, 'broll', JSON.stringify(r));
});

test('clip sin audio → broll', async () => {
  const r = await classifyClip(f('mudo.mp4'));
  assert.equal(r.kind, 'broll');
  assert.equal(r.hasAudio, false);
});

test('una voz suelta de 2 s en un clip largo no lo convierte en hablando', async () => {
  const r = await classifyClip(f('voz-suelta.wav'));
  assert.notEqual(r.kind, 'talking', JSON.stringify(r));
});

test('decide: zona gris queda para que confirme el usuario', () => {
  // 20 % de voz en tramos cortos.
  const probs = Array.from({ length: 500 }, (_, i) => (i % 5 === 0 ? 0.9 : 0.1));
  assert.equal(decide(probs).kind, 'unknown');
});
