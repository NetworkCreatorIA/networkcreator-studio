import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sceneHtml, renderScenes, sceneTheme, SCENE_Y } from './scenes.mjs';
import { buildRenderArgs } from './render.mjs';
import { planSfx } from './sfx.mjs';

test('escena: el texto del usuario no puede colar HTML', () => {
  const html = sceneHtml({ type: 'lista', start: 0, end: 2, props: { items: ['<script>x</script>', 'leer'] } }, { font: 'gruesa' });
  assert.ok(!html.includes('<script>x'));
  assert.match(html, /&lt;SCRIPT&gt;/);
  assert.throws(() => sceneHtml({ type: 'raro', start: 0, end: 2, props: {} }, {}));
});

test('escena: usa la letra del vídeo y el acento', () => {
  const html = sceneHtml({ type: 'cifra', start: 0, end: 2, props: { value: '15 días' } }, { font: 'nativa', accent: '#FF5C8A' });
  assert.match(html, /'TikTok Sans'/);
  assert.match(html, /#FF5C8A/);
  assert.match(html, /15 DÍAS/);
  assert.ok(['oscura', 'clara'].includes(sceneTheme(5)));
});

test('montaje: cada escena entra en su segundo, encima del vídeo y debajo del texto', () => {
  const args = buildRenderArgs({
    input: 'in.mp4', output: 'out.mp4', kind: 'talking', durationS: 10, subsFile: '/t/text.ass',
    scenes: [{ pattern: '/t/scene0/%04d.png', start: 2.5, end: 5, y: 1200 }],
  });
  const graph = args[args.indexOf('-filter_complex') + 1];
  assert.ok(args.includes('/t/scene0/%04d.png'));
  assert.match(graph, /setpts=PTS-STARTPTS\+2\.5\/TB\[scn0\]/);
  assert.match(graph, /overlay=x=0:y=1200:eof_action=pass:enable='between\(t,2\.5,5\)'\[sc0\]/);
  assert.ok(graph.indexOf('[sc0]') < graph.indexOf('ass='), 'los subtítulos van encima de la tarjeta');
});

test('sonido: cada escena entra con el suyo (dinero si son euros)', () => {
  const library = { tic: [{ file: 'tic.wav' }], dinero: [{ file: 'caja.wav' }], notificacion: [{ file: 'n.wav' }] };
  const ev = planSfx({
    kind: 'talking', durationS: 12, library,
    scenes: [
      { type: 'contador', start: 2, end: 4, props: { to: 1000, suffix: ' €' } },
      { type: 'aviso', start: 6, end: 8, props: {} },
    ],
  });
  assert.deepEqual(ev.map((e) => [e.cat, e.at]), [['dinero', 2.05], ['notificacion', 6.05]]);
});

test('Chromium pinta las tarjetas con transparencia', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'scn-'));
  try {
    let out;
    try {
      out = await renderScenes([{ type: 'semana', start: 1, end: 1.2, props: {} }], { dir, font: 'gruesa' });
    } catch (e) {
      if (/Executable doesn't exist|Failed to launch/.test(String(e))) return t.skip('sin Chromium aquí (STUDIO_CHROMIUM)');
      throw e;
    }
    assert.equal(out.length, 1);
    assert.equal(out[0].start, 1);
    assert.ok(Math.abs(out[0].y - SCENE_Y) < 300);
    assert.ok((await stat(path.join(dir, 'scene0', '0005.png'))).size > 1000);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
