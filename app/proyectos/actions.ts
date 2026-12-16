'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { addDays, checkPlan, intervalSlots, localDate, INTERVALS } from '@/lib/schedule';
import { cleanTitle } from '@/lib/project';

export type ScheduleInput = {
  clipId: string;
  date: string; // 'YYYY-MM-DD' (hora de Madrid)
  startMin: number; // minutos desde las 00:00
  everyMin: number;
  variantIds: string[]; // en el orden en que saldrán
};
export type ActionResult = { ok: true; count?: number } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refresh(clipId: string) {
  revalidatePath('/inicio');
  revalidatePath('/calendario');
  revalidatePath('/estadisticas');
  revalidatePath(`/proyectos/${clipId}`);
}

/**
 * El visto bueno: programa los vídeos elegidos del proyecto, uno cada
 * `everyMin` minutos desde la hora elegida. Sin esto no se programa nada.
 * Las variantes solo las escribe el servidor (cliente admin, filtrado por usuario).
 */
export async function scheduleProject(input: ScheduleInput): Promise<ActionResult> {
  const { supabase, userId } = await requireUser();
  const { clipId, date, startMin, everyMin } = input;
  const ids = Array.isArray(input.variantIds) ? [...new Set(input.variantIds.filter((x) => typeof x === 'string' && UUID.test(x)))] : [];
  const now = new Date();
  const today = localDate(now);
  if (!UUID.test(clipId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > addDays(today, 30))
    return { ok: false, error: 'Elige un día de los próximos 30.' };
  if (!Number.isInteger(startMin) || startMin < 0 || startMin > 23 * 60 + 55 || startMin % 5)
    return { ok: false, error: 'Elige una hora válida.' };
  if (!(INTERVALS as readonly number[]).includes(everyMin)) return { ok: false, error: 'Elige cada cuánto sale un vídeo.' };
  if (!ids.length || ids.length > 20) return { ok: false, error: 'Elige al menos un vídeo.' };

  const { data: profile } = await supabase.from('studio_profiles').select('daily_limit').eq('user_id', userId).maybeSingle();
  const limit = profile?.daily_limit ?? 0;
  if (!(limit > 0)) return { ok: false, error: 'Activa un plan para programar tus vídeos.' };

  const admin = createAdminClient();
  const [{ data: rows }, { data: taken }] = await Promise.all([
    admin
      .from('studio_variants')
      .select('id')
      .eq('user_id', userId)
      .eq('clip_id', clipId)
      .eq('status', 'ready')
      .is('scheduled_for', null)
      .in('id', ids),
    admin
      .from('studio_variants')
      .select('scheduled_for')
      .eq('user_id', userId)
      .not('scheduled_for', 'is', null)
      .gte('scheduled_for', new Date(now.getTime() - 24 * 3600 * 1000).toISOString())
      .limit(5000),
  ]);
  const valid = new Set((rows ?? []).map((r) => r.id));
  const order = ids.filter((id) => valid.has(id));
  if (!order.length) return { ok: false, error: 'Esos vídeos ya no están para programar. Recarga la página.' };

  const slots = intervalSlots(date, startMin, everyMin, order.length);
  const problem = checkPlan({
    slots,
    taken: (taken ?? []).map((t) => new Date(t.scheduled_for as string).getTime()),
    dailyLimit: limit,
    now,
  });
  if (problem) return { ok: false, error: problem };

  let done = 0;
  for (let i = 0; i < order.length; i++) {
    const { data, error } = await admin
      .from('studio_variants')
      .update({ status: 'scheduled', scheduled_for: slots[i].toISOString() })
      .eq('id', order[i])
      .eq('user_id', userId)
      .eq('status', 'ready')
      .is('scheduled_for', null)
      .select('id');
    if (error) {
      console.error('scheduleProject', error.message);
      break;
    }
    done += data?.length ?? 0;
  }
  refresh(clipId);
  return done ? { ok: true, count: done } : { ok: false, error: 'No se ha podido programar. Prueba otra vez.' };
}

/** Quita la programación de lo que aún no ha salido, para cambiar el horario. */
export async function unscheduleProject(clipId: string): Promise<ActionResult> {
  const { userId } = await requireUser();
  if (!UUID.test(clipId)) return { ok: false, error: 'Proyecto no válido.' };
  const { data, error } = await createAdminClient()
    .from('studio_variants')
    .update({ status: 'ready', scheduled_for: null })
    .eq('user_id', userId)
    .eq('clip_id', clipId)
    .eq('status', 'scheduled')
    .gt('scheduled_for', new Date(Date.now() + 2 * 60000).toISOString())
    .select('id');
  if (error) return { ok: false, error: 'No se ha podido cambiar. Prueba otra vez.' };
  refresh(clipId);
  return { ok: true, count: data?.length ?? 0 };
}

export async function renameProject(clipId: string, raw: string): Promise<ActionResult> {
  const { supabase } = await requireUser();
  if (!UUID.test(clipId) || typeof raw !== 'string') return { ok: false, error: 'Nombre no válido.' };
  const { error } = await supabase.from('studio_clips').update({ title: cleanTitle(raw) }).eq('id', clipId);
  if (error) return { ok: false, error: 'No se ha podido guardar el nombre.' };
  refresh(clipId);
  return { ok: true };
}
