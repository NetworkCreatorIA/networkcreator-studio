'use client';

import { useEffect } from 'react';
import { reportClientError } from './reportClientError';

/** Si una pantalla falla, en vez de la página en blanco: aviso y botón para volver a cargarla. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportClientError(error, 'boundary');
  }, [error]);
  return (
    <main className="wrap" style={{ justifyContent: 'center', minHeight: '70vh' }}>
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Algo no ha cargado bien</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Lo que estabas haciendo está guardado (los vídeos se siguen haciendo aunque cierres la app). Vuelve a cargar la página.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => window.location.reload()}>Volver a cargar</button>
          <button type="button" className="btn" onClick={() => reset()}>Reintentar</button>
        </div>
      </section>
    </main>
  );
}
