'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { isFreeVoice, isOwnVoice, cleanLines, TEST_MAX_CHARS, CLONE_CONSENT, OWN_PREFIX } from '@/lib/voices';

const TESTS_PER_DAY = 20;

/** La voz que sale por defecto en los vídeos animados. */
export async function setDefaultVoice(voice: string) {
  const { supabase, userId } = await requireUser();
  if (!isFreeVoice(voice) && !isOwnVoice(voice)) throw new Error('Voz inválida');
  if (isOwnVoice(voice)) {
    const { data } = await supabase.from('studio_voices').select('status').eq('id', voice.slice(OWN_PREFIX.length)).maybeSingle();
    if (data?.status !== 'ready') throw new Error('Tu voz todavía no está lista');
  }
  const { error } = await supabase.from('studio_profiles').update({ default_voice: voice }).eq('user_id', userId);
  if (error) throw error;
  revalidatePath('/voces');
}

/** «Pruébala con tu texto»: genera la voz en el servidor (la misma que irá en los vídeos). */
export async function testVoice(input: { voice: string; text: string }) {
  const { supabase, userId } = await requireUser();
  if (!isFreeVoice(input.voice) && !isOwnVoice(input.voice)) throw new Error('Voz inválida');
  const text = String(input.text ?? '').slice(0, TEST_MAX_CHARS);
  // Una frase por punto, como en los vídeos.
  const lines = cleanLines(text.replace(/([.?!:])\s+/g, '$1\n'));
  if (!lines.length) throw new Error('Escribe una frase');
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await supabase
    .from('studio_voiceovers')
    .select('id', { count: 'exact', head: true })
    .eq('purpose', 'prueba')
    .gte('created_at', since);
  if ((count ?? 0) >= TESTS_PER_DAY) throw new Error(`Máximo ${TESTS_PER_DAY} pruebas al día`);

  const admin = createAdminClient();
  const { data: vo, error } = await admin
    .from('studio_voiceovers')
    .insert({ user_id: userId, voice: input.voice, lines, purpose: 'prueba' })
    .select('id')
    .single();
  if (error) throw error;
  const jobErr = (await admin.from('studio_jobs').insert({ user_id: userId, type: 'voiceover', payload: { voiceover_id: vo.id } })).error;
  if (jobErr) throw jobErr;
  revalidatePath('/voces');
  return { id: vo.id as string };
}

/** «Mi propia voz»: la grabación ya está subida; se registra con el permiso y se encola el clonado. */
export async function registerOwnVoice(input: { path: string; name: string; consent: boolean }) {
  const { supabase, userId } = await requireUser();
  if (process.env.STUDIO_PREMIUM_VOICES !== 'on') throw new Error('Las voces propias todavía no están activadas');
  if (input.consent !== true) throw new Error('Tienes que confirmar que es tu voz');
  if (!input.path.startsWith(`${userId}/voz-propia/`) || input.path.includes('..')) throw new Error('Ruta inválida');
  const { data: p } = await supabase.from('studio_profiles').select('plan').eq('user_id', userId).maybeSingle();
  if (p?.plan !== 'pro') throw new Error('«Mi propia voz» es del plan Pro');
  const name = String(input.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Mi voz';

  const admin = createAdminClient();
  const { data: v, error } = await admin
    .from('studio_voices')
    .insert({ user_id: userId, name, sample_path: input.path, consent_text: CLONE_CONSENT, consented_at: new Date().toISOString() })
    .select('id')
    .single();
  if (error) throw error;
  const jobErr = (await admin.from('studio_jobs').insert({ user_id: userId, type: 'clone_voice', payload: { voice_id: v.id } })).error;
  if (jobErr) throw jobErr;
  revalidatePath('/voces');
}
