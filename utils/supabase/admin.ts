import 'server-only';
import { createClient } from '@supabase/supabase-js';

// Cliente con la service role: se salta RLS. SOLO en el servidor, y siempre
// después de comprobar quién es el usuario.
export function createAdminClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('Falta SUPABASE_SERVICE_ROLE_KEY');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false } });
}
