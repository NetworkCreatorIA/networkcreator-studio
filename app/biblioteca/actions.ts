'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';

type Kind = 'broll' | 'talking' | 'unknown';
const KINDS: Kind[] = ['broll', 'talking', 'unknown'];

/** Registra un clip ya subido al bucket y encola su análisis. */
export async function registerClip(input: { path: string; fileName: string; kind: Kind }) {
  const { supabase, userId } = await requireUser();
  if (!KINDS.includes(input.kind)) throw new Error('Tipo de clip inválido');
  if (!input.path.startsWith(`${userId}/`) || input.path.includes('..')) throw new Error('Ruta inválida');

  const { data: clip, error } = await supabase
    .from('studio_clips')
    .insert({
      user_id: userId,
      kind: input.kind,
      kind_source: 'user',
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
  return clip.id as string;
}

/** El usuario confirma si un clip dudoso es de fondo o hablando. */
export async function setClipKind(clipId: string, kind: 'broll' | 'talking') {
  const { supabase } = await requireUser();
  if (kind !== 'broll' && kind !== 'talking') throw new Error('Tipo inválido');
  const { error } = await supabase.from('studio_clips').update({ kind, kind_source: 'user' }).eq('id', clipId);
  if (error) throw new Error(error.message);
  revalidatePath('/biblioteca');
}
