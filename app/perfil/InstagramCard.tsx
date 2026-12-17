'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSafeTransition } from '@/app/useSafeTransition';
import { disconnectInstagram, setAutoPublish } from '@/app/instagram-actions';

export type IgAccount = { username: string | null; expires_at: string | null; auto_publish: boolean; status: string; last_error: string | null } | null;

/** Conectar Instagram para que los vídeos programados se suban solos como reels de prueba. */
export default function InstagramCard({ account, notice, noticeOk }: { account: IgAccount; notice: string | null; noticeOk: boolean }) {
  const router = useRouter();
  const [pending, start] = useSafeTransition();
  const [error, setError] = useState<string | null>(null);
  const days = account?.expires_at ? Math.max(0, Math.round((Date.parse(account.expires_at) - Date.now()) / 86400000)) : null;

  return (
    <section id="instagram" className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <span className="eyebrow">Instagram</span>
      {notice && <p role="status" style={{ margin: 0, fontSize: 13, color: noticeOk ? '#7CF29A' : '#ffd28a' }}>{notice}</p>}
      {!account ? (
        <>
          <p style={{ margin: 0, fontSize: 14 }}>
            Conecta tu cuenta y tus vídeos programados se subirán solos, a su hora, como <strong>reels de prueba</strong>: solo los ve gente que no te sigue.
          </p>
          <ul className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <li>Pasar un reel a tu perfil lo decides tú, siempre, en Instagram.</li>
            <li>Solo pedimos permiso para ver tu perfil, publicar y leer estadísticas. Nunca tus mensajes.</li>
            <li>Los que llevan audio en tendencia los subes tú (ese audio solo se puede poner en Instagram).</li>
            <li>Tu cuenta tiene que ser profesional (creador o empresa).</li>
          </ul>
          <a className="btn btn-primary" href="/api/instagram/connect">Conectar Instagram</a>
        </>
      ) : (
        <>
          <p style={{ margin: 0, fontSize: 14 }}>
            Conectada{account.username ? <> como <strong>@{account.username}</strong></> : ''}.{' '}
            {account.status === 'error'
              ? <span style={{ color: '#ffd28a' }}>{account.last_error ?? 'Hay un problema con la conexión: vuelve a conectarla.'}</span>
              : days !== null && days < 10 ? <span style={{ color: '#ffd28a' }}>La conexión caduca en {days} días: vuelve a conectarla.</span> : null}
          </p>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
            <input type="checkbox" checked={account.auto_publish} disabled={pending}
              onChange={(e) => {
                const on = e.target.checked;
                start(async () => {
                  setError(null);
                  const r = await setAutoPublish(on);
                  if (!r.ok) setError(r.error);
                  else router.refresh();
                });
              }} />
            Subir solos los vídeos programados (como reels de prueba)
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a className="btn" href="/api/instagram/connect" style={{ flex: 1 }}>Volver a conectar</a>
            <button type="button" className="btn" disabled={pending} style={{ flex: 1 }}
              onClick={() => start(async () => {
                if (!window.confirm('¿Desconectar Instagram? Lo programado se quedará en el calendario para que lo subas tú.')) return;
                setError(null);
                const r = await disconnectInstagram();
                if (!r.ok) setError(r.error);
                else router.refresh();
              })}>
              Desconectar
            </button>
          </div>
        </>
      )}
      {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#ff8a8a' }}>{error}</p>}
    </section>
  );
}
