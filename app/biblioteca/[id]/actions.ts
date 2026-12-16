'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { applyChunkEdits, isTranscript } from '@/lib/transcript';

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
