import { dropLabel, type TrendAudio } from '@/lib/trends';

const STATE: Record<string, string> = { en_pico: 'en pico', subiendo: 'subiendo', bajando: 'bajando' };

/**
 * Qué audio en tendencia añadir EN INSTAGRAM al publicar este reel y desde qué
 * segundo. El audio no se descarga ni va dentro del vídeo.
 */
export default function TrendAudioHint({ audio, kind, compact }: { audio: TrendAudio; kind: 'broll' | 'talking' | null; compact?: boolean }) {
  const at = dropLabel(audio.drop_s);
  const mix = kind === 'talking'
    ? 'Deja tu voz y baja el audio en tendencia al 10-20 %.'
    : 'Baja a 0 el sonido original del vídeo y deja el audio en tendencia.';
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: compact ? 11 : 12, lineHeight: 1.35 }}>
      <span>
        <span aria-hidden>♫ </span>
        Al publicar, añade en Instagram <strong>«{audio.nombre}»</strong>
        {at ? <> desde el <strong>{at}</strong></> : null}
        {STATE[audio.estado] ? <span className="muted"> · {STATE[audio.estado]}</span> : null}
        {audio.url ? <> · <a href={audio.url} target="_blank" rel="noopener noreferrer" style={{ color: '#b6a6ff' }}>abrir audio</a></> : null}
      </span>
      {!compact && <span className="muted">{mix}</span>}
    </span>
  );
}
