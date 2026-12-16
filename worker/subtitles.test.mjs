import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkWords, parseWhisperWords, transcribe } from './subtitles.mjs';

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

// ---- Transcripción real (solo si hay modelo de Whisper) ---------------------

test('transcribe: voz en español → palabras con tiempos', { skip: !process.env.STUDIO_WHISPER_MODEL && 'sin STUDIO_WHISPER_MODEL' }, async () => {
  const { language, words } = await transcribe(new URL('./fixtures/voz-espeak.m4a', import.meta.url).pathname);
  assert.equal(language, 'es');
  assert.ok(words.length > 20, `pocas palabras: ${words.length}`);
  for (let i = 1; i < words.length; i++) assert.ok(words[i].start >= words[i - 1].start);
  const text = words.map((w) => w.text.toLowerCase()).join(' ');
  assert.match(text, /contar/);
});
