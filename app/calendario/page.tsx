import { createClient } from '@/utils/supabase/server';
import { buildCaption } from '@/lib/hashtags';
import { isTrendAudio } from '@/lib/trends';
import TrendAudioHint from '@/app/TrendAudioHint';
import { addDays, localDate, localToUtc, DEFAULT_TZ } from '@/lib/schedule';
import Nav from '@/app/Nav';
import AutoRefresh from '@/app/AutoRefresh';
import { autoPublishable, igLabel } from '@/lib/instagram';
import RetryIg from './RetryIg';

const BUCKET = 'studio-clips';
const DAYS = 21;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const kindOf = (v: { clip?: { kind: string } | { kind: string }[] | null }) => {
  const c = Array.isArray(v.clip) ? v.clip[0] : v.clip;
  return c?.kind === 'talking' || c?.kind === 'broll' ? c.kind : null;
};
const STATUS: Record<string, string> = { scheduled: 'Programado', published: 'Publicado', failed: 'Ha fallado' };

type Row = {
  id: string;
  params: { phrase?: string | null; trend_audio?: unknown; music?: string | null; drop_scene?: unknown } | null;
  clip?: { kind: string } | { kind: string }[] | null;
  caption: string | null;
  hashtags: string[];
  status: string;
  output_path: string | null;
  scheduled_for: string;
  anim?: { root: string; label: string };
  ig_status: string | null;
  ig_error: string | null;
  ig_permalink: string | null;
};
type AnimRow = {
  id: string; topic: string; caption: string | null; hashtags: string[]; status: string; output_path: string | null;
  scheduled_for: string; parent_id: string | null; variant: { i?: number } | null;
  ig_status: string | null; ig_error: string | null; ig_permalink: string | null;
};

