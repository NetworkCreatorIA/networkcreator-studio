'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSafeTransition } from './useSafeTransition';
import { loadEditChat, sendEdit, editTargetStatus, type ChatMessage, type EditKind } from './editchat-actions';

const BUSY = ['queued', 'running', 'rendering'];

const SUGGEST: Record<'broll' | 'talking' | 'animation', string[]> = {
  broll: ['Texto más grande', 'Música más épica', 'Cambia la frase por algo más directo', 'Texto arriba', 'Colores más cálidos', 'Que dure menos'],
  talking: ['Gancho más corto', 'Subtítulos amarillos', 'Música más tranquila', 'Otra letra más elegante', 'Vídeo en blanco y negro'],
  animation: ['Voz de mujer', 'Fondo claro', 'Habla un poco más rápido', 'Quita la tercera frase', 'Gancho más fuerte', 'Música más épica'],
};

/** Botón «✨ Cambiar con IA» que abre el chat de edición de un vídeo. */
export function EditChatButton({ kind, id, title, variant, compact }: {
  kind: EditKind; id: string; title: string; variant: 'broll' | 'talking' | 'animation'; compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={compact ? 'chip' : 'btn'} onClick={() => setOpen(true)}
        style={compact ? { minHeight: 32, fontSize: 12, padding: '0 10px' } : { minHeight: 40, fontSize: 14 }}>
        ✨ Cambiar con IA
      </button>
      {open && <EditChat kind={kind} id={id} title={title} variant={variant} onClose={() => setOpen(false)} />}
    </>
  );
}

export default function EditChat({ kind, id, title, variant, onClose }: {
  kind: EditKind; id: string; title: string; variant: 'broll' | 'talking' | 'animation'; onClose: () => void;
}) {
  const router = useRouter();
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [rerendering, setRerendering] = useState(false);
  const [pending, start] = useSafeTransition();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadEditChat(kind, id).then(setMsgs, () => setMsgs([]));
    // Si al abrir aún se está montando, se espera a que acabe.
    editTargetStatus(kind, id).then((st) => { if (st && BUSY.includes(st.status)) setRerendering(true); }, () => {});
  }, [kind, id]);

  // Mientras se vuelve a montar: se mira cada 4 s y, al acabar, se dice cómo ha salido y se puede seguir.
  useEffect(() => {
    if (!rerendering) return;
    let alive = true;
    const t = setInterval(async () => {
      const st = await editTargetStatus(kind, id).catch(() => null);
      if (!alive || !st || BUSY.includes(st.status)) return;
      setRerendering(false);
      const ok = st.status !== 'failed';
      setMsgs((x) => [...(x ?? []), {
        role: 'assistant',
        text: ok ? '✓ Ya está montado con los cambios. Dale al play y dime si quieres algo más.'
          : `✗ No ha salido bien al montarlo${st.error ? ` (${st.error.slice(0, 120)})` : ''}. Pídemelo otra vez y lo vuelvo a intentar.`,
        changes: null,
      }]);
      router.refresh();
    }, 4000);
    return () => { alive = false; clearInterval(t); };
  }, [rerendering, kind, id, router]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs, pending]);

  function close() {
    if (rerendering) router.refresh();
    onClose();
  }

  function send(raw: string) {
    const m = raw.trim();
    if (m.length < 2 || pending) return;
    setError(null);
    setText('');
    setMsgs((x) => [...(x ?? []), { role: 'user', text: m, changes: null }]);
    start(async () => {
      const r = await sendEdit({ kind, id, message: m });
      if (!r.ok) {
        setError(r.error);
        setMsgs((x) => (x ?? []).slice(0, -1));
        setText(m);
        return;
      }
      setMsgs((x) => [...(x ?? []), { role: 'assistant', text: r.reply, changes: r.changes.length ? r.changes : null }]);
      if (r.changes.length) setRerendering(true);
    });
  }

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={`Cambiar ${title} con IA`} onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="sheet" style={{ display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '92dvh' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: 20, margin: 0 }}>✨ Cambiar con IA</h2>
            <span className="muted" style={{ fontSize: 12, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</span>
          </div>
          <button type="button" className="btn" onClick={close} aria-label="Cerrar" style={{ minHeight: 40, padding: '0 14px', flex: 'none' }}>✕</button>
        </div>

        <div role="log" aria-live="polite" style={{ flex: 1, minHeight: 160, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {msgs === null && <p className="muted" style={{ fontSize: 13 }}>Cargando…</p>}
          {msgs?.length === 0 && (
            <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
              Dime qué cambiarías, con tus palabras. Lo vuelvo a montar en 1-3 minutos{kind === 'animation' ? ' (si cambias el guion o la voz, algo más)' : ''}.
            </p>
          )}
          {msgs?.map((m, i) => (
            <div key={i} style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '85%', padding: '9px 12px', borderRadius: 14, fontSize: 14, lineHeight: 1.45,
              background: m.role === 'user' ? 'rgba(123,92,255,.28)' : 'var(--panel)', border: m.role === 'user' ? '1px solid #7b5cff' : '1px solid var(--border)',
            }}>
              {m.text}
              {m.changes && <div style={{ marginTop: 6, fontSize: 12, color: '#8fd0ff' }}>✓ Cambiado: {m.changes.join(', ')}</div>}
            </div>
          ))}
          {pending && <div className="muted" style={{ alignSelf: 'flex-start', fontSize: 13 }}>Pensando…</div>}
          <div ref={end} />
        </div>

        {rerendering && (
          <p role="status" style={{ margin: 0, fontSize: 13, color: '#8fd0ff' }}>
            🎬 Lo estoy volviendo a montar (1-3 min). Te aviso aquí cuando esté y podrás pedirme lo siguiente. Si cierras, aparece solo en la página.
          </p>
        )}
        {(msgs?.length ?? 0) === 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {SUGGEST[variant].map((s) => (
              <button key={s} type="button" className="chip" disabled={pending} onClick={() => send(s)} style={{ minHeight: 32, fontSize: 12, padding: '0 10px' }}>{s}</button>
            ))}
          </div>
        )}
        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{error}</p>}
        <form onSubmit={(e) => { e.preventDefault(); send(text); }} style={{ display: 'flex', gap: 8 }}>
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={600} disabled={pending || rerendering}
            placeholder={rerendering && kind === 'variant' ? 'Espera a que termine de montarse' : 'Ej.: pon el texto más grande y la música más épica'} aria-label="Qué quieres cambiar" />
          <button type="submit" className="btn btn-primary" disabled={pending || text.trim().length < 2 || rerendering} style={{ flex: 'none', minHeight: 48 }}>
            Enviar
          </button>
        </form>
      </div>
    </div>
  );
}
