'use client';

import { useState } from 'react';

// Vídeos por día: una serie, barras finas con la punta redondeada, rejilla
// discreta, tooltip al pasar el dedo/ratón y tabla oculta para lectores de pantalla.

const W = 360;
const H = 190;
const PAD = { l: 26, r: 6, t: 10, b: 24 };
const BAR = '#8b7cf6'; // violeta de la marca (validado sobre #08081e)

export default function BarChart({ data, labels }: { data: { date: string; count: number }[]; labels: string[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(4, ...data.map((d) => d.count));
  const nice = Math.ceil(max / 4) * 4;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const step = iw / data.length;
  const bw = Math.max(2, step - 2); // 2 px de aire entre barras
  const y = (v: number) => PAD.t + ih - (v / nice) * ih;
  const ticks = [0, nice / 2, nice];
  const h = hover !== null ? data[hover] : null;

  return (
    <figure style={{ margin: 0, position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Vídeos creados por día, últimos 30 días" onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="rgba(255,255,255,.08)" strokeWidth="1" />
            <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#9a99c9">{t}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = PAD.l + i * step + (step - bw) / 2;
          const top = y(d.count);
          const hgt = PAD.t + ih - top;
          const r = Math.min(4, bw / 2, hgt);
          return (
            <g key={d.date}>
              {d.count > 0 && (
                <path
                  d={`M${x},${PAD.t + ih} V${top + r} Q${x},${top} ${x + r},${top} H${x + bw - r} Q${x + bw},${top} ${x + bw},${top + r} V${PAD.t + ih} Z`}
                  fill={BAR}
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
              {/* Zona táctil: toda la columna, más grande que la barra. */}
              <rect x={PAD.l + i * step} y={PAD.t} width={step} height={ih} fill="transparent"
                onMouseEnter={() => setHover(i)} onTouchStart={() => setHover(i)} />
            </g>
          );
        })}
        {[0, Math.floor(data.length / 2), data.length - 1].map((i, j) => (
          <text key={i} x={j === 0 ? PAD.l : j === 2 ? W - PAD.r : PAD.l + i * step + step / 2} y={H - 6}
            textAnchor={j === 0 ? 'start' : j === 2 ? 'end' : 'middle'} fontSize="11" fill="#9a99c9">{labels[i]}</text>
        ))}
      </svg>
      {h && hover !== null && (
        <div role="status" style={{
          position: 'absolute', top: 0, left: `${((PAD.l + hover * step + step / 2) / W) * 100}%`, transform: 'translateX(-50%)',
          background: '#1a1940', border: '1px solid var(--border-strong)', borderRadius: 10, padding: '6px 10px', fontSize: 12,
          pointerEvents: 'none', whiteSpace: 'nowrap', color: 'var(--text)',
        }}>
          <strong>{h.count}</strong> vídeo{h.count === 1 ? '' : 's'} · {labels[hover]}
        </div>
      )}
      <table style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
        <caption>Vídeos creados por día</caption>
        <tbody>
          {data.map((d, i) => <tr key={d.date}><th scope="row">{labels[i]}</th><td>{d.count}</td></tr>)}
        </tbody>
      </table>
    </figure>
  );
}
