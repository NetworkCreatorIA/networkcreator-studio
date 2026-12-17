'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { generateIdeas } from '@/lib/ai/ideas';
import { loadTrends } from '@/lib/trends-db';
import { trendsForPrompt } from '@/lib/trends';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';

const IDEAS_PER_BATCH = 5;
const MAX_IDEAS_PER_DAY = 20; // tope de coste: 4 tandas al día

export async function requestIdeas(focus: string): Promise<{ ok: true; created: number } | { ok: false; error: string }> {
  try {
    const { supabase, userId } = await requireUser();
    const { data: profile } = await supabase
      .from('studio_profiles')
      .select('plan, content_description, topics, tone, audience, about')
      .eq('user_id', userId)
      .maybeSingle();
    if (!profile || profile.plan === 'none') return { ok: false, error: 'Activa un plan para pedir ideas.' };
    if (!isProfileComplete(profile as ContentProfile)) return { ok: false, error: 'Completa antes tu perfil de contenido.' };

    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await supabase.from('studio_ideas').select('id', { count: 'exact', head: true }).gte('created_at', since);
    if ((count ?? 0) + IDEAS_PER_BATCH > MAX_IDEAS_PER_DAY) {
      return { ok: false, error: 'Por hoy ya tienes bastantes ideas. Graba unas cuantas y mañana te damos más.' };
    }

    // Para no repetir: los últimos ganchos que le hemos dado.
    const [{ data: recent }, trends] = await Promise.all([
      supabase.from('studio_ideas').select('hook').order('created_at', { ascending: false }).limit(30),
      loadTrends(supabase), // radar: tendencias vigentes, primero
    ]);

    const ideas = await generateIdeas({
      profile: profile as ContentProfile,
      count: IDEAS_PER_BATCH,
      focus: focus.trim().slice(0, 200) || undefined,
      avoid: (recent ?? []).map((r) => r.hook),
      trends: trendsForPrompt(trends) || undefined,
    });

    const rows = ideas.map((i) => ({
      user_id: userId,
      title: i.title.trim().slice(0, 120),
      hook: i.hook,
      content: {
        beats: i.beats, cta: i.cta, on_screen_text: i.on_screen_text, shot: i.shot,
        duration_s: i.duration_s, topic: i.topic, format: i.format,
      },
    }));
    const { error } = await createAdminClient().from('studio_ideas').insert(rows);
    if (error) throw new Error(error.message);
    revalidatePath('/ideas');
    return { ok: true, created: rows.length };
  } catch (e) {
    console.error('requestIdeas', e);
    return { ok: false, error: 'No se han podido generar ideas. Prueba otra vez.' };
  }
}

export async function setIdeaStatus(id: string, status: 'new' | 'saved' | 'discarded') {
  const { supabase } = await requireUser();
  if (!['new', 'saved', 'discarded'].includes(status)) throw new Error('Estado inválido');
  const { error } = await supabase.from('studio_ideas').update({ status }).eq('id', id);
  if (error) throw new Error(error.message);
  revalidatePath('/ideas');
}
