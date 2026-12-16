'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { cleanHandle, cleanTopics, validateProfile } from '@/lib/profile';

export async function saveProfile(input: {
  content_description: string;
  topics: string[];
  tone: string;
  audience: string;
  instagram_handle: string;
  about: string;
}): Promise<{ ok: true } | { ok: false; errors: string[] }> {
  const { supabase, userId } = await requireUser();
  const row = {
    content_description: String(input.content_description ?? '').trim(),
    topics: cleanTopics(input.topics),
    tone: String(input.tone ?? ''),
    audience: String(input.audience ?? '').trim().slice(0, 200) || null,
    instagram_handle: cleanHandle(input.instagram_handle),
    about: String(input.about ?? '').trim() || null,
  };
  const errors = validateProfile(row);
  if (input.instagram_handle?.trim() && !row.instagram_handle) errors.push('Ese usuario de Instagram no parece válido.');
  if (errors.length) return { ok: false, errors };

  // La fila existe desde la primera visita; por si acaso, se crea sin plan.
  await supabase.from('studio_profiles').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  const { error } = await supabase.from('studio_profiles').update(row).eq('user_id', userId);
  if (error) return { ok: false, errors: ['No se ha podido guardar. Prueba otra vez.'] };
  revalidatePath('/', 'layout');
  return { ok: true };
}
