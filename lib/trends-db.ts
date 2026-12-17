import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { localDate } from '@/lib/schedule';
import { currentTrends, trendSince, trendsForPrompt, TREND_COLUMNS, type Trend } from '@/lib/trends';
import { knowledgeForPrompt, type Knowledge } from '@/lib/knowledge';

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

/** Conocimiento del radar más reciente (radar_conocimiento). null si no hay o falla. */
export async function loadKnowledge(supabase: SupabaseClient): Promise<Knowledge | null> {
  const { data, error } = await supabase.from('radar_conocimiento').select('fecha, texto').order('fecha', { ascending: false }).limit(1).maybeSingle();
  if (error) {
    console.error('radar_conocimiento', error.message);
    return null;
  }
  return (data as Knowledge | null) ?? null;
}

/** Tendencias + conocimiento del radar, listos para el prompt de la IA. */
export async function radarPrompt(supabase: SupabaseClient, now = new Date()): Promise<{ trends: Trend[]; text: string | undefined }> {
  const [trends, k] = await Promise.all([loadTrends(supabase, now), loadKnowledge(supabase)]);
  const text = [knowledgeForPrompt(k, localDate(now)), trendsForPrompt(trends)].filter(Boolean).join('\n\n');
  return { trends, text: text || undefined };
}
