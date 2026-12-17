'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { generateSpeeches, planAnimation } from '@/lib/ai/animation';
import { loadTrends } from '@/lib/trends-db';
import { trendsForPrompt } from '@/lib/trends';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import { isFreeVoice, isOwnVoice, voiceById, OWN_PREFIX, type Gender } from '@/lib/voices';
import { prepareScript, firstVariant, animVariants, scriptFor, MAX_WORDS, type ScenePlan, type AnimVariant } from '@/lib/animation';

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const DRAFTS_PER_DAY = 15; // cada tanda de guiones es una llamada a la IA
const VIDEOS_PER_DAY = 40; // vídeos animados que se renderizan al día (1 + 10 + otras versiones…)

async function profileOf(supabase: Awaited<ReturnType<typeof requireUser>>['supabase'], userId: string) {
  const { data } = await supabase
    .from('studio_profiles')
    .select('plan, daily_limit, default_voice, content_description, topics, tone, audience, about')
    .eq('user_id', userId)
    .maybeSingle();
  return data;
}

async function since24h(supabase: Awaited<ReturnType<typeof requireUser>>['supabase'], filter: 'drafts' | 'videos') {
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  let q = supabase.from('studio_animations').select('id', { count: 'exact', head: true }).gte('created_at', since);
  if (filter === 'drafts') q = q.is('parent_id', null);
  else q = q.neq('status', 'guiones');
  const { count } = await q;
  return count ?? 0;
}

