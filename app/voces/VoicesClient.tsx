'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { sampleUrl, CLONE_CONSENT, CLONE_MIN_S, CLONE_MAX_S, TEST_MAX_CHARS } from '@/lib/voices';
import { setDefaultVoice, testVoice, registerOwnVoice } from './actions';

type V = { id: string; label: string; gender: 'hombre' | 'mujer'; accent: string };
export type TestRow = { id: string; voice: string; text: string; status: string; url: string | null; error: string | null; unclear: number };
export type OwnRow = { id: string; name: string; status: string; error: string | null };

const STATUS: Record<string, string> = { queued: 'En cola', running: 'Generando…', ready: 'Lista', failed: 'No se pudo generar' };

export default function VoicesClient(props: {
  userId: string; voices: V[]; current: string; tests: TestRow[]; own: OwnRow[]; premium: boolean; isPro: boolean;
}) {
  const [current, setCurrent] = useState(props.current);
  const [pending, start] = useSafeTransition();
  const [err, setErr] = useState<string | null>(null);
  const label = (id: string) => props.voices.find((v) => v.id === id)?.label ?? props.own.find((o) => o.id === id)?.name ?? id;

  const choose = (id: string) =>
    start(async () => {
      setErr(null);
      try {
        await setDefaultVoice(id);
        setCurrent(id);
      } catch (e) {
        setErr((e as Error).message);
      }
    });

  return (
    <>
      {(['hombre', 'mujer'] as const).map((g) => (
        <section key={g} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ fontSize: 17, margin: 0 }}>{g === 'hombre' ? 'Voces de hombre' : 'Voces de mujer'}</h2>
          {props.voices.filter((v) => v.gender === g).map((v) => (
            <div key={v.id} style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingBottom: 10, borderBottom: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span>
                  <strong>{v.label}</strong> <span className="muted" style={{ fontSize: 13 }}>· {v.accent}</span>
                </span>
                {current === v.id ? (
                  <span className="chip" aria-current="true">Tu voz</span>
                ) : (
                  <button type="button" className="btn" disabled={pending} onClick={() => choose(v.id)}>Elegir</button>
                )}
              </div>
              <audio controls preload="none" src={sampleUrl(v.id)} style={{ width: '100%' }} />
            </div>
          ))}
        </section>
      ))}
      {err && <p role="alert" style={{ color: '#ff8a8a', margin: 0 }}>{err}</p>}

      <TryIt voices={props.voices} own={props.own.filter((o) => o.status === 'ready')} tests={props.tests} label={label} initial={current} />

      <OwnVoice {...props} current={current} choose={choose} pending={pending} />
    </>
  );
}

function TryIt({ voices, own, tests, label, initial }: { voices: V[]; own: OwnRow[]; tests: TestRow[]; label: (id: string) => string; initial: string }) {
  const [voice, setVoice] = useState(initial);
  const [text, setText] = useState('');
  const [pending, start] = useSafeTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 style={{ fontSize: 17, margin: 0 }}>Pruébala con tu texto</h2>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>Se genera en nuestro servidor, igual que en tus vídeos. Tarda unos segundos.</p>
      <select className="input" value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Voz">
        {voices.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
        {own.map((o) => <option key={o.id} value={o.id}>{o.name} (tu voz)</option>)}
      </select>
      <textarea
        className="input" rows={3} maxLength={TEST_MAX_CHARS} value={text} onChange={(e) => setText(e.target.value)}
        placeholder="Escribe una o dos frases de tu speech…" aria-label="Texto de prueba"
      />
      <button
        type="button" className="btn btn-primary" disabled={pending || !text.trim()}
        onClick={() => start(async () => {
          setErr(null);
          try {
            await testVoice({ voice, text });
            setText('');
          } catch (e) {
            setErr((e as Error).message);
          }
        })}
      >
        {pending ? 'Enviando…' : 'Escuchar'}
      </button>
      {err && <p role="alert" style={{ color: '#ff8a8a', margin: 0 }}>{err}</p>}
      {tests.map((t) => (
        <div key={t.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ fontSize: 13 }}>
            <strong>{label(t.voice)}</strong> <span className="muted">· {STATUS[t.status] ?? t.status}</span>
          </span>
          <span className="muted" style={{ fontSize: 13 }}>«{t.text}»</span>
          {t.url && <audio controls preload="none" src={t.url} style={{ width: '100%' }} />}
          {t.unclear > 0 && <span className="muted" style={{ fontSize: 12 }}>Ojo: {t.unclear === 1 ? 'una frase no se entiende' : `${t.unclear} frases no se entienden`} del todo. Prueba a escribir los números en letra.</span>}
          {t.status === 'failed' && t.error && <span style={{ color: '#ff8a8a', fontSize: 12 }}>{t.error}</span>}
        </div>
      ))}
    </section>
  );
}

