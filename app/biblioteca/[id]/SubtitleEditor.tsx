'use client';

import { useRef, useState, useTransition } from 'react';
import { saveSubtitles } from './actions';

type Line = { start: number; text: string };

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function SubtitleEditor({ clipId, videoUrl, lines }: { clipId: string; videoUrl: string | null; lines: Line[] }) {
  const video = useRef<HTMLVideoElement>(null);
  const [texts, setTexts] = useState(lines.map((l) => l.text));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const changed = texts.map((t, i) => t !== lines[i].text);

  const save = () =>
    start(async () => {
      const edits = texts.flatMap((text, index) => (changed[index] ? [{ index, text }] : []));
      if (!edits.length) return setMsg({ ok: true, text: 'No hay cambios.' });
      const r = await saveSubtitles(clipId, edits);
      setMsg(r.ok ? { ok: true, text: 'Guardado. Las variantes nuevas saldrán con este texto.' } : { ok: false, text: r.error });
    });

  return (
    <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', alignItems: 'start' }}>
      {videoUrl && (
        <video ref={video} src={videoUrl} controls playsInline preload="metadata"
          style={{ width: '100%', maxWidth: 320, aspectRatio: '9 / 16', borderRadius: 12, background: '#000', position: 'sticky', top: 16 }} />
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Corrige lo que no esté bien. Toca el tiempo para oír esa parte. Si borras una línea, no saldrá.
        </p>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {lines.map((l, i) => (
            <li key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button type="button" className="btn" aria-label={`Ir a ${fmt(l.start)}`}
                onClick={() => { if (video.current) { video.current.currentTime = l.start; void video.current.play(); } }}
                style={{ minHeight: 36, padding: '0 8px', fontFamily: 'Space Mono, monospace', fontSize: 12, flex: 'none' }}>
                {fmt(l.start)}
              </button>
              <input className="input" value={texts[i]} maxLength={120} aria-label={`Subtítulo ${i + 1}`}
                onChange={(e) => setTexts(texts.map((t, j) => (j === i ? e.target.value : t)))}
                style={{ borderColor: changed[i] ? '#7b5cff' : undefined }} />
            </li>
          ))}
        </ol>
        <button type="button" className="btn btn-primary" disabled={pending || !changed.some(Boolean)} onClick={save}>
          {pending ? 'Guardando…' : 'Guardar subtítulos'}
        </button>
        {msg && <p role="status" style={{ margin: 0, fontSize: 13, color: msg.ok ? '#8fd0ff' : '#ff8a8a' }}>{msg.text}</p>}
      </div>
    </div>
  );
}
