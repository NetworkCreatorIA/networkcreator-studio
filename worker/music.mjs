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
