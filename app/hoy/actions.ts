'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { daySlots, interleaveByClip, localDate, localToUtc } from '@/lib/schedule';

/** Programa para hoy las variantes listas, hasta el límite diario del plan. */
export async function scheduleToday(): Promise<{ ok: boolean; message: string }> {
  const { supabase, userId } = await requireUser();
  const { data: profile } = await supabase.from('studio_profiles').select('plan, daily_limit').eq('user_id', userId).maybeSingle();
  if (!profile || profile.plan === 'none' || !profile.daily_limit) return { ok: false, message: 'Activa un plan para programar.' };

  const now = new Date();
  const today = localDate(now);
  const dayStart = localToUtc(today, 0).toISOString();
  const dayEnd = localToUtc(today, 24 * 60).toISOString();

  const { count: already } = await supabase
    .from('studio_variants')
    .select('id', { count: 'exact', head: true })
    .gte('scheduled_for', dayStart)
    .lt('scheduled_for', dayEnd);
  const free = profile.daily_limit - (already ?? 0);
  if (free <= 0) return { ok: false, message: 'Hoy ya está completo.' };

  // Horas que quedan hoy (las pasadas no sirven).
  const slots = daySlots(today, profile.daily_limit).filter((s) => s.getTime() > now.getTime() + 5 * 60000);
  const { data: taken } = await supabase
    .from('studio_variants')
    .select('scheduled_for')
    .gte('scheduled_for', dayStart)
    .lt('scheduled_for', dayEnd);
  const takenSet = new Set((taken ?? []).map((t) => new Date(t.scheduled_for as string).getTime()));
  const open = slots.filter((s) => !takenSet.has(s.getTime())).slice(0, free);
  if (!open.length) return { ok: false, message: 'Ya no quedan horas hoy. Mañana se programa desde las 9:00.' };

  const { data: ready } = await supabase
    .from('studio_variants')
    .select('id, clip_id')
    .eq('status', 'ready')
    .is('scheduled_for', null)
    .order('created_at', { ascending: true })
    .limit(200);
  const pick = interleaveByClip(ready ?? [], open.length);
  if (!pick.length) return { ok: false, message: 'No hay variantes listas. Genera más en Variantes.' };

  const admin = createAdminClient();
  for (let i = 0; i < pick.length; i++) {
    const { error } = await admin
      .from('studio_variants')
      .update({ status: 'scheduled', scheduled_for: open[i].toISOString() })
      .eq('id', pick[i].id)
      .eq('user_id', userId)
      .eq('status', 'ready');
    if (error) return { ok: false, message: 'No se ha podido programar. Prueba otra vez.' };
  }
  revalidatePath('/hoy');
  return { ok: true, message: `${pick.length} vídeos programados para hoy.` };
}

export async function setAutopilot(on: boolean) {
  const { supabase, userId } = await requireUser();
  const { error } = await supabase.from('studio_profiles').update({ autopilot: Boolean(on) }).eq('user_id', userId);
  if (error) throw new Error(error.message);
  revalidatePath('/hoy');
}
