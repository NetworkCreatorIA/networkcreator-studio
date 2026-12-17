'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { renameProject } from '../actions';
import { MAX_TITLE } from '@/lib/project';

/** Nombre del proyecto; se cambia tocando «Cambiar nombre». */
export default function ProjectTitle({ clipId, name }: { clipId: string; name: string }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);

  if (!editing) {
    return (
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 28, overflowWrap: 'anywhere' }}>{name}</h1>
        <button type="button" onClick={() => setEditing(true)}
          style={{ background: 'none', border: 0, padding: 0, color: '#b6a6ff', fontSize: 13, cursor: 'pointer', textDecoration: 'underline' }}>
          Cambiar nombre
        </button>
      </div>
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await renameProject(clipId, value);
          if (!r.ok) setError(r.error);
          else {
            setEditing(false);
            router.refresh();
          }
        });
      }}
      style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
    >
      <label className="eyebrow" htmlFor="pname">Nombre del proyecto</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input id="pname" className="input" autoFocus maxLength={MAX_TITLE} value={value} onChange={(e) => setValue(e.target.value)}
          placeholder="Ej.: Día 1 · gimnasio" />
        <button className="btn btn-primary" disabled={pending} style={{ flex: 'none', padding: '0 16px' }}>Guardar</button>
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{error}</p>}
    </form>
  );
}
