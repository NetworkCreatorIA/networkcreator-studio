'use client';

import { useEffect, useState } from 'react';
import { etaText, projectProgress, type ProgressInput } from '@/lib/buildprogress';

/**
 * Barra con el porcentaje y lo que falta. Se mueve cada segundo; la página se
 * recarga sola cada pocos segundos con los vídeos que ya están.
 */
export default function ProjectProgress(props: Omit<ProgressInput, 'now'> & { montage?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const p = projectProgress({ ...props, now });
  const total = props.ready + props.working || 10;
  const phase =
    props.stage === 'analyzing'
      ? props.montage
        ? props.kind === 'broll' ? 'Preparando tus tomas' : 'Escuchando tus tomas para ponerlas en orden'
        : props.kind === 'talking' ? 'Escuchando tu clip y sacando los subtítulos' : 'Mirando qué sale en tu clip'
      : props.stage === 'creating'
        ? 'Escribiendo 10 ganchos y frases distintas'
        : `Montando los vídeos · ${props.ready} de ${total} listos`;

  return (
    <section className="card" aria-label="Progreso" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
        <strong style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 34, lineHeight: 1 }}>{p.pct}%</strong>
        <span className="muted" style={{ fontSize: 13 }}>Faltan {etaText(p.etaS)}</span>
      </div>
      <div role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100} aria-label={phase}
        style={{ height: 10, borderRadius: 99, background: 'rgba(139,124,246,.18)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(3, p.pct)}%`, height: '100%', borderRadius: 99, background: 'linear-gradient(90deg,#7b5cff,#8fd0ff)', transition: 'width .9s linear' }} />
      </div>
      <span style={{ fontSize: 14 }}>{phase}…</span>
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.45, color: '#8fd0ff' }}>
        📱 Puedes cerrar la app o bloquear el móvil: esto se hace en nuestros servidores. Cuando vuelvas, tus vídeos estarán aquí.
      </p>
      {p.slow && (
        <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
          Está tardando más de lo normal. Si se ha atascado, lo reintentamos solos; si en un rato sigue igual, prueba a subir el clip otra vez.
        </p>
      )}
    </section>
  );
}
