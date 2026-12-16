'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { siteUrl, validateNewPassword, validateSignup } from '@/lib/auth';

const back = (path: string, key: 'error' | 'message', text: string): never =>
  redirect(`${path}?${key}=${encodeURIComponent(text)}`);

// Los emails de Supabase (compartidos con la app antigua) construyen el enlace
// con {{ .RedirectTo }}: le pasamos la URL de Studio para que vuelvan aquí.
function studioUrl() {
  const h = headers();
  return siteUrl(process.env.STUDIO_SITE_URL, h.get('x-forwarded-host') ?? h.get('host'), h.get('x-forwarded-proto'));
}

export async function signup(formData: FormData) {
  const f = {
    name: String(formData.get('name') ?? ''),
    email: String(formData.get('email') ?? '').trim().toLowerCase(),
    password: String(formData.get('password') ?? ''),
    confirm: String(formData.get('confirm') ?? ''),
  };
  const invalid = validateSignup(f);
  if (invalid) back('/signup', 'error', invalid);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: f.email,
    password: f.password,
    options: { data: { name: f.name.trim() }, emailRedirectTo: `${studioUrl()}/auth/confirm` },
  });
  if (error) {
    back(
      '/signup',
      'error',
      /already|registered/i.test(error.message)
        ? 'Ya hay una cuenta con ese email. Entra con ella (es la misma de Network Creator).'
        : /rate|limit/i.test(error.message)
          ? 'Demasiados intentos. Espera unos minutos.'
          : 'No se ha podido crear la cuenta. Prueba otra vez.'
    );
  }
  // Email ya registrado: Supabase no da error (para no revelar cuentas) pero no crea nada.
  if (data.user && data.user.identities?.length === 0) {
    back('/login', 'message', 'Ya tienes cuenta con ese email (la de Network Creator). Entra con ella o recupera la contraseña.');
  }
  if (!data.session) {
    back('/signup', 'message', `Te hemos enviado un email a ${f.email}. Ábrelo para activar tu cuenta.`);
  }
  redirect('/');
}

// Responde igual exista o no la cuenta (no revelamos quién está registrado).
export async function requestReset(formData: FormData) {
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  if (!email) back('/forgot-password', 'error', 'Escribe tu email');
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${studioUrl()}/auth/confirm?next=/update-password` });
  back('/forgot-password', 'message', 'Si hay una cuenta con ese email, te hemos mandado un enlace para cambiar la contraseña.');
}

// Usa la sesión de recuperación que abre /auth/confirm.
export async function updatePassword(formData: FormData) {
  const password = String(formData.get('password') ?? '');
  const invalid = validateNewPassword(password, String(formData.get('confirm') ?? ''));
  if (invalid) back('/update-password', 'error', invalid);
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    back(
      '/update-password',
      'error',
      /same|different/i.test(error.message)
        ? 'La contraseña nueva tiene que ser distinta de la anterior.'
        : 'No se ha podido cambiar. El enlace puede haber caducado: pídelo otra vez.'
    );
  }
  redirect('/');
}
