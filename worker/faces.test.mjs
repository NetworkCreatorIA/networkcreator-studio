import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { decodeFaces, faceSpan, detectFaces } from './faces.mjs';

// Una caja del modelo (normalizada a 640x480) que en el vídeo final es x 270..810, y 480..1200.
const box = [270 / 1080 * 270 / 640, 480 / 1920, 810 / 1080 * 270 / 640, 1200 / 1920];

test('decodeFaces: pasa a píxeles del vídeo y se queda con la cara segura', () => {
  const scores = [0.1, 0.9, 0.8, 0.2, 0.05, 0.95];
  const boxes = [...box, ...box, ...box.map((v) => v + 0.002)];
  const f = decodeFaces(scores, boxes);
  assert.equal(f.length, 1); // la segunda es fondo; la tercera se solapa
  assert.ok(Math.abs(f[0].x1 - 270) < 15 && Math.abs(f[0].y2 - 1200) < 15);
  assert.equal(f[0].score, 0.95);
});

test('decodeFaces: ignora lo que cae en el relleno de la derecha', () => {
  assert.deepEqual(decodeFaces([0, 0.99], [0.6, 0.2, 0.8, 0.5]), []);
});

test('faceSpan: suma el pelo por arriba y descarta caras pequeñas sueltas', () => {
  const big = { x1: 300, y1: 600, x2: 700, y2: 1100, score: 0.9 };
  const s = faceSpan([[big], []]);
  assert.equal(s.bottom, 1100);
  assert.equal(s.top, 600 - Math.round(500 * 0.35));
  assert.equal(faceSpan([[{ x1: 10, y1: 10, x2: 60, y2: 70, score: 0.8 }], []]), null);
  assert.equal(faceSpan([[], []]), null);
});

test('detectFaces: en una carta de ajuste no hay caras', async () => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=270x480', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-']);
  assert.equal(r.status, 0);
  assert.deepEqual(await detectFaces(r.stdout), []);
});
