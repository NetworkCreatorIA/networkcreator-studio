import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import { claimPendingPurchases } from '@/utils/billing';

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

  // Lo primero: que nos cuente de qué van sus vídeos.
  const { data: p } = await supabase.from('studio_profiles').select('content_description, topics, tone').maybeSingle();
  redirect(isProfileComplete(p as ContentProfile | null) ? '/biblioteca' : '/perfil');
}
