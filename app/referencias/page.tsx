import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import { REF_STATUS_LABEL } from '@/lib/reference';
import Nav from '@/app/Nav';
import RefUpload from './RefUpload';

export default async function ReferenciasPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');
  const [{ data: profile }, { data: rows }] = await Promise.all([
    supabase.from('studio_profiles').select('plan, content_description, topics, tone').maybeSingle(),
    supabase.from('studio_references').select('id, topic, status, ficha, created_at').order('created_at', { ascending: false }).limit(30),
  ]);
  if (!isProfileComplete(profile as ContentProfile | null)) redirect('/bienvenida?paso=2');
  const hasPlan = !!profile && profile.plan !== 'none';
  const list = rows ?? [];
  return (
    <main className="wrap">
      <Nav active="referencias" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">Hazlo como este</span>
        <h1 style={{ fontSize: 28 }}>¿Has visto un reel que te encanta?</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
          Súbelo (guárdalo desde Instagram o haz una grabación de pantalla). Sacamos cómo está hecho —gancho, ritmo, texto, audio— y te escribimos
          3 versiones tuyas con esa estructura. Su vídeo se borra en cuanto lo medimos y nunca copiamos su texto.
        </p>
      </header>
      <RefUpload userId={user.id} disabled={!hasPlan} />
      {!hasPlan && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Necesitas un plan activo.</p>}
      {list.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 style={{ fontSize: 17, margin: 0 }}>Reels que has analizado</h2>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {list.map((r) => (
              <li key={r.id}>
                <a href={`/referencias/${r.id}`} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, textDecoration: 'none', color: 'var(--text)' }}>
                  <span>{(r.ficha as { resumen?: string } | null)?.resumen || r.topic || 'Reel de referencia'}</span>
                  <span className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{REF_STATUS_LABEL[r.status] ?? r.status}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
