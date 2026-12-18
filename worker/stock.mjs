// Escenas reales del Formato C: cuando el guion habla de algo que se ve (un oficio, un
// deporte, un evento con gente…), el tablero pone un vídeo real a pantalla completa.
//
// Orden: 0) biblioteca compartida (lo que ya se bajó o generó para cualquier usuario, gratis),
// 1) vídeo de stock (Pexels y/o Pixabay; vertical primero), 2) foto de stock, 3) imagen generada
// por IA (Replicate flux-schnell o, si no, OpenAI). Lo nuevo se guarda en la biblioteca con sus
// etiquetas para la próxima vez. Stock e IA tienen tope al mes por usuario (REAL_MONTHLY);
// reutilizar de la biblioteca no cuenta.
// Claves en variables del servidor (PEXELS_API_KEY, PIXABAY_API_KEY, REPLICATE_API_TOKEN / OPENAI_API_KEY).
// Licencias: Pexels y Pixabay permiten usarlos dentro de vídeos sin atribución; no se
// redistribuyen sueltos (por eso solo viven dentro del render y en el bucket privado).
//
// Igual que los sonidos de Pixabay: la biblioteca está en un bucket privado al que solo entra
// el worker, y los archivos solo se usan dentro del render. Nunca se listan ni se descargan.

import { mkdir, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { run } from './render.mjs';
import { makeReference, makeKeyframe, animateKeyframe, checkFrame } from './keyframes.mjs';

const W = 1080;
const H = 1920;
const FPS = 30;
const API_T = 20_000;
const DL_T = 90_000;
const FIT = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
const LIB_MAX_S = 15;
const LIB_BUCKET = 'studio-scenes';
// Estilos de las escenas animadas (variant.escenas: '3d' | '2d').
export const ANIM_STYLES = {
  '3d': '3D animated cartoon short film, Pixar-like stylized characters, expressive faces and hands, soft studio lighting, simple clean background, smooth natural motion, medium shot, vertical 9:16 framing, no text, no subtitles, no logos',
  '2d': '2D flat cartoon animation, clean vector style, bold outlines, flat pastel colors, simple background, smooth character animation, medium shot, vertical 9:16 framing, no text, no subtitles, no logos',
};
const VIDEO_MODEL = 'bytedance/seedance-1-lite';
const AI_STYLE = 'photorealistic vertical photo, natural light, candid, no text, no captions, no logos, no watermark, no famous people';

/** El archivo de vídeo de Pexels que se baja: vertical, mp4, cerca de 1920 de alto y sin 4K. */
export function pickVideoFile(files) {
  const mp4 = (files ?? []).filter((f) => f?.link && /mp4/.test(f.file_type ?? 'video/mp4') && f.height >= f.width);
  const ok = mp4.filter((f) => f.width <= 1440 && f.height >= 960);
  const pool = ok.length ? ok : mp4;
  return pool.sort((a, b) => Math.abs(a.height - H) - Math.abs(b.height - H))[0] ?? null;
}

/** Vídeos de Pixabay → candidatos { source, id, duration, url, portrait }. Mejor archivo: el más cercano a 1920 de lado largo. */
export function pixabayVideos(json) {
  return (json?.hits ?? []).map((h) => {
    const files = Object.values(h?.videos ?? {}).filter((f) => f?.url && f.width && f.height);
    const f = files.sort((a, b) => Math.abs(Math.max(a.width, a.height) - H) - Math.abs(Math.max(b.width, b.height) - H))[0];
    return f ? { source: 'pixabay', id: `v${h.id}`, duration: Number(h.duration) || 0, url: f.url, portrait: f.height >= f.width } : null;
  }).filter(Boolean);
}

/** Vídeos de Pexels → candidatos (solo verticales: los pedimos así). */
export function pexelsVideos(json) {
  return (json?.videos ?? []).filter((v) => v && v.height >= v.width).map((v) => {
    const f = pickVideoFile(v.video_files);
    return f ? { source: 'pexels', id: `v${v.id}`, duration: Number(v.duration) || 0, url: f.link, portrait: true } : null;
  }).filter(Boolean);
}

/** El mejor candidato: no usado, vertical antes que horizontal, y que dure lo bastante. */
export function pickCandidate(cands, durS, used = new Set()) {
  const free = (cands ?? []).filter((c) => c && !used.has(`${c.source}:${c.id}`));
  for (const pool of [free.filter((c) => c.portrait), free]) {
    if (!pool.length) continue;
    return pool.find((c) => c.duration >= durS + 0.5) ?? [...pool].sort((a, b) => b.duration - a.duration)[0];
  }
  return null;
}

/** El vídeo de la búsqueda: vertical, no usado ya en otra escena, y si puede ser que dure lo bastante. */
export function pickVideo(videos, durS, used = new Set()) {
  const cands = (videos ?? []).filter((v) => v && !used.has(v.id) && v.height >= v.width && pickVideoFile(v.video_files));
  return cands.find((v) => v.duration >= durS + 0.5) ?? cands.sort((a, b) => b.duration - a.duration)[0] ?? null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET/POST JSON. Si el servicio dice «demasiado rápido» (429), espera y reintenta (hasta 6 veces). */
async function getJson(fetchImpl, url, init = {}, { retryWait = 5000 } = {}) {
  for (let k = 0; ; k++) {
    const r = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(API_T) });
    if (r.status === 429 && k < 6) {
      const after = Number(r.headers?.get?.('retry-after'));
      await sleep(Number.isFinite(after) && after > 0 ? Math.min(60_000, after * 1000) : retryWait * 2 ** Math.min(k, 3));
      continue;
    }
    if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
    return r.json();
  }
}

