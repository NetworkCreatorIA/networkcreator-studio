// Escenas reales del Formato C: cuando el guion habla de algo que se ve (un oficio, un
// deporte, un evento con gente…), el tablero pone un vídeo real a pantalla completa.
//
// Orden: 1) vídeo vertical de Pexels, 2) foto vertical de Pexels, 3) imagen generada por IA
// (Replicate flux-schnell o, si no, OpenAI). Las claves van en variables del servidor
// (PEXELS_API_KEY, REPLICATE_API_TOKEN / OPENAI_API_KEY); sin ninguna, la escena es un titular.
//
// Igual que los sonidos de Pixabay: estos archivos solo existen dentro del render, en la
// carpeta temporal del trabajo, y se borran con ella. Nunca se suben ni se listan.

import { mkdir, readdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { run } from './render.mjs';

const W = 1080;
const H = 1920;
const FPS = 30;
const API_T = 20_000;
const DL_T = 90_000;
const FIT = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H}`;
const AI_STYLE = 'photorealistic vertical photo, natural light, candid, no text, no captions, no logos, no watermark, no famous people';

/** El archivo de vídeo de Pexels que se baja: vertical, mp4, cerca de 1920 de alto y sin 4K. */
export function pickVideoFile(files) {
  const mp4 = (files ?? []).filter((f) => f?.link && /mp4/.test(f.file_type ?? 'video/mp4') && f.height >= f.width);
  const ok = mp4.filter((f) => f.width <= 1440 && f.height >= 960);
  const pool = ok.length ? ok : mp4;
  return pool.sort((a, b) => Math.abs(a.height - H) - Math.abs(b.height - H))[0] ?? null;
}

/** El vídeo de la búsqueda: vertical, no usado ya en otra escena, y si puede ser que dure lo bastante. */
export function pickVideo(videos, durS, used = new Set()) {
  const cands = (videos ?? []).filter((v) => v && !used.has(v.id) && v.height >= v.width && pickVideoFile(v.video_files));
  return cands.find((v) => v.duration >= durS + 0.5) ?? cands.sort((a, b) => b.duration - a.duration)[0] ?? null;
}

async function getJson(fetchImpl, url, init = {}) {
  const r = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(API_T) });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r.json();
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

/** ¿Hay alguna clave para escenas reales? */
export const hasRealSource = (env = process.env) => Boolean(env.PEXELS_API_KEY || env.REPLICATE_API_TOKEN || env.OPENAI_API_KEY);

/**
 * Resuelve las escenas reales (board.mjs realScenes) dentro de `dir`.
 * Devuelve { [gi]: { kind: 'video', base, frames } | { kind: 'img', src } } con rutas relativas
 * a `dir` (donde está board.html). Una escena que falla se queda sin entrada (será un titular).
 */
export async function resolveReal(wanted, { dir, env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  const out = {};
  if (!wanted?.length || !hasRealSource(env)) return out;
  const used = new Set();
  const usedPhotos = new Set();
  const pex = env.PEXELS_API_KEY ? { headers: { Authorization: env.PEXELS_API_KEY } } : null;
  for (const sc of wanted) {
    const rel = `real/g${sc.gi}`;
    const abs = path.join(dir, rel);
    const q = encodeURIComponent(sc.buscar);
    try {
      if (pex) {
        // 1. Vídeo.
        const vs = await getJson(fetchImpl, `https://api.pexels.com/videos/search?query=${q}&orientation=portrait&per_page=15`, pex).catch(() => null);
        const v = pickVideo(vs?.videos, sc.dur, used);
        if (v) {
          used.add(v.id);
          await mkdir(abs, { recursive: true });
          const src = await download(fetchImpl, pickVideoFile(v.video_files).link, path.join(dir, `real-g${sc.gi}.mp4`));
          const frames = await videoFrames(src, abs, sc.dur, Number(v.duration) || 0).finally(() => rm(src, { force: true }));
          if (frames > 0) {
            out[sc.gi] = { kind: 'video', base: `${rel}/`, frames };
            log(`[escena] g${sc.gi} «${sc.buscar}»: vídeo ${v.id} (${frames} fotogramas)`);
            continue;
          }
        }
        // 2. Foto.
        const ps = await getJson(fetchImpl, `https://api.pexels.com/v1/search?query=${q}&orientation=portrait&per_page=10`, pex).catch(() => null);
        const ph = (ps?.photos ?? []).find((x) => x?.src?.original && !usedPhotos.has(x.id));
        if (ph) {
          usedPhotos.add(ph.id);
          await mkdir(abs, { recursive: true });
          const raw = await download(fetchImpl, `${ph.src.original}?auto=compress&cs=tinysrgb&h=2000`, path.join(dir, `real-g${sc.gi}.src`));
          await fitImage(raw, path.join(abs, 'foto.jpg')).finally(() => rm(raw, { force: true }));
          out[sc.gi] = { kind: 'img', src: `${rel}/foto.jpg` };
          log(`[escena] g${sc.gi} «${sc.buscar}»: foto ${ph.id}`);
          continue;
        }
      }
      // 3. Imagen generada.
      await mkdir(abs, { recursive: true });
      const raw = await aiImage({ prompt: sc.prompt, file: path.join(dir, `real-g${sc.gi}.ai`), env, fetchImpl });
      if (raw) {
        await fitImage(raw, path.join(abs, 'foto.jpg')).finally(() => rm(raw, { force: true }));
        out[sc.gi] = { kind: 'img', src: `${rel}/foto.jpg` };
        log(`[escena] g${sc.gi} «${sc.buscar}»: imagen generada`);
      }
    } catch (e) {
      log(`[escena] g${sc.gi} «${sc.buscar}» sin imagen: ${e?.message ?? e}`);
    }
  }
  return out;
}
