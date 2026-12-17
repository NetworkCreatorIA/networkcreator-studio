'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { useSafeTransition } from '@/app/useSafeTransition';
import { analyzeReference, pickVersion, deleteReference } from './actions';
import type { RefVersion } from '@/lib/ai/reference';

const STAGE: Record<string, string> = {
  queued: 'En cola: empieza en cuanto haya hueco',
  measuring: 'Midiendo el vídeo: cortes, voz y ritmo',
  measured: 'Sacando la estructura y escribiendo tus versiones',
  analyzing: 'Sacando la estructura y escribiendo tus versiones',
};

/** Progreso en vivo; cuando el worker ha medido el vídeo, lanza el análisis de la IA. */
export function RefProgress({ id, status: s0, progress: p0 }: { id: string; status: string; progress: number }) {
  const router = useRouter();
  const [st, setSt] = useState({ status: s0, progress: p0 });
  const [fake, setFake] = useState(0); // la IA no da progreso: avanza poco a poco hasta 98 %
  const asked = useRef(false);

  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    const ask = () => {
      if (asked.current) return;
      asked.current = true;
      analyzeReference(id).then(() => router.refresh(), () => router.refresh());
    };
    if (s0 === 'measured') ask();
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      const { data } = await supabase.from('studio_references').select('status, progress').eq('id', id).maybeSingle();
      if (!alive || !data) return;
      setSt(data);
      if (data.status === 'measured') ask();
      if (data.status === 'ready' || data.status === 'failed') router.refresh();
    };
    const t = setInterval(tick, 2500);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (st.status !== 'analyzing' && st.status !== 'measured') return;
    const t = setInterval(() => setFake((f) => Math.min(13, f + 0.4)), 1000);
    return () => clearInterval(t);
  }, [st.status]);

  const pct = st.status === 'queued' ? 0 : Math.min(98, Math.round(Math.max(3, st.progress) + (st.progress >= 80 ? fake : 0)));
  return (
    <section className="card" role="status" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: '#7b5cff' }}>
      <strong style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 28 }}>{pct}%</strong>
      <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso del análisis"
        style={{ height: 8, borderRadius: 99, background: 'rgba(255,255,255,.08)', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg,#7b5cff,#8fd0ff)', transition: 'width .8s ease' }} />
      </div>
      <span style={{ fontSize: 13 }}>{STAGE[st.status] ?? 'Analizando'}…</span>
      <span className="muted" style={{ fontSize: 12 }}>Puedes cerrar la app: lo terminamos al volver a abrir esta página.</span>
    </section>
  );
}

export function VersionCard({ id, index, v, formato }: { id: string; index: number; v: RefVersion; formato: string }) {
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  const go = (mode: 'animar' | 'clip' | 'hablando') =>
    start(async () => {
      setError(null);
      const r = await pickVersion({ id, index, mode });
      if (!r.ok) return setError(r.error);
      router.push(r.href);
    });
  // El botón principal según el formato del reel original.
  const modes: { mode: 'animar' | 'clip' | 'hablando'; label: string }[] = [
    { mode: 'clip', label: 'Grabarlo con un clip mío' },
    { mode: 'hablando', label: 'Grabarlo hablando' },
    { mode: 'animar', label: 'Hacerlo animado' },
  ];
  const first = formato === 'animacion' ? 'animar' : formato === 'cabeza_parlante' ? 'hablando' : 'clip';
  modes.sort((a, b) => (a.mode === first ? -1 : b.mode === first ? 1 : 0));
  return (
    <article className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span className="eyebrow">{index + 1}. {v.titulo}</span>
      <p style={{ margin: 0, fontFamily: 'Space Grotesk, sans-serif', fontWeight: 700, fontSize: 17 }}>“{v.gancho}”</p>
      <ol style={{ margin: 0, paddingLeft: 20, fontSize: 14, lineHeight: 1.5 }}>{v.lineas.map((l, i) => <li key={i}>{l}</li>)}</ol>
      {v.texto_pantalla && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Portada: {v.texto_pantalla}</p>}
      {v.como_grabar && <p className="muted" style={{ margin: 0, fontSize: 13 }}>🎥 {v.como_grabar}</p>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {modes.map((m, i) => (
          <button key={m.mode} type="button" className={i === 0 ? 'btn btn-primary' : 'btn'} disabled={pending} onClick={() => go(m.mode)}
            style={{ minHeight: 38, fontSize: 13 }}>
            {pending ? 'Preparando…' : m.label}
          </button>
        ))}
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8fa3' }}>{error}</p>}
    </article>
  );
}

export function DeleteRef({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  return (
    <button type="button" className="btn" disabled={pending} style={{ alignSelf: 'flex-start', fontSize: 13, minHeight: 36 }}
      onClick={() => start(async () => {
        if (!confirm('¿Borrar este análisis?')) return;
        await deleteReference(id);
        router.push('/referencias');
      })}>
      Borrar
    </button>
  );
}
