import { NextResponse } from 'next/server';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { createAdminClient } from '@/utils/supabase/admin';
import { cleanSyncList, extOf, guessStyle, SYNC_EXT, titleFromFile } from '@/lib/music-sync';
import { MUSIC_STYLES } from '@/lib/variants';

// Sincroniza la carpeta de música del Mac (scripts/mac/sync-musica.sh).
// Protegido con STUDIO_SYNC_TOKEN (no es la clave de Supabase: si se filtra,
// solo sirve para subir canciones y se cambia en Vercel).
//
// POST { files: [{ name, size }] }               → qué falta + URL firmada para subir cada una
// POST { register: { name, size, path, style } } → la apunta en la librería tras subirla

export const dynamic = 'force-dynamic';
const MUSIC = 'studio-music';

function authorized(req: Request) {
  const want = process.env.STUDIO_SYNC_TOKEN ?? '';
  const got = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  return want.length >= 24 && a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'JSON no válido' }, { status: 400 }); }
  const admin = createAdminClient();

  if (body?.register) {
    const r = body.register;
    const name = typeof r.name === 'string' ? r.name.normalize('NFC').trim() : '';
    const style = String(r.style);
    const path = String(r.path ?? '');
    if (!name || !(MUSIC_STYLES as readonly string[]).includes(style) || !path.startsWith(`${style}/sync-`)) {
      return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
    }
    const { error } = await admin.from('studio_tracks').upsert(
      { style, title: titleFromFile(name), storage_path: path, source_name: name, size_bytes: Number(r.size) || null },
      { onConflict: 'source_name', ignoreDuplicates: true }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const files = cleanSyncList(body?.files);
  const { data: known, error } = await admin.from('studio_tracks').select('source_name').not('source_name', 'is', null);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const have = new Set((known ?? []).map((k) => k.source_name));
  const missing = files.filter((f) => !have.has(f.name));

  const uploads = [];
  for (const f of missing) {
    const style = guessStyle(f.name);
    const path = `${style}/sync-${randomUUID()}.${extOf(f.name)}`;
    const { data, error: e } = await admin.storage.from(MUSIC).createSignedUploadUrl(path);
    if (e || !data) return NextResponse.json({ error: e?.message ?? 'No se pudo preparar la subida' }, { status: 500 });
    uploads.push({ id: f.id ?? '', name: f.name, size: f.size, style, path, url: data.signedUrl, contentType: SYNC_EXT[extOf(f.name)] });
  }
  // El script del Mac lo lee sin herramientas extra: una línea por canción, separada por tabuladores.
  if (new URL(req.url).searchParams.get('format') === 'tsv') {
    const lines = uploads.map((u) => [u.id, u.style, u.path, u.contentType, u.url].join('\t'));
    return new NextResponse([`# ${files.length} ${files.length - missing.length}`, ...lines].join('\n') + '\n', {
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }
  return NextResponse.json({ total: files.length, already: files.length - missing.length, uploads });
}
