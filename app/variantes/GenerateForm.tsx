'use client';

import { useState, useTransition } from 'react';
import { generateVariants } from './actions';
import { COLORS, MUSIC_STYLES, PACES, SUB_STYLES, type Color, type MusicStyle, type Pace, type SubStyle } from '@/lib/variants';

const COLOR_LABEL: Record<Color, string> = {
  original: 'Original', oscuro: 'Oscuro', claro: 'Claro', opaco: 'Opaco', calido: 'Cálido', bn: 'B/N',
};
const MUSIC_LABEL: Record<MusicStyle, string> = { energetica: 'Energética', chill: 'Chill', epica: 'Épica', lofi: 'Lo-fi' };
const PACE_LABEL: Record<Pace, string> = { normal: 'Normal', rapido: 'Rápido', lento: 'Lento' };
const SUBS_LABEL: Record<SubStyle, string> = { amarillo: 'Palabra en amarillo', marca: 'Palabra en dorado', clasico: 'Palabra en arena' };

function Chips<T extends string>({ label, all, value, onChange, names }: {
  label: string; all: readonly T[]; value: T[]; onChange: (v: T[]) => void; names: Record<string, string>;
}) {
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <legend className="eyebrow" style={{ marginBottom: 6 }}>{label}</legend>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {all.map((x) => {
          const on = value.includes(x);
          return (
            <button
              key={x}
              type="button"
              aria-pressed={on}
              className="btn"
              onClick={() => onChange(on ? value.filter((y) => y !== x) : [...value, x])}
              style={{ minHeight: 36, fontSize: 13, background: on ? 'rgba(123,92,255,.25)' : undefined, borderColor: on ? '#7b5cff' : undefined }}
            >
              {names[x] ?? x}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export default function GenerateForm(props: {
  clipId: string; kind: 'broll' | 'talking'; hasPlan: boolean; profileComplete: boolean; formats: string[];
}) {
  const [description, setDescription] = useState('');
  const [formats, setFormats] = useState<string[]>(props.formats);
  const [colors, setColors] = useState<Color[]>([...COLORS]);
  const [music, setMusic] = useState<MusicStyle[]>([...MUSIC_STYLES]);
  const [paces, setPaces] = useState<Pace[]>([...PACES]);
  const [subs, setSubs] = useState<SubStyle[]>([...SUB_STYLES]);
  const [talkingMusic, setTalkingMusic] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const broll = props.kind === 'broll';

  const submit = () =>
    start(async () => {
      setMsg(null);
      const r = await generateVariants({ clipId: props.clipId, description, formats, colors, music, paces, subs, talkingMusic });
      setMsg(r.ok ? { ok: true, text: `${r.created} variantes en cola. Se renderizan solas.` } : { ok: false, text: r.error });
    });

  return (
    <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--text-2)' }}>
        {broll
          ? 'Clip de fondo: quitamos su audio, ponemos música con licencia y una frase en formato de tendencia.'
          : 'Vídeo hablando: mantenemos tu voz y le ponemos subtítulos automáticos. Cambiamos el color, el estilo de subtítulo y, si quieres, música bajita de fondo.'}
      </p>
      {!props.profileComplete && (
        <p style={{ margin: 0, fontSize: 13, color: '#ffcf8a' }}>
          Primero cuéntanos de qué van tus vídeos en <a href="/perfil" style={{ color: '#b6a6ff' }}>tu perfil</a>: las frases y los hashtags salen de ahí.
        </p>
      )}
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="eyebrow">Qué se ve en el clip (opcional)</span>
        <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Caminando por el pasillo de un avión" maxLength={300} />
      </label>
      <a href={`/biblioteca/${props.clipId}`} style={{ fontSize: 13, color: '#b6a6ff' }}>
        {broll ? 'Añadir una foto o tu logo en un momento concreto →' : 'Revisar subtítulos y añadir fotos o tu logo →'}
      </a>
      {broll && <Chips label="Formatos de frase" all={props.formats} value={formats} onChange={setFormats} names={{}} />}
      <Chips label="Color" all={COLORS} value={colors} onChange={setColors} names={COLOR_LABEL} />
      {broll ? (
        <>
          <Chips label="Música" all={MUSIC_STYLES} value={music} onChange={setMusic} names={MUSIC_LABEL} />
          <Chips label="Ritmo" all={PACES} value={paces} onChange={setPaces} names={PACE_LABEL} />
        </>
      ) : (
        <>
        <Chips label="Subtítulos" all={SUB_STYLES} value={subs} onChange={setSubs} names={SUBS_LABEL} />
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
          <input type="checkbox" checked={talkingMusic} onChange={(e) => setTalkingMusic(e.target.checked)} />
          Música de fondo (baja cuando hablas)
        </label>
        </>
      )}
      {talkingMusic && !broll && <Chips label="Música" all={MUSIC_STYLES} value={music} onChange={setMusic} names={MUSIC_LABEL} />}

      <button type="button" className="btn btn-primary" disabled={pending || !props.hasPlan || !props.profileComplete} onClick={submit}>
        {pending ? 'Generando…' : 'Generar 10 variantes'}
      </button>
      {!props.hasPlan && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Necesitas un plan activo para generar.</p>}
      {msg && (
        <p role="status" style={{ margin: 0, fontSize: 13, color: msg.ok ? '#8fd0ff' : '#ff8a8a' }}>{msg.text}</p>
      )}
    </section>
  );
}
