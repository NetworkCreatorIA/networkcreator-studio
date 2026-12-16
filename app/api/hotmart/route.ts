import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { decide, productsFromEnv } from '@/lib/billing';
import { createAdminClient } from '@/utils/supabase/admin';
import { applyToUser } from '@/utils/billing';

// Webhook de Hotmart para los productos de Studio (Básico / Pro).
// Variables: HOTMART_HOTTOK, HOTMART_PRODUCT_BASICO, HOTMART_PRODUCT_PRO.

export const dynamic = 'force-dynamic';

function sameToken(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET() {
  return NextResponse.json({ ok: true });
}

export async function POST(request: Request) {
  const hottok = process.env.HOTMART_HOTTOK ?? '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const given = request.headers.get('x-hotmart-hottok') || String(body?.hottok ?? '');
  if (!hottok || !given || !sameToken(given, hottok)) {
    return NextResponse.json({ error: 'invalid token' }, { status: 401 });
  }

  const d = decide(body, productsFromEnv(process.env));
  // Productos que no son de Studio (p. ej. los de la app antigua): ni se guardan.
  if (!d.plan) return NextResponse.json({ ok: true, ignored: true });

  const admin = createAdminClient();
  const { data: row, error } = await admin
    .from('studio_billing_events')
    .insert({
      event_key: d.eventKey, event: d.event, email: d.email || '(sin email)', product_id: d.productId,
      plan: d.plan, action: d.action, payload: body,
    })
    .select('id')
    .single();
  if (error) {
    if (error.code === '23505') return NextResponse.json({ ok: true, duplicate: true });
    console.error('hotmart insert', error.message);
    return NextResponse.json({ error: 'db' }, { status: 500 }); // Hotmart reintentará
  }
  if (d.action === 'ignore') return NextResponse.json({ ok: true, ignored: true });

  const { data: uid } = await admin.rpc('get_user_id_by_email', { p_email: d.email });
  if (!uid) {
    // Aún no tiene cuenta: se aplicará cuando entre con este email.
    return NextResponse.json({ ok: true, matched: false });
  }
  try {
    const plan = await applyToUser(admin, uid as string, d.action, d.plan);
    await admin.from('studio_billing_events').update({ applied_at: new Date().toISOString(), user_id: uid }).eq('id', row.id);
    return NextResponse.json({ ok: true, matched: true, plan });
  } catch (e) {
    console.error('hotmart apply', e);
    // Se borra para que el reintento de Hotmart lo vuelva a procesar.
    await admin.from('studio_billing_events').delete().eq('id', row.id);
    return NextResponse.json({ error: 'apply' }, { status: 500 });
  }
}
