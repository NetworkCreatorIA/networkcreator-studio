'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { prepareTrackUpload, registerTrack } from './actions';

/** Varias pistas a la vez; el título sale del nombre del archivo. */
export default function TrackUploader({ styles }: { styles: { id: string; label: string }[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [style, setStyle] = useState(styles[0].id);
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const supabase = createClient();
    const list = Array.from(files);
    const errs: string[] = [];
    setErrors([]);
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      setProgress(`Subiendo ${i + 1} de ${list.length}…`);
      const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      // Algunos navegadores no dan tipo a los .m4a: lo deducimos.
      const type = file.type || (/\.m4a$/i.test(file.name) ? 'audio/x-m4a' : /\.mp3$/i.test(file.name) ? 'audio/mpeg' : '');
      try {
        const prep = await prepareTrackUpload({ style, title, contentType: type, size: file.size });
        if ('error' in prep) { errs.push(`${file.name}: ${prep.error}`); continue; }
        const up = await supabase.storage.from('studio-music').uploadToSignedUrl(prep.path, prep.token, file, { contentType: type });
        if (up.error) { errs.push(`${file.name}: ${up.error.message}`); continue; }
        const reg = await registerTrack({ style, title, path: prep.path });
        if ('error' in reg) errs.push(`${file.name}: ${reg.error}`);
      } catch (e) {
        errs.push(`${file.name}: ${e instanceof Error ? e.message : 'error'}`);
      }
    }
    setErrors(errs);
    setProgress(null);
    if (input.current) input.current.value = '';
    router.refresh();
  }

  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <span className="eyebrow">Subir música</span>
      <div role="radiogroup" aria-label="Estilo" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {styles.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={style === s.id} className="btn"
            onClick={() => setStyle(s.id)}
            style={{ minHeight: 40, fontSize: 14, borderColor: style === s.id ? '#7b5cff' : undefined, background: style === s.id ? 'rgba(123,92,255,0.18)' : undefined }}>
            {s.label}
          </button>
        ))}
      </div>
      <button type="button" className="btn btn-primary" disabled={!!progress} onClick={() => input.current?.click()}>
        Elegir pistas (mp3, m4a, wav)
      </button>
      <input ref={input} type="file" multiple accept="audio/*,.mp3,.m4a,.wav,.aac" hidden onChange={(e) => upload(e.target.files)} />
      {progress && <p role="status" style={{ margin: 0, fontSize: 14 }}>{progress}</p>}
      {errors.length > 0 && (
        <ul role="alert" style={{ margin: 0, paddingLeft: 18, color: '#ff8a8a', fontSize: 13 }}>
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
    </section>
  );
}
