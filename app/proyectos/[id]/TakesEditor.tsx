'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { reorderTakes } from '../takes';

export type TakeView = { id: string; n: number; text: string; durationS: number; skip: boolean; why: string | null; url: string | null };

/** Tomas de un vídeo grabado a trozos: en qué orden van y cuáles se quedan fuera. */
export default function TakesEditor({ montageId, takes: initial, locked, kind = 'talking' }: { montageId: string; takes: TakeView[]; locked: string | null; kind?: 'talking' | 'broll' }) {
  const broll = kind === 'broll';
  const router = useRouter();
  const [takes, setTakes] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  const changed = takes.some((t, i) => t.id !== initial[i].id || t.skip !== initial[i].skip);
  const inside = takes.filter((t) => !t.skip).length;

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= takes.length) return;
    const next = [...takes];
    [next[i], next[j]] = [next[j], next[i]];
    setTakes(next);
  };
  const toggle = (i: number) => setTakes(takes.map((t, k) => (k === i ? { ...t, skip: !t.skip } : t)));

  function save() {
    setError(null);
    start(async () => {
      const r = await reorderTakes(montageId, takes.map((t) => ({ id: t.id, skip: t.skip })));
      if (!r.ok) setError(r.error);
      else router.refresh();
    });
  }

  return (
    <details className="card" style={{ padding: 12 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>
        🎬 {broll ? `${inside} de ${takes.length} tomas en la mezcla` : `${inside} de ${takes.length} tomas, en este orden`}
      </summary>
      <p className="muted" style={{ margin: '10px 0', fontSize: 13 }}>
        {broll
          ? 'Cada uno de los 10 vídeos las combina a su manera: unos usan una sola toma y otros mezclan varias con cortes y transiciones. Quita las que no quieras que salgan.'
          : 'Las he ordenado por lo que dices y he quitado las repetidas. Si algo no va ahí, muévelo y vuelve a montar.'}
      </p>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {takes.map((t, i) => (
          <li key={t.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', opacity: t.skip ? 0.5 : 1 }}>
            {!broll && <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 'none' }}>
              <button type="button" className="chip" aria-label={`Subir la toma ${t.n}`} disabled={locked !== null || i === 0} onClick={() => move(i, -1)} style={{ padding: '2px 8px' }}>↑</button>
              <button type="button" className="chip" aria-label={`Bajar la toma ${t.n}`} disabled={locked !== null || i === takes.length - 1} onClick={() => move(i, 1)} style={{ padding: '2px 8px' }}>↓</button>
            </span>}
            <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: 12, fontFamily: 'Space Mono, monospace', color: '#8fd0ff' }}>
                Toma {t.n} · {t.durationS.toFixed(0)} s{t.skip ? ' · fuera' : ''}
              </span>
              <span style={{ fontSize: 14, textDecoration: t.skip ? 'line-through' : undefined }}>
                {broll ? null : t.text ? `«${t.text.length > 140 ? `${t.text.slice(0, 140)}…` : t.text}»` : '(sin voz)'}
              </span>
              {t.skip && t.why && <span className="muted" style={{ fontSize: 12 }}>{t.why}</span>}
              {t.url && (
                <a href={t.url} target="_blank" rel="noreferrer" className="muted" style={{ fontSize: 12 }}>Ver la toma</a>
              )}
            </span>
            <button type="button" className="chip" disabled={locked !== null} onClick={() => toggle(i)} style={{ flex: 'none' }}>
              {t.skip ? 'Meter' : 'Quitar'}
            </button>
          </li>
        ))}
      </ol>
      {locked && <p className="muted" style={{ margin: '10px 0 0', fontSize: 13 }}>{locked}</p>}
      {changed && !locked && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
          <button type="button" className="btn btn-primary" disabled={pending || inside === 0} onClick={save}>
            {pending ? 'Guardando…' : broll ? 'Volver a montar con estas tomas' : 'Volver a montar con este orden'}
          </button>
          <span className="muted" style={{ fontSize: 12 }}>Se rehacen los 10 vídeos de este proyecto.</span>
        </div>
      )}
      {error && <p role="alert" style={{ margin: '8px 0 0', fontSize: 13, color: '#ff8a8a' }}>{error}</p>}
    </details>
  );
}
