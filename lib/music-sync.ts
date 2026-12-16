// Sincronización de la carpeta de música (Mac → librería de la app). Puro.

import type { MusicStyle } from './variants.ts';

export const SYNC_EXT: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/x-m4a', aac: 'audio/aac', wav: 'audio/wav' };
export const MAX_SYNC_FILES = 300;

export function extOf(name: string): string {
  return (name.split('.').pop() ?? '').toLowerCase();
}

/** "Caleb_Arredondo_-_Feeling_Blue.mp3" → "Caleb Arredondo - Feeling Blue" */
export function titleFromFile(name: string): string {
  const base = name.split('/').pop()!.replace(/\.[^.]+$/, '');
  return base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Sin título';
}

// Tono → estilo de la app:
//   energetica = gancho potente / energía · epica = autoridad, éxito, intros cinematic/brass
//   chill = reflexivo, emotivo · lofi = tranquilo, tecnología, synthwave
const RULES: [MusicStyle, RegExp][] = [
  ['epica', /cinematic|brass|intro|epic|timeless|not like us|money so big|million dollar|like that|freedom|death rattle/i],
  ['lofi', /lofi|lo-fi|synthwave|blade runner|new computers|computer|dragonfly|head is empty|only temporary/i],
  ['energetica', /funk|phonk|bass boosted|sprinter|remix|\bhot\b|20 min|tell em|opr|gesaffelstein|kiss me/i],
  ['chill', /feeling blue|dark red|pink|white|broken heart|sax|slowed|beanie|vampire/i],
];

/** Estilo según la carpeta (si se llama como un estilo) o el título. Por defecto, energética. */
export function guessStyle(relPath: string): MusicStyle {
  const folder = relPath.includes('/') ? relPath.split('/').slice(-2, -1)[0].toLowerCase() : '';
  const byFolder: Record<string, MusicStyle> = {
    energetica: 'energetica', 'energética': 'energetica', gancho: 'energetica',
    epica: 'epica', 'épica': 'epica', autoridad: 'epica',
    chill: 'chill', reflexivo: 'chill', reflexiva: 'chill',
    lofi: 'lofi', 'lo-fi': 'lofi', tecnologia: 'lofi', 'tecnología': 'lofi',
  };
  if (byFolder[folder]) return byFolder[folder];
  const title = titleFromFile(relPath);
  for (const [style, re] of RULES) if (re.test(title)) return style;
  return 'energetica';
}

export type SyncFile = { name: string; size: number; id?: string };

/** Limpia la lista que manda el Mac: solo audio, sin rutas raras, sin duplicados. */
export function cleanSyncList(raw: unknown): SyncFile[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SyncFile[] = [];
  for (const f of raw.slice(0, MAX_SYNC_FILES)) {
    const name = typeof f?.name === 'string' ? f.name.normalize('NFC').trim() : '';
    const size = Number(f?.size);
    if (!name || name.length > 300 || name.includes('..') || name.startsWith('/')) continue;
    if (!(extOf(name) in SYNC_EXT) || !(size > 0) || size > 50 * 1024 * 1024) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    const id = typeof f?.id === 'string' && /^[\w-]{1,40}$/.test(f.id) ? f.id : undefined;
    out.push(id ? { name, size, id } : { name, size });
  }
  return out;
}
