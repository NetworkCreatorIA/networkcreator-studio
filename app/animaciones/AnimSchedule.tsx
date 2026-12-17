'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { scheduleAnimations, unscheduleAnimations } from './actions';
import { addDays, intervalSlots, suggestStart, DEFAULT_TZ, INTERVALS, RECOMMENDED_EVERY, RECOMMENDED_START } from '@/lib/schedule';

const EVERY_LABEL: Record<number, string> = { 30: '30 min', 60: '1 hora', 90: '1 h 30', 120: '2 horas' };
const hhmm = (d: Date) => new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const minLabel = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Programar los vídeos animados aprobados (comparten huecos y límite diario con los de clips). */
export default function AnimSchedule({ rootId, approved, today, taken, dailyLimit }: {
  rootId: string;
  approved: { id: string; label: string }[];
  today: string;
  taken: number[];
  dailyLimit: number;
}) {
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const first = useMemo(() => suggestStart({ taken, n: Math.max(1, approved.length), dailyLimit, now: new Date() }), [taken, approved.length, dailyLimit]);
  const [date, setDate] = useState(first?.date ?? addDays(today, 1));
  const [startMin, setStartMin] = useState(first?.startMin ?? RECOMMENDED_START);
  const [every, setEvery] = useState<number>(RECOMMENDED_EVERY);
  const [error, setError] = useState<string | null>(null);
  const slots = useMemo(() => intervalSlots(date, startMin, every, approved.length), [date, startMin, every, approved.length]);
  const days = Array.from({ length: 8 }, (_, i) => addDays(today, i));
  const times = useMemo(() => {
    const base = Array.from({ length: 48 }, (_, i) => i * 30);
    return base.includes(startMin) ? base : [...base, startMin].sort((a, b) => a - b);
  }, [startMin]);
  const dayLabel = (d: string, i: number) =>
    i === 0 ? 'Hoy' : i === 1 ? 'Mañana'
      : new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, weekday: 'short', day: 'numeric' }).format(new Date(`${d}T12:00:00Z`)).replace('.', '');

  function pick(d: string, ev: number) {
    setDate(d);
    setEvery(ev);
    const s = suggestStart({ taken, n: Math.max(1, approved.length), dailyLimit, now: new Date(), everyMin: ev, from: d, days: 1 });
    if (s) setStartMin(s.startMin);
    else if (d !== today) setStartMin(RECOMMENDED_START);
  }

  if (!approved.length) return null;
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <h2 style={{ fontSize: 18, margin: 0 }}>Programar {approved.length === 1 ? 'el vídeo aprobado' : `los ${approved.length} aprobados`}</h2>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Salen como reels de prueba, uno cada cierto tiempo. Cuentan junto a tus otros vídeos para el límite diario de tu plan.</p>
      <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', gap: 8, overflowX: 'auto' }}>
        <legend className="eyebrow" style={{ marginBottom: 8 }}>Día</legend>
        {days.map((d, i) => (
          <button key={d} type="button" className="chip" aria-current={d === date ? 'true' : undefined} onClick={() => pick(d, every)} style={{ flex: 'none', textTransform: 'capitalize' }}>
            {dayLabel(d, i)}
          </button>
        ))}
      </fieldset>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="eyebrow">Empieza</span>
          <select className="input" value={startMin} onChange={(e) => setStartMin(Number(e.target.value))} style={{ width: 120 }}>
            {times.map((m) => <option key={m} value={m}>{minLabel(m)}</option>)}
          </select>
        </label>
        <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <legend className="eyebrow" style={{ marginBottom: 6 }}>Cada</legend>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {INTERVALS.map((ev) => (
              <button key={ev} type="button" className="chip" aria-current={ev === every ? 'true' : undefined} onClick={() => pick(date, ev)}>{EVERY_LABEL[ev]}</button>
            ))}
          </div>
        </fieldset>
      </div>
      <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {approved.map((a, i) => <li key={a.id}><span style={{ fontFamily: 'Space Mono, monospace', color: '#8fd0ff' }}>{slots[i] ? hhmm(slots[i]) : ''}</span> · {a.label}</li>)}
      </ol>
      <button type="button" className="btn btn-primary" disabled={pending}
        onClick={() => start(async () => {
          setError(null);
          const r = await scheduleAnimations({ rootId, date, startMin, everyMin: every, ids: approved.map((a) => a.id) });
          if (!r.ok) setError(r.error);
          else router.refresh();
        })}>
        {pending ? 'Programando…' : `Programar ${approved.length}`}
      </button>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{error}</p>}
    </section>
  );
}

export function AnimUnschedule({ rootId, count, next }: { rootId: string; count: number; next: string | null }) {
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  if (!count) return null;
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <strong>📅 {count === 1 ? '1 vídeo programado' : `${count} vídeos programados`}{next ? ` · el primero sale ${next}` : ''}</strong>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <a className="btn" href="/calendario" style={{ flex: 1 }}>Ver calendario</a>
        <button type="button" className="btn" disabled={pending} style={{ flex: 1 }}
          onClick={() => start(async () => {
            setError(null);
            const r = await unscheduleAnimations(rootId);
            if (!r.ok) setError(r.error);
            else router.refresh();
          })}>
          Cambiar horario
        </button>
      </div>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{error}</p>}
    </section>
  );
}
