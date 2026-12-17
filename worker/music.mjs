// Música de las variantes. Primero la librería de la app (studio_tracks +
// bucket studio-music, se sube desde /admin); si está vacía, la carpeta
// STUDIO_MUSIC_DIR del servidor. SOLO música con licencia.

import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const MUSIC_BUCKET = 'studio-music';
const LIST_TTL_MS = 60_000;

/** Elige una pista del estilo pedido; si no hay de ese estilo, de cualquiera. */
export function chooseTrack(tracks, style, rand = Math.random) {
  const same = tracks.filter((t) => t.style === style);
  const pool = same.length ? same : tracks;
  if (!pool.length) return null;
  return pool[Math.floor(rand() * pool.length) % pool.length];
}

async function exists(file) {
  try { return (await stat(file)).size > 0; } catch { return false; }
}

async function fromDisk(base, style) {
  const safe = String(style).replace(/[^a-z0-9_-]/gi, '');
  const dirs = [path.join(base, safe)];
  try {
    for (const d of await readdir(base, { withFileTypes: true })) if (d.isDirectory() && d.name !== safe) dirs.push(path.join(base, d.name));
  } catch { return null; }
  for (const dir of dirs) {
    let files = [];
    try { files = (await readdir(dir)).filter((f) => /\.(mp3|m4a|aac|wav)$/i.test(f)); } catch { continue; }
    if (files.length) return path.join(dir, files[Math.floor(Math.random() * files.length)]);
  }
  return null;
}

export function createMusicPicker({ supabase, musicDir = process.env.STUDIO_MUSIC_DIR, cacheDir = path.join(tmpdir(), 'studio-music') }) {
  let cached = { at: 0, tracks: [] };

  async function activeTracks() {
    if (Date.now() - cached.at < LIST_TTL_MS) return cached.tracks;
    const { data, error } = await supabase.from('studio_tracks').select('id, style, storage_path').eq('active', true);
    if (error) throw error;
    cached = { at: Date.now(), tracks: data ?? [] };
    return cached.tracks;
  }

  return async function pickMusic(style) {
    const track = chooseTrack(await activeTracks(), style);
    if (track) {
      const file = path.join(cacheDir, track.storage_path.replace(/\//g, '_'));
      if (!(await exists(file))) {
        const dl = await supabase.storage.from(MUSIC_BUCKET).download(track.storage_path);
        if (dl.error) throw dl.error;
        await mkdir(cacheDir, { recursive: true });
        await writeFile(file, Buffer.from(await dl.data.arrayBuffer()));
      }
      return file;
    }
    const disk = musicDir ? await fromDisk(musicDir, style) : null;
    if (disk) return disk;
    throw new Error('No hay música: sube pistas en /admin (Equipo → Subir música)');
  };
}

// ---- desde dónde empieza la música --------------------------------------
// Mejor una parte con energía que siempre el segundo 0.

export const ENERGY_STEP_S = 0.5;

/**
 * Elige el inicio (en s) de un tramo de needS segundos con energía: puntúa la
 * media del tramo y, el doble, sus 2 primeros segundos (que el gancho ya suene).
 * Solo empieza en múltiplos de 2 s y deja 1 s de margen al final. Puro.
 */
export function bestMusicStart(rms, needS, stepS = ENERGY_STEP_S) {
  const total = rms.length * stepS;
  if (!rms.length || total < needS + 1) return 0;
  const n = Math.max(1, Math.round(needS / stepS));
  const head = Math.min(n, Math.round(2 / stepS));
  const prefix = [0];
  for (const x of rms) prefix.push(prefix[prefix.length - 1] + x);
  const mean = (i, len) => (prefix[i + len] - prefix[i]) / len;
  const every = Math.round(2 / stepS);
  let best = 0;
  let bestScore = -Infinity;
  for (let i = 0; i + n <= rms.length - Math.round(1 / stepS); i += every) {
    const score = mean(i, n) + 2 * mean(i, head);
    if (score > bestScore + 1e-9) { bestScore = score; best = i; }
  }
  return +(best * stepS).toFixed(3);
}

/**
 * Patrón «golpe de la música en el segundo X del vídeo»: busca el golpe de la pista (el mayor
 * salto de energía: el segundo siguiente frente al anterior) y devuelve desde dónde empezar
 * para que caiga en dropS. null si la pista no da para ello. Puro.
 */
export const MIN_MUSIC_RMS = 0.03; // ≈ −30 dBFS: margen sobre el −35 de revisar_audio (música sin huecos)

export function dropMusicStart(rms, dropS, needS, stepS = ENERGY_STEP_S) {
  const total = rms.length * stepS;
  const w = Math.max(1, Math.round(1 / stepS));
  // El tramo que suena no puede tener huecos (lo de antes del golpe suele ser flojo).
  const quiet = (from, len) => {
    const a = Math.floor(from / stepS);
    const b = Math.min(rms.length, Math.ceil((from + len) / stepS));
    for (let k = a; k < b; k++) if (rms[k] < MIN_MUSIC_RMS) return true;
    return false;
  };
  let best = null;
  let bestJump = 0;
  for (let i = w; i + w <= rms.length; i++) {
    const t = i * stepS;
    const start = t - dropS;
    if (start < 0 || start + needS > total - 0.5 || quiet(start, needS)) continue;
    let before = 0;
    let after = 0;
    for (let k = 0; k < w; k++) { before += rms[i - 1 - k]; after += rms[i + k]; }
    const jump = (after - before) / w;
    // Un «golpe» de verdad: al menos un 40 % más de energía que justo antes.
    if (after > before * 1.4 && jump > bestJump + 1e-9) { bestJump = jump; best = +start.toFixed(3); }
  }
  return best;
}

/** Inicio para que el golpe de esta pista caiga en dropS (o null). */
export async function musicDropStartFor(file, dropS, needS) {
  if (!profiles.has(file)) profiles.set(file, energyProfile(file).catch(() => []));
  return dropMusicStart(await profiles.get(file), dropS, needS);
}

/** RMS cada 0,5 s de la pista (mono, 8 kHz). */
export async function energyProfile(file, stepS = ENERGY_STEP_S) {
  const { spawn } = await import('node:child_process');
  const rate = 8000;
  const pcm = await new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let err = '';
    p.stdout.on('data', (d) => chunks.push(d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg: ${err.slice(-300)}`))));
  });
  const per = Math.round(rate * stepS);
  const out = [];
  for (let off = 0; off + per * 2 <= pcm.length; off += per * 2) {
    let sum = 0;
    for (let k = 0; k < per; k++) { const v = pcm.readInt16LE(off + k * 2) / 32768; sum += v * v; }
    out.push(Math.sqrt(sum / per));
  }
  return out;
}

const profiles = new Map();
/** Inicio con energía para esta pista y esta duración (el perfil se calcula una vez por pista). */
export async function musicStartFor(file, needS) {
  if (!profiles.has(file)) profiles.set(file, energyProfile(file).catch(() => []));
  return bestMusicStart(await profiles.get(file), needS);
}
