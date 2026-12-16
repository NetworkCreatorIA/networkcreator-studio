// Dónde se lee mejor el texto de un clip de fondo: arriba, centro o abajo.
//
// Se miran unos fotogramas del clip en pequeño y en gris, y para cada franja
// donde puede ir el texto se mide cuánto detalle tiene (bordes), cuánto se
// mueve y si es muy clara (letra clara sobre cielo blanco no se lee). Gana la
// franja más tranquila. No reconoce caras: solo "zona lisa / zona con cosas".

import { spawn } from 'node:child_process';

// Fotogramas reducidos a 90x160 (1080x1920 entre 12).
export const GRID_W = 90;
export const GRID_H = 160;
const FRAMES = 8;
const SCALE = 1920 / GRID_H;

// Centro de cada posición en el vídeo final (igual que ANCHOR en style.mjs) y
// media altura del bloque de texto que se mira alrededor.
export const ZONE_Y = { arriba: 400, centro: 860, abajo: 1220 };
const HALF = 200;
// Márgenes laterales: el texto no llega a los bordes.
const X0 = Math.round(90 / SCALE);
const X1 = GRID_W - X0;

/** Fotogramas en gris (Uint8Array de GRID_W*GRID_H cada uno), repartidos por el clip. */
export function grabFrames(file, durationS) {
  const d = Math.max(0.5, Number(durationS) || 1);
  const args = [
    '-v', 'error', '-i', file, '-an',
    '-vf', `fps=${(FRAMES / d).toFixed(4)},scale=${GRID_W}:${GRID_H}:force_original_aspect_ratio=increase,crop=${GRID_W}:${GRID_H},format=gray`,
    '-frames:v', String(FRAMES), '-f', 'rawvideo', '-',
  ];
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    p.stdout.on('data', (b) => out.push(b));
    p.stderr.on('data', (b) => (err += b));
    p.on('error', reject);
    p.on('close', (code) => {
      const buf = Buffer.concat(out);
      const size = GRID_W * GRID_H;
      const frames = [];
      for (let o = 0; o + size <= buf.length; o += size) frames.push(new Uint8Array(buf.subarray(o, o + size)));
      if (code !== 0 || !frames.length) reject(new Error(`ffmpeg (fotogramas): ${err.slice(-300) || code}`));
      else resolve(frames);
    });
  });
}

/**
 * Puntuación de cada franja (más baja = más tranquila). Puro.
 * detail: media de |dx|+|dy|; motion: cambio medio entre fotogramas; mean: brillo medio.
 */
export function zoneScores(frames) {
  const out = {};
  for (const [zone, cy] of Object.entries(ZONE_Y)) {
    const y0 = Math.max(1, Math.round((cy - HALF) / SCALE));
    const y1 = Math.min(GRID_H - 1, Math.round((cy + HALF) / SCALE));
    let detail = 0;
    let motion = 0;
    let mean = 0;
    let n = 0;
    let nm = 0;
    frames.forEach((f, k) => {
      const prev = frames[k - 1];
      for (let y = y0; y < y1; y++) {
        for (let x = Math.max(1, X0); x < X1; x++) {
          const i = y * GRID_W + x;
          detail += Math.abs(f[i] - f[i - 1]) + Math.abs(f[i] - f[i - GRID_W]);
          mean += f[i];
          n++;
          if (prev) {
            motion += Math.abs(f[i] - prev[i]);
            nm++;
          }
        }
      }
    });
    out[zone] = { detail: detail / n, motion: nm ? motion / nm : 0, mean: mean / n };
  }
  return out;
}

/** Una sola cifra por franja: detalle + la mitad del movimiento + castigo si es muy clara. */
export function busyness(z, lightInk = true) {
  const glare = lightInk && z.mean > 185 ? (z.mean - 185) * 0.3 : 0;
  const dark = !lightInk && z.mean < 70 ? (70 - z.mean) * 0.3 : 0;
  return z.detail + 0.5 * z.motion + glare + dark;
}

/**
 * Elige la posición. Las franjas casi igual de buenas que la mejor (hasta un
 * 15 % peor) cuentan como buenas, y entre ellas se reparte por variante (h),
 * así los 10 vídeos no salen todos igual si el clip lo permite. Puro.
 */
/** Alto que ocupa el texto alrededor del centro de cada posición (aprox.). */
const ZONE_HALF = 190;

/** Parte (0..1) de la franja de texto que cae sobre la cara. Puro. */
export function faceOverlap(zone, face) {
  if (!face) return 0;
  const a = ZONE_Y[zone] - ZONE_HALF;
  const b = ZONE_Y[zone] + ZONE_HALF;
  return Math.max(0, Math.min(b, face.bottom) - Math.max(a, face.top)) / (b - a);
}

/**
 * face: { top, bottom } (faces.mjs → faceSpan) o null. Las posiciones que
 * pisan la cara (más de un 25 %) quedan fuera; si todas la pisan, la que menos.
 */
export function choosePosition(scores, h, { lightInk = true, tolerance = 0.15, face = null } = {}) {
  let order = ['centro', 'arriba', 'abajo'];
  if (face) {
    const ov = Object.fromEntries(order.map((k) => [k, faceOverlap(k, face)]));
    const free = order.filter((k) => ov[k] <= 0.25);
    const least = Math.min(...order.map((k) => ov[k]));
    order = free.length ? free : order.filter((k) => ov[k] === least);
  }
  const b = Object.fromEntries(order.map((k) => [k, busyness(scores[k], lightInk)]));
  const best = Math.min(...order.map((k) => b[k]));
  const good = order.filter((k) => b[k] <= best * (1 + tolerance) + 0.5);
  return good[(h >>> 0) % good.length];
}

// Los 10 vídeos de un clip se montan seguidos: se analiza una vez.
const cache = new Map();
export function clipZones(key, file, durationS) {
  if (!cache.has(key)) {
    const p = grabFrames(file, durationS).then(zoneScores);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
    if (cache.size > 30) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

/**
 * Fotogramas para que la IA vea el clip (tema de la frase y gradación): JPEG
 * pequeños (360x640) al 20, 50 y 80 % del clip. Devuelve Buffers.
 */
export async function stillFrames(file, durationS, fracs = [0.2, 0.5, 0.8]) {
  const d = Math.max(0.5, Number(durationS) || 1);
  const out = [];
  for (const f of fracs) {
    const args = [
      '-v', 'error', '-ss', (d * f).toFixed(2), '-i', file, '-frames:v', '1', '-an',
      '-vf', 'scale=360:640:force_original_aspect_ratio=increase,crop=360:640',
      '-q:v', '5', '-f', 'image2pipe', '-c:v', 'mjpeg', '-',
    ];
    const buf = await new Promise((resolve, reject) => {
      const p = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const chunks = [];
      let err = '';
      p.stdout.on('data', (b) => chunks.push(b));
      p.stderr.on('data', (b) => (err += b));
      p.on('error', reject);
      p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg (fotograma): ${err.slice(-300)}`))));
    });
    if (buf.length > 1000) out.push(buf);
  }
  return out;
}
