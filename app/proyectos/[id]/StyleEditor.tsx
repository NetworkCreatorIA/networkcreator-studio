'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { editVariant } from '../actions';
import TextPreview, { FONT_SAMPLE } from './TextPreview';
import {
  ACCENT_HEX, ACCENT_KEYS, FONT_KEYS, FONT_SETS, INK_HEX, INK_KEYS, MAX_PHRASE, POSITION_KEYS, resolveLayout,
  type AccentKey, type FontKey, type InkKey, type LayoutKey, type PositionKey,
} from '@/lib/look';

export type EditableVideo = {
  id: string;
  phrase: string | null;
  keyword: string | null;
  layout: LayoutKey;
  /** Donde está ahora el texto. */
  position: PositionKey;
  /** true: la eligió el worker (zona más tranquila del clip), no el usuario. */
  positionAuto: boolean;
  accent: AccentKey;
  ink: InkKey;
  font: FontKey | null;
  /** La letra que eligió el worker (si nadie la eligió). */
  autoFont?: FontKey | null;
};

const ACCENT_NAME: Record<AccentKey, string> = {
  amarillo: 'Amarillo', dorado: 'Dorado', arena: 'Arena', blanco: 'Blanco', rosa: 'Rosa', verde: 'Verde', azul: 'Azul', violeta: 'Violeta',
};
const INK_NAME: Record<InkKey, string> = { blanco: 'Blanco', crema: 'Crema', negro: 'Negro' };
const FONT_NAME = Object.fromEntries(FONT_KEYS.map((k) => [k, FONT_SETS[k].label])) as Record<FontKey, string>;
const POS_NAME: Record<PositionKey, string> = { arriba: 'Arriba', centro: 'Centro', abajo: 'Abajo' };

