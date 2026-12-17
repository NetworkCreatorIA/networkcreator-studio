import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildRenderArgs, renderVariant, probe, run, measureLoudness, startOffset } from './render.mjs';
import { brollAss, zoomExpr, ACCENTS } from './style.mjs';

let dir;
const f = (name) => path.join(dir, name);

// Volumen máximo de la pista de audio en dB (-91 o menos = silencio).
async function maxVolume(file) {
  const { err } = await run('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-vn', '-f', 'null', '-']);
  const m = err.match(/max_volume: (-?[\d.]+|-inf) dB/);
  return m[1] === '-inf' ? -Infinity : Number(m[1]);
}

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'studio-test-'));
  // Clip horizontal de 4 s con "voz" (tono de 1 kHz bien alto).
  await run('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=4',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=4',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f('clip.mp4')]);
  // Música silenciosa: si sale sonido en el resultado, es el audio original.
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '2', f('silencio.m4a')]);
  // Música audible.
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', f('musica.m4a')]);
});

after(async () => {
  await rm(dir, { recursive: true, force: true });
});

const phraseAss = (text, layout = 'bloque') => (s) => brollAss({ text, keyword: null, accent: ACCENTS.amarillo, layout, position: 'centro', durationS: s });

test('startOffset: arranca más tarde solo si el clip da para ello', () => {
  assert.equal(startOffset(4, 0.3), 0); // clip corto: desde el principio
  assert.equal(startOffset(10, 0.3), 3);
  assert.equal(startOffset(7, 0.5), 3); // siempre quedan al menos 4 s
  assert.equal(startOffset(10, 0), 0);
});

test('clip de fondo: el audio original desaparece (solo música)', async () => {
  const out = f('broll-silencio.mp4');
  await renderVariant({ input: f('clip.mp4'), output: out, kind: 'broll', music: f('silencio.m4a'), textAss: phraseAss('POV: por fin te vas') });
  const p = await probe(out);
  assert.equal(p.width, 1080);
  assert.equal(p.height, 1920);
  assert.ok(p.hasAudio);
  assert.ok(Math.abs(p.durationS - 4) < 0.2, `duración ${p.durationS}`);
  assert.ok((await maxVolume(out)) < -80, 'se oye el audio original del clip');
});

test('clip de fondo: suena la música, con color y ritmo rápido', async () => {
  const out = f('broll-musica.mp4');
  await renderVariant({
    input: f('clip.mp4'), output: out, kind: 'broll', music: f('musica.m4a'), textAss: phraseAss('Nadie habla de esto', 'palabra'),
    color: 'oscuro', pace: 'rapido', zoom: (s) => zoomExpr({ kind: 'broll', motion: 'golpe', durationS: s }),
  });
  const p = await probe(out);
  assert.ok(Math.abs(p.durationS - 4 / 1.15) < 0.2, `duración ${p.durationS}`);
  assert.ok((await maxVolume(out)) > -30, 'no se oye la música');
});

test('vídeo hablando: se mantiene la voz', async () => {
  const out = f('talking.mp4');
  await renderVariant({ input: f('clip.mp4'), output: out, kind: 'talking', zoom: zoomExpr({ kind: 'talking' }) });
  assert.ok((await maxVolume(out)) > -30, 'se ha perdido la voz');
});

test('un clip de fondo sin música es un error', () => {
  assert.throws(() => buildRenderArgs({ input: 'a', output: 'b', kind: 'broll', durationS: 3 }), /música/);
});

test('fondo con audio en tendencia: sale mudo, con pista de audio y la duración del vídeo', async () => {
  const out = f('broll-mudo.mp4');
  const report = {};
  await renderVariant({ input: f('clip.mp4'), output: out, kind: 'broll', muted: true, textAss: phraseAss('Qué lindo sería'), blurAt: [2], report,
    sfx: [{ file: f('musica.m4a'), at: 1, len: 0.5, gainDb: 0 }] }); // ni los efectos suenan
  const p = await probe(out);
  assert.ok(p.hasAudio, 'falta la pista de audio');
  assert.ok(Math.abs(p.durationS - 4) < 0.2, `duración ${p.durationS}`);
  assert.ok((await maxVolume(out)) <= -90, 'se oye algo');
  assert.deepEqual(report.blurAt, [2]);
  assert.throws(() => buildRenderArgs({ input: 'a', output: 'b', kind: 'talking', durationS: 3, muted: true }), /mudo/);
  assert.throws(() => buildRenderArgs({ input: 'a', output: 'b', kind: 'broll', music: 'm', durationS: 3, muted: true }), /mudo/);
});

