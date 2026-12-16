'use server';

import { revalidatePath } from 'next/cache';
import { randomUUID } from 'node:crypto';
import { requireAdmin } from '@/utils/admin';
import { createAdminClient } from '@/utils/supabase/admin';
import { applyToUser } from '@/utils/billing';
import { validateTrack } from '@/lib/admin';
import { MIN_PASSWORD } from '@/lib/auth';
import { MUSIC_STYLES } from '@/lib/variants';

const MUSIC = 'studio-music';
type Result = { ok: true } | { error: string };

/** Paso 1 de la subida: URL firmada para que el navegador suba directo a Storage. */
export async function prepareTrackUpload(input: { style: string; title: string; contentType: string; size: number }) {
  await requireAdmin();
  const v = validateTrack(input);
  if ('error' in v) return v;
  const path = `${input.style}/${randomUUID()}.${v.ext}`;
  const { data, error } = await createAdminClient().storage.from(MUSIC).createSignedUploadUrl(path);
  if (error || !data) return { error: error?.message ?? 'No se pudo preparar la subida' };
  return { path, token: data.token };
}

/** Paso 2: ya está en Storage; la apuntamos en la librería. */
export async function registerTrack(input: { style: string; title: string; path: string }): Promise<Result> {
  await requireAdmin();
  if (!input.path.startsWith(`${input.style}/`)) return { error: 'Ruta no válida' };
  const title = input.title.trim().slice(0, 120) || 'Sin título';
  const { error } = await createAdminClient()
    .from('studio_tracks')
    .insert({ style: input.style, title, storage_path: input.path });
  if (error) return { error: error.message };
  revalidatePath('/admin');
  return { ok: true };
}

export async function toggleTrack(id: string, active: boolean): Promise<Result> {
  await requireAdmin();
  const { error } = await createAdminClient().from('studio_tracks').update({ active }).eq('id', id);
  if (error) return { error: error.message };
  revalidatePath('/admin');
  return { ok: true };
}

export async function setTrackStyle(id: string, style: string): Promise<Result> {
  await requireAdmin();
  if (!(MUSIC_STYLES as readonly string[]).includes(style)) return { error: 'Estilo no válido' };
  const { error } = await createAdminClient().from('studio_tracks').update({ style }).eq('id', id);
  if (error) return { error: error.message };
  revalidatePath('/admin');
  return { ok: true };
}

export async function deleteTrack(id: string): Promise<Result> {
  await requireAdmin();
  const admin = createAdminClient();
  const { data: t } = await admin.from('studio_tracks').select('storage_path').eq('id', id).maybeSingle();
  if (!t) return { error: 'No existe' };
  await admin.storage.from(MUSIC).remove([t.storage_path]);
  const { error } = await admin.from('studio_tracks').delete().eq('id', id);
  if (error) return { error: error.message };
  revalidatePath('/admin');
  return { ok: true };
}

/**
 * Acceso para la prueba piloto: crea la cuenta ya confirmada (sin depender de
 * los emails) y le da el plan Pro. Si ya existe, solo le da el Pro.
 */
export async function grantAccess(_: unknown, form: FormData): Promise<{ ok?: string; error?: string }> {
  await requireAdmin();
  const email = String(form.get('email') ?? '').trim().toLowerCase();
  const password = String(form.get('password') ?? '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Email no válido' };
  const admin = createAdminClient();

  const { data: found } = await admin.rpc('get_user_id_by_email', { p_email: email });
  let userId = (found as string | null) ?? null;
  let created = false;
  if (!userId) {
    if (password.length < MIN_PASSWORD) return { error: `Es nuevo: ponle una contraseña de al menos ${MIN_PASSWORD} caracteres` };
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) return { error: error?.message ?? 'No se pudo crear la cuenta' };
    userId = data.user.id;
    created = true;
  }
  try {
    await applyToUser(admin, userId, 'grant', 'pro');
  } catch (e) {
    return { error: (e as Error).message };
  }
  revalidatePath('/admin');
  return {
    ok: created
      ? `Cuenta creada con plan Pro. Pásale a ${email} la contraseña y que entre en /login.`
      : `${email} ya tenía cuenta: ahora tiene plan Pro (su contraseña no cambia).`,
  };
}
