import { notFound } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { chunkWords, isTranscript } from '@/lib/transcript';
import type { Overlay } from '@/lib/overlays';
import Nav from '@/app/Nav';
import ClipVideo from './ClipVideo';
import SubtitleEditor from './SubtitleEditor';
import OverlayEditor, { type Asset } from './OverlayEditor';

const BUCKET = 'studio-clips';

export default async function ClipPage({ params }: { params: { id: string } }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;
  const [{ data: clip }, { data: assetRows }] = await Promise.all([
    supabase
      .from('studio_clips')
      .select('id, kind, file_name, status, storage_path, transcript, overlays, duration_s')
      .eq('id', params.id)
      .maybeSingle(),
    supabase.from('studio_assets').select('id, storage_path, file_name, is_logo').order('created_at', { ascending: false }).limit(60),
  ]);
  if (!clip) notFound();

  const paths = [clip.storage_path, ...(assetRows ?? []).map((a) => a.storage_path)];
  const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
  const url = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
  const assets: Asset[] = (assetRows ?? []).map((a) => ({
    id: a.id, file_name: a.file_name, is_logo: a.is_logo, url: url.get(a.storage_path) ?? null,
  }));

  const transcript = isTranscript(clip.transcript) ? clip.transcript : null;
  const lines = transcript ? chunkWords(transcript.words).map((c) => ({ start: c.start, text: c.words.map((w) => w.text).join(' ') })) : [];

  return (
    <main className="wrap">
      <Nav active="biblioteca" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <a href="/biblioteca" className="muted" style={{ fontSize: 13 }}>← Biblioteca</a>
        <span className="eyebrow">{clip.kind === 'talking' ? 'Vídeo hablando' : clip.kind === 'broll' ? 'Clip de fondo' : 'Clip'}</span>
        <h1 style={{ fontSize: 24, overflowWrap: 'anywhere' }}>{clip.file_name ?? 'Vídeo'}</h1>
      </header>
      {clip.status === 'ready' && clip.kind !== 'unknown' && (
        <a href={`/variantes?clip=${clip.id}`} className="btn" style={{ alignSelf: 'flex-start', fontSize: 13 }}>Ir a generar variantes →</a>
      )}

      <ClipVideo url={url.get(clip.storage_path) ?? null}>
        {clip.kind === 'talking' &&
          (!transcript ? (
            <p className="muted" style={{ margin: 0 }}>Estamos transcribiendo el vídeo para los subtítulos. Vuelve en un par de minutos.</p>
          ) : lines.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>No hemos encontrado voz en este vídeo, así que no llevará subtítulos.</p>
          ) : (
            <SubtitleEditor clipId={clip.id} lines={lines} />
          ))}
        <OverlayEditor
          clipId={clip.id}
          userId={userId}
          durationS={clip.duration_s}
          assets={assets}
          initial={(Array.isArray(clip.overlays) ? clip.overlays : []) as Overlay[]}
        />
      </ClipVideo>
    </main>
  );
}
