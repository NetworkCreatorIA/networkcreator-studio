'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { isTranscript } from '@/lib/transcript';
import { checkOrder, fallbackOrder, recordingOrder, takesReady, MAX_TAKES, type TakeInfo, type TakeSlot } from '@/lib/takes';
import { orderTakesAI } from '@/lib/ai/takes';

// Vídeo hablando grabado en varias tomas. El «montaje» es el proyecto: las
// tomas se suben como clips con take_of = montaje; cuando están transcritas, se
// ordenan (IA, o por orden de grabación si falla) y el worker las pega.

type Result = { ok: true } | { ok: false; error: string };

/** Crea el proyecto que juntará las tomas. Devuelve su id. */
export async function createMontage(input: { count: number; ideaId?: string; kind?: 'talking' | 'broll' }): Promise<string> {
  const { supabase, userId } = await requireUser();
  const kind = input.kind === 'broll' && !input.ideaId ? 'broll' : 'talking';
  const count = Math.floor(Number(input.count));
  if (!(count >= 2 && count <= MAX_TAKES)) throw new Error(`Entre 2 y ${MAX_TAKES} tomas`);
  let ideaId: string | null = null;
  if (input.ideaId) {
    const { data: idea } = await supabase.from('studio_ideas').select('id').eq('id', input.ideaId).maybeSingle();
    if (!idea) throw new Error('No encuentro esa idea');
    ideaId = idea.id;
  }
  const { data, error } = await supabase
    .from('studio_clips')
    .insert({
      user_id: userId,
      kind,
      kind_source: 'user',
      is_montage: true,
      idea_id: ideaId,
      status: 'uploaded',
      storage_path: `${userId}/montajes/${crypto.randomUUID()}.mp4`,
      file_name: `${count} tomas`,
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  if (ideaId) {
    await supabase.from('studio_ideas').update({ status: 'recorded' }).eq('id', ideaId);
    revalidatePath('/ideas');
  }
  return data.id as string;
}

/** Fin de la subida: cuántas tomas llegaron de verdad. Si ninguna, se borra el proyecto. */
export async function finishTakes(montageId: string, uploaded: number) {
  const { supabase } = await requireUser();
  const n = Math.floor(Number(uploaded));
  if (n <= 0) {
    await supabase.from('studio_clips').delete().eq('id', montageId).eq('is_montage', true);
  } else {
    await supabase.from('studio_clips').update({ takes_expected: Math.min(n, MAX_TAKES), file_name: `${n} toma${n === 1 ? '' : 's'}` }).eq('id', montageId).eq('is_montage', true);
  }
  revalidatePath('/inicio');
}

type TakeRow = { id: string; file_name: string | null; recorded_at: string | null; created_at: string; duration_s: number | null; status: string; transcript: unknown };

const toInfo = (t: TakeRow): TakeInfo => ({
  id: t.id,
  fileName: t.file_name,
  recordedAt: t.recorded_at,
  createdAt: t.created_at,
  durationS: Number(t.duration_s) || 0,
  words: isTranscript(t.transcript) ? t.transcript.words : [],
});

async function enqueueAssemble(admin: ReturnType<typeof createAdminClient>, userId: string, montageId: string) {
  const { error } = await admin.from('studio_jobs').insert({ user_id: userId, type: 'assemble_takes', payload: { clip_id: montageId } });
  if (error) throw new Error(error.message);
}

/**
 * Ordena las tomas y manda montarlas. Se marca de forma atómica: aunque se
 * llame dos veces, se hace una.
 */
export async function orderTakes(montageId: string): Promise<Result> {
  const { supabase, userId } = await requireUser();
  const admin = createAdminClient();
  const [{ data: montage }, { data: takes }] = await Promise.all([
    supabase.from('studio_clips').select('id, kind, takes_expected, is_montage').eq('id', montageId).maybeSingle(),
    supabase.from('studio_clips').select('id, file_name, recorded_at, created_at, duration_s, status, transcript').eq('take_of', montageId).limit(MAX_TAKES),
  ]);
  if (!montage?.is_montage) return { ok: false, error: 'No encuentro ese proyecto' };
  const rows = (takes ?? []) as TakeRow[];
  if (!takesReady(montage, rows)) return { ok: true };

  const { data: claimed } = await admin
    .from('studio_clips')
    .update({ takes_ordered_at: new Date().toISOString() })
    .eq('id', montageId)
    .eq('user_id', userId)
    .is('takes_ordered_at', null)
    .select('id');
  if (!claimed?.length) return { ok: true };

  const usable = rows.filter((t) => t.status === 'ready').map(toInfo);
  if (!usable.length) {
    await admin.from('studio_clips').update({ status: 'failed' }).eq('id', montageId);
    revalidatePath('/inicio');
    return { ok: false, error: 'No hemos podido leer ninguna toma.' };
  }
  let order: TakeSlot[];
  // Clips de fondo: no hay nada que ordenar por sentido (cada vídeo las mezcla a su manera).
  if (montage.kind === 'broll') order = recordingOrder(usable).map((t) => ({ id: t.id, skip: false }));
  else try {
    order = usable.length === 1 ? [{ id: usable[0].id, skip: false }] : await orderTakesAI(usable);
  } catch (e) {
    console.error('orderTakes', e);
    order = fallbackOrder(usable);
  }
  if (!order.some((s) => !s.skip)) order = usable.map((t) => ({ id: t.id, skip: false }));
  await admin.from('studio_clips').update({ takes_order: order, status: 'processing' }).eq('id', montageId);
  await enqueueAssemble(admin, userId, montageId);
  revalidatePath('/inicio');
  revalidatePath(`/proyectos/${montageId}`);
  return { ok: true };
}

/**
 * El usuario cambia el orden o qué tomas van. Se vuelve a montar y se rehacen
 * los 10 vídeos (no si ya hay alguno programado o publicado).
 */
export async function reorderTakes(montageId: string, slots: TakeSlot[]): Promise<Result> {
  try {
    const { supabase, userId } = await requireUser();
    const admin = createAdminClient();
    const [{ data: montage }, { data: takes }, { count: planned }] = await Promise.all([
      supabase.from('studio_clips').select('id, is_montage, status').eq('id', montageId).maybeSingle(),
      supabase.from('studio_clips').select('id, status').eq('take_of', montageId).limit(MAX_TAKES),
      supabase.from('studio_variants').select('id', { count: 'exact', head: true }).eq('clip_id', montageId).not('scheduled_for', 'is', null),
    ]);
    if (!montage?.is_montage) return { ok: false, error: 'No encuentro ese proyecto' };
    if (montage.status === 'processing' || montage.status === 'uploaded') return { ok: false, error: 'Espera a que termine de montarse.' };
    if (planned) return { ok: false, error: 'Ya hay vídeos de este proyecto programados. Desprográmalos antes de cambiar las tomas.' };
    const ready = (takes ?? []).filter((t) => t.status === 'ready').map((t) => t.id);
    const order = checkOrder(slots, ready);
    if (!order) return { ok: false, error: 'Tiene que ir al menos una toma.' };

    await admin.from('studio_variants').delete().eq('clip_id', montageId).is('scheduled_for', null);
    const { error } = await admin
      .from('studio_clips')
      .update({ takes_order: order, status: 'processing', autogen_at: null })
      .eq('id', montageId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
    await enqueueAssemble(admin, userId, montageId);
    revalidatePath(`/proyectos/${montageId}`);
    revalidatePath('/inicio');
    return { ok: true };
  } catch (e) {
    console.error('reorderTakes', e);
    return { ok: false, error: 'No se ha podido volver a montar. Prueba otra vez.' };
  }
}
