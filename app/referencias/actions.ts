'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { analyzeReel, type RefMetrics, type RefFicha, type RefVersion } from '@/lib/ai/reference';
import { radarPrompt } from '@/lib/trends-db';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import { prepareScript } from '@/lib/animation';
import { REF_FRAMES, REFS_PER_DAY } from '@/lib/reference';

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const BUCKET = 'studio-clips';
const UUID = /^[0-9a-f-]{36}$/i;
const framePaths = (userId: string, id: string) => REF_FRAMES.map((_, i) => `${userId}/referencias/${id}/f${i}.jpg`);

async function profileOf(supabase: Awaited<ReturnType<typeof requireUser>>['supabase'], userId: string) {
  const { data } = await supabase
    .from('studio_profiles')
    .select('plan, content_description, topics, tone, audience, about')
    .eq('user_id', userId)
    .maybeSingle();
  return data;
}

/** Paso 1: el vídeo ya está subido a `${userId}/referencias/…` → se encola la medición. */
export async function createReference(input: { path: string; topic?: string }): Promise<Result<{ id: string }>> {
  try {
    const { supabase, userId } = await requireUser();
    const profile = await profileOf(supabase, userId);
    if (!profile || profile.plan === 'none') return { ok: false, error: 'Activa un plan para usar «Hazlo como este».' };
    if (!isProfileComplete(profile as ContentProfile)) return { ok: false, error: 'Completa antes tu perfil de contenido.' };
    const p = String(input.path ?? '');
    if (!p.startsWith(`${userId}/referencias/`) || p.includes('..')) return { ok: false, error: 'Ruta inválida' };
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await supabase.from('studio_references').select('id', { count: 'exact', head: true }).gte('created_at', since);
    if ((count ?? 0) >= REFS_PER_DAY) {
      await createAdminClient().storage.from(BUCKET).remove([p]);
      return { ok: false, error: `Por hoy ya has analizado ${REFS_PER_DAY} reels. Mañana más.` };
    }
    const topic = String(input.topic ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || null;
    const admin = createAdminClient();
    const { data, error } = await admin.from('studio_references').insert({ user_id: userId, topic, storage_path: p }).select('id').single();
    if (error) throw error;
    const job = await admin.from('studio_jobs').insert({ user_id: userId, type: 'analyze_reference', payload: { reference_id: data.id } });
    if (job.error) throw job.error;
    revalidatePath('/referencias');
    return { ok: true, id: data.id as string };
  } catch (e) {
    console.error('createReference', e);
    return { ok: false, error: 'No se ha podido empezar. Prueba otra vez.' };
  }
}

/**
 * Paso 2 (lo lanza la página cuando el worker ha medido el vídeo): la IA saca la
 * ficha y 3 versiones. Después se borran los fotogramas y la transcripción.
 */
export async function analyzeReference(id: string): Promise<Result> {
  if (!UUID.test(id)) return { ok: false, error: 'No encuentro ese reel.' };
  const { supabase, userId } = await requireUser();
  const admin = createAdminClient();
  // Se reclama una sola vez (o de nuevo si un análisis anterior se quedó colgado > 5 min).
  const stale = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { data: claimed } = await admin
    .from('studio_references')
    .update({ status: 'analyzing', progress: 85 })
    .eq('id', id)
    .eq('user_id', userId)
    .or(`status.eq.measured,and(status.eq.analyzing,updated_at.lt.${stale})`)
    .select('id, topic, metrics')
    .maybeSingle();
  if (!claimed) return { ok: true }; // ya lo está haciendo otra pestaña, o ya está
  try {
    const profile = await profileOf(supabase, userId);
    if (!profile || !isProfileComplete(profile as ContentProfile)) throw new Error('perfil incompleto');
    const frames: string[] = [];
    for (const p of framePaths(userId, id)) {
      const { data } = await admin.storage.from(BUCKET).download(p);
      if (!data) continue;
      const buf = Buffer.from(await data.arrayBuffer());
      if (buf.length > 1000 && buf.length < 400_000) frames.push(buf.toString('base64'));
    }
    if (!frames.length) throw new Error('sin fotogramas');
    const radar = await radarPrompt(supabase);
    const out = await analyzeReel({
      profile: profile as ContentProfile, topic: claimed.topic, metrics: claimed.metrics as RefMetrics, frames, trends: radar.text,
    });
    const { transcript: _drop, ...metrics } = (claimed.metrics ?? {}) as RefMetrics;
    void _drop;
    const { error } = await admin
      .from('studio_references')
      .update({ status: 'ready', progress: 100, ficha: out.ficha, versions: out.versiones, metrics, error: null })
      .eq('id', id);
    if (error) throw error;
    return { ok: true };
  } catch (e) {
    console.error('analyzeReference', e);
    const { transcript: _drop, ...metrics } = (claimed.metrics ?? {}) as RefMetrics;
    void _drop;
    await admin.from('studio_references')
      .update({ status: 'failed', metrics, error: 'No se ha podido sacar la estructura. Sube el reel otra vez.' })
      .eq('id', id);
    return { ok: false, error: 'No se ha podido sacar la estructura. Sube el reel otra vez.' };
  } finally {
    await admin.storage.from(BUCKET).remove(framePaths(userId, id));
    revalidatePath(`/referencias/${id}`);
  }
}

/** Paso 3: usar una de las 3 versiones → animación, idea para grabar con un clip, o idea para grabar hablando. */
export async function pickVersion(input: { id: string; index: number; mode: 'animar' | 'clip' | 'hablando' }): Promise<Result<{ href: string }>> {
  try {
    const { supabase, userId } = await requireUser();
    if (!UUID.test(input.id)) return { ok: false, error: 'No encuentro ese reel.' };
    const { data: ref } = await supabase.from('studio_references').select('id, topic, ficha, versions, metrics, status').eq('id', input.id).maybeSingle();
    if (!ref || ref.status !== 'ready') return { ok: false, error: 'Espera a que esté analizado.' };
    const ficha = ref.ficha as RefFicha;
    const versions = (ref.versions ?? []) as RefVersion[];
    const v = versions[input.index];
    if (!v) return { ok: false, error: 'No encuentro esa versión.' };
    const admin = createAdminClient();

    if (input.mode === 'animar') {
      const profile = await supabase.from('studio_profiles').select('plan, default_voice').eq('user_id', userId).maybeSingle();
      if (!profile.data || profile.data.plan === 'none') return { ok: false, error: 'Activa un plan.' };
      // Las 3 versiones pasan a ser los 3 guiones para elegir (la elegida, primero).
      const ordered = [v, ...versions.filter((_, i) => i !== input.index)];
      const speeches = ordered
        .map((s) => ({ titulo: s.titulo, lineas: prepareScript(s.lineas.join('\n')).lines }))
        .filter((s) => s.lineas.length >= 3);
      const { data, error } = await admin
        .from('studio_animations')
        .insert({
          user_id: userId, topic: (ref.topic || v.titulo).slice(0, 300),
          details: `Estructura de un reel de referencia: ${ficha.resumen}`.slice(0, 2000),
          speeches, voice: profile.data.default_voice ?? null,
        })
        .select('id')
        .single();
      if (error) throw error;
      return { ok: true, href: `/animaciones/${data.id}` };
    }

    // Grabar: se guarda como idea (con la estructura del reel) y se sube el clip desde Inicio.
    const kind = input.mode === 'clip' ? 'broll' : 'talking';
    const m = (ref.metrics ?? {}) as Partial<RefMetrics>;
    const { data, error } = await admin
      .from('studio_ideas')
      .insert({
        user_id: userId,
        title: v.titulo,
        hook: v.gancho,
        status: 'saved',
        content: {
          beats: v.lineas.filter((l) => l !== v.gancho), cta: v.cta, on_screen_text: v.texto_pantalla, shot: v.como_grabar,
          duration_s: m.duration_s ? Math.round(m.duration_s) : null, topic: ref.topic ?? '', format: ficha.gancho_tipo,
          kind,
          reference: {
            id: ref.id, formato: ficha.formato, gancho: `${ficha.gancho_tipo}: ${ficha.gancho_como}`, estructura: ficha.estructura,
            texto: ficha.texto_hay ? `${ficha.texto_posicion} · ${ficha.texto_estilo}` : 'sin texto en pantalla', ritmo: ficha.ritmo,
            cut_every_s: m.cut_every_s ?? null, duration_s: m.duration_s ?? null, posicion: ficha.texto_hay ? ficha.texto_posicion : null,
          },
        },
      })
      .select('id')
      .single();
    if (error) throw error;
    revalidatePath('/ideas');
    return { ok: true, href: `/inicio?idea=${data.id}` };
  } catch (e) {
    console.error('pickVersion', e);
    return { ok: false, error: 'No se ha podido preparar. Prueba otra vez.' };
  }
}

export async function deleteReference(id: string): Promise<Result> {
  const { supabase, userId } = await requireUser();
  if (!UUID.test(id)) return { ok: false, error: 'No encuentro ese reel.' };
  const { data: ref } = await supabase.from('studio_references').select('id, storage_path').eq('id', id).maybeSingle();
  if (!ref) return { ok: false, error: 'No encuentro ese reel.' };
  const admin = createAdminClient();
  await admin.storage.from(BUCKET).remove([...(ref.storage_path ? [ref.storage_path] : []), ...framePaths(userId, id)]);
  await admin.from('studio_references').delete().eq('id', id).eq('user_id', userId);
  revalidatePath('/referencias');
  return { ok: true };
}