/** Ejecuta fn sobre items con como mucho n a la vez. */
async function limited(items, n, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(n, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

async function download(fetchImpl, url, file, init = {}) {
  const r = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(DL_T) });
  if (!r.ok) throw new Error(`descarga ${r.status}`);
  await writeFile(file, Buffer.from(await r.arrayBuffer()));
  return file;
}

/** Fotogramas JPEG 1080x1920 a 30 fps del vídeo (en bucle si es más corto que la escena). */
async function videoFrames(src, outDir, durS, clipS) {
  await mkdir(outDir, { recursive: true });
  const ss = clipS > durS + 1.5 ? 0.5 : 0;
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-stream_loop', '-1', '-ss', String(ss), '-i', src,
    '-t', String(durS), '-an', '-vf', `fps=${FPS},${FIT}`, '-q:v', '5', '-start_number', '0', path.join(outDir, '%05d.jpg')]);
  return (await readdir(outDir)).filter((f) => f.endsWith('.jpg')).length;
}

/** Copia para la biblioteca: 1080x1920, 30 fps, sin audio, máx. LIB_MAX_S segundos. */
async function libraryClip(src, out) {
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-t', String(LIB_MAX_S), '-an', '-vf', `fps=${FPS},${FIT}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
  return out;
}

/** Imagen a 1080x1920 en JPEG (encuadrada al centro). */
async function fitImage(src, out) {
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vf', FIT, '-frames:v', '1', '-q:v', '3', out]);
  return out;
}

async function aiImage({ prompt, file, env, fetchImpl }) {
  const full = `${prompt}. ${AI_STYLE}`;
  if (env.REPLICATE_API_TOKEN) {
    const auth = { Authorization: `Bearer ${env.REPLICATE_API_TOKEN}`, 'Content-Type': 'application/json' };
    let p = await getJson(fetchImpl, 'https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions', {
      method: 'POST',
      headers: { ...auth, Prefer: 'wait' },
      body: JSON.stringify({ input: { prompt: full, aspect_ratio: '9:16', output_format: 'jpg', num_outputs: 1 } }),
    });
    for (let k = 0; k < 20 && !['succeeded', 'failed', 'canceled'].includes(p.status) && p.urls?.get; k++) {
      await new Promise((r) => setTimeout(r, 1500));
      p = await getJson(fetchImpl, p.urls.get, { headers: auth });
    }
    const url = Array.isArray(p.output) ? p.output[0] : p.output;
    if (p.status !== 'succeeded' || !url) throw new Error(`replicate ${p.status}`);
    return download(fetchImpl, url, file);
  }
  if (env.OPENAI_API_KEY) {
    const r = await getJson(fetchImpl, 'https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: env.STUDIO_IMAGE_MODEL || 'gpt-image-1', prompt: full, size: '1024x1536', n: 1 }),
    });
    const b64 = r.data?.[0]?.b64_json;
    if (!b64) throw new Error('openai sin imagen');
    await writeFile(file, Buffer.from(b64, 'base64'));
    return file;
  }
  return null;
}

