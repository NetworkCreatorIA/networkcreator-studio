import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import { applyToUser, claimPendingPurchases } from '@/utils/billing';
import { isAdminEmail } from '@/lib/admin';
import { createAdminClient } from '@/utils/supabase/admin';

export default async function Home({ searchParams }: { searchParams: { code?: string } }) {
  // Enlace de email con la plantilla por defecto de Supabase: vuelve aquí con ?code=.
  if (searchParams.code) redirect(`/auth/confirm?code=${encodeURIComponent(searchParams.code)}`);
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect('/login');
  const userId = data.claims.sub as string;

  await supabase.from('studio_profiles').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  // Si pagó en Hotmart antes de tener cuenta, se le activa ahora.
  await claimPendingPurchases(userId, data.claims.email as string | undefined);
  // El equipo (STUDIO_ADMIN_EMAILS) entra siempre con Pro, para probar sin pagar.
  if (isAdminEmail(data.claims.email as string | undefined, process.env.STUDIO_ADMIN_EMAILS)) {
    try { await applyToUser(createAdminClient(), userId, 'grant', 'pro'); } catch (e) { console.error('admin pro', e); }
  }

  // Lo primero: que nos cuente de qué van sus vídeos.
  const { data: p } = await supabase.from('studio_profiles').select('content_description, topics, tone').maybeSingle();
  redirect(isProfileComplete(p as ContentProfile | null) ? '/biblioteca' : '/perfil');
}
