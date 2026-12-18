import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { structuredCall } from '@/lib/ai/client';
import { CHECK_SYSTEM, toVerdict } from '@/lib/frameCheck';

// Revisión de imágenes clave de las escenas animadas, para el worker (worker/keyframes.mjs)
// cuando la clave de Claude solo está aquí. Protegida con STUDIO_WORKER_TOKEN, que solo
// tienen Vercel y Railway: si se filtra, solo sirve para pedir revisiones y se cambia.

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const Verdict = z.object({ ok: z.boolean(), fallos: z.string(), correccion: z.string(), marcas: z.array(z.object({ texto: z.string(), x: z.number(), y: z.number() })) });

function authorized(req: Request) {
  const want = process.env.STUDIO_WORKER_TOKEN ?? '';
  const got = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  return want.length >= 24 && a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  const raw = await req.text();
  if (raw.length > 3_000_000) return NextResponse.json({ error: 'Imagen demasiado grande' }, { status: 413 });
  let body: { jpeg?: unknown; text?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'JSON no válido' }, { status: 400 });
  }
  const jpeg = typeof body.jpeg === 'string' && /^[A-Za-z0-9+/=]+$/.test(body.jpeg) ? body.jpeg : '';
  const text = typeof body.text === 'string' ? body.text.slice(0, 2000) : '';
  if (!jpeg || !text) return NextResponse.json({ error: 'Falta la imagen o el texto' }, { status: 400 });
  try {
    const out = await structuredCall({ system: CHECK_SYSTEM, user: text, schema: Verdict, images: [jpeg], maxTokens: 1500 });
    return NextResponse.json(toVerdict(out));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // Si el modelo no quiere revisarla, no bloquea el vídeo (igual que en el worker).
    if (/no ha querido/.test(msg)) return NextResponse.json({ ok: true, fallos: '', correccion: '', marcas: [] });
    console.error('[frame-check]', msg);
    return NextResponse.json({ error: 'No se ha podido revisar' }, { status: 502 });
  }
}
