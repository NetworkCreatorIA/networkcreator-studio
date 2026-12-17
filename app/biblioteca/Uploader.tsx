'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { registerClip } from './actions';
import { createMontage, finishTakes } from '@/app/proyectos/takes';

type Kind = 'broll' | 'talking' | 'unknown';

const OPTIONS: { kind: Kind; title: string; hint: string }[] = [
  { kind: 'broll', title: 'Vídeos de fondo', hint: 'Quitamos su audio. Solo texto + música' },
  { kind: 'talking', title: 'Vídeos hablando', hint: 'Mantenemos tu voz y ponemos subtítulos' },
  { kind: 'unknown', title: 'Todo mezclado', hint: 'Lo clasificamos nosotros' },
];

const MAX_BYTES = 500 * 1024 * 1024;

/**
 * Sube un archivo a Storage diciendo cuánto lleva (el cliente de Supabase no
 * da progreso). Misma ruta y permisos que supabase.storage.upload.
 */
export function uploadWithProgress(bucket: string, path: string, file: File, token: string, onProgress: (f: number) => void): Promise<string | null> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
    xhr.open('POST', url);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('apikey', process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(null);
      let msg = `error ${xhr.status}`;
      try { msg = JSON.parse(xhr.responseText).message || msg; } catch {}
      resolve(msg);
    };
    xhr.onerror = () => resolve('se ha cortado la conexión');
    xhr.send(file);
  });
}

/** Barra de subida, con el aviso de no cerrar la app hasta el 100 %. */
export function UploadBar({ done, total, frac }: { done: number; total: number; frac: number }) {
  const pct = Math.min(100, Math.round(((done + frac) / Math.max(1, total)) * 100));
  return (
    <div role="status" className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: '#7b5cff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <strong style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 26 }}>{pct}%</strong>
        <span className="muted" style={{ fontSize: 13 }}>Subiendo {Math.min(done + 1, total)} de {total}</span>
      </div>
      <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} style={{ height: 10, borderRadius: 99, background: 'rgba(139,124,246,.18)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(3, pct)}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg,#7b5cff,#8fd0ff)', transition: 'width .3s' }} />
      </div>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: '#ffd27a' }}>
        ⚠️ No cierres la app ni bloquees el móvil hasta que llegue al 100 %: si no, la subida se corta. Después ya puedes cerrarla, el resto lo hacemos nosotros.
      </p>
    </div>
  );
}