/** Tope al mes por usuario de escenas NUEVAS (reutilizar de la biblioteca no cuenta). */
export const REAL_MONTHLY = {
  // video = escenas animadas generadas (las más caras; ~0,2 $ cada una). Provisional hasta cerrar los planes.
  basico: { stock: 60, ia: 10, video: 0 },
  pro: { stock: 150, ia: 30, video: 40 },
  max: { stock: 300, ia: 60, video: 200 },
};
export const realQuota = (plan) => REAL_MONTHLY[plan] ?? { stock: 0, ia: 0, video: 0 };

/** Prompt de una escena animada: reparto fijo + acción + estilo. */
export function animPrompt(sc, cast = '', style = '3d') {
  return [cast && `Characters (keep identical in every shot): ${cast}`, `Action: ${sc.prompt || sc.buscar}`, ANIM_STYLES[style] ?? ANIM_STYLES['3d']]
    .filter(Boolean).join('. ').slice(0, 1800);
}

/** Escena animada con Replicate (texto → vídeo). Devuelve el archivo .mp4 o lanza. */
export async function aiVideo({ prompt, durS, file, env, fetchImpl, model = env.STUDIO_VIDEO_MODEL || VIDEO_MODEL }) {
  const auth = { Authorization: `Bearer ${env.REPLICATE_API_TOKEN}`, 'Content-Type': 'application/json' };
  let p = await getJson(fetchImpl, `https://api.replicate.com/v1/models/${model}/predictions`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ input: { prompt, duration: durS > 6 ? 10 : 5, resolution: '720p', aspect_ratio: '9:16', camera_fixed: false } }),
  });
  for (let k = 0; k < 150 && !['succeeded', 'failed', 'canceled'].includes(p.status) && p.urls?.get; k++) {
    await new Promise((r) => setTimeout(r, 2000));
    p = await getJson(fetchImpl, p.urls.get, { headers: auth });
  }
  const url = Array.isArray(p.output) ? p.output[0] : p.output;
  if (p.status !== 'succeeded' || !url) throw new Error(`replicate vídeo ${p.status}${p.error ? `: ${String(p.error).slice(0, 120)}` : ''}`);
  return download(fetchImpl, url, file);
}

/** Cuántos vídeos de la biblioteca parecidos bastan para dejar de buscar nuevos en Pexels. */
export const LIB_ENOUGH = 3;

const STOP = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'at', 'with', 'and', 'or', 'for', 'to', 'from', 'by', 'is', 'are', 'doing', 'making', 'some', 'very', 'close', 'up', 'closeup', 'shot', 'video', 'photo', 'vertical']);

/** Etiquetas de una búsqueda: palabras en minúscula, sin relleno y sin plural simple. */
export function sceneTags(q) {
  const out = [];
  for (let w of String(q ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/)) {
    if (!w || STOP.has(w) || w.length < 2) continue;
    if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    if (!out.includes(w)) out.push(w);
  }
  return out.slice(0, 8);
}

/**
 * Parecido entre lo que se busca y una escena guardada (0-1): la parte de las palabras
 * buscadas que tiene la guardada, penalizando si la guardada trae muchas que no se piden.
 */
export function tagScore(want, have) {
  if (!want.length || !have?.length) return 0;
  const hit = want.filter((w) => have.includes(w)).length;
  if (!hit) return 0;
  const recall = hit / want.length;
  const precision = hit / have.length;
  return +(recall * 0.75 + precision * 0.25).toFixed(3);
}

