'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { unscheduleProject } from '../actions';

/** Devuelve a «por revisar» lo que aún no ha salido, para elegir otro horario. */
export default function Unschedule({ clipId }: { clipId: string }) {
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="btn" disabled={pending} style={{ fontSize: 14 }}
        onClick={() => {
          if (!confirm('¿Quitar la programación de los vídeos que aún no han salido? Podrás elegir otro horario.')) return;
          start(async () => {
            const r = await unscheduleProject(clipId);
            if (!r.ok) setError(r.error);
            else router.refresh();
          });
        }}>
        {pending ? 'Cambiando…' : 'Cambiar horario'}
      </button>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{error}</p>}
    </>
  );
}
