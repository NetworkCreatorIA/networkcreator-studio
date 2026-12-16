import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import ProfileForm from '@/app/perfil/ProfileForm';

// Bienvenida: lo primero que ve alguien nuevo. Tres pasos cortos:
// 1 cómo funciona, 2 quién eres y de qué van tus vídeos, 3 tu primer proyecto.

const STEPS = ['Cómo funciona', 'Tú', 'Tu primer vídeo'] as const;

export default async function BienvenidaPage({ searchParams }: { searchParams: { paso?: string } }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) redirect('/login');
  const userId = claims.claims.sub as string;
  await supabase.from('studio_profiles').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
  const { data: p } = await supabase
    .from('studio_profiles')
    .select('content_description, topics, tone, audience, instagram_handle, about')
    .eq('user_id', userId)
    .maybeSingle();
  const complete = isProfileComplete(p as ContentProfile | null);
  let step = Math.max(1, Math.min(3, Number(searchParams.paso) || 1));
  // Al último paso solo se llega con el perfil hecho.
  if (step === 3 && !complete) step = 2;

  return (
    <main className="wrap" style={{ paddingBottom: 48 }}>
      <ol aria-label="Pasos" style={{ display: 'flex', gap: 6, listStyle: 'none', margin: 0, padding: 0 }}>
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i + 1 === step ? 'step' : undefined} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ height: 4, borderRadius: 99, background: i + 1 <= step ? 'linear-gradient(90deg,#7b5cff,#8fd0ff)' : 'rgba(139,124,246,.22)' }} />
            <span style={{ fontSize: 11, fontWeight: 700, color: i + 1 === step ? 'var(--text)' : 'var(--muted)' }}>{s}</span>
          </li>
        ))}
      </ol>

      {step === 1 && <Intro />}
      {step === 2 && (
        <>
          <header style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="eyebrow">Paso 2 de 3</span>
            <h1 style={{ fontSize: 28 }}>Ahora, tú</h1>
            <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
              Con esto escribo los ganchos, las frases, los títulos y los hashtags de todos tus vídeos. Lo puedes cambiar cuando quieras en Perfil.
            </p>
          </header>
          <ProfileForm
            firstTime={!complete}
            next="/bienvenida?paso=3"
            cta="Guardar y seguir"
            initial={{
              content_description: p?.content_description ?? '',
              topics: p?.topics ?? [],
              tone: p?.tone ?? '',
              audience: p?.audience ?? '',
              instagram_handle: p?.instagram_handle ? `@${p.instagram_handle}` : '',
              about: p?.about ?? '',
            }}
          />
          <a href="/bienvenida?paso=1" className="muted" style={{ fontSize: 13, textAlign: 'center' }}>← Volver</a>
        </>
      )}
      {step === 3 && <FirstProject />}
    </main>
  );
}

function Intro() {
  const steps = [
    ['1', 'Sube un clip', 'Uno de fondo (paisaje, gym, tu día) o uno hablando a cámara. Si lo grabaste en varias tomas, súbelas todas: las ordeno yo.'],
    ['2', 'Te hago 10 vídeos', 'Cada uno con otro gancho, otra letra, otra música y otro ritmo. Los de fondo, sin su audio; los hablados, con subtítulos.'],
    ['3', 'Tú das el visto bueno', 'Los miras, cambias lo que quieras (frase, colores, letra) y eliges cuándo salen.'],
    ['4', 'Salen solos como prueba', 'Se publican a lo largo del día como Trial Reels. Los que funcionan pasan a tu perfil.'],
  ];
  return (
    <>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="eyebrow">Bienvenido a Network Creator</span>
        <h1 style={{ fontSize: 30, lineHeight: 1.15 }}>1 clip = 1 día = 10 vídeos</h1>
        <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>
          Tú grabas. Yo edito, pruebo y te digo qué funciona.
        </p>
      </header>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {steps.map(([n, title, text]) => (
          <li key={n} className="card" style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
            <span aria-hidden style={{ flex: 'none', width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center',
              background: 'linear-gradient(120deg,#7b5cff,#8fd0ff)', fontFamily: 'Space Grotesk, sans-serif', fontWeight: 700, color: '#08081e' }}>{n}</span>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <strong style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 17 }}>{title}</strong>
              <span className="muted" style={{ fontSize: 14, lineHeight: 1.45 }}>{text}</span>
            </span>
          </li>
        ))}
      </ol>
      <a className="btn btn-primary" href="/bienvenida?paso=2" style={{ minHeight: 54, fontSize: 17 }}>Empezar</a>
    </>
  );
}

function FirstProject() {
  return (
    <>
      <header style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="eyebrow">Paso 3 de 3</span>
        <h1 style={{ fontSize: 28 }}>Tu primer proyecto</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.5 }}>
          Sube un clip y en unos minutos tienes tus 10 vídeos para revisar. ¿Qué tienes grabado?
        </p>
      </header>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <Choice href="/inicio" title="Un clip de fondo" text="Sin hablar: le pongo una frase en tendencia y música con licencia. Una sola toma basta; con varias, hago versiones y transiciones." />
        <Choice href="/inicio" title="Un vídeo hablando" text="Te pongo subtítulos y un gancho arriba. Si son varias tomas, súbelas juntas y las monto en orden." />
        <Choice href="/ideas" title="Aún no he grabado nada" text="Te doy ideas con el gancho y el guion antes de grabar." />
      </div>
      <a className="btn btn-primary" href="/inicio" style={{ minHeight: 54, fontSize: 17 }}>Ir a crear mi proyecto</a>
    </>
  );
}

function Choice({ href, title, text }: { href: string; title: string; text: string }) {
  return (
    <a href={href} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 4, textDecoration: 'none', color: 'var(--text)' }}>
      <strong style={{ fontFamily: 'Space Grotesk, sans-serif', fontSize: 17 }}>{title} →</strong>
      <span className="muted" style={{ fontSize: 14, lineHeight: 1.45 }}>{text}</span>
    </a>
  );
}
