import { NextResponse, type NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';
import { createClient } from '@/utils/supabase/server';
import { siteUrl } from '@/lib/auth';
import { authorizeUrl } from '@/lib/instagram';

// Conectar Instagram: manda al usuario a Instagram a dar permiso (perfil, publicar y
// estadísticas; nunca mensajes). Vuelve a /api/instagram/callback.
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const base = siteUrl(process.env.STUDIO_SITE_URL, req.headers.get('x-forwarded-host') ?? req.headers.get('host'), req.headers.get('x-forwarded-proto'));
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) return NextResponse.redirect(`${base}/login`);
  const appId = process.env.INSTAGRAM_APP_ID;
  if (!appId || !process.env.INSTAGRAM_APP_SECRET || !process.env.STUDIO_TOKEN_KEY) {
    return NextResponse.redirect(`${base}/perfil?ig=${encodeURIComponent('Instagram aún no está activado en la app. Avisa al equipo.')}`);
  }
  const state = randomBytes(18).toString('base64url');
  const res = NextResponse.redirect(authorizeUrl({ appId, redirectUri: `${base}/api/instagram/callback`, state }));
  res.cookies.set('nc_ig_state', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/instagram', maxAge: 600 });
  return res;
}
