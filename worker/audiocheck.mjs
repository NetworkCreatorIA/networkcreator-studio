// Control de calidad del audio antes de entregar un vídeo: las mismas
// comprobaciones que herramientas/revisar_audio.py del kit del usuario
// (Ningún vídeo se entrega si marca alguna ✗):
//   · huecos: ≥ 0,15 s por debajo de −40 dBFS en el audio final (sin contar el último 0,4 s);
//   · la música, en el tramo que suena, sin huecos ≥ 0,15 s por debajo de −35 dBFS;
//   · −14 ± 1 LUFS y pico real ≤ −1 dBTP;
//   · audio y vídeo con la misma duración (± 0,05 s + 1 fotograma);
//   · con voz: la última palabra no se corta (los agudos se apagan antes del final).
// Vídeo mudo a propósito (de fondo con audio en tendencia): solo que la pista existe,
// que dura lo mismo que el vídeo y que no hay picos.
// Hablado con audio en tendencia (solo la voz, sin música a propósito): sin la de huecos,
// porque las pausas de la voz las llena el audio que se añade en Instagram.

import { spawn } from 'node:child_process';

const SR = 8000;
const WIN = 400; // ventanas de 50 ms
const STEP_S = WIN / SR;

function pcm(args) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-nostdin', '-v', 'error', ...args, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg: ${err.slice(-300)}`));
      const b = Buffer.concat(chunks);
      resolve(new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)));
    });
  });
}

/** dBFS por ventanas de 50 ms. */
export function levelsOf(samples) {
  const n = Math.floor(samples.length / WIN);
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < WIN; k++) { const v = samples[i * WIN + k]; s += v * v; }
    out[i] = 20 * Math.log10(Math.sqrt(s / WIN) + 1e-9);
  }
  return out;
}

/** Tramos [inicio s, duración s] por debajo de thr de al menos minS (sin contar los últimos skipEndS). Puro. */
export function gapsOf(lv, thr, minS = 0.15, skipEndS = 0.4) {
  const out = [];
  const n = lv.length - Math.round(skipEndS / STEP_S);
  let i = 0;
  while (i < n) {
    if (lv[i] < thr) {
      let j = i;
      while (j < n && lv[j] < thr) j++;
      if ((j - i) * STEP_S >= minS - 1e-9) out.push([+(i * STEP_S).toFixed(2), +((j - i) * STEP_S).toFixed(2)]);
      i = j;
    } else i++;
  }
  return out;
}

function stderrOf(args) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-nostdin', '-hide_banner', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', () => resolve(err));
  });
}

function probeDurations(file) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'json', file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('error', reject);
    p.on('close', () => {
      try {
        const s = JSON.parse(out).streams ?? [];
        const d = (t) => { const x = s.find((y) => y.codec_type === t); return x ? Number(x.duration) : null; };
        resolve({ video: d('video'), audio: d('audio'), hasAudio: s.some((y) => y.codec_type === 'audio') });
      } catch (e) { reject(e); }
    });
  });
}

/** Sonoridad integrada y pico real (ebur128, como el kit). Silencio: -Infinity. */
export async function loudnessOf(file) {
  const err = await stderrOf(['-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const last = (re) => { const m = [...err.matchAll(re)]; return m.length ? Number(m[m.length - 1][1]) : NaN; };
  const I = last(/I:\s+(-?[\d.]+|-inf) LUFS/g);
  const tp = last(/Peak:\s+(-?[\d.]+|-inf) dBFS/g);
  return { I: Number.isFinite(I) ? I : -Infinity, tp: Number.isFinite(tp) ? tp : -Infinity };
}

/**
 * Revisa el audio de un vídeo ya terminado. Devuelve { ok, problems: [texto ✗], I, tp, seconds }.
 *   music: { file, startS } la pista que suena (para buscarle huecos); voice: hay voz (final cortado);
 *   muted: mudo a propósito (solo pista, duración y picos).
 */
export async function checkAudio(file, { music = null, voice = false, muted = false, gaps = true } = {}) {
  const problems = [];
  const d = await probeDurations(file);
  if (!d.hasAudio) return { ok: false, problems: ['el vídeo no tiene pista de audio'], I: null, tp: null, seconds: d.video };
  const { I, tp } = await loudnessOf(file);
  if (!muted) {
    const lv = levelsOf(await pcm(['-i', file]));
    const g = gaps ? gapsOf(lv, -40) : [];
    if (g.length) problems.push(`el audio se cae en ${JSON.stringify(g)} (inicio s, duración s)`);
    if (music?.file && d.video) {
      const ml = levelsOf(await pcm([...(music.startS > 0 ? ['-ss', String(music.startS)] : []), '-t', String(d.video), '-i', music.file]));
      const gm = gapsOf(ml.slice(0, lv.length), -35, 0.15, 0);
      if (gm.length) problems.push(`la música tiene huecos en ${JSON.stringify(gm)}: cambiar de pista o de tramo`);
    }
    if (Math.abs(I + 14) > 1) problems.push(`volumen ${I} LUFS (debe ser −14 ± 1)`);
  }
  if (tp > -1) problems.push(`pico ${tp} dBTP (debe ser ≤ −1)`);
  if (d.video && d.audio && Math.abs(d.video - d.audio) > 0.05 + 1 / 30) {
    problems.push(`audio ${d.audio.toFixed(2)} s y vídeo ${d.video.toFixed(2)} s no coinciden`);
  }
  if (voice && !muted) {
    const hl = levelsOf(await pcm(['-sseof', '-1.5', '-i', file, '-af', 'highpass=f=4000']));
    if (hl.length >= 3 && Math.max(...hl.slice(-3)) > Math.max(...hl) - 6) {
      problems.push('la voz sigue sonando en los últimos 0,15 s: posible palabra cortada al final');
    }
  }
  return { ok: problems.length === 0, problems, I, tp, seconds: d.video };
}
