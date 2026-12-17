import { dropLabel, songLabel, type TrendAudio } from '@/lib/trends';

const STATE: Record<string, string> = { en_pico: 'en pico', subiendo: 'subiendo', bajando: 'bajando' };

/**
 * Qué lleva de sonido cada reel:
 * - con audio en tendencia: el vídeo sale SIN música de la app (mudo si es de fondo) y
 *   aquí se dice qué audio añadir EN INSTAGRAM y dónde colocar su golpe. Nunca se descarga.
 * - sin él: lleva nuestra música y no hay que añadir nada.
 */
export default function TrendAudioHint({
  audio, kind, music = null, sceneAtDrop = false, compact,
}: {
  audio: TrendAudio | null;
  kind: 'broll' | 'talking' | null;
  music?: string | null;
  sceneAtDrop?: boolean; // el worker puso el cambio de escena fuerte en ese segundo
  compact?: boolean;
}) {
  const size = compact ? 11 : 12;
  if (!audio) {
    if (!music) return null; // hablado sin música: solo su voz, nada que decir
    return (
      <span style={{ fontSize: size, lineHeight: 1.35 }}>
        <span style={{ fontWeight: 600, color: '#8fd0ff' }}>🎵 Música de la app</span>
        <span className="muted"> · no añadas audio en Instagram</span>
      </span>
    );
  }
  const at = dropLabel(audio.drop_s);
  const from = songLabel(audio.inicio_s);
  const mix = kind === 'talking'
    ? 'Deja tu voz y baja el audio en tendencia al 10-20 %.'
    : 'El vídeo va mudo a propósito: solo sonará el audio en tendencia.';
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: size, lineHeight: 1.35 }}>
      <span style={{ fontWeight: 600, color: '#b6a6ff' }}>♫ Sin música · audio en tendencia</span>
      <span>
        Añade <strong>«{audio.nombre}»</strong> en Instagram
        {from ? (
          <>, mueve el tramo para que empiece en el <strong>{from}</strong> de la canción y el golpe caerá{' '}
            {sceneAtDrop ? 'justo en el cambio de escena' : at ? <>en el <strong>{at}</strong> del vídeo</> : 'en su sitio'}</>
        ) : at ? <> y colócalo para que el golpe caiga en el <strong>{at}</strong>{sceneAtDrop ? ' (justo en el cambio de escena)' : ''}</> : null}
        {STATE[audio.estado] ? <span className="muted"> · {STATE[audio.estado]}</span> : null}
        {audio.url ? <> · <a href={audio.url} target="_blank" rel="noopener noreferrer" style={{ color: '#b6a6ff' }}>abrir audio</a></> : null}
      </span>
      {!compact && <span className="muted">{mix}</span>}
    </span>
  );
}
