import { notFound } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { chunkWords, isTranscript } from '@/lib/transcript';
import Nav from '@/app/Nav';
import SubtitleEditor from './SubtitleEditor';

export default async function ClipPage({ params }: { params: { id: string } }) {
  const supabase = await createClient();
  const { data: clip } = await supabase
    .from('studio_clips')
    .select('id, kind, file_name, status, storage_path, transcript')
    .eq('id', params.id)
    .maybeSingle();
  if (!clip) notFound();

  const { data: signed } = await supabase.storage.from('studio-clips').createSignedUrl(clip.storage_path, 3600);
  const transcript = isTranscript(clip.transcript) ? clip.transcript : null;
  const lines = transcript ? chunkWords(transcript.words).map((c) => ({ start: c.start, text: c.words.map((w) => w.text).join(' ') })) : [];

  return (
    <main className="wrap">
      <Nav active="biblioteca" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <a href="/biblioteca" className="muted" style={{ fontSize: 13 }}>← Biblioteca</a>
        <span className="eyebrow">Subtítulos</span>
        <h1 style={{ fontSize: 24, overflowWrap: 'anywhere' }}>{clip.file_name ?? 'Vídeo'}</h1>
      </header>
      {clip.kind !== 'talking' ? (
        <p className="muted">Este clip es de fondo: no lleva subtítulos (lleva frase y música).</p>
      ) : !transcript ? (
        <p className="muted">Estamos transcribiendo el vídeo. Vuelve en un par de minutos.</p>
      ) : lines.length === 0 ? (
        <p className="muted">No hemos encontrado voz en este vídeo, así que no llevará subtítulos.</p>
      ) : (
        <>
          <a href={`/variantes?clip=${clip.id}`} className="btn" style={{ alignSelf: 'flex-start', fontSize: 13 }}>Ir a generar variantes →</a>
          <SubtitleEditor clipId={clip.id} videoUrl={signed?.signedUrl ?? null} lines={lines} />
        </>
      )}
    </main>
  );
}
