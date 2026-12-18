import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pickVideo, pickVideoFile, pixabayVideos, pexelsVideos, pickCandidate, resolveReal, hasRealSource, sceneTags, tagScore, rankLibrary, realQuota } from './stock.mjs';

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

test('etiquetas y parecido para reutilizar la biblioteca', () => {
  assert.deepEqual(sceneTags('A barber doing a fade haircut with clippers'), ['barber', 'fade', 'haircut', 'clipper']);
  assert.deepEqual(sceneTags('Martial arts sparring'), ['martial', 'art', 'sparring']);
  assert.equal(tagScore(['barber', 'fade'], ['barber', 'fade', 'haircut']), 0.917);
  assert.equal(tagScore(['boxing'], ['barber']), 0);
  const rows = [
    { id: 'img', kind: 'image', tags: ['barber', 'fade', 'haircut'], uses: 0 },
    { id: 'v1', kind: 'video', tags: ['barber', 'fade', 'haircut'], uses: 9 },
    { id: 'v2', kind: 'video', tags: ['barber', 'fade', 'haircut', 'clipper'], uses: 1 },
    { id: 'shop', kind: 'video', tags: ['barber', 'shop', 'interior', 'chair'], uses: 0 }, // solo comparte «barber»
  ];
  assert.deepEqual(rankLibrary(rows, sceneTags('barber fade haircut')).map((r) => r.id), ['v1', 'v2', 'img']);
  assert.deepEqual(rankLibrary(rows, sceneTags('barber fade haircut'), new Set(['v1'])).map((r) => r.id), ['v2', 'img']);
  assert.deepEqual(realQuota('none'), { stock: 0, ia: 0, video: 0 });
  assert.ok(realQuota('pro').ia > realQuota('basico').ia);
});

test('sin claves ni biblioteca no se busca nada', async () => {
  assert.equal(hasRealSource({}), false);
  let calls = 0;
  const out = await resolveReal([{ gi: 0, buscar: 'x', prompt: 'x', dur: 3 }], { dir: '/tmp', env: {}, fetchImpl: () => calls++ });
  assert.deepEqual(out, {});
  assert.equal(calls, 0);
});

