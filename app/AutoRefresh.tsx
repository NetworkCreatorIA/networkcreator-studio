'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Mientras haya algo procesándose, recarga los datos de la página cada pocos segundos. */
export default function AutoRefresh({ active, everyMs = 5000, label }: { active: boolean; everyMs?: number; label?: string }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, everyMs);
    return () => clearInterval(t);
  }, [active, everyMs, router]);
  if (!active || !label) return null;
  return (
    <p role="status" className="muted" style={{ margin: 0, fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}>
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: 99, background: '#8fd0ff', boxShadow: '0 0 10px #8fd0ff' }} />
      {label}
    </p>
  );
}
