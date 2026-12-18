import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFrame } from './keyframes.mjs';

const sc = { gi: 2, buscar: 'skin fade line', prompt: 'side view, line above the ear', tema: 'degradado' };
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

test('checkFrame: sin clave de Claude pasa por la app con su token', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return { ok: true, json: async () => ({ ok: false, fallos: 'no se ve la línea', correccion: 'show the line', extra: 1 }) };
  };
  const env = { ANTHROPIC_API_KEY: '[SENSITIVE]', STUDIO_WORKER_TOKEN: 't'.repeat(32), STUDIO_APP_URL: 'https://app.example/' };
  const v = await checkFrame({ jpeg, line: 'Marca una línea', sc, env, fetchImpl });
  assert.deepEqual(v, { ok: false, fallos: 'no se ve la línea', correccion: 'show the line', marcas: [] });
  assert.equal(seen.url, 'https://app.example/api/frame-check');
  assert.equal(seen.init.headers.Authorization, `Bearer ${'t'.repeat(32)}`);
  const body = JSON.parse(seen.init.body);
  assert.equal(body.jpeg, jpeg.toString('base64'));
  assert.match(body.text, /Marca una línea/);
  assert.match(body.text, /line above the ear/);
});

test('checkFrame: sin clave ni token lanza (la escena queda «sin revisar»)', async () => {
  await assert.rejects(checkFrame({ jpeg, line: 'x', sc, env: {} }), /sin revisor/);
});

test('checkFrame: la app responde error → lanza', async () => {
  const env = { STUDIO_WORKER_TOKEN: 't'.repeat(32), STUDIO_APP_URL: 'https://app.example' };
  await assert.rejects(checkFrame({ jpeg, line: 'x', sc, env, fetchImpl: async () => ({ ok: false, status: 502 }) }), /frame-check 502/);
});

test('makeKeyframe: edita la imagen anterior; si no acierta, prueba desde cero; con todo mal devuelve ok:false', async () => {
  const { makeKeyframe, MAX_TRIES, FRESH_TRIES } = await import('./keyframes.mjs');
  const { mkdtemp, writeFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = await mkdtemp(path.join(tmpdir(), 'kf-'));
  const calls = [];
  const getJson = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ model: url.split('/models/')[1], input: body.input });
    return { status: 'succeeded', output: `https://img.example/${calls.length}.jpg` };
  };
  // Imagen JPEG válida para ffmpeg (1x1 negro).
  const { run } = await import('./render.mjs');
  const src = path.join(dir, 'src.jpg');
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=16x16', '-frames:v', '1', src]);
  const download = async (_url, file) => writeFile(file, await (await import('node:fs/promises')).readFile(src));
  const checks = [];
  const check = async () => { checks.push(1); return { ok: false, fallos: 'no se ve la línea', correccion: 'show a sharp line' }; };
  const k = await makeKeyframe({ sc: { gi: 1, prompt: 'line above the ear' }, refUrl: 'https://ref', baseUrl: 'https://prev', edit: true, cast: 'Client: young man', style: '3D', file: path.join(dir, 'k.jpg'), env: {}, getJson, download, check });
  assert.equal(k.ok, false);
  assert.equal(calls.length, MAX_TRIES + FRESH_TRIES);
  assert.equal(calls[0].input.input_image, 'https://prev');
  assert.match(calls[0].input.prompt, /^Edit this image/);
  assert.match(calls[1].input.prompt, /show a sharp line/);
  assert.equal(calls.at(-1).input.input_image, undefined); // desde cero
  assert.match(calls.at(-1).model, /seedream-4/);
  assert.match(calls.at(-1).input.prompt, /Client: young man/);
});

test('toVerdict: marcas solo si ok, entre 0 y 1, como mucho 2', async () => {
  const { toVerdict } = await import('../lib/frameCheck.ts');
  const v = toVerdict({ ok: true, fallos: '', correccion: '', marcas: [{ texto: 'LÍNEA AQUÍ', x: 1.4, y: -2 }, { texto: 'B', x: 0.2, y: 0.3 }, { texto: 'C', x: 0.1, y: 0.1 }, { texto: 'D', x: 'a', y: 1 }] });
  assert.deepEqual(v.marcas, [{ texto: 'LÍNEA AQUÍ', x: 1, y: 0 }, { texto: 'B', x: 0.2, y: 0.3 }]);
  assert.deepEqual(toVerdict({ ok: false, marcas: [{ texto: 'X', x: 0.5, y: 0.5 }] }).marcas, []);
});
