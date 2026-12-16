// Dónde están las caras de un clip, para no poner texto encima.
//
// Detector UltraFace (RFB-640, licencia MIT, models/LICENSE-ultraface.txt),
// en local con onnxruntime: no manda imágenes a ningún servicio. Solo dice
// "aquí hay una cara" (una caja); no reconoce a nadie.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ort from 'onnxruntime-node';

const here = path.dirname(fileURLToPath(import.meta.url));
const MODEL = path.join(here, 'models', 'ultraface-rfb-640.onnx');

// El modelo espera 640x480. El fotograma vertical (ya recortado a 9:16 como el
// vídeo final) se reduce a 270x480 y se pega a la izquierda.
const IN_W = 640;
const IN_H = 480;
const FW = 270;
const FH = 480;
const OUT_W = 1080;
const OUT_H = 1920;
const SCORE = 0.7;
const FRAMES = 5;

let sessionPromise;
function session() {
  sessionPromise ??= ort.InferenceSession.create(MODEL, { logSeverityLevel: 3 });
  return sessionPromise;
}

/** Fotogramas RGB (FW x FH) repartidos por el clip. */
export function grabRgbFrames(file, durationS, n = FRAMES) {
  const d = Math.max(0.5, Number(durationS) || 1);
  const args = [
    '-v', 'error', '-i', file, '-an',
    '-vf', `fps=${(n / d).toFixed(4)},scale=${FW}:${FH}:force_original_aspect_ratio=increase,crop=${FW}:${FH},format=rgb24`,
    '-frames:v', String(n), '-f', 'rawvideo', '-',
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
      const size = FW * FH * 3;
      const frames = [];
      for (let o = 0; o + size <= buf.length; o += size) frames.push(buf.subarray(o, o + size));
      if (code !== 0 || !frames.length) reject(new Error(`ffmpeg (caras): ${err.slice(-300) || code}`));
      else resolve(frames);
    });
  });
}

/** IoU de dos cajas [x1,y1,x2,y2]. */
function iou(a, b) {
  const w = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const h = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = w * h;
  const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return u > 0 ? inter / u : 0;
}

/**
 * Salida del modelo → caras en píxeles del vídeo final (1080x1920). Puro.
 * scores: [N*2] (fondo, cara); boxes: [N*4] normalizadas a la entrada 640x480.
 */
export function decodeFaces(scores, boxes, threshold = SCORE) {
  const cand = [];
  for (let i = 0; i < scores.length / 2; i++) {
    const s = scores[i * 2 + 1];
    if (s < threshold) continue;
    // De 640x480 al fotograma (los primeros 270 px) y de ahí a 1080x1920.
    const x1 = (boxes[i * 4] * IN_W * OUT_W) / FW;
    const y1 = (boxes[i * 4 + 1] * IN_H * OUT_H) / FH;
    const x2 = (boxes[i * 4 + 2] * IN_W * OUT_W) / FW;
    const y2 = (boxes[i * 4 + 3] * IN_H * OUT_H) / FH;
    if (x1 >= OUT_W || x2 <= 0) continue; // en el relleno de la derecha
    cand.push({ score: s, box: [Math.max(0, x1), Math.max(0, y1), Math.min(OUT_W, x2), Math.min(OUT_H, y2)] });
  }
  cand.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const c of cand) if (keep.every((k) => iou(k.box, c.box) < 0.3)) keep.push(c);
  // Caras de verdad, no un ojo suelto: al menos 4 % del ancho.
  return keep.filter((c) => c.box[2] - c.box[0] >= OUT_W * 0.04).map((c) => ({ x1: c.box[0], y1: c.box[1], x2: c.box[2], y2: c.box[3], score: c.score }));
}

/** Caras de un fotograma RGB (FW x FH). */
export async function detectFaces(rgb) {
  const s = await session();
  const data = new Float32Array(3 * IN_W * IN_H);
  const plane = IN_W * IN_H;
  data.fill(-127 / 128); // relleno negro a la derecha
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      const i = (y * FW + x) * 3;
      const o = y * IN_W + x;
      data[o] = (rgb[i] - 127) / 128;
      data[plane + o] = (rgb[i + 1] - 127) / 128;
      data[2 * plane + o] = (rgb[i + 2] - 127) / 128;
    }
  }
  const out = await s.run({ input: new ort.Tensor('float32', data, [1, 3, IN_H, IN_W]) });
  return decodeFaces(out.scores.data, out.boxes.data);
}

/**
 * Resumen de las caras del clip: la zona (en y del vídeo final) que ocupan en
 * algún momento, con el pelo (la caja del detector va de la frente a la
 * barbilla: se suma ~35 % por arriba). null si no hay caras.
 */
export function faceSpan(perFrame) {
  const all = perFrame.flat();
  if (!all.length) return null;
  // Solo caras que salen en al menos 2 fotogramas o son grandes (no una cara al fondo de un evento).
  const big = all.filter((f) => f.x2 - f.x1 >= OUT_W * 0.12);
  const use = big.length ? big : perFrame.filter((fs) => fs.length).length >= 2 ? all : [];
  if (!use.length) return null;
  const top = Math.min(...use.map((f) => f.y1 - (f.y2 - f.y1) * 0.35));
  const bottom = Math.max(...use.map((f) => f.y2));
  return { top: Math.max(0, Math.round(top)), bottom: Math.min(OUT_H, Math.round(bottom)), count: use.length };
}

// Los 10 vídeos de un clip se montan seguidos: se analiza una vez.
const cache = new Map();
export function clipFaces(key, file, durationS) {
  if (!cache.has(key)) {
    const p = grabRgbFrames(file, durationS)
      .then(async (frames) => {
        const per = [];
        for (const f of frames) per.push(await detectFaces(f));
        return faceSpan(per);
      });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
    if (cache.size > 30) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}
