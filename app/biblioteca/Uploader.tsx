'use client';

import { useRef, useState } from 'react';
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

export default function Uploader({ userId, idea }: { userId: string; idea?: { id: string; hook: string } | null }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<Kind>('broll');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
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
    if (!idea && kind === 'talking' && list.length > 1) {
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
        takeOf = await createMontage({ count: list.length, ideaId: idea?.id });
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
        const up = await supabase.storage.from('studio-clips').upload(path, file, { contentType: file.type });
        if (up.error) {
          errs.push(`${file.name}: ${up.error.message}`);
        } else {
          try {
            await registerClip({ path, fileName: file.name, kind: idea || takeOf ? 'talking' : kind, ideaId: takeOf ? undefined : idea?.id, takeOf });
            sent++;
          } catch (e) {
            errs.push(`${file.name}: ${e instanceof Error ? e.message : 'error al registrar'}`);
          }
        }
      }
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
        {progress && <p role="status" style={{ margin: 0, fontSize: 14 }}>Subiendo…</p>}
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
        {progress ? `Subiendo ${progress.done} de ${progress.total}…` : 'Nuevo proyecto'}
      </button>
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
      {ask && (
        <div className="card" role="dialog" aria-label="¿Qué son estos vídeos?" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: '#7b5cff' }}>
          <p style={{ margin: 0, fontWeight: 600 }}>Has elegido {ask.length} vídeos hablando. ¿Qué son?</p>
          <button type="button" className="btn btn-primary" onClick={() => send(ask, true)} style={{ textAlign: 'left' }}>
            Un solo vídeo grabado en {ask.length} tomas
            <span style={{ display: 'block', fontSize: 12, fontWeight: 400, opacity: 0.85 }}>Las ordenamos por lo que dices, quitamos las repetidas y las juntamos.</span>
          </button>
          <button type="button" className="btn" onClick={() => send(ask, false)} style={{ textAlign: 'left' }}>
            {ask.length} vídeos distintos
            <span style={{ display: 'block', fontSize: 12, fontWeight: 400, opacity: 0.85 }}>Cada uno es un proyecto con sus 10 vídeos.</span>
          </button>
          <button type="button" className="muted" onClick={() => { setAsk(null); if (input.current) input.current.value = ''; }}
            style={{ background: 'none', border: 0, fontSize: 13, cursor: 'pointer', alignSelf: 'flex-start' }}>Cancelar</button>
        </div>
      )}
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
