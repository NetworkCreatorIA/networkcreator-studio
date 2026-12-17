'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { addDays, checkPlan, intervalSlots, localDate, INTERVALS } from '@/lib/schedule';
import { cleanTitle } from '@/lib/project';
import { takenSlots } from '@/lib/schedule-db';
import { cleanPhrase, parseStyle, isAccent, isFont, isInk, isPosition, type AccentKey, type FontKey, type InkKey, type PositionKey } from '@/lib/look';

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
  const [{ data: rows }, taken] = await Promise.all([
    admin
      .from('studio_variants')
      .select('id')
      .eq('user_id', userId)
      .eq('clip_id', clipId)
      .eq('status', 'ready')
      .is('scheduled_for', null)
      .in('id', ids),
    takenSlots(admin, userId, new Date(now.getTime() - 24 * 3600 * 1000)),
  ]);
  const valid = new Set((rows ?? []).map((r) => r.id));
  const order = ids.filter((id) => valid.has(id));
  if (!order.length) return { ok: false, error: 'Esos vídeos ya no están para programar. Recarga la página.' };

  const slots = intervalSlots(date, startMin, everyMin, order.length);
  const problem = checkPlan({
    slots,
    taken,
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

export type EditInput = {
  variantId: string;
  phrase: string;
  accent: AccentKey;
  ink: InkKey;
  /** null: no se toca la letra del vídeo. */
  font: FontKey | null;
  /**
   * Solo clips de fondo y solo este vídeo (cada clip tiene su mejor sitio).
   * 'auto': que la elija el worker donde mejor se lee; null: no se toca.
   */
  position: PositionKey | 'auto' | null;
  /**
   * A qué otros vídeos del proyecto (listos y sin programar) se copia el cambio:
   * [] = solo este. Se copian letra y colores; la frase, solo con copyPhrase.
   */
  others: string[];
  /** Copiar también la frase (y su palabra destacada) a esos vídeos. */
  copyPhrase: boolean;
  /** Guardar letra y colores como "Mi estilo" para los proyectos nuevos. */
  saveStyle: boolean;
};

/**
 * Edición básica de un vídeo: su frase y los colores del texto. Se vuelve a
 * montar (y, si lo pide, los demás del proyecto con los mismos colores).
 * Solo vídeos listos y sin programar: lo programado se cambia antes de horario.
 */
export async function editVariant(input: EditInput): Promise<ActionResult> {
  const { supabase, userId } = await requireUser();
  const phrase = cleanPhrase(input.phrase);
  if (!UUID.test(input.variantId)) return { ok: false, error: 'Vídeo no válido.' };
  if (!isAccent(input.accent) || !isInk(input.ink)) return { ok: false, error: 'Elige un color de la lista.' };
  if ((input.font !== null && !isFont(input.font)) || (input.position !== null && input.position !== 'auto' && !isPosition(input.position))) {
    return { ok: false, error: 'Elige una letra y una posición de la lista.' };
  }
  if (phrase.length < 3) return { ok: false, error: 'Escribe la frase del vídeo (mínimo 3 letras).' };

  const admin = createAdminClient();
  const { data: v } = await admin
    .from('studio_variants')
    .select('id, clip_id, params, status, scheduled_for')
    .eq('id', input.variantId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!v) return { ok: false, error: 'No encuentro ese vídeo.' };
  if (v.status !== 'ready' || v.scheduled_for) {
    return { ok: false, error: v.scheduled_for ? 'Este vídeo ya está programado: quita antes la programación.' : 'Este vídeo aún se está montando.' };
  }

  // Estilo que se comparte: colores, y la letra solo si la eligió. La posición no:
  // es de este vídeo, porque el mejor sitio depende de lo que se ve en cada clip.
  const colors = {
    accent: input.accent,
    ink: input.ink,
    ...(input.font ? { font: input.font } : {}),
  };
  const p = { ...((v.params ?? {}) as Record<string, unknown>) };
  if (input.position === 'auto') delete p.position;
  else if (input.position) p.position = input.position;
  // La palabra destacada se mantiene si sigue en la frase; si no, la elige el worker.
  const keep = typeof p.keyword === 'string' && p.keyword.trim().length > 0
    && phrase.toLocaleLowerCase('es').includes(p.keyword.trim().toLocaleLowerCase('es'));
  const mine = { ...p, ...colors, phrase, keyword: keep ? p.keyword : null, edited: true };

  const ids = [v.id];
  const { error: e1 } = await admin.from('studio_variants').update({ params: mine, status: 'queued' }).eq('id', v.id).eq('user_id', userId).eq('status', 'ready');
  if (e1) return { ok: false, error: 'No se ha podido guardar. Prueba otra vez.' };

  const otherIds = [...new Set((Array.isArray(input.others) ? input.others : []).filter((x) => typeof x === 'string' && UUID.test(x) && x !== v.id))].slice(0, 40);
  if (otherIds.length) {
    // Solo vídeos de este proyecto, listos y sin programar (el resto se ignora).
    const { data: others } = await admin
      .from('studio_variants')
      .select('id, params')
      .eq('user_id', userId)
      .eq('clip_id', v.clip_id)
      .eq('status', 'ready')
      .is('scheduled_for', null)
      .in('id', otherIds);
    const text = input.copyPhrase ? { phrase, keyword: mine.keyword, edited: true } : {};
    for (const o of others ?? []) {
      const { data } = await admin
        .from('studio_variants')
        .update({ params: { ...((o.params ?? {}) as Record<string, unknown>), ...colors, ...text }, status: 'queued' })
        .eq('id', o.id)
        .eq('user_id', userId)
        .eq('status', 'ready')
        .select('id');
      if (data?.length) ids.push(o.id);
    }
  }

  const { error: e2 } = await admin
    .from('studio_jobs')
    .insert(ids.map((id) => ({ user_id: userId, type: 'render_variant', payload: { variant_id: id } })));
  if (e2) {
    // Sin trabajo no se montaría nunca: lo dejamos como estaba.
    await admin.from('studio_variants').update({ status: 'ready' }).in('id', ids).eq('user_id', userId).eq('status', 'queued');
    return { ok: false, error: 'No se ha podido volver a montar. Prueba otra vez.' };
  }

  if (input.saveStyle) {
    // Se suma a lo que ya tenía (si hoy no tocó la letra, se queda la de antes).
    const { data: prof } = await supabase.from('studio_profiles').select('style').eq('user_id', userId).maybeSingle();
    await supabase.from('studio_profiles').update({ style: { ...parseStyle(prof?.style), ...colors } }).eq('user_id', userId);
  }
  refresh(v.clip_id);
  return { ok: true, count: ids.length };
}
