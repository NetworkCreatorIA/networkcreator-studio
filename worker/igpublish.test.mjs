import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publishReel, igPass } from './igpublish.mjs';
import { sealToken } from '../lib/igtoken.ts';

/** Instagram falso: guarda las llamadas y responde según la ruta. */
function fakeIg(routes) {
  const calls = [];
  const f = async (url, init) => {
    const u = new URL(url);
    const params = Object.fromEntries(init.method === 'GET' ? u.searchParams : init.body);
    calls.push({ method: init.method, path: u.pathname, params });
    const h = routes(init.method, u.pathname, params);
    return { ok: !h.error, status: h.error ? 400 : 200, json: async () => h };
  };
  f.calls = calls;
  return f;
}
const nowait = async () => {};

test('publica como reel de prueba con graduación manual', async () => {
  let polls = 0;
  const f = fakeIg((m, p) => {
    if (m === 'POST' && p.endsWith('/me/media')) return { id: 'C1' };
    if (m === 'GET' && p.endsWith('/C1')) return { status_code: ++polls < 2 ? 'IN_PROGRESS' : 'FINISHED' };
    if (m === 'POST' && p.endsWith('/me/media_publish')) return { id: 'M1' };
    if (m === 'GET' && p.endsWith('/M1')) return { permalink: 'https://instagram.com/reel/x' };
    return { error: { message: 'ruta inesperada ' + p } };
  });
  const r = await publishReel(f, { token: 'T', videoUrl: 'https://v.mp4', caption: 'hola\n\n#a #b #c #d #e', wait: nowait });
  assert.deepEqual(r, { already: false, containerId: 'C1', mediaId: 'M1', permalink: 'https://instagram.com/reel/x' });
  const create = f.calls.find((c) => c.path.endsWith('/me/media'));
  assert.equal(create.params.media_type, 'REELS');
  assert.deepEqual(JSON.parse(create.params.trial_params), { graduation_strategy: 'MANUAL' });
  assert.equal(create.params.access_token, 'T');
  // Nada de mensajes ni comentarios.
  assert.ok(!f.calls.some((c) => /messag|comment|conversation/i.test(c.path)));
});

test('si el intento anterior ya se publicó, no lo duplica', async () => {
  const f = fakeIg((m, p) => (p.endsWith('/OLD') ? { status_code: 'PUBLISHED' } : { error: { message: 'no debería llamar ' + p } }));
  const r = await publishReel(f, { token: 'T', videoUrl: 'u', caption: 'c', previousContainer: 'OLD', wait: nowait });
  assert.equal(r.already, true);
  assert.equal(f.calls.length, 1);
});

test('si Instagram no procesa el vídeo, falla con el motivo', async () => {
  const f = fakeIg((m, p) => (m === 'POST' ? { id: 'C2' } : { status_code: 'ERROR', status: 'formato' }));
  await assert.rejects(publishReel(f, { token: 'T', videoUrl: 'u', caption: 'c', wait: nowait }), /no ha podido procesar/);
});

/** Supabase falso mínimo: filas en memoria y las consultas que usa igPass. */
function fakeDb(tables) {
  const q = (name) => {
    let rows = tables[name] ?? [];
    let patch = null;
    let del = false;
    const filters = [];
    const api = {
      select() { return api; },
      update(p) { patch = p; return api; },
      delete() { del = true; return api; },
      eq(k, v) { filters.push((r) => r[k] === v); return api; },
      is(k, v) { filters.push((r) => (r[k] ?? null) === v); return api; },
      lte(k, v) { filters.push((r) => r[k] != null && r[k] <= v); return api; },
      lt(k, v) { filters.push((r) => r[k] != null && r[k] < v); return api; },
      gte(k, v) { filters.push((r) => r[k] != null && r[k] >= v); return api; },
      in(k, v) { filters.push((r) => v.includes(r[k])); return api; },
      order() { return api; },
      limit() { return api; },
      then(res, rej) {
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (patch) for (const r of hit) Object.assign(r, patch);
        if (del) tables[name] = rows.filter((r) => !hit.includes(r));
        return Promise.resolve({ data: hit.map((r) => ({ ...r })), error: null }).then(res, rej);
      },
    };
    return api;
  };
  return {
    from: q,
    storage: { from: () => ({ createSignedUrl: async (p) => ({ data: { signedUrl: `https://store/${p}` }, error: null }) }) },
  };
}

