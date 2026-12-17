import { editPlan, readPattern, PATTERN_FORMATS, type Pattern } from '@/lib/patterns';

const FORMAT_LABEL = { frase_clip: 'Frase sobre clip', cabeza_parlante: 'Cabeza parlante', animacion: 'Animación' } as const;

/** Equipo: patrones de edición vigentes del radar y lo que la app aún no sabe hacer. */
export default function RadarPatterns({ patterns }: { patterns: Pattern[] }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h2 style={{ fontSize: 18 }}>Patrones de edición del radar</h2>
      {!patterns.length && (
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Aún no hay patrones vigentes: las variantes se editan como siempre.</p>
      )}
      {PATTERN_FORMATS.map((f) => {
        const plan = editPlan(patterns, f);
        if (!plan) return null;
        const rows = patterns.filter((p) => p.formato === f);
        return (
          <div key={f} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <strong style={{ fontSize: 14 }}>{FORMAT_LABEL[f]} · semana del {rows[0].semana}</strong>
            <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 2 }}>
              {rows.map((p) => {
                const r = readPattern(p);
                return (
                  <li key={p.id}>
                    <span style={{ fontFamily: 'Space Mono, monospace', fontSize: 12 }}>{p.parametro}</span> = {p.valor}{' '}
                    <span className="muted">({p.fichas} fichas{p.multiplo ? ` · ×${p.multiplo}` : ''})</span>{' '}
                    {r.ok ? (plan.used.includes(p.id) ? <span style={{ color: '#7CF29A' }}>✓ se aplica</span> : <span className="muted">· no es el más fuerte</span>)
                      : <span style={{ color: '#F0D459' }}>⏳ pendiente: {r.reason}</span>}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