/** Escenas de la biblioteca que valen para esta búsqueda, la mejor primero (vídeo > foto; menos usada). */
export function rankLibrary(rows, want, exclude = new Set()) {
  const minHit = want.length <= 1 ? 1 : 2;
  return (rows ?? [])
    .filter((r) => !exclude.has(r.id) && want.filter((w) => r.tags?.includes(w)).length >= Math.min(minHit, want.length))
    .map((r) => ({ ...r, score: tagScore(want, r.tags) }))
    .filter((r) => r.score >= 0.6)
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'video' ? -1 : 1) || b.score - a.score || a.uses - b.uses);
}

/** Biblioteca sobre Supabase (service role). */
export function supabaseLibrary(supabase) {
  return {
    async find(tags) {
      const { data, error } = await supabase.from('studio_scene_assets').select('id, tags, kind, source, source_id, storage_path, duration_s, uses, marcas').overlaps('tags', tags).limit(50);
      if (error) throw error;
      return data ?? [];
    },
    async counts(userId) {
      const since = new Date();
      since.setUTCDate(1);
      since.setUTCHours(0, 0, 0, 0);
      const n = async (sources) => {
        const { count, error } = await supabase.from('studio_scene_assets').select('id', { count: 'exact', head: true })
          .eq('created_by', userId).in('source', sources).gte('created_at', since.toISOString());
        if (error) throw error;
        return count ?? 0;
      };
      return { stock: await n(['pexels', 'pixabay']), ia: await n(['ia']), video: await n(['ia_video']) };
    },
    async fetch(row, file) {
      const { data, error } = await supabase.storage.from(LIB_BUCKET).download(row.storage_path);
      if (error) throw error;
      await writeFile(file, Buffer.from(await data.arrayBuffer()));
      supabase.from('studio_scene_assets').update({ uses: (row.uses ?? 0) + 1, last_used_at: new Date().toISOString() }).eq('id', row.id).then(() => {}, () => {});
      return file;
    },
    async save(meta, file) {
      const ext = meta.kind === 'video' ? 'mp4' : 'jpg';
      const storage_path = `${meta.source}/${meta.source_id ?? crypto.randomUUID()}.${ext}`;
      const up = await supabase.storage.from(LIB_BUCKET).upload(storage_path, await readFile(file), { contentType: meta.kind === 'video' ? 'video/mp4' : 'image/jpeg', upsert: true });
      if (up.error) throw up.error;
      const { error } = await supabase.from('studio_scene_assets').insert({ ...meta, storage_path });
      if (error && error.code !== '23505') throw error;
    },
  };
}

/** ¿Hay alguna clave para escenas reales? */
export const hasRealSource = (env = process.env) => Boolean(env.PEXELS_API_KEY || env.PIXABAY_API_KEY || env.REPLICATE_API_TOKEN || env.OPENAI_API_KEY);

/**
 * Resuelve las escenas reales (board.mjs realScenes) dentro de `dir`.
 * Devuelve { [gi]: { kind: 'video', base, frames } | { kind: 'img', src } } con rutas relativas
 * a `dir` (donde está board.html). Una escena que falla se queda sin entrada (será un titular).
 * library: supabaseLibrary(...) o null (sin biblioteca); userId y plan para el tope del mes.
 */
