import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { localDate } from '@/lib/schedule';
import { currentPatterns, patternSince, PATTERN_COLUMNS, type Pattern } from '@/lib/patterns';

/**
 * Patrones de edición vigentes del radar (la tanda más reciente de cada formato,
 * últimos 14 días). Si la tabla falla o está vacía, [] y la app edita como siempre.
 */
export async function loadPatterns(supabase: SupabaseClient, now = new Date()): Promise<Pattern[]> {
  const today = localDate(now);
  const { data, error } = await supabase
    .from('radar_patrones_edicion')
    .select(PATTERN_COLUMNS)
    .gte('semana', patternSince(today))
    .order('semana', { ascending: false })
    .limit(500);
  if (error) {
    console.error('radar_patrones_edicion', error.message);
    return [];
  }
  return currentPatterns((data ?? []) as unknown as Pattern[], today);
}
