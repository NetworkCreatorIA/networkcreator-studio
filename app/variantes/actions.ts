'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { generatePhrases, TREND_FORMATS } from '@/lib/ai/phrases';
import { planVariants, COLORS, MUSIC_STYLES, PACES, SUB_STYLES, type Color, type MusicStyle, type Pace, type SubStyle } from '@/lib/variants';
import { VARIANTS_PER_CLIP } from '@/lib/plan';

export type GenerateInput = {
  clipId: string;
  niche: string;
  description: string;
  formats: string[];
  colors: Color[];
  music: MusicStyle[];
  paces: Pace[];
  subs: SubStyle[];
  talkingMusic: boolean;
};

export type GenerateResult = { ok: true; created: number } | { ok: false; error: string };

const only = <T,>(xs: unknown, all: readonly T[]) => (Array.isArray(xs) ? xs.filter((x): x is T => all.includes(x as T)) : []);

export async function generateVariants(input: GenerateInput): Promise<GenerateResult> {
  try {
    const { supabase, userId } = await requireUser();

    const { data: profile } = await supabase
      .from('studio_profiles')
      .select('plan, daily_limit')
      .eq('user_id', userId)
      .maybeSingle();
    if (!profile || profile.plan === 'none' || !profile.daily_limit) {
      return { ok: false, error: 'Activa un plan para generar variantes.' };
    }

    const { data: clip } = await supabase
      .from('studio_clips')
      .select('id, kind, status, file_name')
      .eq('id', input.clipId)
      .maybeSingle();
    if (!clip) return { ok: false, error: 'No encuentro ese clip.' };
    if (clip.status !== 'ready') return { ok: false, error: 'El clip aún se está analizando.' };
    if (clip.kind !== 'broll' && clip.kind !== 'talking') {
      return { ok: false, error: 'Dinos primero si el clip es de fondo o hablando.' };
    }

    // Tope de coste: como mucho 2 días de vídeos generados en 24 h.
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count: recent } = await supabase
      .from('studio_variants')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', since);
    if ((recent ?? 0) + VARIANTS_PER_CLIP > profile.daily_limit * 2) {
      return { ok: false, error: 'Has llegado al máximo de variantes por hoy. Mañana más.' };
    }

    const niche = input.niche.trim().slice(0, 120);
    if (!niche) return { ok: false, error: 'Dinos de qué va tu cuenta (nicho).' };
    await supabase.from('studio_profiles').update({ niche }).eq('user_id', userId);

    const kind = clip.kind as 'broll' | 'talking';
    const plan = planVariants({
      kind,
      count: VARIANTS_PER_CLIP,
      colors: only(input.colors, COLORS),
      music: only(input.music, MUSIC_STYLES),
      paces: only(input.paces, PACES),
      subs: only(input.subs, SUB_STYLES),
      talkingMusic: Boolean(input.talkingMusic),
    });

    const formats = only(input.formats, TREND_FORMATS as readonly string[]);
    const ai = await generatePhrases({
      niche,
      clipDescription: input.description.trim().slice(0, 300) || clip.file_name || 'clip',
      formats: formats.length ? formats : [...TREND_FORMATS],
      count: kind === 'broll' ? VARIANTS_PER_CLIP : 1,
      talking: kind === 'talking',
    });

    const rows = plan.map((v) => {
      const phrase = v.phraseIndex === null ? null : ai.phrases[v.phraseIndex % ai.phrases.length];
      return {
        user_id: userId,
        clip_id: clip.id,
        params: { color: v.color, music: v.music, pace: v.pace, subs: v.subs, phrase: phrase?.text ?? null, format: phrase?.format ?? null },
        caption: ai.title,
        hashtags: ai.hashtags, // siempre 5
        status: 'queued',
      };
    });

    // Variantes y trabajos solo los escribe el servidor.
    const admin = createAdminClient();
    const { data: created, error } = await admin.from('studio_variants').insert(rows).select('id');
    if (error) throw new Error(error.message);
    const jobs = created.map((v) => ({ user_id: userId, type: 'render_variant', payload: { variant_id: v.id } }));
    const jobErr = (await admin.from('studio_jobs').insert(jobs)).error;
    if (jobErr) throw new Error(jobErr.message);

    revalidatePath('/variantes');
    revalidatePath('/hoy');
    return { ok: true, created: created.length };
  } catch (e) {
    console.error('generateVariants', e);
    return { ok: false, error: 'No se han podido generar las variantes. Prueba otra vez.' };
  }
}
