'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useState } from 'react';
import { requestIdeas, setIdeaStatus } from './actions';

export type IdeaRow = {
  id: string;
  title: string;
  hook: string;
  status: 'new' | 'saved' | 'recorded' | 'discarded';
  content: { beats?: string[]; cta?: string; on_screen_text?: string; shot?: string; duration_s?: number; topic?: string; format?: string };
};

export function RequestIdeas({ disabled, topics }: { disabled: boolean; topics: string[] }) {
  const [focus, setFocus] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useSafeTransition();
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="eyebrow">¿Sobre algo en concreto hoy? (opcional)</span>
        <input className="input" value={focus} onChange={(e) => setFocus(e.target.value)} maxLength={200}
          placeholder={topics.length ? `Ej.: ${topics[0].toLowerCase()}, algo que me pasó esta semana…` : 'Algo que te pasó esta semana…'} />
      </label>
      <button type="button" className="btn btn-primary" disabled={disabled || pending}
        onClick={() => start(async () => {
          setMsg(null);
          const r = await requestIdeas(focus);
          setMsg(r.ok ? { ok: true, text: `${r.created} ideas nuevas.` } : { ok: false, text: r.error });
        })}>
        {pending ? 'Pensando ideas…' : 'Dame 5 ideas para grabar'}
      </button>
      {msg && <p role="status" style={{ margin: 0, fontSize: 13, color: msg.ok ? '#8fd0ff' : '#ff8a8a' }}>{msg.text}</p>}
    </section>
  );
}

export function IdeaCard({ idea }: { idea: IdeaRow }) {
  const [pending, start] = useSafeTransition();
  const [open, setOpen] = useState(idea.status !== 'recorded');
  const c = idea.content ?? {};
  const set = (s: 'new' | 'saved' | 'discarded') => start(() => setIdeaStatus(idea.id, s));
  return (
    <li className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10, opacity: idea.status === 'recorded' ? 0.7 : 1 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <span className="eyebrow" style={{ fontSize: 11 }}>
          {[c.topic, c.format, c.duration_s ? `${c.duration_s} s` : null].filter(Boolean).join(' · ')}
        </span>
        {idea.status === 'saved' && <span style={{ fontSize: 12, color: '#8fd0ff' }}>Guardada</span>}
        {idea.status === 'recorded' && <span style={{ fontSize: 12, color: '#8fd0ff' }}>Grabada</span>}
      </div>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
        style={{ all: 'unset', cursor: 'pointer', fontFamily: 'Space Grotesk, sans-serif', fontSize: 18, fontWeight: 700, lineHeight: 1.25 }}>
        “{idea.hook}”
      </button>
      {open && (
        <>
          {!!c.beats?.length && (
            <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14 }}>
              {c.beats.map((b, i) => <li key={i}>{b}</li>)}
            </ol>
          )}
          {c.cta && <p style={{ margin: 0, fontSize: 14 }}><strong>Cierre:</strong> {c.cta}</p>}
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            {c.shot && <>Cómo grabarlo: {c.shot}<br /></>}
            {c.on_screen_text && <>Portada: “{c.on_screen_text}”</>}
          </p>
        </>
      )}
      {idea.status !== 'recorded' && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <a className="btn btn-primary" href={`/inicio?idea=${idea.id}`} style={{ minHeight: 36, fontSize: 13 }}>Ya lo he grabado: subir</a>
          <a className="btn" href={`/animaciones?idea=${idea.id}`} style={{ minHeight: 36, fontSize: 13 }}>Hacerlo animado</a>
          {idea.status === 'saved' ? (
            <button type="button" className="btn" disabled={pending} onClick={() => set('new')} style={{ minHeight: 36, fontSize: 13 }}>Quitar de guardadas</button>
          ) : (
            <button type="button" className="btn" disabled={pending} onClick={() => set('saved')} style={{ minHeight: 36, fontSize: 13 }}>Guardar</button>
          )}
          <button type="button" className="btn" disabled={pending} onClick={() => set('discarded')} style={{ minHeight: 36, fontSize: 13 }}>Descartar</button>
        </div>
      )}
    </li>
  );
}
