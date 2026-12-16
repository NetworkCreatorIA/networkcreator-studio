import { type EmailOtpType } from '@supabase/supabase-js';
import { type NextRequest } from 'next/server';
import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { safeNext } from '@/lib/auth';

// Enlaces de los emails de Supabase (confirmar cuenta, cambiar contraseña).
// Acepta los dos formatos: token_hash (plantilla propia) y code (plantilla por defecto).
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token_hash = searchParams.get('token_hash');
  const code = searchParams.get('code');
  const type = searchParams.get('type') as EmailOtpType | null;
  // Recuperar contraseña sin "next" en el enlace: a poner la nueva.
  const next = safeNext(searchParams.get('next'), type === 'recovery' ? '/update-password' : '/');

  const supabase = await createClient();
  if (token_hash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash });
    if (!error) redirect(next);
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) redirect(next);
  }
  redirect('/login?error=' + encodeURIComponent('El enlace no es válido o ha caducado. Pide otro.'));
}