/** Paso 1: tema → 3 guiones para elegir y editar. */
export async function createAnimation(input: { topic: string; details?: string; ideaId?: string | null }): Promise<Result<{ id: string }>> {
  try {
    const { supabase, userId } = await requireUser();
    const profile = await profileOf(supabase, userId);
    if (!profile || profile.plan === 'none') return { ok: false, error: 'Activa un plan para crear vídeos animados.' };
    if (!isProfileComplete(profile as ContentProfile)) return { ok: false, error: 'Completa antes tu perfil de contenido.' };
    const topic = String(input.topic ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (topic.length < 3) return { ok: false, error: 'Escribe de qué va el vídeo.' };
    const details = String(input.details ?? '').trim().slice(0, 2000) || null;
    if ((await since24h(supabase, 'drafts')) >= DRAFTS_PER_DAY) return { ok: false, error: 'Por hoy ya has pedido muchos guiones. Mañana más.' };

    const trends = await loadTrends(supabase);
    const speeches = await generateSpeeches({ profile: profile as ContentProfile, topic, details: details ?? undefined, trends: trendsForPrompt(trends) || undefined });
    if (!speeches.length) return { ok: false, error: 'No han salido guiones. Prueba a contarlo de otra forma.' };
    const ideaId = input.ideaId && /^[0-9a-f-]{36}$/i.test(input.ideaId) ? input.ideaId : null;
    const { data, error } = await createAdminClient()
      .from('studio_animations')
      .insert({ user_id: userId, topic, details, idea_id: ideaId, speeches, voice: profile.default_voice ?? null })
      .select('id')
      .single();
    if (error) throw error;
    revalidatePath('/animaciones');
    return { ok: true, id: data.id as string };
  } catch (e) {
    console.error('createAnimation', e);
    return { ok: false, error: 'No se han podido escribir los guiones. Prueba otra vez.' };
  }
}

/** «Otros 3»: guiones nuevos, sin repetir ganchos. */
export async function moreSpeeches(id: string): Promise<Result> {
  try {
    const { supabase, userId } = await requireUser();
    const { data: an } = await supabase.from('studio_animations').select('id, topic, details, speeches, status').eq('id', id).maybeSingle();
    if (!an || an.status !== 'guiones') return { ok: false, error: 'Este vídeo ya está en marcha.' };
    if ((await since24h(supabase, 'drafts')) >= DRAFTS_PER_DAY) return { ok: false, error: 'Por hoy ya has pedido muchos guiones. Mañana más.' };
    const profile = await profileOf(supabase, userId);
    const avoid = ((an.speeches ?? []) as { lineas: string[] }[]).map((s) => s.lineas?.[0]).filter(Boolean) as string[];
    const speeches = await generateSpeeches({
      profile: profile as ContentProfile, topic: an.topic, details: an.details ?? undefined, avoid,
      trends: trendsForPrompt(await loadTrends(supabase)) || undefined,
    });
    if (!speeches.length) return { ok: false, error: 'No han salido guiones nuevos. Prueba otra vez.' };
    const { error } = await createAdminClient().from('studio_animations').update({ speeches }).eq('id', id).eq('user_id', userId);
    if (error) throw error;
    revalidatePath(`/animaciones/${id}`);
    return { ok: true };
  } catch (e) {
    console.error('moreSpeeches', e);
    return { ok: false, error: 'No se han podido escribir más guiones.' };
  }
}

async function checkVoice(supabase: Awaited<ReturnType<typeof requireUser>>['supabase'], voice: string) {
  const v: unknown = String(voice ?? '');
  const s = String(v);
  if (isFreeVoice(v)) return true;
  if (!isOwnVoice(v)) return false;
  const { data } = await supabase.from('studio_voices').select('status').eq('id', s.slice(OWN_PREFIX.length)).maybeSingle();
  return data?.status === 'ready';
}

async function enqueue(userId: string, ids: string[]) {
  const { error } = await createAdminClient()
    .from('studio_jobs')
    .insert(ids.map((id) => ({ user_id: userId, type: 'render_animation', payload: { animation_id: id } })));
  if (error) throw error;
}

/** Paso 2: el usuario aprueba su guion (editado) y la voz → plan de escenas y primera versión. */
export async function approveScript(input: { id: string; text: string; voice: string }): Promise<Result> {
  try {
    const { supabase, userId } = await requireUser();
    const { data: an } = await supabase.from('studio_animations').select('id, status').eq('id', input.id).maybeSingle();
    if (!an || an.status !== 'guiones') return { ok: false, error: 'Este vídeo ya está en marcha.' };
    if (!(await checkVoice(supabase, input.voice))) return { ok: false, error: 'Elige una voz.' };
    const prepared = prepareScript(input.text);
    if (prepared.lines.length < 3) return { ok: false, error: 'El guion es demasiado corto: al menos 3 frases.' };
    if (prepared.words > MAX_WORDS + 40) return { ok: false, error: `Son ${prepared.words} palabras: recórtalo (máximo ~${MAX_WORDS}).` };
    if ((await since24h(supabase, 'videos')) >= VIDEOS_PER_DAY) return { ok: false, error: 'Por hoy ya has hecho muchos vídeos animados.' };
    const plan = await planAnimation(prepared.lines);
    const { error } = await createAdminClient()
      .from('studio_animations')
      .update({ script: prepared.lines, plan, voice: input.voice, speed: 1.05, variant: firstVariant(input.voice), status: 'queued' })
      .eq('id', input.id)
      .eq('user_id', userId);
    if (error) throw error;
    await enqueue(userId, [input.id]);
    revalidatePath(`/animaciones/${input.id}`);
    return { ok: true };
  } catch (e) {
    console.error('approveScript', e);
    return { ok: false, error: 'No se ha podido preparar el vídeo. Prueba otra vez.' };
  }
}

type Root = { id: string; topic: string; details: string | null; speeches: unknown; script: string[]; plan: ScenePlan; voice: string; status: string; parent_id: string | null };

async function rootOf(supabase: Awaited<ReturnType<typeof requireUser>>['supabase'], id: string) {
  const { data } = await supabase
    .from('studio_animations')
    .select('id, topic, details, speeches, script, plan, voice, status, parent_id')
    .eq('id', id)
    .maybeSingle();
  return data as Root | null;
}

/** «Generar las 10»: mismo guion, 10 vídeos distintos (gancho, voz, música, paleta, subtítulos, final). */
export async function generateTen(id: string): Promise<Result> {
  try {
    const { supabase, userId } = await requireUser();
    const an = await rootOf(supabase, id);
    if (!an || an.parent_id || an.status !== 'ready') return { ok: false, error: 'Espera a que la primera versión esté lista.' };
    const { count } = await supabase.from('studio_animations').select('id', { count: 'exact', head: true }).eq('parent_id', id);
    if ((count ?? 0) > 0) return { ok: false, error: 'Las 10 de este vídeo ya están hechas o en marcha.' };
    if ((await since24h(supabase, 'videos')) + 10 > VIDEOS_PER_DAY) return { ok: false, error: 'Por hoy ya has hecho muchos vídeos animados.' };
    // Voz: la suya en las 10 si es su voz clonada; si no, se rotan las 3 del mismo género (Kit 03 §8).
    const own = isOwnVoice(an.voice);
    const gender: Gender | null = voiceById(an.voice)?.gender ?? null;
    const variants: AnimVariant[] = animVariants(10, { voice: own ? an.voice : null, gender, hooks: an.plan?.ganchos?.length ?? 0 });
    const rows = variants.map((v) => ({
      user_id: userId, parent_id: id, topic: an.topic, details: an.details, speeches: [],
      script: scriptFor(an.script, an.plan, v), plan: an.plan, voice: v.voz, speed: v.velocidad, variant: v, status: 'queued',
    }));
    const { data, error } = await createAdminClient().from('studio_animations').insert(rows).select('id');
    if (error) throw error;
    await enqueue(userId, (data ?? []).map((r) => r.id as string));
    revalidatePath(`/animaciones/${id}`);
    return { ok: true };
  } catch (e) {
    console.error('generateTen', e);
    return { ok: false, error: 'No se han podido encargar las 10.' };
  }
}

/** «Otra versión»: el mismo guion con otro plan de escenas y otro aspecto. */
export async function anotherVersion(id: string): Promise<Result<{ id: string }>> {
  try {
    const { supabase, userId } = await requireUser();
    const an = await rootOf(supabase, id);
    if (!an || an.parent_id || !an.script?.length) return { ok: false, error: 'No se encuentra el vídeo.' };
    if ((await since24h(supabase, 'videos')) >= VIDEOS_PER_DAY) return { ok: false, error: 'Por hoy ya has hecho muchos vídeos animados.' };
    const { count } = await supabase.from('studio_animations').select('id', { count: 'exact', head: true }).is('parent_id', null).eq('topic', an.topic);
    const plan = await planAnimation(an.script);
    const pick = animVariants(10, { voice: an.voice })[(count ?? 1) % 10];
    const variant: AnimVariant = { ...pick, gancho: 0, voz: an.voice };
    const { data, error } = await createAdminClient()
      .from('studio_animations')
      .insert({ user_id: userId, topic: an.topic, details: an.details, speeches: an.speeches, script: an.script, plan, voice: an.voice, speed: variant.velocidad, variant, status: 'queued' })
      .select('id')
      .single();
    if (error) throw error;
    await enqueue(userId, [data.id as string]);
    revalidatePath('/animaciones');
    return { ok: true, id: data.id as string };
  } catch (e) {
    console.error('anotherVersion', e);
    return { ok: false, error: 'No se ha podido hacer otra versión.' };
  }
}

/** Aprobar o descartar una variante (las aprobadas son las que luego se programan). */
export async function setAnimationStatus(id: string, status: 'approved' | 'discarded' | 'ready') {
  const { supabase, userId } = await requireUser();
  if (!['approved', 'discarded', 'ready'].includes(status)) throw new Error('Estado inválido');
  const { data } = await supabase.from('studio_animations').select('status, parent_id').eq('id', id).maybeSingle();
  if (!data || !['ready', 'approved', 'discarded'].includes(data.status)) throw new Error('Todavía no está listo');
  const { error } = await createAdminClient().from('studio_animations').update({ status }).eq('id', id).eq('user_id', userId);
  if (error) throw error;
  revalidatePath(`/animaciones/${data.parent_id ?? id}`);
}