test('lo nuevo se guarda en la biblioteca, el siguiente usuario lo reutiliza gratis y el tope se respeta', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'stock-'));
  try {
    const vid = path.join(dir, 'src.mp4');
    const jpg = path.join(dir, 'src.jpg');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=25:duration=3', '-pix_fmt', 'yuv420p', vid]);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:size=400x600', '-frames:v', '1', jpg]);
    const store = [];
    const library = {
      find: async (tags) => store.filter((r) => r.tags.some((t) => tags.includes(t))),
      counts: async (uid) => ({ stock: store.filter((r) => r.created_by === uid && ['pexels', 'pixabay'].includes(r.source)).length, ia: store.filter((r) => r.created_by === uid && r.source === 'ia').length }),
      fetch: async (r, file) => { await writeFile(file, r.bytes); store.find((x) => x.id === r.id).uses++; return file; },
      save: async (meta, file) => { store.push({ ...meta, id: `a${store.length}`, uses: 1, bytes: await readFile(file) }); },
    };
    const calls = [];
    const fetchImpl = async (url) => {
      const u = String(url);
      calls.push(u);
      const json = (o) => ({ ok: true, status: 200, json: async () => o });
      if (u.includes('videos/search')) return json({ videos: u.includes('boxing') ? [] : [{ id: 7, width: 360, height: 640, duration: 3, video_files: [{ link: 'https://videos.pexels.com/v.mp4', file_type: 'video/mp4', width: 360, height: 640 }] }] });
      if (u.includes('v1/search')) return json({ photos: [{ id: 9, src: { original: 'https://images.pexels.com/p.jpg' } }] });
      const b = await readFile(u.includes('.mp4') ? vid : jpg);
      return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
    };
    const env = { PEXELS_API_KEY: 'k' };
    const log = (m) => process.env.DBG && console.log(m);
    const want = [{ gi: 0, buscar: 'barber fade haircut', prompt: 'x', dur: 1 }, { gi: 2, buscar: 'boxing gym', prompt: 'x', dur: 1 }];
    const a = await resolveReal(want, { dir: path.join(dir, 'a'), userId: 'u1', plan: 'basico', library, env, fetchImpl, log, mode: 'stock' });
    assert.equal(a[0].kind, 'video');
    assert.equal(a[0].frames, 30);
    assert.equal(a[2].kind, 'img'); // sin vídeo de boxeo → foto
    assert.deepEqual(store.map((r) => [r.kind, r.source, r.source_id, r.created_by]), [['video', 'pexels', 'v7', 'u1'], ['image', 'pexels', 'p9', 'u1']]);

    // Otro usuario sin claves y sin plan: reutiliza la biblioteca, sin llamar a nadie.
    calls.length = 0;
    const b = await resolveReal([{ gi: 1, buscar: 'Barber fade haircuts', prompt: 'x', dur: 1 }], { dir: path.join(dir, 'b'), userId: 'u2', plan: 'none', library, env: {}, fetchImpl, log, mode: 'stock' });
    assert.equal(b[1].kind, 'video');
    assert.equal(calls.length, 0);
    assert.equal(store[0].uses, 2);

    // Tope del mes: un usuario Básico que ya ha gastado sus búsquedas no baja nada nuevo.
    for (let i = 0; i < realQuota('basico').stock; i++) store.push({ id: `x${i}`, tags: ['zz'], kind: 'image', source: 'pexels', created_by: 'u3', uses: 1 });
    calls.length = 0;
    const c = await resolveReal([{ gi: 0, buscar: 'surfing wave', prompt: 'x', dur: 1 }], { dir: path.join(dir, 'c'), userId: 'u3', plan: 'basico', library, env, fetchImpl, log, mode: 'stock' });
    assert.deepEqual(c, {});
    assert.equal(calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Pixabay: candidatos de vídeo, vertical antes que horizontal', () => {
  const pxb = pixabayVideos({ hits: [
    { id: 1, duration: 20, videos: { large: { url: 'L1', width: 1920, height: 1080 }, small: { url: 'S1', width: 960, height: 540 } } },
    { id: 2, duration: 4, videos: { large: { url: 'L2', width: 1080, height: 1920 } } },
    { id: 3, duration: 9, videos: { large: { url: '', width: 0, height: 0 } } },
  ] });
  assert.deepEqual(pxb.map((c) => [c.id, c.url, c.portrait]), [['v1', 'L1', false], ['v2', 'L2', true]]);
  assert.equal(pickCandidate(pxb, 6).id, 'v2'); // vertical aunque sea corto (se repite en bucle)
  assert.equal(pickCandidate(pxb, 6, new Set(['pixabay:v2'])).id, 'v1');
  const pex = pexelsVideos({ videos: [{ id: 9, width: 1080, height: 1920, duration: 12, video_files: [{ link: 'P', file_type: 'video/mp4', width: 1080, height: 1920 }] }] });
  assert.equal(pickCandidate([...pxb, ...pex], 6).url, 'P'); // vertical y largo gana
});

