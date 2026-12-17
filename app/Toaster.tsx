'use client';

import { useEffect, useState } from 'react';
import { reportClientError } from './reportClientError';

/** Avisos sueltos (p. ej. «se ha cortado la conexión»). Se lanzan con el evento 'nc-toast'. */
export default function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const on = (e: Event) => {
      setMsg(String((e as CustomEvent).detail ?? ''));
      clearTimeout(t);
      t = setTimeout(() => setMsg(null), 7000);
    };
    // Errores sueltos del navegador: se apuntan para poder verlos (no se enseñan).
    const onErr = (e: ErrorEvent) => reportClientError(e.error ?? e.message, 'window');
    const onRej = (e: PromiseRejectionEvent) => reportClientError(e.reason, 'promise');
    window.addEventListener('nc-toast', on);
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('nc-toast', on);
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
      clearTimeout(t);
    };
  }, []);
  if (!msg) return null;
  return (
    <div role="alert" onClick={() => setMsg(null)}
      style={{
        position: 'fixed', left: 16, right: 16, bottom: 96, zIndex: 50, padding: '12px 14px', borderRadius: 14,
        background: '#1a1a3a', border: '1px solid #7b5cff', color: '#fff', fontSize: 14, boxShadow: '0 8px 30px rgba(0,0,0,.5)',
      }}>
      {msg}
    </div>
  );
}
