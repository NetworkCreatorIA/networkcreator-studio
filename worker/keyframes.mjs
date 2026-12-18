// Escenas animadas precisas: primero una IMAGEN de cada paso con los mismos personajes
// (FLUX Kontext a partir de una hoja de personajes), Claude la mira y la compara con la
// técnica real; si no coincide se rehace con la corrección; solo entonces se anima
// (Seedance imagen → vídeo), manteniendo la postura.
//
// Todo lo que se baja vive en la carpeta temporal del render (ver stock.mjs).

import Anthropic from '@anthropic-ai/sdk';
import { readFile, rm } from 'node:fs/promises';
import { run } from './render.mjs';
import { CHECK_SCHEMA, CHECK_SYSTEM, checkText, toVerdict } from '../lib/frameCheck.ts';

const MODEL = process.env.STUDIO_MODEL || 'claude-opus-5-5';
const REF_MODEL = 'black-forest-labs/flux-1.1-pro';
const KEY_MODEL = 'black-forest-labs/flux-kontext-pro';
// Imágenes desde cero: Seedream sigue mucho mejor posturas complejas (p. ej. dos personas en una llave).
const FRESH_MODEL = 'bytedance/seedream-4';
export const MAX_TRIES = 3;

/** Una predicción de Replicate hasta que acaba. Devuelve la URL de salida. */
export async function replicate(model, input, { env, getJson, wait = 2000, tries = 150 }) {
  const auth = { Authorization: `Bearer ${env.REPLICATE_API_TOKEN}`, 'Content-Type': 'application/json' };
  let p = await getJson(`https://api.replicate.com/v1/models/${model}/predictions`, { method: 'POST', headers: auth, body: JSON.stringify({ input }) });
  for (let k = 0; k < tries && !['succeeded', 'failed', 'canceled'].includes(p.status) && p.urls?.get; k++) {
    await new Promise((r) => setTimeout(r, wait));
    p = await getJson(p.urls.get, { headers: auth });
  }
  const url = Array.isArray(p.output) ? p.output[0] : p.output;
  if (p.status !== 'succeeded' || !url) throw new Error(`replicate ${model.split('/')[1]} ${p.status}${p.error ? `: ${String(p.error).slice(0, 120)}` : ''}`);
  return url;
}

/** Hoja de personajes (una por vídeo): de ella salen todas las escenas, así son siempre los mismos. */
export function refPrompt(cast, style) {
  return `${style}. Character reference: ${cast}. All characters together in the setting, full body, clearly visible faces, hair and clothes, neutral standing pose, even lighting.`;
}

/** Prompt de la imagen clave de un paso. */
export function keyPrompt(sc, style, fix = '') {
  return [
    'Using exactly the same characters, faces, hair, clothes, setting and art style as the reference image, create a new vertical 9:16 frame.',
    `Exact scene: ${sc.prompt || sc.buscar}.`,
    fix && `Correct this from the previous attempt: ${fix}.`,
    'All characters are adults. Anatomically correct and technically accurate, clear readable pose, no text, no logos.',
    style,
  ].filter(Boolean).join(' ');
}

/** Prompt para EDITAR la imagen del paso anterior (mismo plano, solo cambia el estado). */
export function editPrompt(sc, style, fix = '') {
  return [
    'Edit this image. Keep exactly the same person, face, clothes, framing, camera angle, lighting and art style.',
    `Change only what this step changes, so the image shows: ${sc.prompt || sc.buscar}.`,
    fix && `Correct this from the previous attempt: ${fix}.`,
    'All characters are adults. Anatomically correct and technically accurate, no text, no logos.',
  ].filter(Boolean).join(' ');
}

/** Prompt de la imagen hecha desde cero (respaldo si editar no acierta). */
export function freshPrompt(sc, style, cast, fix = '') {
  return [style, cast && `Characters: ${cast}`, `Exact scene: ${sc.prompt || sc.buscar}.`, fix && `Make sure: ${fix}.`, 'All characters are adults. Anatomically correct and technically accurate, vertical 9:16, no text, no logos.']
    .filter(Boolean).join(' ').slice(0, 1800);
}

/**
 * Claude mira la imagen y dice si el paso está bien hecho. Con ANTHROPIC_API_KEY llama
 * directo; si la clave solo está en Vercel, pasa por la app (/api/frame-check, protegida
 * con STUDIO_WORKER_TOKEN). Sin ninguna de las dos, lanza: la escena queda «sin revisar».
 */