export async function resolveReal(wanted, { dir, userId = null, plan = 'none', library = null, env = process.env, fetchImpl = fetch, log = console.log, report = {}, mode = 'animado', cast = '', style = '3d', topic = '', check = null } = {}) {
  const out = {};
  report.motivo = (mode === 'animado' ? env.REPLICATE_API_TOKEN : hasRealSource(env)) ? null : 'sin_claves';
  if (!wanted?.length) return out;
  if (!library && report.motivo === 'sin_claves') return out;
  await mkdir(dir, { recursive: true });
  if (mode === 'animado') return resolveAnimated(wanted, { dir, userId, plan, library, env, fetchImpl, log, report, cast, style, topic, check });
  const quota = realQuota(plan);
  const spent = library && userId ? await library.counts(userId).catch(() => ({ ...quota })) : { stock: 0, ia: 0 };
  const left = { stock: Math.max(0, quota.stock - spent.stock), ia: Math.max(0, quota.ia - spent.ia) };
  const usedLib = new Set();
  const usedSrc = new Set();
  const pex = env.PEXELS_API_KEY ? { headers: { Authorization: env.PEXELS_API_KEY } } : null;
  const pxb = env.PIXABAY_API_KEY ? encodeURIComponent(env.PIXABAY_API_KEY) : null;
  const hasStock = Boolean(pex || pxb);
  const searchVideos = async (q) => {
    const [a, b] = await Promise.all([
      pex ? getJson(fetchImpl, `https://api.pexels.com/videos/search?query=${q}&orientation=portrait&per_page=15`, pex).then(pexelsVideos, () => []) : [],
      pxb ? getJson(fetchImpl, `https://pixabay.com/api/videos/?key=${pxb}&q=${q}&per_page=20&safesearch=true`).then(pixabayVideos, () => []) : [],
    ]);
    return [...a, ...b];
  };
  const searchPhotos = async (q) => {
    const [a, b] = await Promise.all([
      pex ? getJson(fetchImpl, `https://api.pexels.com/v1/search?query=${q}&orientation=portrait&per_page=10`, pex)
        .then((j) => (j?.photos ?? []).filter((x) => x?.src?.original).map((x) => ({ source: 'pexels', id: `p${x.id}`, url: `${x.src.original}?auto=compress&cs=tinysrgb&h=2000` })), () => []) : [],
      pxb ? getJson(fetchImpl, `https://pixabay.com/api/?key=${pxb}&q=${q}&image_type=photo&orientation=vertical&per_page=20&safesearch=true`)
        .then((j) => (j?.hits ?? []).filter((x) => x?.largeImageURL).map((x) => ({ source: 'pixabay', id: `p${x.id}`, url: x.largeImageURL })), () => []) : [],
    ]);
    return [...a, ...b];
  };
  const remember = async (meta, file) => {
    if (!library) return;
    await library.save({ ...meta, created_by: userId }, file).catch((e) => log(`[escena] no se ha guardado en la biblioteca: ${e?.message ?? e}`));
  };

  for (const sc of wanted) {
    const rel = `real/g${sc.gi}`;
    const abs = path.join(dir, rel);
    const tags = sceneTags(sc.buscar);
    const q = encodeURIComponent(sc.buscar);
    const useVideo = async (file, clipS) => {
      const frames = await videoFrames(file, abs, sc.dur, clipS);
      if (frames > 0) out[sc.gi] = { kind: 'video', base: `${rel}/`, frames };
      return frames > 0;
    };
    const useImage = async (file) => {
      await mkdir(abs, { recursive: true });
      await fitImage(file, path.join(abs, 'foto.jpg'));
      out[sc.gi] = { kind: 'img', src: `${rel}/foto.jpg` };
      return true;
    };
    try {
      // 0. Biblioteca compartida.
      const lib = library && tags.length ? rankLibrary(await library.find(tags).catch(() => []), tags, usedLib) : [];
      for (const r of lib) if (r.source_id) usedSrc.add(`${r.source}:${r.source_id}`);
      const libVideos = lib.filter((r) => r.kind === 'video');
      const fromLib = async (r) => {
        usedLib.add(r.id);
        const f = await library.fetch(r, path.join(dir, `lib-g${sc.gi}.${r.kind === 'video' ? 'mp4' : 'jpg'}`));
        const ok = r.kind === 'video' ? await useVideo(f, Number(r.duration_s) || 0) : await useImage(f);
        await rm(f, { force: true });
        if (ok) log(`[escena] g${sc.gi} «${sc.buscar}»: de la biblioteca (${r.kind})`);
        return ok;
      };
      if (libVideos.length >= LIB_ENOUGH && (await fromLib(libVideos[0]))) continue;

      // 1. Vídeo nuevo de stock (dentro del tope).
      if (hasStock && left.stock > 0) {
        const v = pickCandidate(await searchVideos(q), sc.dur, usedSrc);
        if (v) {
          usedSrc.add(`${v.source}:${v.id}`);
          await mkdir(abs, { recursive: true });
          const raw = await download(fetchImpl, v.url, path.join(dir, `real-g${sc.gi}.raw`));
          const clip = await libraryClip(raw, path.join(dir, `real-g${sc.gi}.mp4`)).finally(() => rm(raw, { force: true }));
          const clipS = Math.min(LIB_MAX_S, v.duration || LIB_MAX_S);
          if (await useVideo(clip, clipS)) {
            left.stock--;
            await remember({ tags, query: sc.buscar, kind: 'video', source: v.source, source_id: v.id, duration_s: clipS }, clip);
            await rm(clip, { force: true });
            log(`[escena] g${sc.gi} «${sc.buscar}»: vídeo nuevo de ${v.source} ${v.id}`);
            continue;
          }
        }
      }
      // Lo que haya en la biblioteca (vídeo o foto) antes de gastar más.
      if (lib[0] && (await fromLib(lib[0]))) continue;

      // 2. Foto nueva de stock.
      if (hasStock && left.stock > 0) {
        const ph = (await searchPhotos(q)).find((x) => !usedSrc.has(`${x.source}:${x.id}`));
        if (ph) {
          usedSrc.add(`${ph.source}:${ph.id}`);
          const raw = await download(fetchImpl, ph.url, path.join(dir, `real-g${sc.gi}.src`));
          await useImage(raw).finally(() => rm(raw, { force: true }));
          left.stock--;
          await remember({ tags, query: sc.buscar, kind: 'image', source: ph.source, source_id: ph.id }, path.join(abs, 'foto.jpg'));
          log(`[escena] g${sc.gi} «${sc.buscar}»: foto nueva de ${ph.source} ${ph.id}`);
          continue;
        }
      }

      // 3. Imagen generada (dentro del tope).
      if (left.ia > 0 && (env.REPLICATE_API_TOKEN || env.OPENAI_API_KEY)) {
        const raw = await aiImage({ prompt: sc.prompt, file: path.join(dir, `real-g${sc.gi}.ai`), env, fetchImpl });
        if (raw) {
          await useImage(raw).finally(() => rm(raw, { force: true }));
          left.ia--;
          await remember({ tags, query: sc.buscar, kind: 'image', source: 'ia', source_id: null }, path.join(abs, 'foto.jpg'));
          log(`[escena] g${sc.gi} «${sc.buscar}»: imagen generada`);
          continue;
        }
      }
      if (!report.motivo) report.motivo = hasRealSource(env) && left.stock + left.ia === 0 ? 'tope' : 'no_encontradas';
      log(`[escena] g${sc.gi} «${sc.buscar}»: sin imagen (titular)${left.stock + left.ia === 0 ? ' · tope del mes' : ''}`);
    } catch (e) {
      report.motivo ??= /\b402\b/.test(String(e?.message)) ? 'sin_saldo' : 'no_encontradas';
      log(`[escena] g${sc.gi} «${sc.buscar}» sin imagen: ${e?.message ?? e}`);
    }
  }
  return out;
}

