import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { localDate } from '@/lib/schedule';
import { currentTrends, trendSince, TREND_COLUMNS, type Trend } from '@/lib/trends';

/**
 * Tendencias vigentes del radar (últimos 14 días, no obsoletas), ya ordenadas.
 * Si la tabla falla o está vacía, devuelve [] y la app sigue con su lista fija.
 */
export async function loadTrends(supabase: SupabaseClient, now = new Date()): Promise<Trend[]> {
  const today = localDate(now);
  const { data, error } = await supabase
    .from('radar_tendencias')
    .select(TREND_COLUMNS)
    .gte('fecha', trendSince(today))
    .neq('estado', 'obsoleto')
    .order('fecha', { ascending: false })
    .limit(300);
  if (error) {
    console.error('radar_tendencias', error.message);
    return [];
  }
  return currentTrends((data ?? []) as unknown as Trend[], today);
}
