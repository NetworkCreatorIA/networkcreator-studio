// Fotos / logo encima de un clip, en el momento que elige el usuario.
// Puro: lo usan la app (validar lo que guarda) y el worker (pintarlo).

export const OVERLAY_POSITIONS = ['centro', 'arriba', 'esquina'] as const;
export const OVERLAY_SIZES = ['pequeno', 'mediano', 'grande'] as const;
export type OverlayPosition = (typeof OVERLAY_POSITIONS)[number];
export type OverlaySize = (typeof OVERLAY_SIZES)[number];

export type Overlay = { asset_id: string; start_s: number; end_s: number; position: OverlayPosition; size: OverlaySize };

export const MAX_OVERLAYS = 5;
export const MIN_OVERLAY_S = 0.5;

/** Ancho de la imagen respecto al vídeo. */
export const SIZE_RATIO: Record<OverlaySize, number> = { pequeno: 0.28, mediano: 0.55, grande: 0.85 };

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Limpia lo que manda el editor. Devuelve las imágenes válidas o el primer error.
 * `assetIds`: imágenes que son del usuario. `durationS`: duración del clip.
 */
export function normalizeOverlays(
  raw: unknown,
  { assetIds, durationS }: { assetIds: Set<string>; durationS: number | null }
): { ok: true; overlays: Overlay[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) return { ok: false, error: 'Formato no válido' };
  if (raw.length > MAX_OVERLAYS) return { ok: false, error: `Como mucho ${MAX_OVERLAYS} imágenes por vídeo` };
  const out: Overlay[] = [];
  for (const [i, r] of raw.entries()) {
    const n = i + 1;
    const o = (r ?? {}) as Record<string, unknown>;
    const asset_id = String(o.asset_id ?? '');
    if (!assetIds.has(asset_id)) return { ok: false, error: `Imagen ${n}: no la encuentro` };
    let start = Number(o.start_s);
    let end = Number(o.end_s);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return { ok: false, error: `Imagen ${n}: pon de qué segundo a qué segundo` };
    start = round(Math.max(0, start));
    end = round(durationS ? Math.min(end, durationS) : end);
    if (end - start < MIN_OVERLAY_S) return { ok: false, error: `Imagen ${n}: tiene que verse al menos ${MIN_OVERLAY_S} s` };
    const position = OVERLAY_POSITIONS.includes(o.position as OverlayPosition) ? (o.position as OverlayPosition) : 'centro';
    const size = OVERLAY_SIZES.includes(o.size as OverlaySize) ? (o.size as OverlaySize) : 'mediano';
    out.push({ asset_id, start_s: start, end_s: end, position, size });
  }
  return { ok: true, overlays: out.sort((a, b) => a.start_s - b.start_s) };
}
