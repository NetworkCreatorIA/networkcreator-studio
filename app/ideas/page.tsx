import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import Nav from '@/app/Nav';
import { IdeaCard, RequestIdeas, type IdeaRow } from './IdeasClient';

export default async function IdeasPage() {
  const supabase = await createClient();
  const [{ data: profile }, { data: ideas }] = await Promise.all([
    supabase.from('studio_profiles').select('plan, content_description, topics, tone').maybeSingle(),
    supabase
      .from('studio_ideas')
      .select('id, title, hook, status, content')
      .neq('status', 'discarded')
      .order('created_at', { ascending: false })
      .limit(60),
  ]);
  if (!isProfileComplete(profile as ContentProfile | null)) redirect('/bienvenida?paso=2');

  const list = (ideas ?? []) as IdeaRow[];
  const order = { saved: 0, new: 1, recorded: 2, discarded: 3 } as const;
  list.sort((a, b) => order[a.status] - order[b.status]);
  const hasPlan = !!profile && profile.plan !== 'none';

  return (
    <main className="wrap">
      <Nav active="ideas" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">Necesito ideas</span>
        <h1 style={{ fontSize: 28 }}>Qué grabar hoy</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Ganchos y guion sobre {(profile?.topics ?? []).join(', ').toLowerCase() || 'tu temática'}. Grábalo con tus palabras, súbelo y
          nosotros ponemos subtítulos, título y 5 hashtags.
        </p>
      </header>

      <RequestIdeas disabled={!hasPlan} topics={profile?.topics ?? []} />
      {!hasPlan && <p className="muted" style={{ margin: 0, fontSize: 13 }}>Necesitas un plan activo para pedir ideas.</p>}

      {list.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Aún no tienes ideas. Pide tus primeras 5.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {list.map((i) => <IdeaCard key={i.id} idea={i} />)}
        </ul>
      )}
    </main>
  );
}
