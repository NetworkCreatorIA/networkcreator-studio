'use client';

import { useEffect } from 'react';
import { reportClientError } from './reportClientError';

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    reportClientError(error, 'global');
  }, [error]);
  return (
    <html lang="es">
      <body style={{ background: '#08081e', color: '#fff', fontFamily: 'Inter, sans-serif', padding: 24 }}>
        <h1 style={{ fontSize: 22 }}>Algo no ha cargado bien</h1>
        <p style={{ opacity: 0.7 }}>Lo que estabas haciendo está guardado. Vuelve a cargar la página.</p>
        <button type="button" onClick={() => window.location.reload()}
          style={{ padding: '12px 18px', borderRadius: 12, border: 0, background: '#7b5cff', color: '#fff', fontSize: 15 }}>
          Volver a cargar
        </button>
      </body>
    </html>
  );
}
