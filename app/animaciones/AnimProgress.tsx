'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';

type P = { id: string; status: string; progress: number; stage: string | null };
const EVENT = 'nc-anim-progress';

/** Una sola consulta cada 2 s para todos los vídeos que se están haciendo en la página. */
export function ProgressPoller({ ids }: { ids: string[] }) {
  const router = useRouter();
  const key = ids.join(',');
  useEffect(() => {
    if (!ids.length) return;
    const supabase = createClient();
    let alive = true;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      const { data } = await supabase.from('studio_animations').select('id, status, progress, stage').in('id', ids);
      if (!alive || !data) return;
      window.dispatchEvent(new CustomEvent(EVENT, { detail: data as P[] }));
      // Si alguno ha terminado (o fallado), se recarga la página para enseñar el vídeo.
      if ((data as P[]).some((r) => r.status !== 'queued' && r.status !== 'running')) router.refresh();
    };
    const t = setInterval(tick, 2000);
    void tick();
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

/** Barra de progreso de un vídeo animado (se actualiza sola). */
export default function AnimProgress({ id, status, progress, stage }: { id: string; status: string; progress: number; stage: string | null }) {
  const [p, setP] = useState<P>({ id, status, progress, stage });
  useEffect(() => {
    const on = (e: Event) => {
      const row = (e as CustomEvent<P[]>).detail.find((r) => r.id === id);
      if (row) setP(row);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, [id]);
  const pct = p.status === 'queued' ? 0 : Math.max(2, Math.min(100, p.progress ?? 0));
  const label = p.status === 'queued' ? 'En cola: empieza en cuanto acabe el anterior' : (p.stage ?? 'Haciendo el vídeo');
  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
      <strong style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 28, color: 'var(--text)' }}>{pct}%</strong>
      <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso del vídeo"
        style={{ width: '80%', height: 8, borderRadius: 99, background: 'rgba(255,255,255,.08)', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg, #7b5cff, #8fd0ff)', transition: 'width .8s ease' }} />
      </div>
      <span style={{ fontSize: 13 }}>{label}…</span>
    </div>
  );
}
