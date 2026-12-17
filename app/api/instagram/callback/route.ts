import { NextResponse, type NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@/utils/supabase/server';
import { createAdminClient } from '@/utils/supabase/admin';
import { siteUrl } from '@/lib/auth';
import { canPublish, parseScopes, IG_GRAPH } from '@/lib/instagram';
import { sealToken } from '@/lib/igtoken';

// Vuelta de Instagram: cambia el código por un token largo (60 días), comprueba la
// cuenta y lo guarda cifrado. El token nunca llega al navegador.
export const dynamic = 'force-dynamic';

type Json = Record<string, unknown> & { error?: { message?: string } | string; error_message?: string };

async function json(r: Response): Promise<Json> {
  try { return (await r.json()) as Json; } catch { return {}; }
}

export async function GET(req: NextRequest) {
  const base = siteUrl(process.env.STUDIO_SITE_URL, req.headers.get('x-forwarded-host') ?? req.headers.get('host'), req.headers.get('x-forwarded-proto'));
  const back = (msg: string, ok = false) => {
    const res = NextResponse.redirect(`${base}/perfil?ig=${encodeURIComponent(msg)}${ok ? '&ok=1' : ''}#instagram`);
    res.cookies.delete({ name: 'nc_ig_state', path: '/api/instagram' });
    return res;
  };
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub as string | undefined;
  if (!userId) return NextResponse.redirect(`${base}/login`);

  const q = req.nextUrl.searchParams;
  if (q.get('error')) return back('No se ha conectado: no diste permiso en Instagram.');
  const state = q.get('state') ?? '';
  const want = req.cookies.get('nc_ig_state')?.value ?? '';
  if (!want || state.length !== want.length || !timingSafeEqual(Buffer.from(state), Buffer.from(want))) {
    return back('La conexión ha caducado. Vuelve a darle a «Conectar Instagram».');
  }
  const code = (q.get('code') ?? '').replace(/#_$/, '');
  if (!code) return back('Instagram no ha devuelto el permiso. Prueba otra vez.');

  try {
    // 1) Código → token corto.
    const form = new URLSearchParams({
      client_id: process.env.INSTAGRAM_APP_ID!,
      client_secret: process.env.INSTAGRAM_APP_SECRET!,
      grant_type: 'authorization_code',
      redirect_uri: `${base}/api/instagram/callback`,
      code,
    });
    const short = await json(await fetch('https://api.instagram.com/oauth/access_token', { method: 'POST', body: form, cache: 'no-store' }));
    const shortToken = typeof short.access_token === 'string' ? short.access_token : null;
    if (!shortToken) {
      console.error('instagram short token', short.error_message ?? short.error);
      return back('Instagram no ha aceptado la conexión. Prueba otra vez.');
    }
    const scopes = parseScopes(short.permissions);
    if (scopes.length && !canPublish(scopes)) return back('Falta el permiso de publicar. Vuelve a conectar y déjalo marcado.');

    // 2) Token corto → largo (60 días).
    const longUrl = new URL('https://graph.instagram.com/access_token');
    longUrl.search = new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: process.env.INSTAGRAM_APP_SECRET!, access_token: shortToken }).toString();
    const long = await json(await fetch(longUrl, { cache: 'no-store' }));
    const token = typeof long.access_token === 'string' ? long.access_token : null;
    if (!token) {
      console.error('instagram long token', long.error);
      return back('Instagram no ha dado el permiso largo. Prueba otra vez.');
    }
    const expiresIn = Number(long.expires_in) || 60 * 24 * 3600;

    // 3) Qué cuenta es (tiene que ser profesional: empresa o creador).
    const meUrl = new URL(`${IG_GRAPH}/me`);
    meUrl.search = new URLSearchParams({ fields: 'user_id,username,account_type', access_token: token }).toString();
    const me = await json(await fetch(meUrl, { cache: 'no-store' }));
    const igUserId = String(me.user_id ?? me.id ?? '');
    if (!igUserId) return back('No hemos podido leer tu cuenta de Instagram. Prueba otra vez.');
    const type = String(me.account_type ?? '');
    if (type && !/business|creator|media_creator/i.test(type)) {
      return back('Tu cuenta de Instagram es personal: pásala a profesional (creador o empresa) en Instagram y vuelve a conectar.');
    }

    const now = new Date();
    const { error } = await createAdminClient().from('studio_instagram').upsert({
      user_id: userId,
      ig_user_id: igUserId,
      username: typeof me.username === 'string' ? me.username : null,
      account_type: type || null,
      token_enc: sealToken(token, process.env.STUDIO_TOKEN_KEY!),
      expires_at: new Date(now.getTime() + expiresIn * 1000).toISOString(),
      scopes: scopes.length ? scopes : ['instagram_business_basic', 'instagram_business_content_publish'],
      status: 'ok',
      last_error: null,
      connected_at: now.toISOString(),
      refreshed_at: now.toISOString(),
      updated_at: now.toISOString(),
    });
    if (error) throw error;
    return back(`Instagram conectado${me.username ? `: @${me.username}` : ''}. Tus vídeos programados se subirán solos como reels de prueba.`, true);
  } catch (e) {
    console.error('instagram callback', e);
    return back('No se ha podido conectar Instagram. Prueba otra vez en un rato.');
  }
}