/**
 * Escenas animadas (personajes de dibujos haciendo la acción). Primero la biblioteca (solo
 * escenas animadas del mismo estilo: así las 10 versiones de un vídeo, y cualquier usuario que
 * pida lo mismo, reutilizan sin pagar); lo que falta se genera en paralelo con Replicate.
 * Sin cupo o si falla, se prueba una imagen IA en el mismo estilo; si no, titular.
 */
async function resolveAnimated(wanted, { dir, userId, plan, library, env, fetchImpl, log, report, cast, style, topic, check }) {
  const out = {};
  const quota = realQuota(plan);
  const spent = library && userId ? await library.counts(userId).catch(() => ({ ...quota })) : { stock: 0, ia: 0, video: 0 };
  const left = { video: Math.max(0, quota.video - (spent.video ?? 0)), ia: Math.max(0, quota.ia - spent.ia) };
  const usedLib = new Set();
  const jobs = [];
  for (const sc of wanted) {
    const rel = `real/g${sc.gi}`;
    const abs = path.join(dir, rel);
    const tags = [...sceneTags(sc.buscar), `style${style}`, 'kf2']; // kf2: hechas con imagen clave revisada
    const lib = library ? rankLibrary(await library.find(tags).catch(() => []), tags, usedLib).filter((r) => r.source === 'ia_video' && r.tags.includes(`style${style}`) && r.tags.includes('kf2') && r.kind === 'video') : [];
    jobs.push({ sc, rel, abs, tags, lib: lib.find((r) => r.score >= 0.75) ?? null });
    if (jobs.at(-1).lib) usedLib.add(jobs.at(-1).lib.id);
  }
  // Generar lo que no está en la biblioteca (dentro del cupo): hoja de personajes (una vez),
  // imagen clave de cada paso revisada por Claude, y animación de esa imagen.
  const canGen = Boolean(env.REPLICATE_API_TOKEN);
  const gj = (url, init) => getJson(fetchImpl, url, init);
  const dl = (url, file) => download(fetchImpl, url, file);
  const styleText = ANIM_STYLES[style] ?? ANIM_STYLES['3d'];
  const verify = check ?? ((a) => checkFrame({ ...a, env, fetchImpl })); // sin revisor → lanza → «sin revisar»
  const toGen = jobs.filter((j) => !j.lib);
  let refUrl = null;
  if (canGen && left.video > 0 && toGen.length) {
    refUrl = await makeReference({ cast: cast || 'the characters of the scene', style: styleText, env, getJson: gj })
      .catch((e) => { log(`[escena] hoja de personajes: ${e?.message ?? e}`); report.motivo ??= /\b402\b|credit/i.test(String(e?.message)) ? 'sin_saldo' : null; return null; });
  }
  // Cuántas escenas se animan por vídeo (las demás quedan como imagen clave con zoom lento).
  let animLeft = Number(env.STUDIO_ANIM_PER_VIDEO) || 6;
  const makeOne = async (j, prevKey) => {
    if (!refUrl || left.video <= 0) return;
    left.video--;
    const sc = { ...j.sc, tema: topic };
    try {
      j.key = await makeKeyframe({ sc, refUrl, baseUrl: prevKey?.url ?? refUrl, edit: Boolean(prevKey), cast, style: styleText, file: path.join(dir, `key-g${sc.gi}.jpg`), env, getJson: gj, download: dl, check: verify, log });
      log(`[escena] g${sc.gi} «${sc.buscar}»: imagen clave ${j.key.unchecked ? 'SIN REVISAR' : j.key.ok ? 'revisada ✓' : '✗ sin acertar'} (${j.key.tries} intento${j.key.tries > 1 ? 's' : ''})`);
      // Solo se anima lo que Claude ha dado por bueno (o si no hay revisor); lo demás, imagen fija.
      if ((!j.key.ok && !j.key.unchecked) || animLeft <= 0) return;
      animLeft--;
      const url = await animateKeyframe({ sc, imageUrl: j.key.url, style: styleText, durS: sc.dur, env, getJson: gj });
      const raw = await dl(url, path.join(dir, `anim-g${sc.gi}.raw`));
      j.clip = await libraryClip(raw, path.join(dir, `anim-g${sc.gi}.mp4`)).finally(() => rm(raw, { force: true }));
      j.clipS = sc.dur > 6 ? 10 : 5;
    } catch (e) {
      if (!j.key) left.video++;
      j.err = String(e?.message ?? e);
      log(`[escena] g${sc.gi} «${sc.buscar}»: no se ha podido animar: ${j.err}`);
    }
  };
  // Cadenas: una escena «continua» (mismo plano que la anterior, solo cambia el estado) se hace
  // después de la anterior y EDITANDO su imagen, así la cabeza/postura es la misma y solo
  // cambia lo que cambia ese paso. Las cadenas van en paralelo entre sí.
  const chains = [];
  for (const j of toGen) {
    const last = chains.at(-1)?.at(-1);
    if (j.sc.continua && last && jobs.indexOf(last) === jobs.indexOf(j) - 1) chains.at(-1).push(j);
    else chains.push([j]);
  }
  await limited(chains, Number(env.STUDIO_VIDEO_CONCURRENCY) || 2, async (chain) => {
    let prevKey = null;
    for (const j of chain) {
      await makeOne(j, prevKey);
      prevKey = j.key?.ok ? j.key : null;
    }
  });
  for (const j of jobs) {
    const { sc, rel, abs } = j;
    try {
      if (j.lib) {
        const f = await library.fetch(j.lib, path.join(dir, `lib-g${sc.gi}.mp4`));
        const frames = await videoFrames(f, abs, sc.dur, Number(j.lib.duration_s) || 5).finally(() => rm(f, { force: true }));
        if (frames > 0) {
          out[sc.gi] = { kind: 'video', base: `${rel}/`, frames, marcas: Array.isArray(j.lib.marcas) ? j.lib.marcas : [] };
          log(`[escena] g${sc.gi} «${sc.buscar}»: animación de la biblioteca`);
          continue;
        }
      }
      if (j.clip) {
        const frames = await videoFrames(j.clip, abs, sc.dur, j.clipS);
        if (frames > 0) {
          out[sc.gi] = { kind: 'video', base: `${rel}/`, frames, marcas: j.key?.marcas ?? [] };
          if (library) await library.save({ tags: j.key?.ok ? j.tags : j.tags.map((t) => (t === 'kf2' ? 'kf0' : t)), query: sc.buscar, kind: 'video', source: 'ia_video', source_id: null, duration_s: j.clipS, created_by: userId, marcas: j.key?.marcas?.length ? j.key.marcas : null }, j.clip)
            .catch((e) => log(`[escena] no se ha guardado en la biblioteca: ${e?.message ?? e}`));
          await rm(j.clip, { force: true });
          log(`[escena] g${sc.gi} «${sc.buscar}»: animación nueva`);
          continue;
        }
      }
      // Una imagen que Claude ha dado por MAL no sale nunca: mejor el rótulo que un paso mal hecho.
      if (j.key && !j.key.ok && !j.key.unchecked) {
        log(`[escena] g${sc.gi} «${sc.buscar}»: ninguna imagen ha salido bien; se queda el rótulo`);
        continue;
      }
      // Respaldo 1: la imagen clave ya revisada, fija con zoom lento.
      if (j.key?.file) {
        await mkdir(abs, { recursive: true });
        await fitImage(j.key.file, path.join(abs, 'foto.jpg'));
        out[sc.gi] = { kind: 'img', src: `${rel}/foto.jpg`, marcas: j.key.marcas ?? [] };
        log(`[escena] g${sc.gi} «${sc.buscar}»: imagen clave fija`);
        continue;
      }
      // Respaldo 2: una imagen fija en el mismo estilo (más barata), con zoom lento.
      if (canGen && left.ia > 0) {
        const raw = await aiImage({ prompt: animPrompt(sc, cast, style), file: path.join(dir, `img-g${sc.gi}.ai`), env, fetchImpl });
        if (raw) {
          left.ia--;
          await mkdir(abs, { recursive: true });
          await fitImage(raw, path.join(abs, 'foto.jpg')).finally(() => rm(raw, { force: true }));
          out[sc.gi] = { kind: 'img', src: `${rel}/foto.jpg` };
          log(`[escena] g${sc.gi} «${sc.buscar}»: imagen animada fija`);
          continue;
        }
      }
      report.motivo ??= !canGen ? 'sin_claves' : /\b402\b|credit/i.test(j.err ?? '') ? 'sin_saldo' : left.video <= 0 ? 'tope' : 'no_encontradas';
    } catch (e) {
      report.motivo ??= /\b402\b|credit/i.test(String(e?.message)) ? 'sin_saldo' : 'no_encontradas';
      log(`[escena] g${sc.gi} «${sc.buscar}» sin animación: ${e?.message ?? e}`);
    }
  }
  return out;
}
