import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickVideo, pickVideoFile, resolveReal, hasRealSource } from './stock.mjs';

test('Pexels: archivo vertical cerca de 1920 sin 4K, vídeo no repetido y largo', () => {
  const files = [
    { link: 'a', file_type: 'video/mp4', width: 2160, height: 3840 },
    { link: 'b', file_type: 'video/mp4', width: 1080, height: 1920 },
    { link: 'c', file_type: 'video/mp4', width: 540, height: 960 },
    { link: 'd', file_type: 'video/mp4', width: 1920, height: 1080 },
  ];
  assert.equal(pickVideoFile(files).link, 'b');
  const vids = [
    { id: 1, width: 1080, height: 1920, duration: 3, video_files: files },
    { id: 2, width: 1920, height: 1080, duration: 30, video_files: files },
    { id: 3, width: 1080, height: 1920, duration: 12, video_files: files },
  ];
  assert.equal(pickVideo(vids, 6).id, 3);
  assert.equal(pickVideo(vids, 6, new Set([3])).id, 1);
  assert.equal(pickVideo([], 6), null);
});

test('sin claves no se busca nada', async () => {
  assert.equal(hasRealSource({}), false);
  let calls = 0;
  const out = await resolveReal([{ gi: 0, buscar: 'x', prompt: 'x', dur: 3 }], { dir: '/tmp', env: {}, fetchImpl: () => calls++ });
  assert.deepEqual(out, {});
  assert.equal(calls, 0);
});

test('si Pexels falla, la escena se queda sin imagen (titular) y no rompe el render', async () => {
  const logs = [];
  const fetchImpl = async () => ({ ok: false, status: 500, json: async () => ({}) });
  const out = await resolveReal([{ gi: 0, buscar: 'barber', prompt: 'barber', dur: 3 }], {
    dir: '/tmp/stock-test', env: { PEXELS_API_KEY: 'k' }, fetchImpl, log: (m) => logs.push(m),
  });
  assert.deepEqual(out, {});
});