export default function Uploader({ userId, idea }: { userId: string; idea?: { id: string; hook: string; kind?: 'broll' | 'talking' } | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<Kind>('broll');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [frac, setFrac] = useState(0);
  // Mientras sube: si intenta cerrar o recargar, el navegador pregunta antes.
  useEffect(() => {
    if (!progress) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [progress]);
  const [errors, setErrors] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  // Varios vídeos hablando: ¿un vídeo grabado en tomas o vídeos distintos?
  const [ask, setAsk] = useState<File[] | null>(null);

  function pick(k: Kind) {
    setKind(k);
    input.current?.click();
  }

  function upload(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files).filter((f) => f.type.startsWith('video/'));
    if (!list.length) return;
    // Una idea es un solo vídeo: si llegan varios, son sus tomas.
    if (idea && list.length > 1) return send(list, true);
    if (!idea && kind !== 'unknown' && list.length > 1) {
      setOpen(false);
      setAsk(list);
      return;
    }
    return send(list, false);
  }

  async function send(list: File[], asTakes: boolean) {
    setAsk(null);
    const supabase = createClient();
    const errs: string[] = [];
    setErrors([]);
    setProgress({ done: 0, total: list.length });
    let takeOf: string | undefined;
    let sent = 0;
    if (asTakes) {
      try {
        takeOf = await createMontage({ count: list.length, ideaId: idea?.id, kind: idea ? (idea.kind ?? 'talking') : kind === 'broll' ? 'broll' : 'talking' });
      } catch (e) {
        setErrors([e instanceof Error ? e.message : 'No se ha podido crear el proyecto']);
        setProgress(null);
        return;
      }
    }

    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      if (file.size > MAX_BYTES) {
        errs.push(`${file.name}: pesa más de 500 MB`);
      } else {
        const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '');
        const path = `${userId}/${crypto.randomUUID()}.${ext}`;
        setFrac(0);
        const { data: sess } = await supabase.auth.getSession();
        let upError = sess.session
          ? await uploadWithProgress('studio-clips', path, file, sess.session.access_token, setFrac)
          : 'vuelve a iniciar sesión';
        // Por si acaso: si la subida con progreso falla, se intenta como antes.
        if (upError && upError !== 'se ha cortado la conexión') {
          const up = await supabase.storage.from('studio-clips').upload(path, file, { contentType: file.type });
          upError = up.error ? up.error.message : null;
        }
        if (upError) {
          errs.push(`${file.name}: ${upError}`);
        } else {
          try {
            await registerClip({ path, fileName: file.name, kind: idea || takeOf ? 'talking' : kind, ideaId: takeOf ? undefined : idea?.id, takeOf });
            sent++;
          } catch (e) {
            errs.push(`${file.name}: ${e instanceof Error ? e.message : 'error al registrar'}`);
          }
        }
      }
      setFrac(0);
      setProgress({ done: i + 1, total: list.length });
    }

    if (takeOf) await finishTakes(takeOf, sent).catch(() => null);
    setErrors(errs);
    setProgress(null);
    setOpen(false);
    if (input.current) input.current.value = '';
    if (idea && !errs.length) router.push('/inicio');
    else router.refresh();
  }

  if (idea) {
    return (
      <section aria-label="Subir grabación" className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: '#7b5cff' }}>
        <span className="eyebrow">Subir la grabación de esta idea</span>
        <p style={{ margin: 0, fontFamily: 'Space Grotesk, sans-serif', fontWeight: 700 }}>“{idea.hook}”</p>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Se sube como vídeo hablando: mantenemos tu voz y le ponemos subtítulos.</p>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>¿Lo grabaste a trozos? Elige todas las tomas a la vez: las ordenamos y las juntamos.</p>
        <button type="button" className="btn btn-primary" disabled={!!progress} onClick={() => input.current?.click()}>
          Elegir vídeo o tomas
        </button>
        <input ref={input} type="file" accept="video/mp4,video/quicktime,video/webm" multiple hidden onChange={(e) => upload(e.target.files)} />
        {progress && <UploadBar done={progress.done} total={progress.total} frac={frac} />}
        {errors.length > 0 && (
          <ul role="alert" style={{ margin: 0, paddingLeft: 18, color: '#ff8a8a', fontSize: 13 }}>
            {errors.map((e) => <li key={e}>{e}</li>)}
          </ul>
        )}
        <a href="/inicio" className="muted" style={{ fontSize: 13 }}>Cancelar</a>
      </section>
    );
  }

  return (
    <section aria-label="Nuevo proyecto" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <button type="button" className="hero-btn" aria-expanded={open} disabled={!!progress} onClick={() => setOpen(!open)}>
        <span className="plus" aria-hidden="true">+</span>
        {progress ? 'Subiendo…' : 'Nuevo proyecto'}
      </button>
      {progress && <UploadBar done={progress.done} total={progress.total} frac={frac} />}
      {open && !progress && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p style={{ margin: 0, fontSize: 14, color: 'var(--text-2)' }}>
            ¿Qué vas a subir? Puedes elegir varios clips a la vez: cada uno da 10 vídeos distintos y se programan solos en tu calendario.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            {OPTIONS.map((o) => (
              <button
                key={o.kind}
                type="button"
                onClick={() => pick(o.kind)}
                className="card"
                style={{ textAlign: 'left', cursor: 'pointer', color: 'var(--text)', borderStyle: 'dashed', display: 'flex', flexDirection: 'column', gap: 4 }}
              >
                <span style={{ fontWeight: 600, fontSize: 15 }}>{o.title}</span>
                <span className="muted" style={{ fontSize: 12 }}>{o.hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {ask && (() => {
        const n = ask.length;
        // Grabados con poco tiempo de diferencia: seguramente son del mismo momento.
        const times = ask.map((f) => f.lastModified).filter((t) => t > 0);
        const close = times.length === n && Math.max(...times) - Math.min(...times) < 3 * 3600 * 1000;
        const talking = kind === 'talking';
        const together = talking
          ? { title: `Un solo vídeo grabado en ${n} tomas`, hint: 'Las ordenamos por lo que dices, quitamos las repetidas y las juntamos.' }
          : { title: 'Mezclarlos en un mismo proyecto', hint: 'Para tomas del mismo sitio o momento: cada uno de los 10 vídeos las combina distinto, con cortes y transiciones, o usa una sola.' };
        const apart = { title: `${n} proyectos distintos`, hint: talking ? 'Cada vídeo es un proyecto con sus 10 vídeos.' : 'Cada clip da sus propios 10 vídeos.' };
        const first = talking || close;
        const opts = [
          { key: 'together', ...together, takes: true, rec: !talking && close },
          { key: 'apart', ...apart, takes: false, rec: !talking && !close },
        ];
        if (!first) opts.reverse();
        return (
          <div className="card" role="dialog" aria-label="¿Qué son estos vídeos?" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: '#7b5cff' }}>
            <p style={{ margin: 0, fontWeight: 600 }}>Has elegido {n} vídeos {talking ? 'hablando' : 'de fondo'}. ¿Qué son?</p>
            {opts.map((o, i) => (
              <button key={o.key} type="button" className={i === 0 ? 'btn btn-primary' : 'btn'} onClick={() => send(ask, o.takes)} style={{ textAlign: 'left' }}>
                {o.title}{o.rec ? ' (recomendado)' : ''}
                <span style={{ display: 'block', fontSize: 12, fontWeight: 400, opacity: 0.85 }}>{o.hint}</span>
              </button>
            ))}
            <button type="button" className="muted" onClick={() => { setAsk(null); if (input.current) input.current.value = ''; }}
              style={{ background: 'none', border: 0, fontSize: 13, cursor: 'pointer', alignSelf: 'flex-start' }}>Cancelar</button>
          </div>
        );
      })()}
      <input
        ref={input}
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        multiple
        hidden
        onChange={(e) => upload(e.target.files)}
      />
      {errors.length > 0 && (
        <ul role="alert" style={{ margin: 0, paddingLeft: 18, color: '#ff8a8a', fontSize: 13 }}>
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
