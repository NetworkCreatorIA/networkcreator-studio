'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteTrack, toggleTrack } from './actions';

export default function TrackRow({ id, title, active, url }: { id: string; title: string; active: boolean; url: string | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<unknown>) => start(async () => { await fn(); router.refresh(); });

  return (
    <li className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, opacity: active ? 1 : 0.6 }}>
      <span style={{ fontWeight: 600, fontSize: 14 }}>{title}</span>
      {url && <audio src={url} controls preload="none" style={{ width: '100%', height: 36 }} />}
      <span style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn" disabled={pending} style={{ minHeight: 36, fontSize: 13 }}
          onClick={() => run(() => toggleTrack(id, !active))}>
          {active ? 'Desactivar' : 'Activar'}
        </button>
        <button type="button" className="btn" disabled={pending} style={{ minHeight: 36, fontSize: 13, color: '#ff8a8a' }}
          onClick={() => { if (confirm(`¿Borrar "${title}"?`)) run(() => deleteTrack(id)); }}>
          Borrar
        </button>
      </span>
    </li>
  );
}