/** Hoja para editar lo básico de un vídeo: su frase y los colores del texto. */
export default function StyleEditor({
  video, index, siblings, kind, clipUrl, subSample, onClose,
}: {
  video: EditableVideo;
  index: number;
  /** Los otros vídeos del proyecto que se pueden editar a la vez (listos y sin programar). */
  siblings: { id: string; n: number; phrase: string | null }[];
  kind: 'broll' | 'talking';
  clipUrl: string | null;
  subSample: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [phrase, setPhrase] = useState(video.phrase ?? '');
  const [accent, setAccent] = useState<AccentKey>(video.accent);
  const [ink, setInk] = useState<InkKey>(video.ink);
  const [font, setFont] = useState<FontKey | null>(video.font);
  const [position, setPosition] = useState<PositionKey | 'auto'>(video.positionAuto ? 'auto' : video.position);
  const [scope, setScope] = useState<'solo' | 'todos' | 'elegir'>('solo');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [copyPhrase, setCopyPhrase] = useState(false);
  const targets = scope === 'todos' ? siblings.map((x) => x.id) : scope === 'elegir' ? siblings.filter((x) => picked.has(x.id)).map((x) => x.id) : [];
  const togglePick = (id: string) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const [save, setSave] = useState(true);
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    start(async () => {
      const r = await editVariant({
        variantId: video.id, phrase, accent, ink, font,
        position: kind === 'broll' && position !== (video.positionAuto ? 'auto' : video.position) ? position : null,
        others: targets, copyPhrase, saveStyle: save,
      });
      if (!r.ok) setError(r.error);
      else {
        onClose();
        router.refresh();
      }
    });
  }

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={`Editar vídeo ${index + 1}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: 20 }}>Editar vídeo #{index + 1}</h2>
          <button type="button" className="btn" onClick={onClose} aria-label="Cerrar" style={{ minHeight: 40, padding: '0 14px' }}>✕</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
          <TextPreview clipUrl={clipUrl} kind={kind} text={phrase} keyword={video.keyword} layout={video.layout}
            position={position === 'auto' ? video.position : position} accent={accent} ink={ink} font={font ?? video.autoFont ?? null} subSample={subSample} />
          <label style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span className="eyebrow">{kind === 'talking' ? 'Gancho de arriba' : 'Frase del vídeo'}</span>
            <textarea className="input" rows={5} maxLength={MAX_PHRASE} value={phrase} onChange={(e) => setPhrase(e.target.value)}
              style={{ padding: 12, resize: 'vertical', lineHeight: 1.35 }} />
            <span className="muted" style={{ fontSize: 12 }}>{phrase.length}/{MAX_PHRASE}. Pulsa Intro donde quieras cortar la línea (por el sentido, no a mitad de idea). Con 3 líneas o más sale como lista. La palabra más fuerte sale destacada.</span>
          </label>
        </div>

        <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <legend className="eyebrow" style={{ marginBottom: 10 }}>Letra{font ? ` · ${FONT_NAME[font]}` : video.autoFont ? ` · ${FONT_NAME[video.autoFont]} (la del vídeo)` : ''}</legend>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
            {FONT_KEYS.map((f) => (
              <button key={f} type="button" className="chip" aria-pressed={f === font} onClick={() => setFont(f)}
                style={{ height: 64, borderRadius: 14, padding: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2,
                  background: f === font ? 'rgba(123,92,255,.25)' : undefined, borderColor: f === font ? '#7b5cff' : undefined }}>
                <span style={{ ...FONT_SAMPLE[f], fontSize: 24, lineHeight: 1 }}>Aa</span>
                <span style={{ fontSize: 11, fontWeight: 600 }}>{FONT_NAME[f]}</span>
              </button>
            ))}
          </div>
        </fieldset>

        {kind === 'broll' && resolveLayout(video.layout, font) !== 'franja' && (
          <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <legend className="eyebrow" style={{ marginBottom: 10 }}>Posición del texto</legend>
            <div style={{ display: 'flex', gap: 8 }}>
              {(['auto', ...POSITION_KEYS] as const).map((k) => (
                <button key={k} type="button" className="chip" aria-current={k === position ? 'true' : undefined} onClick={() => setPosition(k)} style={{ flex: 1 }}>
                  {k === 'auto' ? '✦ Auto' : POS_NAME[k]}
                </button>
              ))}
            </div>
            <span className="muted" style={{ fontSize: 12 }}>
              {position === 'auto'
                ? `Auto: va donde el clip está más despejado y se lee mejor (ahora: ${POS_NAME[video.position].toLowerCase()}).`
                : 'Solo para este vídeo: cada clip tiene su mejor sitio.'}
            </span>
          </fieldset>
        )}

        <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <legend className="eyebrow" style={{ marginBottom: 10 }}>Palabra destacada · {ACCENT_NAME[accent]}</legend>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {ACCENT_KEYS.map((k) => (
              <button key={k} type="button" className="swatch" aria-pressed={k === accent} aria-label={ACCENT_NAME[k]} title={ACCENT_NAME[k]}
                onClick={() => setAccent(k)} style={{ background: ACCENT_HEX[k] }} />
            ))}
          </div>
        </fieldset>

        <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <legend className="eyebrow" style={{ marginBottom: 10 }}>Resto del texto · {INK_NAME[ink]}</legend>
          <div style={{ display: 'flex', gap: 10 }}>
            {INK_KEYS.map((k) => (
              <button key={k} type="button" className="swatch" aria-pressed={k === ink} aria-label={INK_NAME[k]} title={INK_NAME[k]}
                onClick={() => setInk(k)} style={{ background: INK_HEX[k], borderColor: k === 'negro' ? '#5a5880' : undefined }} />
            ))}
          </div>
        </fieldset>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 14 }}>
          {siblings.length > 0 && (
            <fieldset style={{ border: 0, margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <legend className="eyebrow" style={{ marginBottom: 10 }}>¿Dónde lo guardo?</legend>
              <div style={{ display: 'flex', gap: 8 }}>
                {([['solo', 'Solo este'], ['todos', `Los ${siblings.length + 1}`], ['elegir', 'Elegir cuáles']] as const).map(([k, label]) => (
                  <button key={k} type="button" className="chip" aria-pressed={scope === k} onClick={() => setScope(k)}
                    style={{ flex: 1, background: scope === k ? 'rgba(123,92,255,.25)' : undefined, borderColor: scope === k ? '#7b5cff' : undefined }}>
                    {label}
                  </button>
                ))}
              </div>
              {scope === 'elegir' && (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                  {siblings.map((x) => (
                    <li key={x.id}>
                      <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13 }}>
                        <input type="checkbox" checked={picked.has(x.id)} onChange={() => togglePick(x.id)} style={{ width: 20, height: 20, flex: 'none' }} />
                        <span style={{ fontFamily: 'Space Mono, monospace', color: '#8fd0ff', flex: 'none' }}>#{x.n}</span>
                        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.phrase?.replace(/\n/g, ' ') ?? 'Vídeo hablando'}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              {scope !== 'solo' && (
                <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <input type="checkbox" checked={copyPhrase} onChange={(e) => setCopyPhrase(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1 }} />
                  <span>Poner también esta {kind === 'talking' ? 'frase de gancho' : 'frase'} en {scope === 'todos' ? 'todos' : 'los elegidos'}{' '}
                    <span className="muted">(si no, cada uno mantiene la suya y solo se copian letra y colores)</span></span>
                </label>
              )}
            </fieldset>
          )}
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1 }} />
            <span>Guardar como <strong>Mi estilo</strong> <span className="muted">(los próximos proyectos ya salen así)</span></span>
          </label>
        </div>

        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{error}</p>}
        <button type="button" className="btn btn-primary" disabled={pending || phrase.trim().length < 3 || (scope === 'elegir' && targets.length === 0)} onClick={submit} style={{ minHeight: 52, fontSize: 16 }}>
          {pending ? 'Guardando…' : targets.length ? `Guardar y montar ${targets.length + 1} vídeos` : 'Guardar y montar este vídeo'}
        </button>
        <p className="muted" style={{ margin: 0, fontSize: 12 }}>Se vuelven a montar con tus cambios en 1 o 2 minutos. Mientras, puedes seguir mirando.</p>
      </div>
    </div>
  );
}
