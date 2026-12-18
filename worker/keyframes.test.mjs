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
  assert.deepEqual(v, { ok: false, fallos: 'no se ve la línea', correccion: 'show the line' });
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
