import 'server-only';
import { createAdminClient } from '@/utils/supabase/admin';
import { planAhead } from '@/lib/schedule';

/**
 * Programa solos los vídeos listos: los reparte por los próximos días según
 * su plan (10 o 20 al día). Se llama al abrir Inicio y Calendario, así que en
 * cuanto un proyecto termina de montarse ya está en el calendario.
 * Las variantes solo las escribe el servidor (cliente admin, filtrado por usuario).
 */
export async function scheduleAhead(userId: string, dailyLimit: number): Promise<number> {
  if (!(dailyLimit > 0)) return 0;
  const admin = createAdminClient();
  const now = new Date();
  const [{ data: ready }, { data: taken }] = await Promise.all([
    admin
      .from('studio_variants')
      .select('id, clip_id')
      .eq('user_id', userId)
      .eq('status', 'ready')
      .is('scheduled_for', null)
      .order('created_at', { ascending: true })
      .limit(500),
    admin
      .from('studio_variants')
      .select('scheduled_for')
      .eq('user_id', userId)
      .gte('scheduled_for', new Date(now.getTime() - 24 * 3600 * 1000).toISOString())
      .limit(5000),
  ]);
  if (!ready?.length) return 0;
  const plan = planAhead({
    ready,
    taken: (taken ?? []).map((t) => new Date(t.scheduled_for as string).getTime()),
    dailyLimit,
    now,
  });
  let done = 0;
  for (const { item, at } of plan) {
    // Solo si sigue lista y sin hora (otra pestaña puede haberla programado ya).
    const { data, error } = await admin
      .from('studio_variants')
      .update({ status: 'scheduled', scheduled_for: at.toISOString() })
      .eq('id', item.id)
      .eq('user_id', userId)
      .eq('status', 'ready')
      .is('scheduled_for', null)
      .select('id');
    if (error) {
      console.error('scheduleAhead', error.message);
      break;
    }
    done += data?.length ?? 0;
  }
  return done;
}
