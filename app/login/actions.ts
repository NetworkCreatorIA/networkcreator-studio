'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';

// Misma cuenta que en NetworkCreator: comparten el proyecto de Supabase.
export async function login(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get('email') ?? ''),
    password: String(formData.get('password') ?? ''),
  });
  if (error) redirect('/login?error=' + encodeURIComponent('Email o contraseña incorrectos'));
  redirect('/biblioteca');
}
