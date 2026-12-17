'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { prepareScript } from '@/lib/animation';
import { createAnimation, moreSpeeches, approveScript, generateTen, anotherVersion, setAnimationStatus } from './actions';

const err = (t: string) => <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{t}</p>;

/** Paso 1: de qué va el vídeo. */
export function NewAnimation({ disabled, initialTopic = '', ideaId = null }: { disabled: boolean; initialTopic?: string; ideaId?: string | null }) {
  const router = useRouter();
  const [topic, setTopic] = useState(initialTopic);
  const [details, setDetails] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="eyebrow">¿De qué va el vídeo?</span>
        <input className="input" value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={300}
          placeholder="Ej.: por qué cambiar horas por dinero tiene techo" />
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="eyebrow">Detalles (opcional)</span>
        <textarea className="input" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000}
          placeholder="Un dato que quieras decir, un ejemplo tuyo, o pega aquí tu propio speech." style={{ paddingTop: 12 }} />
      </label>
      <button type="button" className="btn btn-primary" disabled={disabled || pending || topic.trim().length < 3}
        onClick={() => start(async () => {
          setMsg(null);
          const r = await createAnimation({ topic, details, ideaId });
          if (r.ok) router.push(`/animaciones/${r.id}`);
          else setMsg(r.error);
        })}>
        {pending ? 'Escribiendo 3 guiones…' : 'Escríbeme 3 guiones'}
      </button>
      {msg && err(msg)}
    </section>
  );
}

type VoiceOpt = { id: string; label: string };

/** Paso 2: elegir uno de los 3 guiones, editarlo (palabras y cifras) y la voz. */
export function ScriptEditor({ id, speeches, voices, voice: initialVoice }: {
  id: string;
  speeches: { titulo: string; lineas: string[] }[];
  voices: VoiceOpt[];
  voice: string;
}) {
  const router = useRouter();
  const [sel, setSel] = useState(0);
  // El último es «el mío»: vacío, para pegar o escribir un guion propio.
  const [texts, setTexts] = useState(() => [...speeches.map((s) => s.lineas.join('\n')), '']);
  const own = sel === speeches.length;
  // «Otros 3»: llegan guiones nuevos; se cambian los tres y se conserva lo que escribiste en «el mío».
  const speechKey = speeches.map((s) => s.lineas.join('\n')).join('\n---\n');
  useEffect(() => {
    setTexts((prev) => [...speeches.map((s) => s.lineas.join('\n')), prev[prev.length - 1] ?? '']);
    setSel((i) => (i >= speeches.length ? speeches.length : 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speechKey]);
  const [voice, setVoice] = useState(initialVoice);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  const text = texts[sel] ?? '';
  const prepared = useMemo(() => prepareScript(text), [text]);
  const changed = prepared.lines.join('\n') !== text.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');

  return (
    <>
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }} role="tablist" aria-label="Guiones">
          {speeches.map((s, i) => (
            <button key={i} type="button" role="tab" className="chip" aria-current={i === sel} aria-selected={i === sel} onClick={() => setSel(i)}>
              {i + 1}. {s.titulo}
            </button>
          ))}
          <button type="button" role="tab" className="chip" aria-current={own} aria-selected={own} onClick={() => setSel(speeches.length)}>
            ✍️ Escribir el mío
          </button>
          <button type="button" className="chip" disabled={pending}
            onClick={() => start(async () => {
              setMsg(null);
              const r = await moreSpeeches(id);
              if (!r.ok) setMsg(r.error);
              else router.refresh();
            })}>
            {pending ? '…' : 'Otros 3'}
          </button>
        </div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="eyebrow">{own ? 'Tu guion · pégalo o escríbelo · una frase por línea' : 'Tu guion · una frase por línea · cambia lo que quieras'}</span>
          <textarea className="input" rows={14} value={text}
            placeholder={own ? 'Empieza con un gancho que pare el scroll.\nLuego cuenta la historia frase a frase.\nY cierra pidiendo que lo envíen o lo guarden.' : undefined} style={{ paddingTop: 12, lineHeight: 1.5 }}
            onChange={(e) => setTexts((t) => t.map((x, i) => (i === sel ? e.target.value : x)))} />
        </label>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {prepared.lines.length} frases · {prepared.words} palabras · ~{prepared.seconds} s
        </p>
        {prepared.warnings.map((w) => <p key={w} style={{ margin: 0, fontSize: 13, color: '#ffd28a' }}>⚠ {w}</p>)}
        {changed && (
          <details>
            <summary className="muted" style={{ fontSize: 13, cursor: 'pointer' }}>Así lo leerá la voz (frases cortas, números en letra{prepared.addedCta ? ', con cierre para compartir' : ''})</summary>
            <ol style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 14, display: 'flex', flexDirection: 'column', gap: 2 }}>
              {prepared.lines.map((l, i) => <li key={i}>{l}</li>)}
            </ol>
          </details>
        )}
      </section>
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="eyebrow">Voz</span>
          <select className="input" value={voice} onChange={(e) => setVoice(e.target.value)}>
            {voices.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
        </label>
        <a href="/voces" className="muted" style={{ fontSize: 13 }}>Escuchar las voces →</a>
        <button type="button" className="btn btn-primary" disabled={pending || prepared.lines.length < 3}
          onClick={() => start(async () => {
            setMsg(null);
            const r = await approveScript({ id, text, voice });
            if (!r.ok) setMsg(r.error);
            else router.refresh();
          })}>
          {pending ? 'Preparando las escenas…' : 'Hacer la primera versión'}
        </button>
        {msg && err(msg)}
      </section>
    </>
  );
}

/** Paso 3: con la primera versión lista, las 10 u otra versión. */
export function VersionActions({ id, canTen }: { id: string; canTen: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useSafeTransition();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {canTen && (
          <button type="button" className="btn btn-primary" disabled={pending} style={{ flex: 1 }}
            onClick={() => start(async () => {
              setMsg(null);
              const r = await generateTen(id);
              if (!r.ok) setMsg(r.error);
              else router.refresh();
            })}>
            Me gusta: generar las 10
          </button>
        )}
        <button type="button" className="btn" disabled={pending} style={{ flex: 1 }}
          onClick={() => start(async () => {
            setMsg(null);
            const r = await anotherVersion(id);
            if (!r.ok) setMsg(r.error);
            else router.push(`/animaciones/${r.id}`);
          })}>
          Otra versión
        </button>
      </div>
      {msg && err(msg)}
    </div>
  );
}

export function VariantButtons({ id, status }: { id: string; status: string }) {
  const [pending, start] = useSafeTransition();
  if (!['ready', 'approved', 'discarded'].includes(status)) return null;
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      {status !== 'approved' && (
        <button type="button" className="btn btn-primary" disabled={pending} style={{ minHeight: 36, fontSize: 13, flex: 1 }}
          onClick={() => start(() => setAnimationStatus(id, 'approved'))}>Aprobar</button>
      )}
      {status !== 'discarded' ? (
        <button type="button" className="btn" disabled={pending} style={{ minHeight: 36, fontSize: 13, flex: 1 }}
          onClick={() => start(() => setAnimationStatus(id, 'discarded'))}>Descartar</button>
      ) : (
        <button type="button" className="btn" disabled={pending} style={{ minHeight: 36, fontSize: 13, flex: 1 }}
          onClick={() => start(() => setAnimationStatus(id, 'ready'))}>Recuperar</button>
      )}
    </div>
  );
}
