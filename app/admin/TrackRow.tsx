'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useRouter } from 'next/navigation';
import { deleteTrack, setTrackStyle, toggleTrack } from './actions';

export default function TrackRow({ id, title, active, url, style, styles, synced }: {
  id: string; title: string; active: boolean; url: string | null; style: string; styles: { id: string; label: string }[]; synced: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const run = (fn: () => Promise<unknown>) => start(async () => { await fn(); router.refresh(); });

  return (
    <li className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, opacity: active ? 1 : 0.6 }}>
      <span style={{ fontWeight: 600, fontSize: 14 }}>
        {title}
        {synced && <span className="muted" style={{ fontWeight: 400, fontSize: 12 }}> · desde la carpeta del Mac</span>}
      </span>
      {url && <audio src={url} controls preload="none" style={{ width: '100%', height: 36 }} />}
      <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <select aria-label="Estilo" className="input" value={style} disabled={pending}
          style={{ minHeight: 36, width: 'auto', fontSize: 13, padding: '0 10px' }}
          onChange={(e) => { const v = e.target.value; run(() => setTrackStyle(id, v)); }}>
          {styles.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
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
