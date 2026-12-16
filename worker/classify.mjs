// Clasifica un clip: ¿alguien habla a cámara (talking) o es un clip de fondo
// (broll)? Usa Silero VAD (detector de voz, licencia MIT) en local: no manda
// el audio a ningún servicio.
//
// Regla: hablando = hay voz durante buena parte del clip Y en tramos largos.
// Una voz suelta de fondo (aeropuerto, alguien que dice dos palabras) no
// convierte el clip en "hablando". La zona gris se deja como "unknown" para
// que el usuario lo confirme con un toque.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ort from 'onnxruntime-node';

const here = path.dirname(fileURLToPath(import.meta.url));
const MODEL = path.join(here, 'models', 'silero_vad.onnx');

const SR = 16000;
const WINDOW = 512; // 32 ms a 16 kHz
const CONTEXT = 64;
const SPEECH_P = 0.5;

export const THRESHOLDS = {
  talkingRatio: 0.35, // >= 35 % del clip con voz…
  talkingRunS: 1.5, // …y algún tramo de voz seguida de 1,5 s o más
  brollRatio: 0.1, // < 10 % de voz → fondo seguro
};

/** Audio del clip a PCM float32 mono 16 kHz. null si el clip no tiene audio. */
export function decodeAudio(file) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => {
      const buf = Buffer.concat(chunks);
      if (code !== 0) {
        if (/does not contain any stream|Output file .* does not contain/i.test(err) || buf.length === 0) return resolve(null);
        return reject(new Error(`ffmpeg: ${err.slice(-400)}`));
      }
      if (buf.length === 0) return resolve(null);
      resolve(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4)));
    });
  });
}

let sessionPromise;
function session() {
  sessionPromise ??= ort.InferenceSession.create(MODEL);
  return sessionPromise;
}

/** Probabilidad de voz por ventana de 32 ms. */
export async function speechProbabilities(samples) {
  const s = await session();
  let state = new ort.Tensor('float32', new Float32Array(2 * 1 * 128), [2, 1, 128]);
  const sr = new ort.Tensor('int64', BigInt64Array.from([BigInt(SR)]), []);
  let context = new Float32Array(CONTEXT);
  const probs = [];
  for (let i = 0; i + WINDOW <= samples.length; i += WINDOW) {
    const frame = new Float32Array(CONTEXT + WINDOW);
    frame.set(context, 0);
    frame.set(samples.subarray(i, i + WINDOW), CONTEXT);
    const out = await s.run({ input: new ort.Tensor('float32', frame, [1, CONTEXT + WINDOW]), state, sr });
    probs.push(out.output.data[0]);
    state = out.stateN;
    context = frame.slice(WINDOW);
  }
  return probs;
}

/** Decide a partir de las probabilidades. Puro, para poder probarlo. */
export function decide(probs) {
  if (!probs.length) return { kind: 'broll', speechRatio: 0, longestRunS: 0 };
  const frameS = WINDOW / SR;
  let speech = 0;
  let run = 0;
  let longest = 0;
  for (const p of probs) {
    if (p >= SPEECH_P) {
      speech++;
      run++;
      longest = Math.max(longest, run);
    } else {
      run = 0;
    }
  }
  const speechRatio = speech / probs.length;
  const longestRunS = +(longest * frameS).toFixed(2);
  let kind = 'unknown';
  if (speechRatio >= THRESHOLDS.talkingRatio && longestRunS >= THRESHOLDS.talkingRunS) kind = 'talking';
  else if (speechRatio < THRESHOLDS.brollRatio) kind = 'broll';
  return { kind, speechRatio: +speechRatio.toFixed(3), longestRunS };
}

export async function classifyClip(file) {
  const samples = await decodeAudio(file);
  if (!samples) return { kind: 'broll', speechRatio: 0, longestRunS: 0, hasAudio: false };
  return { ...decide(await speechProbabilities(samples)), hasAudio: true };
}
