import { createClient } from '@/utils/supabase/server';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import Nav from '@/app/Nav';
import ProfileForm from './ProfileForm';

export default async function PerfilPage() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;
  await supabase.from('studio_profiles').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  const { data: p } = await supabase
    .from('studio_profiles')
    .select('content_description, topics, tone, audience, instagram_handle')
    .eq('user_id', userId)
    .maybeSingle();
  const firstTime = !isProfileComplete(p as ContentProfile | null);

  return (
    <main className="wrap">
      <Nav active="perfil" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">{firstTime ? 'Antes de empezar' : 'Perfil de contenido'}</span>
        <h1 style={{ fontSize: 28 }}>Tu contenido, tu temática</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Con esto sacamos las ideas para grabar y las frases, títulos y hashtags de todos tus vídeos.
        </p>
      </header>
      <ProfileForm
        firstTime={firstTime}
        initial={{
          content_description: p?.content_description ?? '',
          topics: p?.topics ?? [],
          tone: p?.tone ?? '',
          audience: p?.audience ?? '',
          instagram_handle: p?.instagram_handle ? `@${p.instagram_handle}` : '',
        }}
      />
    </main>
  );
}
