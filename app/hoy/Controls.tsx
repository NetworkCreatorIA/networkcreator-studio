'use client';

import { useState, useTransition } from 'react';
import { scheduleToday, setAutopilot } from './actions';

export default function Controls({ autopilot }: { autopilot: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <button
        type="button"
        className="btn btn-primary"
        disabled={pending}
        onClick={() => start(async () => {
          const r = await scheduleToday();
          setMsg({ ok: r.ok, text: r.message });
        })}
      >
        {pending ? 'Programando…' : 'Programar el día'}
      </button>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
        <input
          type="checkbox"
          defaultChecked={autopilot}
          disabled={pending}
          onChange={(e) => { const on = e.target.checked; start(() => setAutopilot(on)); }}
        />
        Piloto automático (publicar solo como Trial Reels)
      </label>
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>
        La publicación automática en Instagram llega en la fase 2. De momento puedes descargar cada vídeo y subirlo tú.
      </p>
      {msg && <p role="status" style={{ margin: 0, fontSize: 13, color: msg.ok ? '#8fd0ff' : '#ff8a8a' }}>{msg.text}</p>}
    </section>
  );
}
