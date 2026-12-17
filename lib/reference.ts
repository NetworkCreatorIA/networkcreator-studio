// «Hazlo como este»: medidas de un reel de referencia y comprobaciones puras.
// Regla: se copia la ESTRUCTURA (formato, gancho, ritmo, texto, audio), nunca el
// vídeo ni el texto de otro creador.

export const REF_MAX_S = 180;
export const REF_MAX_BYTES = 300 * 1024 * 1024;
export const REFS_PER_DAY = 10;
/** Fotogramas que se sacan (fracciones de la duración): el primero, el gancho. */
export const REF_FRAMES = [0.02, 0.12, 0.3, 0.5, 0.7, 0.9] as const;

export const REF_FORMATS = ['frase_clip', 'cabeza_parlante', 'animacion'] as const;
export type RefFormat = (typeof REF_FORMATS)[number];
export const REF_FORMAT_LABEL: Record<RefFormat, string> = {
  frase_clip: 'Frase o lista sobre un clip (sin hablar)',
  cabeza_parlante: 'Hablando a cámara',
  animacion: 'Animación con voz en off',
};

export const REF_STATUS_LABEL: Record<string, string> = {
  queued: 'En cola', measuring: 'Midiendo el vídeo', measured: 'Sacando la estructura', analyzing: 'Sacando la estructura',
  ready: 'Lista', failed: 'Ha fallado',
};

/** Ritmo de cortes: cada cuántos segundos corta de media y el primer corte. */
export function cutStats(cuts: readonly number[], durationS: number): { cuts: number; cut_every_s: number | null; first_cut_s: number | null } {
  const c = [...new Set(cuts.map((t) => Math.round(t * 10) / 10))].filter((t) => t > 0.2 && t < durationS - 0.2).sort((a, b) => a - b);
  // Cortes a menos de 0,25 s entre sí son el mismo (flashes, transiciones).
  const merged: number[] = [];
  for (const t of c) if (!merged.length || t - merged[merged.length - 1] >= 0.25) merged.push(t);
  return {
    cuts: merged.length,
    cut_every_s: merged.length ? Math.round((durationS / (merged.length + 1)) * 10) / 10 : null,
    first_cut_s: merged[0] ?? null,
  };
}

/** Tiempos de los cortes de escena en la salida de ffmpeg (showinfo). */
export function parseSceneTimes(stderr: string): number[] {
  return [...stderr.matchAll(/pts_time:([0-9.]+)/g)].map((m) => Number(m[1])).filter((t) => Number.isFinite(t));
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').split(/\s+/).filter(Boolean);

/**
 * ¿Copia el texto del original? true si comparten `n` palabras seguidas o más.
 * Sirve para tirar versiones que la IA haya calcado (la regla: nunca el texto de otro).
 */
export function copiesText(mine: string, original: string, n = 5): boolean {
  const a = norm(mine);
  const b = norm(original);
  if (a.length < n || b.length < n) return false;
  const grams = new Set<string>();
  for (let i = 0; i + n <= b.length; i++) grams.add(b.slice(i, i + n).join(' '));
  for (let i = 0; i + n <= a.length; i++) if (grams.has(a.slice(i, i + n).join(' '))) return true;
  return false;
}
