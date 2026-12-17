import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { wordsFromAlignment, elevenVoiceover, cloneVoice, freeVoiceover, toM4a } from './voice.mjs';
import { probe, run } from './render.mjs';

let dir;
before(async () => { dir = await mkdtemp(path.join(tmpdir(), 'studio-voice-')); });
after(async () => { await rm(dir, { recursive: true, force: true }); });

test('palabras de ElevenLabs a partir de las letras', () => {
  const text = 'Hola mundo';
  const st = [...text].map((_, i) => i * 0.1);
  const words = wordsFromAlignment({ characters: [...text], character_start_times_seconds: st, character_end_times_seconds: st.map((x) => x + 0.1) }, 2);
  assert.deepEqual(words, [{ w: 'Hola', s: 2, e: 2.4 }, { w: 'mundo', s: 2.5, e: 3 }]);
});

test('sin clave de ElevenLabs no se llama a nada y el error lo dice', async () => {
  let called = false;
  const f = async () => { called = true; };
  await assert.rejects(elevenVoiceover({ lines: ['hola'], voiceId: 'x', outWav: path.join(dir, 'x.wav'), apiKey: '', fetchImpl: f }), /ELEVENLABS_API_KEY/);
  await assert.rejects(cloneVoice({ name: 'yo', sample: 'x', apiKey: '', fetchImpl: f }), /ELEVENLABS_API_KEY/);
  assert.equal(called, false);
});

test('ElevenLabs: frase a frase, con pausas y tiempos de palabra', async () => {
  const mp3 = path.join(dir, 'tono.mp3');
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=1', '-ar', '44100', mp3]);
  const b64 = (await readFile(mp3)).toString('base64');
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), key: init.headers['xi-api-key'] });
    const text = JSON.parse(init.body).text;
    const st = [...text].map((_, i) => i * 0.05);
    return { ok: true, json: async () => ({ audio_base64: b64, alignment: { characters: [...text], character_start_times_seconds: st, character_end_times_seconds: st.map((x) => x + 0.05) } }) };
  };
  const out = path.join(dir, 'eleven.wav');
  const t = await elevenVoiceover({ lines: ['Uno dos', 'Tres'], voiceId: 'abc', outWav: out, apiKey: 'k', fetchImpl });
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /text-to-speech\/abc\/with-timestamps/);
  assert.equal(calls[0].key, 'k');
  assert.equal(t.lines[0].s, 0.5);
  assert.ok(Math.abs(t.lines[1].s - (t.lines[0].e + 0.35)) < 0.01);
  assert.equal(t.lines[1].words[0].w, 'Tres');
  const p = await probe(out);
  assert.ok(Math.abs(p.durationS - t.duration) < 0.1, `${p.durationS} vs ${t.duration}`);
});

// Voces gratis de verdad (necesita el Python del worker y los modelos).
const py = process.env.STUDIO_PYTHON;
const models = process.env.STUDIO_VOICES_DIR;
const canRun = Boolean(py && models && (await access(path.join(models, 'es_ES-davefx-medium.onnx')).then(() => true, () => false)));
test('voz gratis: Dave lee el guion frase a frase', { skip: !canRun && 'sin Python de voces' }, async () => {
  const out = path.join(dir, 'dave.wav');
  const t = await freeVoiceover({ lines: ['Si trabajas ocho horas, cobras ocho horas.', 'Y si paras, el dinero para.'], voice: 'hombre-dave', outWav: out });
  assert.equal(t.lines.length, 2);
  assert.equal(t.lines[0].s, 0.5);
  assert.ok(t.lines[1].s > t.lines[0].e);
  const m4a = path.join(dir, 'dave.m4a');
  await toM4a(out, m4a);
  const p = await probe(m4a);
  assert.ok(Math.abs(p.durationS - t.duration) < 0.1);
});
