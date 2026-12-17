'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';

type Result = { ok: true } | { ok: false; error: string };

/** Desconectar Instagram: se borra el token. Lo programado se queda en el calendario (para subirlo a mano). */
export async function disconnectInstagram(): Promise<Result> {
  try {
    const { userId } = await requireUser();
    const { error } = await createAdminClient().from('studio_instagram').delete().eq('user_id', userId);
    if (error) throw error;
    revalidatePath('/perfil');
    revalidatePath('/calendario');
    return { ok: true };
  } catch (e) {
    console.error('disconnectInstagram', e);
    return { ok: false, error: 'No se ha podido desconectar. Prueba otra vez.' };
  }
}

/** Subir solos los programados (true) o solo verlos en el calendario y subirlos a mano (false). */
export async function setAutoPublish(on: boolean): Promise<Result> {
  try {
    const { userId } = await requireUser();
    const { error } = await createAdminClient().from('studio_instagram').update({ auto_publish: on, updated_at: new Date().toISOString() }).eq('user_id', userId);
    if (error) throw error;
    revalidatePath('/perfil');
    revalidatePath('/calendario');
    return { ok: true };
  } catch (e) {
    console.error('setAutoPublish', e);
    return { ok: false, error: 'No se ha podido guardar. Prueba otra vez.' };
  }
}

/** Reintentar la subida de un vídeo que falló (ya, sin esperar). */
export async function retryInstagram(input: { kind: 'variant' | 'animation'; id: string }): Promise<Result> {
  try {
    const { supabase, userId } = await requireUser();
    if (!/^[0-9a-f-]{36}$/i.test(input.id)) return { ok: false, error: 'Vídeo no válido.' };
    const table = input.kind === 'animation' ? 'studio_animations' : 'studio_variants';
    const { data: row } = await supabase.from(table).select('id, status, ig_status').eq('id', input.id).maybeSingle();
    if (!row || row.status !== 'scheduled' || row.ig_status !== 'failed') return { ok: false, error: 'Este vídeo no está pendiente de subir.' };
    const { data: ig } = await supabase.from('studio_instagram').select('status').eq('user_id', userId).maybeSingle();
    if (!ig) return { ok: false, error: 'Conecta antes tu Instagram en el perfil.' };
    const { error } = await createAdminClient()
      .from(table)
      .update({ ig_status: 'retry', ig_retry_at: new Date().toISOString(), ig_attempts: 0, ig_error: null })
      .eq('id', input.id)
      .eq('user_id', userId)
      .eq('ig_status', 'failed');
    if (error) throw error;
    revalidatePath('/calendario');
    return { ok: true };
  } catch (e) {
    console.error('retryInstagram', e);
    return { ok: false, error: 'No se ha podido reintentar. Prueba otra vez.' };
  }
}
