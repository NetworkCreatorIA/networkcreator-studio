import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeOverlays } from './overlays.ts';

const ctx = { assetIds: new Set(['a', 'b']), durationS: 10 };

test('ordena, recorta al final del vídeo y pone valores por defecto', () => {
  const r = normalizeOverlays([
    { asset_id: 'b', start_s: 8, end_s: 30, position: 'esquina', size: 'pequeno' },
    { asset_id: 'a', start_s: -1, end_s: 2.333 },
  ], ctx);
  assert.ok(r.ok);
  assert.deepEqual(r.overlays, [
    { asset_id: 'a', start_s: 0, end_s: 2.33, position: 'centro', size: 'mediano' },
    { asset_id: 'b', start_s: 8, end_s: 10, position: 'esquina', size: 'pequeno' },
  ]);
});

test('rechaza imágenes ajenas, tiempos raros y más de 5', () => {
  assert.equal(normalizeOverlays([{ asset_id: 'zzz', start_s: 0, end_s: 1 }], ctx).ok, false);
  assert.equal(normalizeOverlays([{ asset_id: 'a', start_s: 3, end_s: 3.2 }], ctx).ok, false);
  assert.equal(normalizeOverlays([{ asset_id: 'a', start_s: 'x', end_s: 1 }], ctx).ok, false);
  assert.equal(normalizeOverlays(Array(6).fill({ asset_id: 'a', start_s: 0, end_s: 1 }), ctx).ok, false);
  assert.equal(normalizeOverlays('nope', ctx).ok, false);
});
