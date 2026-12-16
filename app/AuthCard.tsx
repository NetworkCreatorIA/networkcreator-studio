import type { ReactNode } from 'react';

// Marco común de las pantallas de cuenta (entrar, registro, contraseña).
export default function AuthCard({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div className="card" style={{ width: '100%', maxWidth: 380, padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, textAlign: 'center' }}>
          <span className="eyebrow">Network Creator · Studio</span>
          <h1 style={{ fontSize: 26 }}>{title}</h1>
          {subtitle && <p className="muted" style={{ margin: 0, fontSize: 14 }}>{subtitle}</p>}
        </div>
        {children}
      </div>
    </main>
  );
}

export function Notice({ kind, children }: { kind: 'error' | 'ok'; children: ReactNode }) {
  return (
    <p
      role={kind === 'error' ? 'alert' : 'status'}
      style={{ margin: 0, fontSize: 13, textAlign: 'center', color: kind === 'error' ? '#ff8a8a' : '#8fd0ff' }}
    >
      {children}
    </p>
  );
}