test('el audio del clip de fondo nunca se mapea', () => {
  const args = buildRenderArgs({ input: 'a.mp4', output: 'b.mp4', kind: 'broll', music: 'm.mp3', durationS: 5 });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.ok(!graph.includes('[0:a]'));
});

// Color medio (R, G, B) del centro del fotograma en el segundo `t`.
async function centerRGB(file, t) {
  const { out } = await run('sh', ['-c',
    `ffmpeg -v error -ss ${t} -i '${file}' -frames:v 1 -vf 'crop=200:200:440:860,scale=1:1' -f rawvideo -pix_fmt rgb24 - | od -An -tu1`]);
  return out.trim().split(/\s+/).map(Number);
}

test('fotos: la imagen sale solo entre sus segundos (y se ajusta al ritmo)', async () => {
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:size=400x400', '-frames:v', '1', f('logo.png')]);
  await run('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=black:size=1080x1920:rate=30:duration=4',
    '-f', 'lavfi', '-i', 'sine=frequency=300:duration=4',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f('negro.mp4')]);
  const overlays = [{ file: f('logo.png'), start_s: 1, end_s: 2.5, position: 'centro', size: 'mediano' }];

  const out = f('foto.mp4');
  await renderVariant({ input: f('negro.mp4'), output: out, kind: 'talking', overlays });
  const [r0] = await centerRGB(out, 0.5);
  const [r1, g1] = await centerRGB(out, 1.7);
  const [r2] = await centerRGB(out, 3.2);
  assert.ok(r0 < 30 && r2 < 30, `fuera de tiempo debería verse negro (${r0}, ${r2})`);
  assert.ok(r1 > 200 && g1 < 60, `en su momento debería verse la foto (${r1}, ${g1})`);

  // Clip de fondo a ritmo lento (0.8): el segundo 1-2.5 del clip pasa a 1.25-3.125 (con fundido de 0,25 s).
  const slow = f('foto-lento.mp4');
  await renderVariant({ input: f('negro.mp4'), output: slow, kind: 'broll', music: f('musica.m4a'), pace: 'lento', overlays });
  const [rs] = await centerRGB(slow, 2.4);
  const [rs0] = await centerRGB(slow, 1.1);
  assert.ok(rs > 200, `con ritmo lento la foto sigue en su momento (${rs})`);
  assert.ok(rs0 < 30, `no debería salir antes (${rs0})`);
});

test('vídeo hablando con cortes: dura lo que suman los tramos', async () => {
  const out = f('cortado.mp4');
  await renderVariant({
    input: f('clip.mp4'), output: out, kind: 'talking', music: f('musica.m4a'), musicStartS: 0.5,
    segments: [{ start: 0, end: 1.1 }, { start: 2.9, end: 4 }],
  });
  const { durationS } = await probe(out);
  assert.ok(Math.abs(durationS - 2.2) < 0.15, `dura ${durationS}`);
});

test('máster: el MP4 final sale a -14 LUFS y el pico por debajo de -1 dB', async () => {
  const out = f('master.mp4');
  await renderVariant({ input: f('clip.mp4'), output: out, kind: 'talking' });
  const m = await measureLoudness(out);
  assert.ok(Math.abs(Number(m.input_i) + 14) <= 1, `LUFS ${m.input_i}`);
  assert.ok(Number(m.input_tp) <= -1, `pico ${m.input_tp}`);
});

test('la música empieza donde se le pide y los cortes son solo para vídeos hablando', () => {
  const args = buildRenderArgs({ input: 'a.mp4', output: 'b.mp4', kind: 'broll', music: 'm.mp3', durationS: 5, musicStartS: 12 });
  const i = args.indexOf('m.mp3');
  assert.deepEqual(args.slice(i - 5, i + 1), ['-ss', '12', '-stream_loop', '-1', '-i', 'm.mp3']);
  assert.throws(
    () => buildRenderArgs({ input: 'a', output: 'b', kind: 'broll', music: 'm', durationS: 5, segments: [{ start: 0, end: 1 }] }),
    /hablando/
  );
});

import { musicGainFor } from './render.mjs';

test('la música queda 12 dB bajo la voz sea cual sea su volumen', () => {
  assert.equal(musicGainFor(-20, -6), -26);   // canción muy fuerte: se baja mucho
  assert.equal(musicGainFor(-20, -16), -16);  // canción floja: se baja menos
  assert.equal(musicGainFor(-20, -60), 10);   // tope de subida
  assert.equal(musicGainFor(NaN, -10), -12);  // sin medida: valor por defecto
  assert.equal(musicGainFor(-Infinity, -10), -12);
});

