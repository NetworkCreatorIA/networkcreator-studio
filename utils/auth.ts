import { createClient } from '@/utils/supabase/server';

/** Usuario con sesión o error. Para server actions. */
export async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub as string | undefined;
  if (!userId) throw new Error('No has iniciado sesión');
  return { supabase, userId };
}
