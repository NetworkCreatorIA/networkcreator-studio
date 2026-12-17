'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { scheduleProject } from '../actions';
import StyleEditor, { type EditableVideo } from './StyleEditor';
import { EditChatButton } from '@/app/EditChat';
import TrendAudioHint from '@/app/TrendAudioHint';
import type { TrendAudio } from '@/lib/trends';
import { addDays, intervalSlots, localDate, suggestStart, DEFAULT_TZ, INTERVALS, RECOMMENDED_EVERY, RECOMMENDED_START } from '@/lib/schedule';

export type ReviewVideo = EditableVideo & { url: string | null; look: string; trendAudio: TrendAudio | null; music: string | null; sceneAtDrop: boolean };

const EVERY_LABEL: Record<number, string> = { 30: '30 min', 60: '1 hora', 90: '1 h 30', 120: '2 horas' };
const hhmm = (d: Date) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
const minLabel = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Revisar los vídeos del proyecto y dar el visto bueno para programarlos. */
export default function ReviewSchedule({
  clipId, videos, today, suggestion, taken, dailyLimit, hasPlan, kind, clipUrl, subSample,
}: {
  clipId: string;
  kind: 'broll' | 'talking';
  clipUrl: string | null;
  subSample: string | null;
  videos: ReviewVideo[];
  today: string;
  suggestion: { date: string; startMin: number } | null;
  taken: number[];
  dailyLimit: number;
  hasPlan: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const [off, setOff] = useState<Set<string>>(new Set());
  const [date, setDate] = useState(suggestion?.date ?? addDays(today, 1));
  const [startMin, setStartMin] = useState(suggestion?.startMin ?? RECOMMENDED_START);
  const [every, setEvery] = useState<number>(RECOMMENDED_EVERY);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);

  const chosen = videos.filter((v) => !off.has(v.id));
  const slots = useMemo(() => intervalSlots(date, startMin, every, chosen.length), [date, startMin, every, chosen.length]);
  const days = Array.from({ length: 8 }, (_, i) => addDays(today, i));
  const times = useMemo(() => {
    const base = Array.from({ length: 48 }, (_, i) => i * 30);
    return base.includes(startMin) ? base : [...base, startMin].sort((a, b) => a - b);
  }, [startMin]);
  const dayLabel = (d: string, i: number) =>
    i === 0 ? 'Hoy' : i === 1 ? 'Mañana'
      : new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, weekday: 'short', day: 'numeric' }).format(new Date(`${d}T12:00:00Z`)).replace('.', '');
  const last = slots[slots.length - 1];
  const crosses = last && localDate(last) !== date;

  function toggle(id: string) {
    setOff((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  /** Al cambiar de día o de intervalo, la mejor hora para ese día. */
  function pick(d: string, ev: number) {
    setDate(d);
    setEvery(ev);
    const s = suggestStart({ taken, n: Math.max(1, chosen.length), dailyLimit, now: new Date(), everyMin: ev, from: d, days: 1 });
    if (s) setStartMin(s.startMin);
    else if (d !== today) setStartMin(RECOMMENDED_START);
  }

  function approve() {
    setError(null);
    start(async () => {
      const r = await scheduleProject({ clipId, date, startMin, everyMin: every, variantIds: chosen.map((v) => v.id) });
      if (!r.ok) setError(r.error);
      else router.refresh();
    });
  }

  return (
    <>
      {editing !== null && videos[editing] && (
        <StyleEditor video={videos[editing]} index={editing} siblings={videos.map((x, j) => ({ id: x.id, n: j + 1, phrase: x.phrase })).filter((x) => x.id !== videos[editing].id)} kind={kind} clipUrl={clipUrl}
          subSample={subSample} onClose={() => setEditing(null)} />
      )}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
          <h2 style={{ fontSize: 20 }}>1. Revisa los vídeos</h2>
          <span className="muted" style={{ fontSize: 13 }}>{chosen.length} de {videos.length} elegidos</span>
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Dale al play para verlos. Quita los que no te convenzan, toca «Editar» para cambiar la frase y los colores, o «✨ Cambiar con IA» y pídeselo con tus palabras.</p>
        <ul className="grid-916" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {videos.map((v, i) => {
            const on = !off.has(v.id);
            return (
              <li key={v.id} className="tile" style={{ opacity: on ? 1 : 0.45 }}>
                <div className="tile-media">
                  {v.url && <video src={`${v.url}#t=0.6`} controls playsInline preload="metadata" />}
                  <span className="tile-badge">#{i + 1}</span>
                </div>
                <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3 }}>{v.phrase ?? 'Vídeo hablando'}</span>
                <span className="muted" style={{ fontSize: 11, fontFamily: 'Space Mono, monospace' }}>{v.look}</span>
                <TrendAudioHint audio={v.trendAudio} kind={kind} music={v.music} sceneAtDrop={v.sceneAtDrop} compact />
                <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="chip" aria-pressed={on} onClick={() => toggle(v.id)}
                    style={{ minHeight: 32, fontSize: 12, padding: '0 10px',
                      background: on ? 'rgba(123,92,255,.22)' : undefined, borderColor: on ? '#7b5cff' : undefined }}>
                    {on ? '✓ Incluido' : 'Quitado · poner'}
                  </button>
                  <button type="button" className="chip" onClick={() => setEditing(i)} style={{ minHeight: 32, fontSize: 12, padding: '0 10px' }}>
                    ✎ Editar
                  </button>
                  <EditChatButton kind="variant" id={v.id} title={`Vídeo #${i + 1}${v.phrase ? ` · ${v.phrase}` : ''}`} variant={kind} compact />
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <h2 style={{ fontSize: 20 }}>2. Programa los {chosen.length} reels de prueba</h2>

        <div style={{ borderRadius: 14, padding: '12px 14px', background: 'rgba(143,208,255,.08)', border: '1px solid rgba(143,208,255,.3)' }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: '#8fd0ff' }}>★ Mi recomendación: uno cada hora desde las 9:00</p>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
            Cada reel de prueba tiene su hora para que Instagram lo enseñe a gente nueva sin que compita con los otros nueve.
            Salen de 9:00 a 18:00 y por la noche ya ves cuáles funcionan. Si tienes prisa, cada 30 min; si quieres cubrir también la noche, cada 2 horas.
          </p>
        </div>

        <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <legend className="eyebrow" style={{ marginBottom: 8 }}>Día</legend>
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
            {days.map((d, i) => (
              <button key={d} type="button" className="chip" aria-current={d === date ? 'true' : undefined} onClick={() => pick(d, every)} style={{ flex: 'none', textTransform: 'capitalize' }}>
                {dayLabel(d, i)}
              </button>
            ))}
          </div>
        </fieldset>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2fr)', gap: 12, alignItems: 'end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="eyebrow">Desde</span>
            <select className="input" value={startMin} onChange={(e) => setStartMin(Number(e.target.value))}>
              {times.map((m) => <option key={m} value={m}>{minLabel(m)}</option>)}
            </select>
          </label>
          <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
            <legend className="eyebrow" style={{ marginBottom: 8 }}>Uno cada</legend>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {INTERVALS.map((m) => (
                <button key={m} type="button" className="chip" aria-current={m === every ? 'true' : undefined} onClick={() => pick(date, m)} style={{ minHeight: 36, padding: '0 11px', fontSize: 13 }}>
                  {EVERY_LABEL[m]}{m === RECOMMENDED_EVERY ? ' ★' : ''}
                </button>
              ))}
            </div>
          </fieldset>
        </div>

        {chosen.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="eyebrow">Así saldrán</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {slots.map((s, i) => (
                <span key={i} style={{ fontFamily: 'Space Mono, monospace', fontSize: 13, padding: '4px 9px', borderRadius: 8,
                  background: 'rgba(123,92,255,.14)', color: localDate(s) !== date ? '#8fd0ff' : 'var(--text)' }}>
                  {hhmm(s)}
                </span>
              ))}
            </div>
            <span className="muted" style={{ fontSize: 12 }}>
              De {hhmm(slots[0])} a {hhmm(last)}{crosses ? ' del día siguiente (en azul, de madrugada)' : ''}.
            </span>
          </div>
        )}

        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{error}</p>}
        {hasPlan ? (
          <button type="button" className="btn btn-primary" disabled={pending || !chosen.length} onClick={approve} style={{ minHeight: 52, fontSize: 16 }}>
            {pending ? 'Programando…' : `✓ Doy el visto bueno: programar ${chosen.length}`}
          </button>
        ) : (
          <a className="btn btn-primary" href="/perfil">Activa un plan para programarlos</a>
        )}
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>
          Se publican solos a su hora, aunque estés durmiendo. Instagram aún no está conectado:
          hasta entonces los tienes en el Calendario a su hora para descargarlos.
        </p>
      </section>
    </>
  );
}
