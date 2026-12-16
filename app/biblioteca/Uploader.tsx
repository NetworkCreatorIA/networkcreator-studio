'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';

type Kind = 'broll' | 'talking' | 'unknown';

const OPTIONS: { kind: Kind; title: string; hint: string }[] = [
  { kind: 'broll', title: 'Vídeos de fondo', hint: 'Quitamos su audio. Solo texto + música' },
  { kind: 'talking', title: 'Vídeos hablando', hint: 'Mantenemos tu voz y ponemos subtítulos' },
  { kind: 'unknown', title: 'Todo mezclado', hint: 'Lo clasificamos nosotros' },
];

const MAX_BYTES = 500 * 1024 * 1024;

export default function Uploader({ userId }: { userId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<Kind>('broll');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  function pick(k: Kind) {
    setKind(k);
    input.current?.click();
  }

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const supabase = createClient();
    const list = Array.from(files).filter((f) => f.type.startsWith('video/'));
    const errs: string[] = [];
    setErrors([]);
    setProgress({ done: 0, total: list.length });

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
          const ins = await supabase.from('studio_clips').insert({
            user_id: userId,
            kind,
            kind_source: 'user',
            storage_path: path,
            file_name: file.name.slice(0, 200),
          });
          if (ins.error) errs.push(`${file.name}: ${ins.error.message}`);
        }
      }
      setProgress({ done: i + 1, total: list.length });
    }

    setErrors(errs);
    setProgress(null);
    if (input.current) input.current.value = '';
    router.refresh();
  }

  return (
    <section aria-label="Añadir clips" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <span className="eyebrow" style={{ color: 'var(--muted)' }}>Añadir clips</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
        {OPTIONS.map((o) => (
          <button
            key={o.kind}
            type="button"
            disabled={!!progress}
            onClick={() => pick(o.kind)}
            className="card"
            style={{ textAlign: 'left', cursor: 'pointer', color: 'var(--text)', borderStyle: 'dashed', display: 'flex', flexDirection: 'column', gap: 4 }}
          >
            <span style={{ fontWeight: 600, fontSize: 15 }}>{o.title}</span>
            <span className="muted" style={{ fontSize: 12 }}>{o.hint}</span>
          </button>
        ))}
      </div>
      <input
        ref={input}
        type="file"
        accept="video/mp4,video/quicktime,video/webm"
        multiple
        hidden
        onChange={(e) => upload(e.target.files)}
      />
      {progress && (
        <p role="status" style={{ margin: 0, fontSize: 14 }}>
          Subiendo {progress.done} de {progress.total}…
        </p>
      )}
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
