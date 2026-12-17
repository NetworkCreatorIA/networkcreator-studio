'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';
import { uploadWithProgress, UploadBar } from '@/app/biblioteca/Uploader';
import { createReference } from './actions';

const MAX_BYTES = 300 * 1024 * 1024;

export default function RefUpload({ userId, disabled }: { userId: string; disabled?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [topic, setTopic] = useState('');
  const [frac, setFrac] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(file: File) {
    setError(null);
    if (!file.type.startsWith('video/')) return setError('Tiene que ser un vídeo.');
    if (file.size > MAX_BYTES) return setError('Es demasiado grande (máximo 300 MB).');
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return setError('Vuelve a entrar en tu cuenta.');
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp4';
    const path = `${userId}/referencias/${crypto.randomUUID()}.${ext}`;
    setFrac(0);
    const err = await uploadWithProgress('studio-clips', path, file, session.access_token, setFrac);
    if (err) { setFrac(null); return setError(`No se ha podido subir: ${err}`); }
    try {
      const r = await createReference({ path, topic });
      if (!r.ok) { setFrac(null); return setError(r.error); }
      router.push(`/referencias/${r.id}`);
    } catch {
      setFrac(null);
      setError('Se ha cortado la conexión. Mira abajo si aparece; si no, súbelo otra vez.');
      router.refresh();
    }
  }

  if (frac !== null) return <UploadBar done={0} total={1} frac={frac} />;
  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={{ fontSize: 14, fontWeight: 600 }}>¿De qué quieres que vaya el tuyo? <span className="muted" style={{ fontWeight: 400 }}>(opcional)</span></span>
        <input className="input" value={topic} maxLength={300} onChange={(e) => setTopic(e.target.value)}
          placeholder="Ej.: 3 errores al empezar en el gimnasio" disabled={disabled} />
      </label>
      <input ref={input} type="file" accept="video/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send(f); }} />
      <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => input.current?.click()}>Subir el reel que me gusta</button>
      <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.45 }}>
        En Instagram: ⋯ → Guardar o descargar, o grabación de pantalla. Hasta 3 minutos. Tarda 1-2 minutos en analizarlo.
      </p>
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8fa3' }}>{error}</p>}
    </section>
  );
}
