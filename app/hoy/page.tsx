import { createClient } from '@/utils/supabase/server';
import { buildCaption } from '@/lib/hashtags';
import { localDate, localToUtc, DEFAULT_TZ } from '@/lib/schedule';
import Nav from '@/app/Nav';
import Controls from './Controls';
import AutoRefresh from '@/app/AutoRefresh';

const BUCKET = 'studio-clips';

const STATUS: Record<string, string> = { scheduled: 'Programado', published: 'Publicado', failed: 'Ha fallado' };

export default async function HoyPage() {
  const supabase = await createClient();
  const today = localDate(new Date());
  const [{ data: profile }, { data: items }, { count: readyCount }] = await Promise.all([
    supabase.from('studio_profiles').select('plan, daily_limit, autopilot').maybeSingle(),
    supabase
      .from('studio_variants')
      .select('id, params, caption, hashtags, status, output_path, scheduled_for')
      .gte('scheduled_for', localToUtc(today, 0).toISOString())
      .lt('scheduled_for', localToUtc(today, 24 * 60).toISOString())
      .order('scheduled_for', { ascending: true }),
    supabase.from('studio_variants').select('id', { count: 'exact', head: true }).eq('status', 'ready').is('scheduled_for', null),
  ]);

  const list = items ?? [];
  const paths = list.map((v) => v.output_path).filter((p): p is string => !!p);
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  const hour = (iso: string) =>
    new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

  return (
    <main className="wrap">
      <Nav active="hoy" />
      <AutoRefresh active={list.some((v) => !v.output_path)} everyMs={10000} />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">Hoy</span>
        <h1 style={{ fontSize: 28 }}>
          {list.length} / {profile?.daily_limit ?? 0} vídeos
        </h1>
        <span className="muted" style={{ fontSize: 13 }}>{readyCount ?? 0} variantes listas esperando turno</span>
      </header>

      <Controls autopilot={!!profile?.autopilot} />

      {list.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>Nada programado para hoy todavía.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {list.map((v) => {
            const p = (v.params ?? {}) as { phrase?: string | null };
            const url = v.output_path ? signed.get(v.output_path) : undefined;
            let caption = v.caption ?? '';
            try { caption = buildCaption(v.caption ?? '', v.hashtags as string[]); } catch { /* sin 5 hashtags no debería existir */ }
            return (
              <li key={v.id} className="card" style={{ padding: 12, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <span style={{ fontFamily: 'Space Mono, monospace', fontSize: 14, color: '#8fd0ff', flex: 'none', width: 48 }}>
                  {hour(v.scheduled_for as string)}
                </span>
                {url && (
                  <video src={url} muted playsInline preload="metadata" controls style={{ width: 90, aspectRatio: '9 / 16', borderRadius: 8, background: '#000', flex: 'none' }} />
                )}
                <span style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 }}>
                  {p.phrase && <span style={{ fontWeight: 600, fontSize: 14 }}>{p.phrase}</span>}
                  <span className="muted" style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{caption}</span>
                  <span style={{ display: 'flex', gap: 10, fontSize: 12 }}>
                    <span className="muted">{STATUS[v.status] ?? v.status}</span>
                    {url && <a href={`${url}&download=`} style={{ color: '#b6a6ff' }}>Descargar</a>}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