function OwnVoice(props: { userId: string; own: OwnRow[]; premium: boolean; isPro: boolean; current: string; choose: (id: string) => void; pending: boolean }) {
  const [consent, setConsent] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setErr(null);
    // Duración de la grabación (en el navegador, sin subirla aún).
    const secs = await new Promise<number>((res) => {
      const a = new Audio();
      a.preload = 'metadata';
      a.onloadedmetadata = () => res(a.duration);
      a.onerror = () => res(Number.NaN);
      a.src = URL.createObjectURL(file);
    });
    if (Number.isFinite(secs) && (secs < CLONE_MIN_S || secs > CLONE_MAX_S + 30)) {
      setErr(`La grabación tiene que durar entre 1 y 3 minutos (esta dura ${Math.round(secs)} s).`);
      return;
    }
    setBusy(true);
    try {
      const ext = (file.name.split('.').pop() || 'm4a').toLowerCase().replace(/[^a-z0-9]/g, '') || 'm4a';
      const path = `${props.userId}/voz-propia/${crypto.randomUUID()}.${ext}`;
      const up = await createClient().storage.from('studio-clips').upload(path, file, { contentType: file.type || 'audio/mp4' });
      if (up.error) throw up.error;
      await registerOwnVoice({ path, name, consent });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 style={{ fontSize: 17, margin: 0 }}>Mi propia voz <span className="chip" style={{ marginLeft: 6 }}>Pro</span></h2>
      {!props.premium ? (
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Muy pronto: sube una grabación tuya y tus vídeos animados sonarán con tu voz.</p>
      ) : !props.isPro ? (
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>Disponible en el plan Pro.</p>
      ) : (
        <>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            Graba entre 1 y 3 minutos hablando tranquilo, en un sitio sin ruido, y súbelo. Solo puedes subir tu propia voz.
          </p>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="Nombre (por ejemplo, «Mi voz»)" aria-label="Nombre de la voz" />
          <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ marginTop: 3 }} />
            <span>{CLONE_CONSENT}</span>
          </label>
          <input ref={input} type="file" accept="audio/*" hidden onChange={(e) => upload(e.target.files)} />
          <button type="button" className="btn btn-primary" disabled={!consent || busy} onClick={() => input.current?.click()}>
            {busy ? 'Subiendo…' : 'Subir mi grabación'}
          </button>
        </>
      )}
      {err && <p role="alert" style={{ color: '#ff8a8a', margin: 0 }}>{err}</p>}
      {props.own.map((o) => (
        <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span>
            <strong>{o.name}</strong> <span className="muted" style={{ fontSize: 13 }}>· {STATUS[o.status] ?? o.status}</span>
            {o.status === 'failed' && o.error && <span style={{ color: '#ff8a8a', fontSize: 12, display: 'block' }}>{o.error}</span>}
          </span>
          {o.status === 'ready' && (props.current === o.id ? <span className="chip">Tu voz</span> : (
            <button type="button" className="btn" disabled={props.pending} onClick={() => props.choose(o.id)}>Elegir</button>
          ))}
        </div>
      ))}
    </section>
  );
}
