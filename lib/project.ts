// Proyectos: cada clip subido es un proyecto con sus 10 vídeos.

export const MAX_TITLE = 60;

/** Nombre que ve el usuario: el suyo o «Proyecto día N» por orden de subida. */
export function projectName(title: string | null | undefined, ordinal: number) {
  const t = title?.trim();
  return t ? t : `Proyecto día ${ordinal}`;
}

/** Limpia un nombre escrito por el usuario; null si queda vacío. */
export function cleanTitle(raw: string): string | null {
  const t = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
  return t || null;
}

export type ProjectStage = 'analyzing' | 'failed' | 'classify' | 'creating' | 'rendering' | 'review' | 'scheduled' | 'published';

export type VariantCounts = { ready: number; working: number; scheduled: number; published: number; failed: number };

/** En qué paso está el proyecto, para la etiqueta y para la pantalla. */
export function projectStage(clip: { status: string; kind: string }, v?: VariantCounts): ProjectStage {
  if (clip.status === 'uploaded' || clip.status === 'processing') return 'analyzing';
  if (clip.status === 'failed') return 'failed';
  if (clip.kind === 'unknown') return 'classify';
  if (!v || v.ready + v.working + v.scheduled + v.published === 0) return 'creating';
  if (v.working) return 'rendering';
  if (v.ready) return 'review';
  if (v.scheduled) return 'scheduled';
  return 'published';
}
