'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';

type Kind = 'broll' | 'talking' | 'unknown';
const KINDS: Kind[] = ['broll', 'talking', 'unknown'];

/** Registra un clip ya subido al bucket y encola su análisis. */
export async function registerClip(input: { path: string; fileName: string; kind: Kind; ideaId?: string; takeOf?: string }) {
  const { supabase, userId } = await requireUser();
  if (!KINDS.includes(input.kind)) throw new Error('Tipo de clip inválido');
  if (!input.path.startsWith(`${userId}/`) || input.path.includes('..')) throw new Error('Ruta inválida');

  // Toma de un vídeo grabado a trozos: el montaje tiene que ser suyo (RLS).
  let takeOf: string | null = null;
  let takeKind: 'broll' | 'talking' = 'talking';
  if (input.takeOf) {
    const { data: m } = await supabase.from('studio_clips').select('id, kind, is_montage').eq('id', input.takeOf).maybeSingle();
    if (!m?.is_montage) throw new Error('No encuentro ese proyecto');
    takeOf = m.id;
    takeKind = m.kind === 'broll' ? 'broll' : 'talking';
  }

  // Grabación de una idea: tiene que ser suya (RLS). Es un vídeo hablando, salvo las de
  // «Hazlo como este» con formato de frase sobre un clip (content.kind = 'broll').
  let ideaId: string | null = null;
  let ideaKind: 'broll' | 'talking' = 'talking';
  if (input.ideaId && !takeOf) {
    const { data: idea } = await supabase.from('studio_ideas').select('id, content').eq('id', input.ideaId).maybeSingle();
    if (!idea) throw new Error('No encuentro esa idea');
    ideaId = idea.id;
    if ((idea.content as { kind?: string } | null)?.kind === 'broll') ideaKind = 'broll';
  }

  const { data: clip, error } = await supabase
    .from('studio_clips')
    .insert({
      user_id: userId,
      kind: takeOf ? takeKind : ideaId ? ideaKind : input.kind,
      take_of: takeOf,
      kind_source: 'user',
      idea_id: ideaId,
      storage_path: input.path,
      file_name: input.fileName.slice(0, 200),
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);

  const admin = createAdminClient();
  const job = await admin
    .from('studio_jobs')
    .insert({ user_id: userId, type: 'classify_clip', payload: { clip_id: clip.id } });
  if (job.error) throw new Error(job.error.message);
  if (ideaId) {
    await supabase.from('studio_ideas').update({ status: 'recorded' }).eq('id', ideaId);
    revalidatePath('/ideas');
  }
  return clip.id as string;
}

/** El usuario confirma si un clip dudoso es de fondo o hablando. */
export async function setClipKind(clipId: string, kind: 'broll' | 'talking') {
  const { supabase, userId } = await requireUser();
  if (kind !== 'broll' && kind !== 'talking') throw new Error('Tipo inválido');
  const { data: clip, error } = await supabase
    .from('studio_clips')
    .update({ kind, kind_source: 'user' })
    .eq('id', clipId)
    .select('id, transcript')
    .single();
  if (error) throw new Error(error.message);
  // Hablando sin transcripción: se la pedimos al worker para poder revisar subtítulos.
  if (kind === 'talking' && !clip.transcript) {
    const job = await createAdminClient()
      .from('studio_jobs')
      .insert({ user_id: userId, type: 'transcribe_clip', payload: { clip_id: clip.id } });
    if (job.error) throw new Error(job.error.message);
  }
  revalidatePath('/inicio');
}
