import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run, probe } from './render.mjs';
import { assembleTakes, assembleArgs, planCutList, sequenceArgs, buildSequence, middleWindow } from './takes.mjs';

const VOICE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'voz-espeak.m4a');

test('assembleArgs: lee solo el tramo bueno de cada toma', () => {
  const a = assembleArgs([{ file: 'a.mov', start: 1.2, end: 4 }, { file: 'b.mov', start: 0, end: 2 }], 'o.mp4');
  assert.deepEqual(a.slice(a.indexOf('-ss'), a.indexOf('-ss') + 6), ['-ss', '1.2', '-t', '2.8', '-i', 'a.mov']);
  assert.match(a[a.indexOf('-filter_complex') + 1], /concat=n=2:v=1:a=1\[v\]\[a\]/);
});

test('assembleTakes: pega tomas de distinto tamaño en un vertical 1080x1920', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'takes-test-'));
  try {
    const t1 = path.join(dir, 't1.mp4');
    const t2 = path.join(dir, 't2.mov');
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=720x1280:r=30', '-i', VOICE, '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', t1]);
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=25', '-f', 'lavfi', '-i', 'sine=f=300:sample_rate=44100', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', t2]);
    const out = path.join(dir, 'm.mp4');
    await assembleTakes([{ file: t1, start: 0.5, end: 3.5 }, { file: t2, start: 0, end: 2 }], out);
    const m = await probe(out);
    assert.equal(m.width, 1080);
    assert.equal(m.height, 1920);
    assert.ok(m.hasAudio);
    assert.ok(Math.abs(m.durationS - 5) < 0.2, String(m.durationS));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const TAKES = [{ id: 'a', durationS: 9 }, { id: 'b', durationS: 5 }, { id: 'c', durationS: 12 }, { id: 'd', durationS: 3 }];

test('planCutList: unas variantes con una toma (cada vez otra) y otras mezclando 2-4', () => {
  const singles = new Set();
  let mix = 0;
  const orders = new Set();
  for (let h = 0; h < 60; h++) {
    const p = planCutList({ takes: TAKES, h, targetS: 8 });
    if (p.mode === 'single') {
      singles.add(p.segments[0].id);
    } else {
      mix++;
      assert.ok(p.segments.length >= 2 && p.segments.length <= 4);
      assert.equal(new Set(p.segments.map((s) => s.id)).size, p.segments.length); // sin repetir toma
      assert.equal(p.transitions.length, p.segments.length - 1);
      orders.add(p.segments.map((s) => s.id).join(''));
    }
    for (const sg of p.segments) {
      const t = TAKES.find((x) => x.id === sg.id);
      assert.ok(sg.start >= 0 && sg.start + sg.len <= t.durationS + 1e-6);
    }
  }
  assert.ok(singles.size >= 3, 'las versiones de una toma usan tomas distintas');
  assert.ok(mix > 30 && mix < 55, String(mix));
  assert.ok(orders.size > 10, 'órdenes variados');
  // Siempre igual para la misma variante.
  assert.deepEqual(planCutList({ takes: TAKES, h: 7 }), planCutList({ takes: TAKES, h: 7 }));
  // Una sola toma: siempre esa.
  assert.equal(planCutList({ takes: [TAKES[0]], h: 3 }).mode, 'single');
});

test('planCutList: con audio en tendencia, el primer corte seco cae justo en el golpe', () => {
  for (let h = 0; h < 30; h++) {
    const p = planCutList({ takes: TAKES, h, targetS: 8, firstCutS: 3 });
    assert.equal(p.mode, 'mix');
    assert.equal(p.dropCutS, 3);
    assert.equal(p.segments[0].len, 3);
    assert.deepEqual(p.transitions[0], ['cut', 0]);
    assert.ok(TAKES.find((t) => t.id === p.segments[0].id).durationS >= 3);
  }
  // Golpe imposible (más allá del vídeo) o una sola toma: como siempre, sin forzar.
  assert.equal(planCutList({ takes: TAKES, h: 1, targetS: 8, firstCutS: 30 }).dropCutS, undefined);
  assert.equal(planCutList({ takes: [TAKES[0]], h: 1, firstCutS: 3 }).mode, 'single');
});

