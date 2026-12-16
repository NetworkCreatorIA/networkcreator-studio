// Subtítulos de los vídeos hablando: transcribe con whisper.cpp (local, sin
// coste por minuto). El .ass con el estilo de la marca lo hace style.mjs.
//
// Variables: STUDIO_WHISPER_BIN (por defecto "whisper-cli"),
// STUDIO_WHISPER_MODEL (ruta a ggml-*.bin; en producción "small" o "medium").

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { run } from './render.mjs';
// Misma agrupación que el editor de subtítulos de la app.
import { chunkWords } from '../lib/transcript.ts';

export { chunkWords };

// Estilo de subtítulos → color de acento de la palabra grande (worker/style.mjs).
export const SUB_STYLES = {
  amarillo: 'amarillo',
  marca: 'dorado',
  clasico: 'arena',
};

/** Transcribe el audio del vídeo. Devuelve { language, words: [{ start, end, text }] } en segundos. */
export async function transcribe(input, opts = {}) {
  const bin = opts.bin || process.env.STUDIO_WHISPER_BIN || 'whisper-cli';
  const model = opts.model || process.env.STUDIO_WHISPER_MODEL;
  if (!model) throw new Error('Falta STUDIO_WHISPER_MODEL');
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-stt-'));
  try {
    const wav = path.join(dir, 'a.wav');
    await run('ffmpeg', ['-v', 'error', '-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav]);
    const base = path.join(dir, 'out');
    await run(bin, [
      '-m', model, '-f', wav, '-l', opts.language || 'auto',
      '-ml', '1', '-sow', // un segmento por palabra, con su tiempo
      '-oj', '-of', base, '-np', '-t', String(Math.min(4, availableParallelism())), // memoria: el worker tiene 1 GB
    ]);
    const json = JSON.parse(await readFile(base + '.json', 'utf8'));
    return { language: json.result?.language ?? null, words: parseWhisperWords(json) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** JSON de whisper-cli (-ml 1 -sow -oj) → palabras con tiempos en segundos. */
export function parseWhisperWords(json) {
  const words = [];
  for (const seg of json.transcription ?? []) {
    const text = String(seg.text ?? '').trim();
    if (!text || /^\[.*\]$/.test(text) || /^\(.*\)$/.test(text)) continue; // vacío, [Música], (risas)…
    const { from, to } = seg.offsets;
    const start = from / 1000;
    const end = (to > from ? to : from + 50) / 1000;
    // Puntuación suelta: se pega a la palabra anterior.
    if (/^[.,;:!?¡¿…]+$/.test(text) && words.length) {
      words[words.length - 1].text += text;
      words[words.length - 1].end = end;
      continue;
    }
    words.push({ start, end, text });
  }
  return words;
}
