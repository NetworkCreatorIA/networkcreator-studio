import { createClient } from '@/utils/supabase/server';
import { TREND_FORMATS } from '@/lib/ai/phrases';
import GenerateForm from './GenerateForm';
import Nav from '@/app/Nav';
import AutoRefresh from '@/app/AutoRefresh';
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
        .select('id, params, status, caption, output_path')
        .eq('clip_id', selected.id)
        .order('created_at', { ascending: false })
        .limit(40)
    : { data: [] };

  const vlist = variants ?? [];
  const working = vlist.filter((v) => v.status === 'queued' || v.status === 'rendering').length;
  const signed = new Map<string, string>();
  const paths = vlist.map((v) => v.output_path).filter((p): p is string => !!p);
  if (paths.length) {
    const { data } = await supabase.storage.from('studio-clips').createSignedUrls(paths, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }

  return (
    <main className="wrap">
      <Nav active="variantes" />
      <AutoRefresh active={working > 0} label={`Renderizando ${working} vídeo${working === 1 ? '' : 's'}… aparecen aquí solos`} />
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



          <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ fontSize: 18 }}>Los vídeos de este clip</h2>
            {!vlist.length ? (
              <p className="muted" style={{ margin: 0 }}>Se están creando solos. Si tarda, vuelve a la Biblioteca para que se lancen.</p>
            ) : (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
                {vlist.map((v) => {
                  const p = (v.params ?? {}) as { phrase?: string | null; color?: string; music?: string | null; pace?: string; subs?: string | null };
                  const url = v.output_path ? signed.get(v.output_path) : undefined;
                  return (
                    <li key={v.id} className="card" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                      {url ? (
                        <video src={url} controls playsInline preload="metadata"
                          style={{ width: '100%', aspectRatio: '9 / 16', borderRadius: 10, background: '#000' }} />
                      ) : (
                        <span aria-hidden style={{ width: '100%', aspectRatio: '9 / 16', borderRadius: 10, background: 'rgba(123,92,255,0.12)',
                          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, color: '#9a99c9', textAlign: 'center', padding: 8 }}>
                          {STATUS[v.status] ?? v.status}
                        </span>
                      )}
                      <span style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3 }}>{p.phrase ?? v.caption ?? 'Vídeo hablando'}</span>
                      <span className="muted" style={{ fontSize: 11, fontFamily: 'Space Mono, monospace' }}>
                        {p.color} · {p.music ?? 'sin música'} · {p.subs ? `subs ${p.subs}` : p.pace}
                      </span>
                      <span style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                        <span className="muted">{STATUS[v.status] ?? v.status}</span>
                        {url && <a href={`${url}&download=`} style={{ color: '#b6a6ff' }}>Descargar</a>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <details className="card" style={{ padding: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>Hacer otros 10 a mi gusto (frase, color, música, ritmo)</summary>
            <div style={{ marginTop: 12 }}>
            <GenerateForm
              key={selected.id}
              clipId={selected.id}
              kind={selected.kind as 'broll' | 'talking'}
              hasPlan={!!profile && profile.plan !== 'none'}
              profileComplete={isProfileComplete(profile as ContentProfile | null)}
              formats={[...TREND_FORMATS]}
            />
            </div>
          </details>
        </>
      )}
    </main>
  );
}