test('sequenceArgs: cortes secos con concat y transiciones con xfade en su sitio', () => {
  const segs = [{ file: 'a', start: 0, len: 3 }, { file: 'b', start: 1, len: 3 }, { file: 'c', start: 0, len: 2 }];
  const { args, cuts, durationS } = sequenceArgs(segs, [['cut', 0], ['fade', 0.3]], 'o.mp4');
  const g = args[args.indexOf('-filter_complex') + 1];
  assert.match(g, /\[v0\]\[v1\]concat=n=2:v=1:a=0\[x1\]/);
  assert.match(g, /\[x1\]\[v2\]xfade=transition=fade:duration=0\.300:offset=5\.7\[x2\]/);
  assert.deepEqual(cuts, [5.85]);
  assert.equal(durationS, 7.7);
  assert.ok(args.includes('-an'));
  assert.deepEqual(middleWindow(10), { start: 3, end: 7 });
  assert.deepEqual(middleWindow(2), { start: 0, end: 2 });
});

test('buildSequence: monta tomas de distinto tamaño con transición en un vertical sin audio', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'seq-test-'));
  try {
    const files = [];
    for (const [i, size] of ['720x1280', '1920x1080', '1080x1920'].entries()) {
      const f = path.join(dir, `c${i}.mp4`);
      await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${size}:r=30`, '-f', 'lavfi', '-i', 'sine', '-t', '4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f]);
      files.push(f);
    }
    const segs = files.map((file, i) => ({ file, start: 0.5, len: 2 + i * 0.5 }));
    const out = path.join(dir, 's.mp4');
    const r = await buildSequence(segs, [['zoomin', 0.3], ['cut', 0]], out);
    const m = await probe(out);
    assert.equal(m.width, 1080);
    assert.equal(m.height, 1920);
    assert.equal(m.hasAudio, false);
    assert.ok(Math.abs(m.durationS - r.durationS) < 0.15, `${m.durationS} vs ${r.durationS}`);
    assert.equal(r.cuts.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('planCutList: patrón del radar con un corte cada 0,6 s y «0,5 s a negro» en el primer cambio', () => {
  const p = planCutList({ takes: TAKES, h: 4, targetS: 6, cutEveryS: 0.6, transition: 'negro' });
  assert.equal(p.mode, 'mix');
  assert.equal(p.segments.length, 10); // 6 s / 0,6 s, repitiendo tomas desde otro segundo
  assert.ok(p.segments.every((s) => s.len === 0.6));
  assert.deepEqual(p.transitions[0], ['fadeblack', 0.5]);
  assert.ok(p.transitions.slice(1).every((t) => t[0] === 'cut'));
  // Con golpe del audio en tendencia: el golpe en seco y el negro en el siguiente cambio.
  const q = planCutList({ takes: TAKES, h: 4, targetS: 8, firstCutS: 3, transition: 'negro' });
  assert.deepEqual(q.transitions[0], ['cut', 0]);
  assert.deepEqual(q.transitions[1], ['fadeblack', 0.5]);
});

test('planCutList: con compases del audio en tendencia, un corte seco en cada compás y en el golpe', () => {
  const bars = [1.247, 3.39, 5.533, 7.676, 9.819];
  for (let h = 0; h < 20; h++) {
    const p = planCutList({ takes: TAKES, h, targetS: 10, firstCutS: 3.39, cutAtS: bars });
    assert.equal(p.mode, 'mix');
    assert.equal(p.dropCutS, 3.39);
    assert.ok(p.transitions.every((t) => t[0] === 'cut'));
    let acc = 0;
    const cuts = p.segments.slice(0, -1).map((s) => +(acc += s.len).toFixed(3));
    assert.deepEqual(cuts, p.beatCutsS);
    assert.ok(cuts.every((c) => bars.includes(c)));
    for (const s of p.segments) assert.ok(TAKES.find((t) => t.id === s.id).durationS >= s.len);
  }
});
