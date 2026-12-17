'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { saveProfile } from './actions';
import { aboutLevel, countWords, MAX_ABOUT_CHARS, MAX_TOPICS, MIN_DESCRIPTION_WORDS, SUGGESTED_TOPICS, TONES } from '@/lib/profile';

type Initial = { content_description: string; topics: string[]; tone: string; audience: string; instagram_handle: string; about: string };

export default function ProfileForm({ initial, firstTime, next, cta }: { initial: Initial; firstTime: boolean; next?: string; cta?: string }) {
  const router = useRouter();
  const [desc, setDesc] = useState(initial.content_description);
  const [topics, setTopics] = useState<string[]>(initial.topics);
  const [custom, setCustom] = useState('');
  const [tone, setTone] = useState(initial.tone);
  const [audience, setAudience] = useState(initial.audience);
  const [handle, setHandle] = useState(initial.instagram_handle);
  const [about, setAbout] = useState(initial.about);
  const aboutWords = countWords(about);
  const level = aboutLevel(aboutWords);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useSafeTransition();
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
      const r = await saveProfile({ content_description: desc, topics, tone, audience, instagram_handle: handle, about });
      if (!r.ok) return setErrors(r.errors);
      setErrors([]);
      setSaved(true);
      if (next) router.push(next);
      else if (firstTime) router.push('/inicio');
      else router.refresh();
    });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: 'var(--border-strong)' }}>
        <label htmlFor="about" style={{ fontFamily: 'Space Grotesk, sans-serif', fontWeight: 700, fontSize: 20 }}>
          Cuéntame quién eres
        </label>
        <p style={{ margin: 0, fontSize: 14, color: 'var(--text-2)', lineHeight: 1.5 }}>
          Cuanto más sepa de ti, mejor contenido te haré. Si en vez de 30 palabras me escribes 300, o 3000, mejor:
          te haré ganchos y vídeos que suenen a ti y podré contar tu historia.
        </p>
        <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
          Ideas: a qué te dedicas y cómo empezaste, momentos que te cambiaron, lo que has conseguido y lo que te costó,
          en qué crees, qué te enfada, cómo hablas (tus frases y palabras), qué quieres que la gente sienta al verte.
        </p>
        <textarea
          id="about"
          className="input"
          rows={10}
          value={about}
          maxLength={MAX_ABOUT_CHARS}
          onChange={(e) => setAbout(e.target.value)}
          placeholder="Me llamo… Empecé a… Lo que más me ha marcado fue… Hoy me dedico a… Quiero que la gente que me sigue…"
          style={{ resize: 'vertical', minHeight: 220, padding: 14, lineHeight: 1.5, fontFamily: 'inherit' }}
        />
        <div aria-label="Cuánto te conozco" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ height: 8, borderRadius: 99, background: 'rgba(255,255,255,.08)', overflow: 'hidden' }}>
            <div style={{ width: `${level.pct}%`, height: '100%', background: 'var(--grad-cta)', transition: 'width .3s' }} />
          </div>
          <span style={{ fontSize: 12, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ color: '#8fd0ff', fontWeight: 600 }}>{level.label}</span>
            <span className="muted">
              {aboutWords} palabras{level.next ? ` · siguiente nivel a las ${level.next}` : ''}
            </span>
          </span>
        </div>
      </section>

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
        {pending ? 'Guardando…' : cta ?? (firstTime ? 'Guardar y ver ideas' : 'Guardar')}
      </button>
      {saved && !firstTime && <p role="status" style={{ margin: 0, fontSize: 13, color: '#8fd0ff' }}>Guardado.</p>}
    </div>
  );
}
