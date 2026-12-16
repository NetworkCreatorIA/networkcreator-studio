import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildAss, chunkWords, detectSubFont, parseWhisperWords, transcribe } from './subtitles.mjs';
import { renderVariant, run, DEFAULT_FONT } from './render.mjs';

const W = (text, start, end) => ({ text, start, end });

test('parseWhisperWords: limpia vacíos, [Música] y pega la puntuación suelta', () => {
  const words = parseWhisperWords({
    transcription: [
      { offsets: { from: 0, to: 0 }, text: '' },
      { offsets: { from: 0, to: 400 }, text: ' [Música]' },
      { offsets: { from: 500, to: 900 }, text: ' Hola' },
      { offsets: { from: 900, to: 950 }, text: ',' },
      { offsets: { from: 1000, to: 1400 }, text: ' amigos' },
    ],
  });
  assert.deepEqual(words, [W('Hola,', 0.5, 0.95), W('amigos', 1, 1.4)]);
});

test('chunkWords: máx. 3 palabras, corta en pausas y tras puntuación', () => {
  const words = [
    W('Hoy', 0, 0.2), W('os', 0.2, 0.3), W('quiero', 0.3, 0.6), W('contar', 0.6, 0.9),
    W('algo.', 0.9, 1.2), W('Vamos', 1.3, 1.6), W('allá', 2.6, 3),
  ];
  const chunks = chunkWords(words).map((c) => c.words.map((w) => w.text).join(' '));
  assert.deepEqual(chunks, ['Hoy os quiero', 'contar algo.', 'Vamos', 'allá']);
});

test('chunkWords: no deja frases más largas de 18 caracteres', () => {
  const words = ['extraordinariamente', 'bonito', 'el', 'atardecer'].map((t, i) => W(t, i, i + 0.9));
  for (const c of chunkWords(words)) assert.ok(c.words.length === 1 || c.words.map((w) => w.text).join(' ').length <= 18);
});

test('chunkWords: rellena huecos pequeños para que no parpadee', () => {
  const [a, b] = chunkWords([W('uno.', 0, 0.5), W('dos', 0.6, 1)]);
  assert.equal(a.end, b.start);
});

test('buildAss: 1080x1920, resaltado por palabra y sin etiquetas inyectadas', () => {
  const ass = buildAss(chunkWords([W('hola', 0, 0.5), W('{\\pos(0,0)}malo', 0.5, 1)]), { style: 'amarillo' });
  assert.match(ass, /PlayResX: 1080/);
  assert.match(ass, /PlayResY: 1920/);
  const lines = ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
  assert.equal(lines.length, 2); // una por palabra
  assert.match(lines[0], /\{\\c&H004DE1FF\}hola\{\\c&H00FFFFFF\}/);
  assert.ok(!ass.includes('\\pos'), 'el texto ha colado una etiqueta ASS');
});

test('buildAss: estilo clásico = una línea por frase', () => {
  const ass = buildAss(chunkWords([W('hola', 0, 0.5), W('a', 0.5, 0.7), W('todos', 0.7, 1)]), { style: 'clasico' });
  const lines = ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
  assert.deepEqual(lines, ['Dialogue: 0,0:00:00.00,0:00:01.00,Sub,,0,0,0,,hola a todos']);
  assert.throws(() => buildAss([], { style: 'nope' }));
});

// ---- Render real con subtítulos quemados -----------------------------------

let dir;
const f = (n) => path.join(dir, n);

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'studio-subs-'));
  if (!process.env.STUDIO_SUB_FONT) process.env.STUDIO_SUB_FONT = await detectSubFont(DEFAULT_FONT);
  await run('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=black:size=1080x1920:rate=30:duration=3',
    '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f('negro.mp4')]);
});
after(() => rm(dir, { recursive: true, force: true }));

// Brillo medio (0-255) de la franja donde van los subtítulos, en el segundo 1.
async function subtitleBandLuma(file) {
  const { err } = await run('ffmpeg', ['-hide_banner', '-ss', '1', '-i', file, '-frames:v', '1',
    '-vf', 'crop=1080:300:0:1200,signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-f', 'null', '-']);
  return Number(err.match(/YAVG=([\d.]+)/)[1]);
}

test('vídeo hablando: los subtítulos salen quemados en el vídeo', async () => {
  const ass = buildAss(chunkWords([W('ESTO', 0, 1), W('ES', 1, 2), W('CLAVE', 2, 3)]), { style: 'marca' });
  await renderVariant({ input: f('negro.mp4'), output: f('con.mp4'), kind: 'talking', subtitlesAss: ass });
  await renderVariant({ input: f('negro.mp4'), output: f('sin.mp4'), kind: 'talking' });
  const con = await subtitleBandLuma(f('con.mp4'));
  const sin = await subtitleBandLuma(f('sin.mp4'));
  assert.ok(sin < 20, `sin subtítulos debería ser negro (${sin})`);
  // Con la fuente buena (ExtraBold) la franja se ilumina bastante más que con una de repuesto fina.
  assert.ok(con > sin + 8, `no se ven los subtítulos (${con} vs ${sin}); ¿falta la fuente "${process.env.STUDIO_SUB_FONT}"?`);
});

test('clip de fondo: no admite subtítulos', async () => {
  await assert.rejects(renderVariant({
    input: f('negro.mp4'), output: f('x.mp4'), kind: 'broll', music: f('negro.mp4'), subtitlesAss: buildAss([]),
  }));
});

// ---- Transcripción real (solo si hay modelo de Whisper) ---------------------

test('transcribe: voz en español → palabras con tiempos', { skip: !process.env.STUDIO_WHISPER_MODEL && 'sin STUDIO_WHISPER_MODEL' }, async () => {
  const { language, words } = await transcribe(new URL('./fixtures/voz-espeak.m4a', import.meta.url).pathname);
  assert.equal(language, 'es');
  assert.ok(words.length > 20, `pocas palabras: ${words.length}`);
  for (let i = 1; i < words.length; i++) assert.ok(words[i].start >= words[i - 1].start);
  const text = words.map((w) => w.text.toLowerCase()).join(' ');
  assert.match(text, /contar/);
});
