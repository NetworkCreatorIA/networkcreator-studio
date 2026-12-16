import 'server-only';
import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { isAdminEmail } from '@/lib/admin';

/** Solo el equipo (STUDIO_ADMIN_EMAILS). En páginas redirige; en acciones lanza. */
export async function requireAdmin(mode: 'page' | 'action' = 'action') {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = data?.claims?.email as string | undefined;
  if (!data?.claims || !isAdminEmail(email, process.env.STUDIO_ADMIN_EMAILS)) {
    if (mode === 'page') redirect(data?.claims ? '/biblioteca' : '/login');
    throw new Error('Solo para el equipo');
  }
  return { userId: data.claims.sub as string, email: email! };
}

export async function currentIsAdmin() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return isAdminEmail(data?.claims?.email as string | undefined, process.env.STUDIO_ADMIN_EMAILS);
}
