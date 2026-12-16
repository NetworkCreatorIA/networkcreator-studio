'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { applyChunkEdits, isTranscript } from '@/lib/transcript';
import { normalizeOverlays } from '@/lib/overlays';

/** Guarda las correcciones de los subtítulos (texto por frase). */
export async function saveSubtitles(clipId: string, edits: { index: number; text: string }[]) {
  const { supabase } = await requireUser();
  if (!Array.isArray(edits) || edits.length > 500) return { ok: false as const, error: 'Cambios no válidos' };
  const clean = edits
    .filter((e) => Number.isInteger(e?.index) && e.index >= 0 && typeof e.text === 'string')
    .map((e) => ({ index: e.index, text: e.text.slice(0, 120) }));

  const { data: clip } = await supabase.from('studio_clips').select('id, kind, transcript').eq('id', clipId).maybeSingle();
  if (!clip || clip.kind !== 'talking') return { ok: false as const, error: 'No encuentro ese vídeo' };
  if (!isTranscript(clip.transcript)) return { ok: false as const, error: 'Aún no hay transcripción' };

  const words = applyChunkEdits(clip.transcript.words, clean);
  const { error } = await supabase
    .from('studio_clips')
    .update({ transcript: { ...clip.transcript, words, edited: true } })
    .eq('id', clip.id);
  if (error) return { ok: false as const, error: 'No se ha podido guardar' };
  revalidatePath(`/biblioteca/${clip.id}`);
  return { ok: true as const };
}

/** Registra una foto/logo ya subida al bucket (en <usuario>/assets/). */
export async function registerAsset(input: { path: string; fileName: string; isLogo: boolean }) {
  const { supabase, userId } = await requireUser();
  if (!input.path.startsWith(`${userId}/assets/`) || input.path.includes('..')) return { ok: false as const, error: 'Ruta inválida' };
  const { data, error } = await supabase
    .from('studio_assets')
    .insert({ user_id: userId, storage_path: input.path, file_name: input.fileName.slice(0, 200), is_logo: !!input.isLogo })
    .select('id')
    .single();
  if (error) return { ok: false as const, error: 'No se ha podido guardar la imagen' };
  return { ok: true as const, id: data.id as string };
}

/** Guarda en qué momento sale cada foto/logo del clip. Vale para sus próximas variantes. */
export async function saveOverlays(clipId: string, overlays: unknown) {
  const { supabase } = await requireUser();
  const [{ data: clip }, { data: assets }] = await Promise.all([
    supabase.from('studio_clips').select('id, duration_s').eq('id', clipId).maybeSingle(),
    supabase.from('studio_assets').select('id'),
  ]);
  if (!clip) return { ok: false as const, error: 'No encuentro ese vídeo' };
  const r = normalizeOverlays(overlays, { assetIds: new Set((assets ?? []).map((a) => a.id)), durationS: clip.duration_s });
  if (!r.ok) return { ok: false as const, error: r.error };
  const { error } = await supabase.from('studio_clips').update({ overlays: r.overlays }).eq('id', clip.id);
  if (error) return { ok: false as const, error: 'No se ha podido guardar' };
  revalidatePath(`/biblioteca/${clip.id}`);
  return { ok: true as const, overlays: r.overlays };
}
