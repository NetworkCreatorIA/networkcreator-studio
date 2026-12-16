import { createClient } from '@/utils/supabase/server';
import { TREND_FORMATS } from '@/lib/ai/phrases';
import GenerateForm from './GenerateForm';
import Nav from '@/app/Nav';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';

const STATUS: Record<string, string> = {
  queued: 'En cola',
  rendering: 'Renderizando',
  ready: 'Lista',
  scheduled: 'Programada',
  published: 'Publicada',
  failed: 'Ha fallado',
};

export default async function VariantesPage({ searchParams }: { searchParams: { clip?: string } }) {
  const supabase = await createClient();
  const [{ data: profile }, { data: clips }] = await Promise.all([
    supabase.from('studio_profiles').select('plan, content_description, topics, tone').maybeSingle(),
    supabase
      .from('studio_clips')
      .select('id, kind, file_name, times_used')
      .eq('status', 'ready')
      .in('kind', ['broll', 'talking'])
      .order('times_used', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(100),
  ]);
  const list = clips ?? [];
  const selected = list.find((c) => c.id === searchParams.clip) ?? list[0];

  const { data: variants } = selected
    ? await supabase
        .from('studio_variants')
        .select('id, params, status, caption')
        .eq('clip_id', selected.id)
        .order('created_at', { ascending: false })
        .limit(40)
    : { data: [] };

  return (
    <main className="wrap">
      <Nav active="variantes" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">Variantes</span>
        <h1 style={{ fontSize: 28 }}>1 clip → 10 vídeos</h1>
      </header>

      {!selected ? (
        <p className="muted">No tienes clips listos. Sube alguno en la Biblioteca y espera a que se analice.</p>
      ) : (
        <>
          <nav aria-label="Clips" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
            {list.map((c) => (
              <a
                key={c.id}
                href={`/variantes?clip=${c.id}`}
                className="btn"
                aria-current={c.id === selected.id ? 'true' : undefined}
                style={{
                  flex: 'none',
                  fontSize: 13,
                  borderColor: c.id === selected.id ? '#7b5cff' : undefined,
                  maxWidth: 220,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {c.kind === 'broll' ? 'Fondo' : 'Hablando'} · {c.file_name ?? 'clip'}
              </a>
            ))}
          </nav>

          <GenerateForm
            key={selected.id}
            clipId={selected.id}
            kind={selected.kind as 'broll' | 'talking'}
            hasPlan={!!profile && profile.plan !== 'none'}
            profileComplete={isProfileComplete(profile as ContentProfile | null)}
            formats={[...TREND_FORMATS]}
          />

          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ fontSize: 18 }}>Variantes de este clip</h2>
            {!variants?.length ? (
              <p className="muted" style={{ margin: 0 }}>Aún ninguna.</p>
            ) : (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {variants.map((v) => {
                  const p = (v.params ?? {}) as { phrase?: string | null; color?: string; music?: string | null; pace?: string; subs?: string | null };
                  return (
                    <li key={v.id} className="card" style={{ padding: 12, display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                      <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <span style={{ fontSize: 14, fontWeight: 600 }}>{p.phrase ?? v.caption ?? 'Vídeo hablando'}</span>
                        <span className="muted" style={{ fontSize: 12, fontFamily: 'Space Mono, monospace' }}>
                          {p.color} · {p.music ?? 'sin música'} · {p.subs ? `subtítulos ${p.subs}` : p.pace}
                        </span>
                      </span>
                      <span className="muted" style={{ fontSize: 12, flex: 'none' }}>{STATUS[v.status] ?? v.status}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