test('clip de fondo largo: arranca en otro segundo y dura lo que queda', async () => {
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=8', f('largo.mp4')]);
  const out = f('desplazado.mp4');
  await renderVariant({ input: f('largo.mp4'), output: out, kind: 'broll', music: f('musica.m4a'), startFrac: 0.25 });
  const { durationS } = await probe(out);
  assert.ok(Math.abs(durationS - 6) < 0.2, `dura ${durationS}`);
});

test('zoom: el fotograma se acerca y sigue saliendo a 1080x1920', () => {
  const args = buildRenderArgs({ input: 'a.mp4', output: 'b.mp4', kind: 'talking', durationS: 5, zoom: '1.1' });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.match(graph, /eval=frame/);
  assert.match(graph, /crop=1080:1920:\(iw-1080\)\/2:\(ih-1920\)\*0.3/);
  // Sin filtro elegido, el vídeo hablando lleva el grado cálido de la marca.
  assert.match(graph, /colorbalance=rm=0.03/);
});

test('frase sobre clip: el vídeo se corta para que leer dure más que el clip', () => {
  const t = (args) => Number(args[args.indexOf('-t') + 1]);
  assert.equal(t(buildRenderArgs({ input: 'a.mp4', output: 'b.mp4', kind: 'broll', music: 'm.mp3', durationS: 14, maxOutS: 6.3 })), 6.3);
  assert.equal(t(buildRenderArgs({ input: 'a.mp4', output: 'b.mp4', kind: 'broll', music: 'm.mp3', durationS: 4, maxOutS: 6.3 })), 4);
  // A los vídeos hablando nunca se les corta.
  assert.equal(t(buildRenderArgs({ input: 'a.mp4', output: 'b.mp4', kind: 'talking', durationS: 14, maxOutS: 6 })), 14);
});

test('desenfoque: gblur solo alrededor de cada salto (0,2 s)', () => {
  const args = buildRenderArgs({ input: 'a.mp4', output: 'b.mp4', kind: 'talking', durationS: 6, blurAt: [2, 0.1, 5.95] });
  const g = args[args.indexOf('-filter_complex') + 1];
  assert.match(g, /gblur=sigma=9:enable='between\(t,1\.933,2\.067\)'/);
  assert.match(g, /gblur=sigma=3:enable='between\(t,1\.800,2\.200\)'/);
  assert.doesNotMatch(g, /between\(t,-/); // los saltos pegados al borde no
});

test('tarjeta final: logo en blanco sobre negro, 1,2 s más y la voz rellenada', async () => {
  const logo = f('logo.png');
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', "color=c=red:s=400x200,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(between(X,50,350)*between(Y,50,150),255,0)'", '-frames:v', '1', logo]);
  const args = buildRenderArgs({ input: 'a.mp4', output: 'b.mp4', kind: 'talking', durationS: 4, endCard: { logo, alpha: true } });
  const g = args[args.indexOf('-filter_complex') + 1];
  assert.match(g, /concat=n=2:v=1:a=0\[v\]/);
  assert.match(g, /lutrgb=r=255:g=255:b=255/);
  assert.match(g, /apad=whole_dur=5\.2/);
  assert.equal(args[args.lastIndexOf('-t') + 1], '5.2');

  const out = f('card.mp4');
  await renderVariant({ input: f('clip.mp4'), output: out, kind: 'talking', zoom: zoomExpr({ kind: 'talking' }), blurAt: [2], endCard: { logo, alpha: true } });
  const p = await probe(out);
  assert.ok(Math.abs(p.durationS - 5.2) < 0.15, `duración ${p.durationS}`);
  // Último fotograma: fondo #0A0A0A con el logo blanco en el centro.
  const px = async (x, y) => {
    const { err } = await run('ffmpeg', ['-hide_banner', '-sseof', '-0.1', '-i', out, '-frames:v', '1', '-vf', `crop=8:8:${x}:${y},signalstats,metadata=print:key=lavfi.signalstats.YAVG`, '-f', 'null', '-']);
    return [Number(/YAVG=([\d.]+)/.exec(err)[1])];
  };
  const [bg, mid] = [await px(40, 40), await px(536, 956)];
  assert.ok(bg[0] < 35, `fondo ${bg[0]}`);
  assert.ok(mid[0] > 220, `logo ${mid[0]}`);
});
