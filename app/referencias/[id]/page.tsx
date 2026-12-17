import { notFound } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { REF_FORMAT_LABEL, type RefFormat } from '@/lib/reference';
import type { RefFicha, RefVersion } from '@/lib/ai/reference';
import Nav from '@/app/Nav';
import { RefProgress, VersionCard, DeleteRef } from '../RefClient';

const AUDIO: Record<RefFicha['audio_tipo'], string> = {
  voz: 'Solo voz', cancion: 'Canción o audio, nadie habla', voz_y_musica: 'Voz con música debajo', sin_audio: 'Sin audio',
};

export default async function ReferenciaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: ref } = await supabase
    .from('studio_references')
    .select('id, topic, status, progress, metrics, ficha, versions, error')
    .eq('id', id)
    .maybeSingle();
  if (!ref) notFound();
  const f = ref.ficha as RefFicha | null;
  const versions = (ref.versions ?? []) as RefVersion[];
  const m = (ref.metrics ?? {}) as { duration_s?: number; cuts?: number; cut_every_s?: number | null; words_per_s?: number; voz?: boolean };
  const working = ['queued', 'measuring', 'measured', 'analyzing'].includes(ref.status);

  return (
    <main className="wrap">
      <Nav active="referencias" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <a href="/referencias" className="muted" style={{ fontSize: 13 }}>‹ Hazlo como este</a>
        <h1 style={{ fontSize: 24 }}>{f?.resumen || ref.topic || 'Reel de referencia'}</h1>
        {ref.topic && f && <p className="muted" style={{ margin: 0, fontSize: 14 }}>El tuyo: {ref.topic}</p>}
      </header>

      {working && <RefProgress id={ref.id} status={ref.status} progress={ref.progress} />}
      {ref.status === 'failed' && (
        <section className="card" style={{ borderColor: 'rgba(255,143,163,.5)' }}>
          <p style={{ margin: 0 }}>{ref.error || 'No se ha podido analizar.'}</p>
          <a href="/referencias" className="btn" style={{ marginTop: 10 }}>Subir otro</a>
        </section>
      )}

      {f && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ fontSize: 17, margin: 0 }}>Cómo está hecho</h2>
          <Row k="Formato" v={REF_FORMAT_LABEL[f.formato as RefFormat] ?? f.formato} />
          <Row k="Gancho" v={`${f.gancho_tipo}. ${f.gancho_como}`} />
          {f.estructura.length > 0 && (
            <div>
              <span className="eyebrow">Estructura</span>
              <ol style={{ margin: '4px 0 0', paddingLeft: 20, fontSize: 14, lineHeight: 1.5 }}>{f.estructura.map((s, i) => <li key={i}>{s}</li>)}</ol>
            </div>
          )}
          <Row k="Texto en pantalla" v={f.texto_hay ? `${f.texto_posicion} · ${f.texto_estilo}` : 'No lleva'} />
          <Row k="Ritmo" v={[f.ritmo, m.duration_s ? `${Math.round(m.duration_s)} s` : '', m.cuts ? `un corte cada ~${m.cut_every_s} s` : 'un solo plano', m.voz && m.words_per_s ? `${m.words_per_s} palabras/s` : ''].filter(Boolean).join(' · ')} />
          <Row k="Audio" v={`${AUDIO[f.audio_tipo] ?? f.audio_tipo}. ${f.audio_nota}`} />
          {(f.audio_tipo === 'cancion' || f.audio_tipo === 'voz_y_musica') && (
            <p style={{ margin: 0, fontSize: 13, color: '#ffd27a', lineHeight: 1.45 }}>
              🎵 Si quieres su mismo audio: en Instagram, en el reel original, toca el nombre del audio → «Usar audio». Nosotros no lo metemos en el vídeo.
            </p>
          )}
          {f.por_que_funciona.length > 0 && (
            <div>
              <span className="eyebrow">Por qué funciona</span>
              <ul style={{ margin: '4px 0 0', paddingLeft: 20, fontSize: 14, lineHeight: 1.5 }}>{f.por_que_funciona.map((s, i) => <li key={i}>{s}</li>)}</ul>
            </div>
          )}
        </section>
      )}

      {versions.length > 0 && f && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ fontSize: 17, margin: 0 }}>{versions.length === 1 ? "Tu versión" : `Tus ${versions.length} versiones`}</h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Misma estructura, tus palabras. Elige una y cómo quieres hacerla.</p>
          {versions.map((v, i) => <VersionCard key={i} id={ref.id} index={i} v={v} formato={f.formato} />)}
        </section>
      )}
      {!working && <DeleteRef id={ref.id} />}
    </main>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <span className="eyebrow">{k}</span>
      <p style={{ margin: '2px 0 0', fontSize: 14, lineHeight: 1.5 }}>{v}</p>
    </div>
  );
}