export default async function CalendarioPage({ searchParams }: { searchParams: { dia?: string } }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;
  const { data: profile } = await supabase.from('studio_profiles').select('plan, daily_limit').eq('user_id', userId).maybeSingle();
  const limit = profile?.daily_limit ?? 0;

  const today = localDate(new Date());
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i));
  const day = searchParams.dia && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.dia) && days.includes(searchParams.dia) ? searchParams.dia : today;

  const from = localToUtc(today, 0).toISOString();
  const to = localToUtc(addDays(today, DAYS), 0).toISOString();
  const [{ data: rows }, { count: working }, { data: anims }, { count: animWorking }, { data: ig }] = await Promise.all([
    supabase
      .from('studio_variants')
      .select('id, params, caption, hashtags, status, output_path, scheduled_for, ig_status, ig_error, ig_permalink, clip:studio_clips(kind)')
      .gte('scheduled_for', localToUtc(today, 0).toISOString())
      .lt('scheduled_for', localToUtc(addDays(today, DAYS), 0).toISOString())
      .order('scheduled_for', { ascending: true })
      .limit(1500),
    supabase.from('studio_variants').select('id', { count: 'exact', head: true }).in('status', ['queued', 'rendering']),
    supabase
      .from('studio_animations')
      .select('id, topic, caption, hashtags, status, output_path, scheduled_for, parent_id, variant, ig_status, ig_error, ig_permalink')
      .gte('scheduled_for', from)
      .lt('scheduled_for', to)
      .limit(1500),
    supabase.from('studio_animations').select('id', { count: 'exact', head: true }).in('status', ['queued', 'running']),
    supabase.from('studio_instagram').select('auto_publish, status').eq('user_id', userId).maybeSingle(),
  ]);
  const igOn = { connected: Boolean(ig && ig.status === 'ok'), auto: ig?.auto_publish ?? false, now: new Date() };
  const animRows: Row[] = ((anims ?? []) as AnimRow[]).map((a) => ({
    id: a.id, params: null, clip: null, caption: a.caption, hashtags: a.hashtags ?? [], status: a.status,
    output_path: a.output_path, scheduled_for: a.scheduled_for,
    anim: { root: a.parent_id ?? a.id, label: a.topic },
    ig_status: a.ig_status, ig_error: a.ig_error, ig_permalink: a.ig_permalink,
  }));
  const all = [...((rows ?? []) as Row[]), ...animRows].sort((a, b) => a.scheduled_for.localeCompare(b.scheduled_for));
  const busy = (working ?? 0) + (animWorking ?? 0);
  const perDay = new Map<string, Row[]>();
  for (const r of all) {
    const d = localDate(new Date(r.scheduled_for));
    perDay.set(d, [...(perDay.get(d) ?? []), r]);
  }
  const list = perDay.get(day) ?? [];
  const covered = days.filter((d) => (perDay.get(d)?.length ?? 0) > 0).length;

  const paths = list.map((v) => v.output_path).filter((p): p is string => !!p);
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  const fmt = (o: Intl.DateTimeFormatOptions, d: string) =>
    new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, ...o }).format(localToUtc(d, 12 * 60));
  const hour = (iso: string) =>
    new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

  return (
    <main className="wrap">
      <Nav active="calendario" />
      <AutoRefresh active={busy > 0} everyMs={15000} label={`Montando ${busy} vídeo${busy === 1 ? '' : 's'}…`} />
      <section style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={{ fontSize: 28 }}>Calendario</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          {limit
            ? `Hasta ${limit} vídeos al día. ${covered} de los próximos ${DAYS} días tienen vídeos programados.`
            : 'Activa un plan para programar tus vídeos.'}
        </p>
      </section>

      <nav aria-label="Días" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4, margin: '0 -20px', padding: '0 20px 4px' }}>
        {days.map((d) => {
          const n = perDay.get(d)?.length ?? 0;
          const full = limit > 0 && n >= limit;
          const on = d === day;
          return (
            <a key={d} href={`/calendario?dia=${d}`} aria-current={on ? 'true' : undefined}
              style={{
                flex: 'none', width: 58, minHeight: 78, borderRadius: 16, display: 'flex', flexDirection: 'column', alignItems: 'center',
                justifyContent: 'center', gap: 2, textDecoration: 'none',
                background: on ? 'var(--text)' : 'var(--panel)', color: on ? '#08081e' : 'var(--text)',
                border: `1px solid ${on ? 'var(--text)' : 'var(--border)'}`,
              }}>
              <span style={{ fontSize: 11, fontWeight: 600, textTransform: 'capitalize', opacity: 0.75 }}>
                {d === today ? 'Hoy' : fmt({ weekday: 'short' }, d).replace('.', '')}
              </span>
              <span style={{ fontFamily: 'Space Grotesk, sans-serif', fontWeight: 700, fontSize: 20 }}>{Number(d.slice(8))}</span>
              <span style={{ fontSize: 10, fontWeight: 700, color: on ? '#08081e' : full ? '#8fd0ff' : n ? '#b6a6ff' : 'var(--muted)' }}>
                {n ? `${n}${limit ? `/${limit}` : ''}` : '—'}
              </span>
            </a>
          );
        })}
      </nav>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ fontSize: 18 }}>
          {cap(fmt({ weekday: 'long', day: 'numeric', month: 'long' }, day))}{' '}
          <span className="muted" style={{ fontSize: 14, fontWeight: 500 }}>· {list.length} vídeos</span>
        </h2>
        {list.length === 0 ? (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              Este día está vacío. Revisa un proyecto y dale el visto bueno para programar sus 10 vídeos aquí.
            </p>
            <a className="btn btn-primary" href="/inicio?ver=revisar#proyectos">Ver proyectos por revisar</a>
          </div>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {list.map((v) => {
              const url = v.output_path ? signed.get(v.output_path) : undefined;
              let caption = v.caption ?? '';
              try { caption = buildCaption(v.caption ?? '', v.hashtags); } catch { /* siempre lleva 5 hashtags */ }
              return (
                <li key={v.id} className="card" style={{ padding: 12, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <span style={{ fontFamily: 'Space Mono, monospace', fontSize: 14, color: '#8fd0ff', flex: 'none', width: 48 }}>
                    {hour(v.scheduled_for)}
                  </span>
                  {url && (
                    <video src={url} muted playsInline preload="metadata" controls style={{ width: 90, aspectRatio: '9 / 16', borderRadius: 10, background: '#000', flex: 'none' }} />
                  )}
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 }}>
                    {v.anim && (
                      <a href={`/animaciones/${v.anim.root}`} style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)', textDecoration: 'none' }}>
                        <span style={{ color: '#8fd0ff' }}>Vídeo animado</span> · {v.anim.label}
                      </a>
                    )}
                    {v.params?.phrase && <span style={{ fontWeight: 600, fontSize: 14 }}>{v.params.phrase}</span>}
                    <span className="muted" style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>{caption}</span>
                    {!v.anim && <TrendAudioHint
                      audio={isTrendAudio(v.params?.trend_audio) ? v.params.trend_audio : null}
                      kind={kindOf(v)}
                      music={isTrendAudio(v.params?.trend_audio) ? null : v.params?.music ?? null}
                      sceneAtDrop={Boolean(v.params?.drop_scene)}
                    />}
                    {(() => {
                      const l = igLabel(v, { ...igOn, autoPublishable: v.anim ? true : autoPublishable(v.params) });
                      const color = { ok: '#7CF29A', wait: '#8fd0ff', warn: '#ffd28a', muted: 'var(--muted)' }[l.tone];
                      return (
                        <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, fontSize: 12, color }}>
                          {l.text}
                          {v.ig_permalink && <a href={v.ig_permalink} target="_blank" rel="noreferrer" style={{ color: '#b6a6ff' }}>Ver en Instagram</a>}
                          {l.retry && <RetryIg kind={v.anim ? 'animation' : 'variant'} id={v.id} />}
                        </span>
                      );
                    })()}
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
      </section>
    </main>
  );
}
