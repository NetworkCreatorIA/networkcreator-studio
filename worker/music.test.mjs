import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chooseTrack, createMusicPicker } from './music.mjs';

const T = [
  { id: 'a', style: 'chill', storage_path: 'chill/a.mp3' },
  { id: 'b', style: 'chill', storage_path: 'chill/b.mp3' },
  { id: 'c', style: 'epica', storage_path: 'epica/c.mp3' },
];

test('chooseTrack prefiere el estilo pedido', () => {
  assert.equal(chooseTrack(T, 'epica', () => 0.99).id, 'c');
  assert.equal(chooseTrack(T, 'chill', () => 0).id, 'a');
  assert.equal(chooseTrack(T, 'chill', () => 0.99).id, 'b');
});

test('chooseTrack cae a otro estilo y devuelve null si no hay nada', () => {
  assert.ok(['a', 'b', 'c'].includes(chooseTrack(T, 'lofi').id));
  assert.equal(chooseTrack([], 'lofi'), null);
});

function fakeSupabase(tracks, downloads) {
  return {
    from: () => ({ select: () => ({ eq: async () => ({ data: tracks, error: null }) }) }),
    storage: { from: () => ({ download: async (p) => { downloads.push(p); return { data: new Blob(['ID3audio']), error: null }; } }) },
  };
}

test('descarga de la librería una vez y luego usa la caché', async () => {
  const downloads = [];
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'music-test-'));
  const pick = createMusicPicker({ supabase: fakeSupabase([T[2]], downloads), musicDir: undefined, cacheDir });
  const f1 = await pick('epica');
  const f2 = await pick('epica');
  assert.equal(f1, f2);
  assert.deepEqual(downloads, ['epica/c.mp3']);
});

test('sin librería usa la carpeta del servidor, aunque sea de otro estilo', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'music-dir-'));
  await mkdir(path.join(base, 'chill'));
  await writeFile(path.join(base, 'chill', 'x.mp3'), 'x');
  const pick = createMusicPicker({ supabase: fakeSupabase([], []), musicDir: base, cacheDir: base });
  assert.equal(await pick('energetica'), path.join(base, 'chill', 'x.mp3'));
  const empty = createMusicPicker({ supabase: fakeSupabase([], []), musicDir: undefined, cacheDir: base });
  await assert.rejects(() => empty('chill'), /No hay música/);
});

import { bestMusicStart } from './music.mjs';

test('bestMusicStart: empieza donde hay energía, no en el 0', () => {
  // 40 s: intro flojo 0-10 s, fuerte 10-30 s, flojo al final.
  const rms = Array.from({ length: 80 }, (_, i) => (i >= 20 && i < 60 ? 0.5 : 0.05));
  assert.equal(bestMusicStart(rms, 12), 10);
});

test('bestMusicStart: pista corta o vacía → 0', () => {
  assert.equal(bestMusicStart([], 10), 0);
  assert.equal(bestMusicStart(Array(20).fill(0.3), 10), 0); // 10 s de pista para 10 s de vídeo
});

test('golpe de la música en el segundo X del vídeo: empieza para que su golpe caiga ahí', async () => {
  const { dropMusicStart } = await import('./music.mjs');
  // 0,5 s por valor: flojo hasta el segundo 10 y fuerte desde ahí.
  const rms = [...Array(20).fill(0.05), ...Array(40).fill(0.4)];
  assert.equal(dropMusicStart(rms, 3, 8), 7); // golpe en el 10 → empieza en el 7
  assert.equal(dropMusicStart(rms, 12, 8), null); // no da para tanto
  assert.equal(dropMusicStart(Array(60).fill(0.3), 3, 8), null); // sin golpe claro
  // Antes del golpe, casi silencio: sería un hueco (revisar_audio) → no se usa.
  assert.equal(dropMusicStart([...Array(20).fill(0.005), ...Array(40).fill(0.4)], 3, 8), null);
});
