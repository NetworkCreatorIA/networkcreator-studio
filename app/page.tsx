import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';

export default async function Home() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect('/login');
  // Lo primero: que nos cuente de qué van sus vídeos.
  const { data: p } = await supabase.from('studio_profiles').select('content_description, topics, tone').maybeSingle();
  redirect(isProfileComplete(p as ContentProfile | null) ? '/biblioteca' : '/perfil');
}
