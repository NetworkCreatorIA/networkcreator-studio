import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import Nav from '@/app/Nav';
import AutoRefresh from '@/app/AutoRefresh';
import { NewAnimation } from './AnimClient';
import { STATUS_LABEL } from '@/lib/animation';


export default async function AnimacionesPage({ searchParams }: { searchParams: Promise<{ idea?: string }> }) {
  const { idea } = await searchParams;
  const supabase = await createClient();
  const [{ data: profile }, { data: rows }, ideaRow] = await Promise.all([
    supabase.from('studio_profiles').select('plan, content_description, topics, tone').maybeSingle(),
    supabase.from('studio_animations').select('id, topic, status, created_at').is('parent_id', null).order('created_at', { ascending: false }).limit(30),
    idea && /^[0-9a-f-]{36}$/i.test(idea) ? supabase.from('studio_ideas').select('id, title, hook').eq('id', idea).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!isProfileComplete(profile as ContentProfile | null)) redirect('/bienvenida?paso=2');
  const hasPlan = !!profile && profile.plan !== 'none';
  const list = rows ?? [];
  const busy = list.some((r) => r.status === 'queued' || r.status === 'running');
  const fromIdea = ideaRow.data as { id: string; title: string; hook: string } | null;

  return (
    <main className="wrap">
      <Nav active="animaciones" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">Vídeo animado</span>
        <h1 style={{ fontSize: 28 }}>Animación con voz en off</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Dinos el tema, te escribimos 3 guiones, eliges uno y lo retocas. Lo leemos con la voz que elijas y lo dibujamos todo. Sin grabar nada.
        </p>
      </header>
      <AutoRefresh active={busy} label="Generando vídeos…" />
      <NewAnimation disabled={!hasPlan} initialTopic={fromIdea ? fromIdea.hook || fromIdea.title : ''} ideaId={fromIdea?.id ?? null} />
      {!hasPlan && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Necesitas un plan activo.</p>}
      {list.length > 0 && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 style={{ fontSize: 17, margin: 0 }}>Tus vídeos animados</h2>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {list.map((r) => (
              <li key={r.id}>
                <a href={`/animaciones/${r.id}`} className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, textDecoration: 'none', color: 'var(--text)' }}>
                  <span>{r.topic}</span>
                  <span className="muted" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{STATUS_LABEL[r.status] ?? r.status}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
