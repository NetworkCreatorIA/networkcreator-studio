'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveProfile } from './actions';
import { countWords, MAX_TOPICS, MIN_DESCRIPTION_WORDS, SUGGESTED_TOPICS, TONES } from '@/lib/profile';

type Initial = { content_description: string; topics: string[]; tone: string; audience: string; instagram_handle: string };

export default function ProfileForm({ initial, firstTime }: { initial: Initial; firstTime: boolean }) {
  const router = useRouter();
  const [desc, setDesc] = useState(initial.content_description);
  const [topics, setTopics] = useState<string[]>(initial.topics);
  const [custom, setCustom] = useState('');
  const [tone, setTone] = useState(initial.tone);
  const [audience, setAudience] = useState(initial.audience);
  const [handle, setHandle] = useState(initial.instagram_handle);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();
  const words = countWords(desc);

  const toggle = (t: string) =>
    setTopics((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : cur.length >= MAX_TOPICS ? cur : [...cur, t]));
  const addCustom = () => {
    const t = custom.trim();
    if (t && !topics.some((x) => x.toLowerCase() === t.toLowerCase()) && topics.length < MAX_TOPICS) setTopics([...topics, t]);
    setCustom('');
  };
  const chip = (on: boolean) => ({
    minHeight: 36, fontSize: 13,
    background: on ? 'rgba(123,92,255,.25)' : undefined,
    borderColor: on ? '#7b5cff' : undefined,
  });

  const submit = () =>
    start(async () => {
      setSaved(false);
      const r = await saveProfile({ content_description: desc, topics, tone, audience, instagram_handle: handle });
      if (!r.ok) return setErrors(r.errors);
      setErrors([]);
      setSaved(true);
      if (firstTime) router.push('/ideas');
      else router.refresh();
    });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <label htmlFor="desc" className="eyebrow">¿De qué quieres que vayan tus vídeos?</label>
        <textarea
          id="desc"
          className="input"
          rows={6}
          value={desc}
          maxLength={2000}
          onChange={(e) => setDesc(e.target.value)}
          placeholder="Ej.: Soy azafata y viajo cada semana. Quiero enseñar destinos baratos, trucos para volar y lo que vivo en el avión, con un toque de humor. Me sigue gente joven que quiere viajar más con poco dinero…"
          style={{ resize: 'vertical', minHeight: 140, fontFamily: 'inherit' }}
        />
        <span style={{ fontSize: 12, color: words >= MIN_DESCRIPTION_WORDS ? '#8fd0ff' : '#9a99c9' }}>
          {words} / {MIN_DESCRIPTION_WORDS} palabras mínimo. Cuanto más concreto (quién eres, qué cuentas, a quién), mejores ideas.
        </span>
      </section>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span className="eyebrow">Temáticas (hasta {MAX_TOPICS})</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {[...new Set([...SUGGESTED_TOPICS, ...topics])].map((t) => (
            <button key={t} type="button" className="btn" aria-pressed={topics.includes(t)} onClick={() => toggle(t)} style={chip(topics.includes(t))}>
              {t}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input className="input" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Otra temática…" maxLength={40}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }} />
          <button type="button" className="btn" onClick={addCustom} disabled={!custom.trim() || topics.length >= MAX_TOPICS}>Añadir</button>
        </div>
      </section>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span className="eyebrow">Tono</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {Object.entries(TONES).map(([k, label]) => (
            <button key={k} type="button" className="btn" aria-pressed={tone === k} onClick={() => setTone(k)} style={chip(tone === k)}>
              {label}
            </button>
          ))}
        </div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="eyebrow">¿A quién le hablas? (opcional)</span>
          <input className="input" value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={200} placeholder="Chicas de 20-30 que quieren viajar más" />
        </label>
      </section>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <span className="eyebrow">Instagram</span>
        <input className="input" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@tuusuario" maxLength={80} />
        <button type="button" className="btn" disabled title="Próximamente">Conectar Instagram · próximamente</button>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>
          Cuando conectes tu cuenta, leeremos tus Reels y cuáles funcionan mejor para afinar las ideas y publicar por ti.
          Estamos esperando la aprobación de Meta.
        </p>
      </section>

      {errors.length > 0 && (
        <ul role="alert" style={{ margin: 0, paddingLeft: 18, color: '#ff8a8a', fontSize: 13 }}>
          {errors.map((e) => <li key={e}>{e}</li>)}
        </ul>
      )}
      <button type="button" className="btn btn-primary" onClick={submit} disabled={pending}>
        {pending ? 'Guardando…' : firstTime ? 'Guardar y ver ideas' : 'Guardar'}
      </button>
      {saved && !firstTime && <p role="status" style={{ margin: 0, fontSize: 13, color: '#8fd0ff' }}>Guardado.</p>}
    </div>
  );
}
