import { createClient } from '@/utils/supabase/server';
import { contentForecast, PLANS, type PlanId } from '@/lib/plan';
import Uploader from './Uploader';
import KindButtons from './KindButtons';
import Nav from '@/app/Nav';
import AutoRefresh from '@/app/AutoRefresh';
import AutoGenerate from './AutoGenerate';

type Clip = {
  id: string;
  kind: 'broll' | 'talking' | 'unknown';
  file_name: string | null;
  duration_s: number | null;
  times_used: number;
  status: string;
  autogen_at: string | null;
};

const KIND_LABEL: Record<Clip['kind'], string> = {
  broll: 'De fondo',
  talking: 'Hablando',
  unknown: 'Por clasificar',
};

export default async function BibliotecaPage({ searchParams }: { searchParams: { idea?: string } }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;

  // Primera visita: crea su perfil de Studio (sin plan).
  await supabase.from('studio_profiles').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });

  const [{ data: profile }, { data: clips }, { data: variantRows }] = await Promise.all([
    supabase.from('studio_profiles').select('plan, daily_limit').eq('user_id', userId).maybeSingle(),
    supabase
      .from('studio_clips')
      .select('id, kind, file_name, duration_s, times_used, status, autogen_at')
      .order('created_at', { ascending: false })
      .limit(200),
    supabase.from('studio_variants').select('clip_id, status').order('created_at', { ascending: false }).limit(2000),
  ]);
  // Vídeos de cada clip: cuántos listos y cuántos aún montándose.
  const perClip = new Map<string, { ready: number; working: number; failed: number }>();
  for (const v of variantRows ?? []) {
    const e = perClip.get(v.clip_id) ?? { ready: 0, working: 0, failed: 0 };
    if (v.status === 'queued' || v.status === 'rendering') e.working++;
    else if (v.status === 'failed') e.failed++;
    else e.ready++;
    perClip.set(v.clip_id, e);
  }

  const { data: idea } = searchParams.idea
    ? await supabase.from('studio_ideas').select('id, hook').eq('id', searchParams.idea).neq('status', 'recorded').maybeSingle()
    : { data: null };

  const list = (clips ?? []) as Clip[];
  const plan = ((profile?.plan as PlanId) ?? 'none') in PLANS ? ((profile?.plan as PlanId) ?? 'none') : 'none';
  // Sin plan todavía, enseñamos la previsión con el plan Básico (10/día).
  const daily = profile?.daily_limit || PLANS.basico.dailyLimit;
  const unused = list.filter((c) => c.times_used === 0).length;
  const f = contentForecast(unused, daily);
  const analyzing = list.filter((c) => c.status === 'uploaded' || c.status === 'processing').length;
  const rendering = [...perClip.values()].reduce((n, e) => n + e.working, 0);
  // Clips analizados que aún no tienen sus vídeos: se crean solos (AutoGenerate).
  const pending = list
    .filter((c) => c.status === 'ready' && c.kind !== 'unknown' && !c.autogen_at && !perClip.has(c.id))
    .map((c) => ({ id: c.id, name: c.file_name ?? 'clip' }));
  const days = daily > 0 ? f.videos / daily : 0;
  const daysLabel = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(days);
  const count = (k: Clip['kind']) => list.filter((c) => c.kind === k).length;

  return (
    <main className="wrap">
      <Nav active="biblioteca" />
      <AutoRefresh
        active={analyzing > 0 || rendering > 0}
        label={analyzing > 0
          ? `Analizando ${analyzing} clip${analyzing === 1 ? '' : 's'}… se actualiza solo`
          : `Montando ${rendering} vídeo${rendering === 1 ? '' : 's'}… aparecen solos`}
      />
      <AutoGenerate clips={pending} />
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="eyebrow">Biblioteca</span>
          <h1 style={{ fontSize: 28 }}>Tu contenido</h1>
        </div>
      </header>

      <section className="card" aria-label="Previsión de contenido" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', textAlign: 'center' }}>
          <Stat value={f.clips} label="clips sin usar" />
          <Stat value={daysLabel} label={days === 1 ? 'día' : 'días'} color="#b6a6ff" />
          <Stat value={f.videos} label="vídeos" color="#8fd0ff" />
        </div>
        <p style={{ margin: 0, fontSize: 13, textAlign: 'center', color: 'var(--text-2)' }}>
          Cada clip da 10 variantes. Con {daily} vídeos al día ({plan === 'none' ? 'plan Básico' : PLANS[plan].label}).
        </p>
      </section>

      <Uploader userId={userId} idea={idea} />

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ fontSize: 18 }}>
          Clips <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>· {count('broll')} de fondo · {count('talking')} hablando{count('unknown') ? ` · ${count('unknown')} por clasificar` : ''}</span>
        </h2>
        {list.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Aún no has subido nada. Empieza por una carpeta de clips.</p>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {list.map((c) => (
              <li key={c.id} className="card" style={{ padding: 12, display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                <span style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.file_name ?? 'clip'}</span>
                {c.status === 'uploaded' || c.status === 'processing' ? (
                  <span className="muted" style={{ fontSize: 12, flex: 'none' }}>Analizando…</span>
                ) : c.status === 'failed' ? (
                  <span style={{ fontSize: 12, flex: 'none', color: '#ff8a8a' }}>No se ha podido leer</span>
                ) : c.kind === 'unknown' ? (
                  <KindButtons clipId={c.id} />
                ) : (
                  <span className="muted" style={{ fontSize: 12, flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <VideosLink clipId={c.id} stats={perClip.get(c.id)} />
                    <span style={{ display: 'flex', gap: 10 }}>
                      <a href={`/biblioteca/${c.id}`} style={{ color: '#b6a6ff' }}>{c.kind === 'talking' ? 'Subtítulos y fotos' : 'Fotos'}</a>
                      <span>{KIND_LABEL[c.kind]}</span>
                    </span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function Stat({ value, label, color }: { value: number | string; label: string; color?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span style={{ fontFamily: 'Space Grotesk, sans-serif', fontWeight: 700, fontSize: 28, color }}>{value}</span>
      <span className="muted" style={{ fontSize: 12 }}>{label}</span>
    </div>
  );
}

function VideosLink({ clipId, stats }: { clipId: string; stats?: { ready: number; working: number; failed: number } }) {
  if (!stats) return <span style={{ color: '#8fd0ff' }}>Creando sus 10 vídeos…</span>;
  const label = stats.working > 0
    ? `${stats.ready} de ${stats.ready + stats.working} vídeos listos…`
    : `${stats.ready} vídeos listos`;
  return (
    <a href={`/variantes?clip=${clipId}`} style={{ color: '#8fd0ff', fontWeight: 600 }}>
      {label} → Ver y descargar
    </a>
  );
}