test('escenas animadas: hoja de personajes → imagen clave revisada → animación; las otras versiones las reutilizan', async () => {
  const { animPrompt } = await import('./stock.mjs');
  assert.match(animPrompt({ prompt: 'The barber runs the clippers up the neck' }, 'Barber: man, black apron', '3d'), /^Characters .*black apron\. Action: The barber runs .*Pixar-like/);
  const dir = await mkdtemp(path.join(tmpdir(), 'anim-'));
  try {
    const vid = path.join(dir, 'gen.mp4');
    const img = path.join(dir, 'gen.jpg');
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=24:duration=5', '-pix_fmt', 'yuv420p', vid]);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:size=360x640', '-frames:v', '1', img]);
    const store = [];
    const library = {
      find: async (tags) => store.filter((r) => r.tags.some((t) => tags.includes(t))),
      counts: async (uid) => ({ stock: 0, ia: 0, video: store.filter((r) => r.created_by === uid && r.source === 'ia_video').length }),
      fetch: async (r, file) => { await writeFile(file, r.bytes); return file; },
      save: async (meta, file) => { store.push({ ...meta, id: `a${store.length}`, uses: 1, bytes: await readFile(file) }); },
    };
    const preds = [];
    let credit = true;
    const fetchImpl = async (url, init = {}) => {
      const u = String(url);
      const json = (o, status = 200) => ({ ok: status < 300, status, json: async () => o });
      if (u.includes('/predictions')) {
        if (!credit) return json({ detail: 'Your account requires credit' }, 402);
        const model = u.split('/models/')[1].split('/predictions')[0];
        preds.push({ model, input: JSON.parse(init.body).input });
        return json({ status: 'succeeded', output: model.includes('flux') ? 'https://x/img.jpg' : 'https://x/v.mp4' });
      }
      const b = await readFile(u.endsWith('.jpg') ? img : vid);
      return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
    };
    const env = { REPLICATE_API_TOKEN: 't' };
    const want = [{ gi: 0, buscar: 'barber fade clippers neck', prompt: 'side view, nape shaved to skin', dur: 3, line: 'Marca la línea' }, { gi: 3, buscar: 'barber finished fade mirror', prompt: 'client looks in mirror', dur: 7, line: 'Así queda' }];
    // La primera imagen clave del paso 0 está mal: se rehace con la corrección.
    const seen = [];
    const check = async ({ sc }) => { seen.push(sc.gi); return seen.filter((g) => g === 0).length === 1 && sc.gi === 0 ? { ok: false, fallos: 'la máquina está arriba', correccion: 'clippers on the side, not on top' } : { ok: true, fallos: '', correccion: '' }; };
    const a = await resolveReal(want, { dir: path.join(dir, 'a'), userId: 'u1', plan: 'pro', library, env, fetchImpl, log: () => {}, cast: 'Barber: man', check });
    assert.deepEqual(Object.keys(a), ['0', '3']);
    assert.equal(a[0].kind, 'video');
    const models = preds.map((p) => p.model.split('/')[1]);
    assert.equal(models.filter((m) => m === 'flux-1.1-pro').length, 1); // una hoja de personajes
    assert.equal(models.filter((m) => m === 'flux-kontext-pro').length, 3); // 2 + 1 reintento
    assert.ok(preds.some((p) => p.model.includes('kontext') && /clippers on the side/.test(p.input.prompt)));
    const vids = preds.filter((p) => p.model.includes('seedance'));
    assert.deepEqual(vids.map((p) => p.input.duration).sort((x, y) => x - y), [5, 10]);
    assert.ok(vids.every((p) => p.input.image === 'https://x/img.jpg'));
    assert.equal(store.length, 2);
    // Versión 2 del mismo vídeo: todo de la biblioteca, sin llamar a Replicate.
    preds.length = 0;
    const b = await resolveReal(want, { dir: path.join(dir, 'b'), userId: 'u1', plan: 'pro', library, env, fetchImpl, log: () => {}, check });
    assert.deepEqual(Object.keys(b), ['0', '3']);
    assert.equal(preds.length, 0);
    // En 2D no vale la animación 3D; sin saldo, aviso «sin_saldo».
    credit = false;
    const report = {};
    const c = await resolveReal(want.slice(0, 1), { dir: path.join(dir, 'c'), userId: 'u1', plan: 'pro', library, env, fetchImpl, log: () => {}, style: '2d', report, check });
    assert.deepEqual(c, {});
    assert.equal(report.motivo, 'sin_saldo');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('si Replicate dice 429 (demasiado rápido), espera y reintenta', async () => {
  const { aiVideo } = await import('./stock.mjs');
  let n = 0;
  const dir = await mkdtemp(path.join(tmpdir(), 'r429-'));
  try {
    const fetchImpl = async (url) => {
      if (String(url).includes('/predictions')) {
        n++;
        return n < 3 ? { ok: false, status: 429, headers: { get: () => '0.01' } } : { ok: true, status: 201, json: async () => ({ status: 'succeeded', output: 'https://x/v.mp4' }) };
      }
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4) };
    };
    await aiVideo({ prompt: 'x', durS: 3, file: path.join(dir, 'v.mp4'), env: { REPLICATE_API_TOKEN: 't' }, fetchImpl });
    assert.equal(n, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
