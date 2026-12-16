'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { autoGenerate } from '@/app/variantes/actions';

/** En cuanto un clip está analizado, se crean sus 10 vídeos sin pulsar nada. */
export default function AutoGenerate({ clips }: { clips: { id: string; name: string }[] }) {
  const router = useRouter();
  const done = useRef(new Set<string>());
  const [current, setCurrent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = clips.map((c) => c.id).join(',');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const c of clips) {
        if (cancelled || done.current.has(c.id)) continue;
        done.current.add(c.id);
        setCurrent(c.name);
        try {
          const r = await autoGenerate(c.id);
          if (!r.ok) setError(r.error);
        } catch {
          setError('No se han podido crear los vídeos. Recarga la página para reintentarlo.');
        }
      }
      if (!cancelled) {
        setCurrent(null);
        router.refresh();
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (error) return <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{error}</p>;
  if (!current) return null;
  return (
    <p role="status" style={{ margin: 0, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, color: '#8fd0ff' }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 8, background: '#8fd0ff' }} />
      Escribiendo frases y montando 10 vídeos de «{current}»… (unos segundos)
    </p>
  );
}
