import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Horas ya ocupadas en la cuenta (ms), de los dos tipos de vídeo: los de clip
 * (studio_variants) y los animados (studio_animations). El margen entre vídeos y el
 * límite diario cuentan los dos juntos.
 */
export async function takenSlots(client: SupabaseClient, userId: string, since: Date): Promise<number[]> {
  const iso = since.toISOString();
  const [{ data: v }, { data: a }] = await Promise.all([
    client.from('studio_variants').select('scheduled_for').eq('user_id', userId).not('scheduled_for', 'is', null).gte('scheduled_for', iso).limit(5000),
    client.from('studio_animations').select('scheduled_for').eq('user_id', userId).not('scheduled_for', 'is', null).gte('scheduled_for', iso).limit(5000),
  ]);
  return [...(v ?? []), ...(a ?? [])].map((r) => new Date(r.scheduled_for as string).getTime());
}
