// Voz en off: guion (una frase por línea) → audio + tiempos de cada frase y palabra.
//
// Gratis: worker/tts/voz.py (Kokoro y Piper; GPL solo aquí, en el servidor).
// Premium / «mi propia voz»: ElevenLabs, con ELEVENLABS_API_KEY en las variables
// del worker. Sin clave, esa opción falla con un mensaje claro y no se intenta nada.
//
// Variables: STUDIO_PYTHON (python con kokoro-onnx y piper-tts), STUDIO_VOICES_DIR
// (modelos), ELEVENLABS_API_KEY, STUDIO_ELEVENLABS_MODEL.

import { spawn } from 'node:child_process';
import { readFile, writeFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './render.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const VOZ_PY = path.join(HERE, 'tts', 'voz.py');
const ELEVEN = 'https://api.elevenlabs.io/v1';
export const PAUSE_S = 0.35;
export const LEAD_S = 0.5;
export const TAIL_S = 1.2;

/** Voz gratis del catálogo. Escribe outWav (48 kHz mono) y devuelve los tiempos. */
export function freeVoiceover({ lines, voice, speed = 1, outWav, lineSpeed, python = process.env.STUDIO_PYTHON || 'python3' }) {
  const req = JSON.stringify({ lines, voice, speed, out: outWav, pause: PAUSE_S, lead: LEAD_S, tail: TAIL_S, line_speed: lineSpeed ?? null });
  return new Promise((resolve, reject) => {
    const p = spawn(python, [VOZ_PY], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`voz.py salió con ${code}: ${err.slice(-600)}`));
      try {
        resolve(JSON.parse(out));
      } catch {
        reject(new Error(`voz.py no devolvió JSON: ${out.slice(0, 200)}`));
      }
    });
    p.stdin.end(req);
  });
}

/**
 * Palabras con sus tiempos a partir de la alineación por letras de ElevenLabs.
 * Puro. offset: segundo en que empieza esta frase en la pista final.
 */
export function wordsFromAlignment(alignment, offset = 0) {
  const ch = alignment?.characters ?? [];
  const st = alignment?.character_start_times_seconds ?? [];
  const en = alignment?.character_end_times_seconds ?? [];
  const words = [];
  let cur = null;
  for (let i = 0; i < ch.length; i++) {
    if (/\s/.test(ch[i])) {
      if (cur) words.push(cur);
      cur = null;
      continue;
    }
    if (!cur) cur = { w: '', s: +(offset + (st[i] ?? 0)).toFixed(3), e: 0 };
    cur.w += ch[i];
    cur.e = +(offset + (en[i] ?? st[i] ?? 0)).toFixed(3);
  }
  if (cur) words.push(cur);
  return words;
}

function needKey(apiKey) {
  if (!apiKey) throw new Error('Las voces premium no están activadas: falta ELEVENLABS_API_KEY en el servidor.');
  return apiKey;
}

/** Duración de un audio en segundos. */
async function seconds(file) {
  const { out } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number(out.trim()) || 0;
}

/**
 * Voz de ElevenLabs (catálogo premium o la clonada del usuario), frase a frase,
 * con los mismos huecos que las gratis. Escribe outWav y devuelve los tiempos.
 */
export async function elevenVoiceover({
  lines, voiceId, speed = 1, outWav, apiKey = process.env.ELEVENLABS_API_KEY, fetchImpl = fetch,
  model = process.env.STUDIO_ELEVENLABS_MODEL || 'eleven_multilingual_v2',
}) {
  const key = needKey(apiKey);
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-eleven-'));
  try {
    const parts = [];
    const out = [];
    let t = LEAD_S;
    for (const [i, text] of lines.entries()) {
      const res = await fetchImpl(`${ELEVEN}/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`, {
        method: 'POST',
        headers: { 'xi-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ text, model_id: model, voice_settings: { stability: 0.5, similarity_boost: 0.8, speed: Math.min(1.2, Math.max(0.7, speed)) } }),
      });
      if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const j = await res.json();
      const mp3 = path.join(dir, `l${i}.mp3`);
      await writeFile(mp3, Buffer.from(j.audio_base64, 'base64'));
      const d = await seconds(mp3);
      const words = wordsFromAlignment(j.alignment ?? j.normalized_alignment, t);
      out.push({ i: i + 1, text, s: +t.toFixed(3), e: +(t + d).toFixed(3), words });
      parts.push(mp3);
      t += d + (i < lines.length - 1 ? PAUSE_S : 0);
    }
    t += TAIL_S;
    // Une las frases con sus silencios: entrada, pausas entre frases y cola.
    const inputs = parts.flatMap((p) => ['-i', p]);
    const chain = parts
      .map((_, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round(out[i].s * 1000)}:all=1[p${i}]`)
      .join(';');
    const mix = `${parts.map((_, i) => `[p${i}]`).join('')}amix=inputs=${parts.length}:normalize=0:duration=longest,apad=whole_dur=${t.toFixed(3)}[a]`;
    await run('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex', `${chain};${mix}`, '-map', '[a]', '-t', t.toFixed(3), '-ar', '48000', '-ac', '1', outWav]);
    return { duration: +t.toFixed(3), voice: `eleven:${voiceId}`, lines: out };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Clona la voz del propio usuario en ElevenLabs (con su permiso). Devuelve el voice_id. */
export async function cloneVoice({ name, sample, apiKey = process.env.ELEVENLABS_API_KEY, fetchImpl = fetch }) {
  const key = needKey(apiKey);
  const form = new FormData();
  form.append('name', name);
  form.append('description', 'Voz del propio usuario, clonada con su permiso (Network Creator Studio).');
  form.append('remove_background_noise', 'true');
  form.append('files', new Blob([await readFile(sample)]), path.basename(sample));
  const res = await fetchImpl(`${ELEVEN}/voices/add`, { method: 'POST', headers: { 'xi-api-key': key }, body: form });
  if (!res.ok) throw new Error(`ElevenLabs ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const j = await res.json();
  if (!j.voice_id) throw new Error('ElevenLabs no devolvió voice_id');
  return j.voice_id;
}

/** WAV → M4A (AAC 48 kHz) para guardarlo y escucharlo en la app. */
export async function toM4a(wav, m4a) {
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-movflags', '+faststart', m4a]);
}
