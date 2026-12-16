import { MUSIC_STYLES } from './variants.ts';

/** Lista de emails de una variable de entorno (separados por comas, sin mayúsculas). */
export function emailList(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes('@'));
}

/** ¿Es del equipo? (STUDIO_ADMIN_EMAILS) */
export function isAdminEmail(email: string | undefined | null, raw: string | undefined): boolean {
  if (!email) return false;
  return emailList(raw).includes(email.trim().toLowerCase());
}

export const AUDIO_TYPES: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};
export const MAX_TRACK_BYTES = 50 * 1024 * 1024;

export type TrackInput = { style: string; title: string; contentType: string; size: number };

/** Valida una pista antes de darle URL de subida. Devuelve el error o la extensión. */
export function validateTrack(t: TrackInput): { error: string } | { ext: string; title: string } {
  if (!(MUSIC_STYLES as readonly string[]).includes(t.style)) return { error: 'Estilo no válido' };
  const title = t.title.trim().slice(0, 120);
  if (!title) return { error: 'Ponle un título' };
  const ext = AUDIO_TYPES[t.contentType];
  if (!ext) return { error: 'Formato no admitido: sube mp3, m4a, aac o wav' };
  if (!(t.size > 0) || t.size > MAX_TRACK_BYTES) return { error: 'Máximo 50 MB por pista' };
  return { ext, title };
}
