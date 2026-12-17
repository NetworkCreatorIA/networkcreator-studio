import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';

// Errores del navegador (app/reportClientError.ts) → studio_client_errors, para poder
// ver qué falla en los móviles. Solo de usuarios con sesión; textos recortados.
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims?.sub as string | undefined;
    if (!userId) return new NextResponse(null, { status: 204 });
    const raw = (await req.text()).slice(0, 8000);
    const b = JSON.parse(raw) as Record<string, unknown>;
    const s = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : null);
    await createAdminClient().from('studio_client_errors').insert({
      user_id: userId,
      where_: s(b.where, 20),
      message: s(b.message, 1000) ?? '',
      stack: s(b.stack, 4000),
      digest: s(b.digest, 100),
      url: s(b.url, 300),
      user_agent: (req.headers.get('user-agent') ?? '').slice(0, 300),
    });
  } catch {
    /* nada: es solo para depurar */
  }
  return new NextResponse(null, { status: 204 });
}
