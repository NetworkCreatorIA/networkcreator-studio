// Escenas animadas precisas: primero una IMAGEN de cada paso con los mismos personajes
// (FLUX Kontext a partir de una hoja de personajes), Claude la mira y la compara con la
// técnica real; si no coincide se rehace con la corrección; solo entonces se anima
// (Seedance imagen → vídeo), manteniendo la postura.
//
// Todo lo que se baja vive en la carpeta temporal del render (ver stock.mjs).

import Anthropic from '@anthropic-ai/sdk';
import { readFile, rm } from 'node:fs/promises';
import { run } from './render.mjs';

const MODEL = process.env.STUDIO_MODEL || 'claude-opus-5-5';
const REF_MODEL = 'black-forest-labs/flux-1.1-pro';
const KEY_MODEL = 'black-forest-labs/flux-kontext-pro';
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
    'Anatomically correct and technically accurate, clear readable pose, no text, no logos.',
    style,
  ].filter(Boolean).join(' ');
}

const CHECK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: { type: 'boolean' },
    fallos: { type: 'string' },
    correccion: { type: 'string' },
  },
  required: ['ok', 'fallos', 'correccion'],
};

const CHECK_SYSTEM = `Eres un experto en la técnica o el oficio del vídeo (deportes de combate, barbería, cocina, fitness, lo que toque) y revisas imágenes de dibujos animados para tutoriales.
Recibes una imagen y lo que debe enseñar (la frase de la voz y la descripción de la escena). Comprueba con ojo de experto si la imagen muestra CORRECTAMENTE ese paso de la técnica:
posiciones del cuerpo, qué brazo/mano hace qué y dónde, herramienta correcta y en la zona correcta, estado del pelo/objeto (qué está rapado, dónde está la línea, etc.), y que los personajes y el encuadre dejen verlo.
- ok: true solo si alguien que sabe de esto diría «sí, así se hace este paso». Detalles de estilo o pequeñas imperfecciones de dibujo no cuentan.
- fallos: en español, corto, qué está mal (vacío si ok).
- correccion: en INGLÉS, instrucción concreta y física para que el siguiente intento quede bien (p. ej. "the attacker must be seated BEHIND the partner, both facing the same direction, attacker's right forearm across the front of the partner's neck"). Vacío si ok.`;

/** Claude mira la imagen y dice si el paso está bien hecho. */
export async function checkFrame({ jpeg, line, sc, client = new Anthropic(), model = MODEL }) {
  const res = await client.beta.messages.create({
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
        { type: 'text', text: `Frase de la voz: «${line}»\nTema del vídeo: ${sc.tema ?? ''}\nLo que debe verse: ${sc.prompt || sc.buscar}` },
      ],
    }],
  });
  if (res.stop_reason === 'refusal') return { ok: true, fallos: '', correccion: '' }; // no bloquea el vídeo
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  const out = JSON.parse(text);
  return { ok: Boolean(out.ok), fallos: String(out.fallos ?? ''), correccion: String(out.correccion ?? '') };
}

/** Baja una imagen y la deja en JPEG pequeño (para que Claude la mire). */
async function smallJpeg(url, file, download) {
  await download(url, `${file}.src`);
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', `${file}.src`, '-vf', 'scale=768:-2', '-q:v', '4', file]);
  await rm(`${file}.src`, { force: true });
  return readFile(file);
}

/**
 * Imagen clave revisada de un paso. Devuelve { url, file, ok, tries, fallos }.
 * `file` es el JPEG local (sirve de respaldo si no se puede animar).
 */
export async function makeKeyframe({ sc, refUrl, style, file, env, getJson, download, check = checkFrame, log = () => {} }) {
  let fix = '';
  let best = null;
  for (let t = 1; t <= MAX_TRIES; t++) {
    const url = await replicate(KEY_MODEL, { prompt: keyPrompt(sc, style, fix), input_image: refUrl, aspect_ratio: '9:16', output_format: 'jpg', safety_tolerance: 2 }, { env, getJson });
    const jpeg = await smallJpeg(url, file, download);
    let verdict;
    try {
      verdict = await check({ jpeg, line: sc.line ?? '', sc });
    } catch (e) {
      log(`[escena] g${sc.gi}: no se ha podido revisar la imagen (${e?.message ?? e}); se usa sin revisar`);
      return { url, file, ok: false, unchecked: true, tries: t, fallos: '' };
    }
    best = { url, file, ok: verdict.ok, tries: t, fallos: verdict.fallos };
    if (verdict.ok) return best;
    log(`[escena] g${sc.gi} intento ${t}: ${verdict.fallos}`);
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
