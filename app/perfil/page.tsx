import { createClient } from '@/utils/supabase/server';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import { PLANS, type PlanId } from '@/lib/plan';
import { currentIsAdmin } from '@/utils/admin';
import Nav from '@/app/Nav';
import ProfileForm from './ProfileForm';
import InstagramCard, { type IgAccount } from './InstagramCard';

export default async function PerfilPage({ searchParams }: { searchParams: { ig?: string; ok?: string } }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;
  const email = claims!.claims.email as string | undefined;
  await supabase.from('studio_profiles').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  const [{ data: p }, isAdmin, { data: ig }] = await Promise.all([
    supabase
      .from('studio_profiles')
      .select('content_description, topics, tone, audience, instagram_handle, about, plan, daily_limit')
      .eq('user_id', userId)
      .maybeSingle(),
    currentIsAdmin(),
    supabase.from('studio_instagram').select('username, expires_at, auto_publish, status, last_error').eq('user_id', userId).maybeSingle(),
  ]);
  const igNotice = typeof searchParams.ig === 'string' ? searchParams.ig.slice(0, 300) : null;
  const firstTime = !isProfileComplete(p as ContentProfile | null);
  const plan = (p?.plan as PlanId) in PLANS ? (p?.plan as PlanId) : 'none';

  return (
    <main className="wrap">
      <Nav active="perfil" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">{firstTime ? 'Antes de empezar' : 'Mi perfil'}</span>
        <h1 style={{ fontSize: 28 }}>{firstTime ? 'Primero, conozcámonos' : 'Tú y tu contenido'}</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Con esto escribimos los ganchos, títulos, hashtags e ideas de todos tus vídeos.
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
          about: p?.about ?? '',
        }}
      />

      {!firstTime && <InstagramCard account={(ig as IgAccount) ?? null} notice={igNotice} noticeOk={searchParams.ok === '1'} />}

      <section className="card" aria-label="Ajustes" style={{ display: 'flex', flexDirection: 'column', gap: 0, padding: 0 }}>
        <Row label="Cuenta" value={email ?? ''} />
        <Row label="Plan" value={plan === 'none' ? 'Sin plan' : `${PLANS[plan].label} · ${p?.daily_limit ?? 0} vídeos al día`} />
        {isAdmin && <Row label="Equipo" href="/admin" value="Música y accesos →" />}
        <Row label="Voces en off" href="/voces" value="Elegir voz →" />
        <Row label="Ideas para grabar" href="/ideas" value="Ver ideas →" />
        <Row label="Bienvenida" href="/bienvenida" value="Verla otra vez →" />
        <Row label="Créditos" href="/creditos" value="Licencias →" />
        <Row label="Cerrar sesión" href="/logout" value="Salir" last />
      </section>
    </main>
  );
}

function Row({ label, value, href, last }: { label: string; value: string; href?: string; last?: boolean }) {
  const style = {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '14px 16px', minHeight: 52,
    borderBottom: last ? 'none' : '1px solid var(--border)', color: 'var(--text)', textDecoration: 'none', fontSize: 14,
  } as const;
  const inner = (
    <>
      <span style={{ fontWeight: 600 }}>{label}</span>
      <span className="muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
    </>
  );
  return href ? <a href={href} style={style}>{inner}</a> : <div style={style}>{inner}</div>;
}