test('igPass: sube lo que toca; los de audio en tendencia, no', async () => {
  const secret = 'clave-de-prueba-larga-123';
  const now = new Date('2026-12-18T10:00:30Z');
  const tables = {
    studio_instagram: [{ user_id: 'U', token_enc: sealToken('TOK', secret), expires_at: '2027-02-01T00:00:00Z', refreshed_at: '2026-12-17T10:00:00Z', auto_publish: true, status: 'ok' }],
    studio_variants: [
      { id: 'V1', user_id: 'U', status: 'scheduled', scheduled_for: '2026-12-18T10:00:00.000Z', caption: 'uno', hashtags: ['#a', '#b', '#c', '#d', '#e'], output_path: 'U/v1.mp4', params: {}, ig_status: null, ig_attempts: 0 },
      { id: 'V2', user_id: 'U', status: 'scheduled', scheduled_for: '2026-12-18T10:00:00.000Z', caption: 'dos', hashtags: ['#a', '#b', '#c', '#d', '#e'], output_path: 'U/v2.mp4', params: { trend_audio: { nombre: 'Tema' } }, ig_status: null, ig_attempts: 0 },
      { id: 'V3', user_id: 'U', status: 'scheduled', scheduled_for: '2026-12-18T15:00:00.000Z', caption: 'tres', hashtags: ['#a', '#b', '#c', '#d', '#e'], output_path: 'U/v3.mp4', params: {}, ig_status: null, ig_attempts: 0 },
    ],
    studio_animations: [
      { id: 'A1', user_id: 'U', status: 'scheduled', scheduled_for: '2026-12-18T09:59:00.000Z', caption: 'anim', hashtags: ['#a', '#b', '#c', '#d', '#e'], output_path: 'U/a1.mp4', ig_status: null, ig_attempts: 0 },
    ],
  };
  let n = 0;
  const f = fakeIg((m, p) => {
    if (m === 'POST' && p.endsWith('/me/media')) return { id: `C${++n}` };
    if (m === 'GET' && /\/C\d$/.test(p)) return { status_code: 'FINISHED' };
    if (m === 'POST' && p.endsWith('/me/media_publish')) return { id: `M${n}` };
    return { permalink: null };
  });
  const r = await igPass(fakeDb(tables), { secret, fetchImpl: f, now, log: () => {}, wait: nowait });
  assert.equal(r.published, 2);
  const v = Object.fromEntries(tables.studio_variants.map((x) => [x.id, x]));
  assert.equal(v.V1.status, 'published');
  assert.equal(v.V1.ig_status, 'published');
  assert.equal(v.V2.ig_status, null); // audio en tendencia: lo sube el usuario
  assert.equal(v.V3.ig_status, null); // aún no toca
  assert.equal(tables.studio_animations[0].status, 'published');
  const caption = f.calls.find((c) => c.path.endsWith('/me/media')).params.caption;
  assert.equal(caption, 'uno\n\n#a #b #c #d #e');
});

test('igPass: con el token caducado no reintenta y avisa en la cuenta', async () => {
  const secret = 'clave-de-prueba-larga-123';
  const tables = {
    studio_instagram: [{ user_id: 'U', token_enc: sealToken('TOK', secret), expires_at: '2027-02-01T00:00:00Z', refreshed_at: '2026-12-17T10:00:00Z', auto_publish: true, status: 'ok' }],
    studio_variants: [{ id: 'V1', user_id: 'U', status: 'scheduled', scheduled_for: '2026-12-18T10:00:00.000Z', caption: 'uno', hashtags: ['#a', '#b', '#c', '#d', '#e'], output_path: 'U/v1.mp4', params: {}, ig_status: null, ig_attempts: 0 }],
    studio_animations: [],
  };
  const f = fakeIg(() => ({ error: { message: 'expired', code: 190 } }));
  await igPass(fakeDb(tables), { secret, fetchImpl: f, now: new Date('2026-12-18T10:01:00Z'), log: () => {}, wait: nowait });
  assert.equal(tables.studio_variants[0].ig_status, 'failed');
  assert.match(tables.studio_variants[0].ig_error, /caducado/);
  assert.equal(tables.studio_instagram[0].status, 'error');
});