export async function checkFrame({ jpeg, line, sc, env = process.env, fetchImpl = fetch, client, model = env.STUDIO_MODEL || MODEL }) {
  const text = checkText(line, sc.tema ?? '', sc.prompt || sc.buscar || '', sc.marcas ?? []);
  if (!client && !env.ANTHROPIC_API_KEY?.startsWith('sk-')) {
    if (!(env.STUDIO_WORKER_TOKEN && env.STUDIO_APP_URL)) throw new Error('sin revisor (falta la clave de Claude)');
    const res = await fetchImpl(`${env.STUDIO_APP_URL.replace(/\/$/, '')}/api/frame-check`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.STUDIO_WORKER_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jpeg: jpeg.toString('base64'), text }),
    });
    if (!res.ok) throw new Error(`frame-check ${res.status}`);
    return toVerdict(await res.json());
  }
  const res = await (client ?? new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })).beta.messages.create({
    model,
    max_tokens: 1500,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: CHECK_SCHEMA } },
    system: [{ type: 'text', text: CHECK_SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg.toString('base64') } },
        { type: 'text', text },
      ],
    }],
  });
  if (res.stop_reason === 'refusal') return { ok: true, fallos: '', correccion: '', marcas: [] }; // no bloquea el vídeo
  return toVerdict(JSON.parse(res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')));
}

/** Baja una imagen y la deja en JPEG pequeño (para que Claude la mire). */
async function smallJpeg(url, file, download) {
  await download(url, `${file}.src`);
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', `${file}.src`, '-vf', 'scale=768:-2', '-q:v', '4', file]);
  await rm(`${file}.src`, { force: true });
  return readFile(file);
}

/**
 * Imagen clave revisada de un paso. Devuelve { url, file, ok, tries, fallos } (o unchecked
 * si no hay revisor). `file` es el JPEG local (sirve de respaldo si no se puede animar).
 * baseUrl: la imagen de la que parte (hoja de personajes, o la imagen del paso anterior si
 * es el mismo plano: edit=true, así solo cambia el estado). Si en MAX_TRIES no acierta,
 * prueba FRESH_TRIES veces desde cero (sin imagen de partida, que a veces arrastra el
 * peinado o la postura de la hoja).
 */
export const FRESH_TRIES = 2;
export async function makeKeyframe({ sc, refUrl, baseUrl = refUrl, edit = false, cast = '', style, file, env, getJson, download, check = checkFrame, log = () => {} }) {
  let fix = '';
  let best = null;
  for (let t = 1; t <= MAX_TRIES + FRESH_TRIES; t++) {
    const fresh = t > MAX_TRIES;
    const url = fresh
      ? await replicate(FRESH_MODEL, { prompt: freshPrompt(sc, style, cast, fix), aspect_ratio: '9:16', size: '2K' }, { env, getJson })
      : await replicate(KEY_MODEL, { prompt: edit ? editPrompt(sc, style, fix) : keyPrompt(sc, style, fix), input_image: baseUrl, aspect_ratio: '9:16', output_format: 'jpg', safety_tolerance: 2 }, { env, getJson });
    const jpeg = await smallJpeg(url, file, download);
    let verdict;
    try {
      verdict = await check({ jpeg, line: sc.line ?? '', sc });
    } catch (e) {
      log(`[escena] g${sc.gi}: no se ha podido revisar la imagen (${e?.message ?? e}); se usa sin revisar`);
      return { url, file, ok: false, unchecked: true, tries: t, fallos: '' };
    }
    best = { url, file, ok: verdict.ok, tries: t, fallos: verdict.fallos, marcas: verdict.marcas ?? [] };
    if (verdict.ok) return best;
    log(`[escena] g${sc.gi} intento ${t}${fresh ? ' (desde cero)' : edit ? ' (editando el paso anterior)' : ''}: ${verdict.fallos}`);
    fix = verdict.correccion || verdict.fallos;
  }
  return best;
}

/** Hoja de personajes del vídeo. */
export async function makeReference({ cast, style, env, getJson }) {
  return replicate(REF_MODEL, { prompt: refPrompt(cast, style), aspect_ratio: '9:16', output_format: 'jpg', safety_tolerance: 2 }, { env, getJson });
}

/** Anima la imagen clave manteniendo la postura. */
export async function animateKeyframe({ sc, imageUrl, style, durS, env, getJson, model = env.STUDIO_VIDEO_MODEL || 'bytedance/seedance-1-lite' }) {
  const prompt = `${sc.prompt || sc.buscar}. Keep exactly the same characters, poses and positions as the image; small, natural, technically correct motion of this step only; camera mostly still. ${style}`;
  return replicate(model, { prompt, image: imageUrl, duration: durS > 6 ? 10 : 5, resolution: '720p', aspect_ratio: '9:16', camera_fixed: true }, { env, getJson });
}
