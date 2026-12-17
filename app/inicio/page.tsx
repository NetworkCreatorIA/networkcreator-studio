import { createClient } from '@/utils/supabase/server';
import { localDate, DEFAULT_TZ } from '@/lib/schedule';
import { projectName, projectStage, type ProjectStage, type VariantCounts } from '@/lib/project';
import Nav from '@/app/Nav';
import AutoRefresh from '@/app/AutoRefresh';
import Uploader from '@/app/biblioteca/Uploader';
import KindButtons from '@/app/biblioteca/KindButtons';
import AutoGenerate from '@/app/biblioteca/AutoGenerate';
import AutoOrderTakes from '@/app/proyectos/AutoOrderTakes';
import { takesReady } from '@/lib/takes';

const BUCKET = 'studio-clips';

type Clip = {
  id: string;
  kind: 'broll' | 'talking' | 'unknown';
  file_name: string | null;
  title: string | null;
  status: string;
  storage_path: string;
  autogen_at: string | null;
  created_at: string;
  is_montage: boolean;
  takes_expected: number | null;
  takes_ordered_at: string | null;
};
type Stats = VariantCounts & { thumb: string | null; first: string | null };

const FILTERS = [
  { id: 'todos', label: 'Todos' },
  { id: 'revisar', label: 'Por revisar' },
  { id: 'programados', label: 'Programados' },
  { id: 'publicados', label: 'Publicados' },
] as const;
type Filter = (typeof FILTERS)[number]['id'];
const IN_FILTER: Record<Filter, (s: ProjectStage) => boolean> = {
  todos: () => true,
  revisar: (s) => s === 'review',
  programados: (s) => s === 'scheduled',
  publicados: (s) => s === 'published',
};

export default async function InicioPage({ searchParams }: { searchParams: { idea?: string; ver?: string } }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;
  await supabase.from('studio_profiles').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });

  const [{ data: clips }, { data: variantRows }, { data: last }] = await Promise.all([
    supabase
      .from('studio_clips')
      .select('id, kind, file_name, title, status, storage_path, autogen_at, created_at, is_montage, takes_expected, takes_ordered_at')
      .is('take_of', null)
      .order('created_at', { ascending: false })
      .limit(120),
    supabase.from('studio_variants').select('clip_id, status, output_path, scheduled_for').order('created_at', { ascending: true }).limit(3000),
    supabase
      .from('studio_variants')
      .select('scheduled_for')
      .not('scheduled_for', 'is', null)
      .order('scheduled_for', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const perClip = new Map<string, Stats>();
  for (const v of variantRows ?? []) {
    const e = perClip.get(v.clip_id) ?? { ready: 0, working: 0, scheduled: 0, published: 0, failed: 0, thumb: null, first: null };
    if (v.status === 'queued' || v.status === 'rendering') e.working++;
    else if (v.status in e) e[v.status as keyof VariantCounts]++;
    if (!e.thumb && v.output_path && v.status !== 'failed') e.thumb = v.output_path;
    if (v.scheduled_for && (!e.first || v.scheduled_for < e.first)) e.first = v.scheduled_for as string;
    perClip.set(v.clip_id, e);
  }

  const all = (clips ?? []) as Clip[];
  // Vídeos grabados en tomas: cuando están todas analizadas, se ordenan y se montan.
  const waiting = all.filter((c) => c.is_montage && c.status === 'uploaded' && !c.takes_ordered_at);
  const { data: takeRows } = waiting.length
    ? await supabase.from('studio_clips').select('take_of, status, created_at').in('take_of', waiting.map((c) => c.id)).limit(2000)
    : { data: [] as { take_of: string; status: string; created_at: string }[] };
  const toOrder = waiting
    .filter((c) => takesReady(c, (takeRows ?? []).filter((t) => t.take_of === c.id)))
    .map((c) => c.id);
  // «Proyecto día N» por orden de subida (el más antiguo es el día 1).
  const ordinal = new Map(all.map((c, i) => [c.id, all.length - i]));
  const stageOf = new Map(all.map((c) => [c.id, projectStage(c, perClip.get(c.id))]));
  const filter: Filter = FILTERS.some((f) => f.id === searchParams.ver) ? (searchParams.ver as Filter) : 'todos';
  const list = all.filter((c) => IN_FILTER[filter](stageOf.get(c.id)!));
  const toReview = all.filter((c) => stageOf.get(c.id) === 'review');
  // Miniaturas: el primer vídeo ya montado del proyecto (con su texto); si no, el clip.
  // Un montaje de tomas aún no tiene vídeo.
  const clipPath = (c: Clip) => (c.is_montage && c.status !== 'ready' ? null : c.storage_path);
  const thumbs = list.map((c) => perClip.get(c.id)?.thumb ?? clipPath(c)).filter((p): p is string => !!p);
  const signed = new Map<string, string>();
  if (thumbs.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(thumbs.slice(0, 60), 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }

  const { data: idea } = searchParams.idea
    ? await supabase.from('studio_ideas').select('id, hook, content').eq('id', searchParams.idea).neq('status', 'recorded').maybeSingle()
    : { data: null };

  const analyzing = all.filter((c) => c.status === 'uploaded' || c.status === 'processing').length;
  const rendering = [...perClip.values()].reduce((n, e) => n + e.working, 0);
  const pending = all
    .filter((c) => c.status === 'ready' && c.kind !== 'unknown' && !c.autogen_at && !perClip.has(c.id))
    .map((c) => ({ id: c.id, name: c.file_name ?? 'clip' }));
  const until = last?.scheduled_for ? new Date(last.scheduled_for as string) : null;
  const untilLabel =
    until && localDate(until) >= localDate(new Date())
      ? new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(until)
      : null;

  return (
    <main className="wrap">
      <Nav active="inicio" />
      <AutoRefresh
        active={analyzing > 0 || rendering > 0}
        label={analyzing > 0
          ? `Analizando ${analyzing} clip${analyzing === 1 ? '' : 's'}… se actualiza solo`
          : `Montando ${rendering} vídeo${rendering === 1 ? '' : 's'}… aparecen solos`}
      />
      <AutoGenerate clips={pending} />
      <AutoOrderTakes ids={toOrder} />

      <section style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={{ fontSize: 28 }}>Inicio</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          {untilLabel
            ? <>Tienes vídeos programados hasta el <strong style={{ color: 'var(--text)' }}>{untilLabel}</strong>.</>
            : 'Crea un proyecto: subes un clip, montamos 10 vídeos, los revisas y los programas.'}
        </p>
      </section>

      {toReview.length > 0 && (
        <a href={toReview.length === 1 ? `/proyectos/${toReview[0].id}` : '/inicio?ver=revisar#proyectos'} className="card"
          style={{ display: 'flex', alignItems: 'center', gap: 12, textDecoration: 'none', color: 'var(--text)',
            borderColor: 'rgba(143,208,255,.45)', background: 'rgba(143,208,255,.07)' }}>
          <span aria-hidden style={{ width: 10, height: 10, borderRadius: 10, background: '#8fd0ff', boxShadow: '0 0 10px #8fd0ff', flex: 'none' }} />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 }}>
            <strong style={{ fontSize: 15 }}>
              {toReview.length === 1
                ? `${projectName(toReview[0].title, ordinal.get(toReview[0].id)!)} está listo para revisar`
                : `${toReview.length} proyectos listos para revisar`}
            </strong>
            <span className="muted" style={{ fontSize: 13 }}>Míralos, quita los que no te gusten y dales el visto bueno para programarlos.</span>
          </span>
          <span aria-hidden style={{ fontSize: 20, color: '#8fd0ff' }}>›</span>
        </a>
      )}

      <nav aria-label="Atajos" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
        <Shortcut href="/referencias" label="Hazlo como este" icon={<><rect x="3" y="3.5" width="8" height="13" rx="2" /><rect x="13" y="7.5" width="8" height="13" rx="2" /><path d="M8 19.5h2.5M10.5 19.5l-1.5-1.5M10.5 19.5L9 21" /></>} />
        <Shortcut href="/ideas" label="Ideas para grabar" icon={<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />} />
        <Shortcut href="/animaciones" label="Vídeo animado" icon={<><rect x="3.5" y="4" width="17" height="16" rx="3" /><path d="M10 9.2v5.6l4.6-2.8z" /></>} />
        <Shortcut href="/calendario" label="Calendario" icon={<><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>} />
        <Shortcut href="/perfil" label="Tu historia" icon={<><path d="M5 4h11l3 3v13H5z" /><path d="M8 10h8M8 14h8M8 18h5" /></>} />
      </nav>

      <Uploader userId={userId} idea={idea ? { id: idea.id, hook: idea.hook, kind: (idea.content as { kind?: string } | null)?.kind === 'broll' ? 'broll' : 'talking' } : null} />

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 id="proyectos" style={{ fontSize: 20 }}>Tus proyectos</h2>
        {all.length > 0 && (
          <nav aria-label="Filtrar proyectos" style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -20px', padding: '0 20px 2px' }}>
            {FILTERS.map((f) => {
              const n = all.filter((c) => IN_FILTER[f.id](stageOf.get(c.id)!)).length;
              return (
                <a key={f.id} className="chip" href={f.id === 'todos' ? '/inicio#proyectos' : `/inicio?ver=${f.id}#proyectos`}
                  aria-current={filter === f.id ? 'true' : undefined} style={{ flex: 'none', textDecoration: 'none' }}>
                  {f.label}{f.id !== 'todos' && n ? ` · ${n}` : ''}
                </a>
              );
            })}
          </nav>
        )}
        {list.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            {all.length ? 'Ningún proyecto en este apartado.' : 'Aún no hay ninguno. Toca «Nuevo proyecto» y sube 2 o 3 clips.'}
          </p>
        ) : (
          <div className="grid-916">
            {list.map((c) => {
              const st = perClip.get(c.id);
              const path = st?.thumb ?? clipPath(c);
              const url = path ? signed.get(path) : undefined;
              const stage = stageOf.get(c.id)!;
              const badge = c.is_montage && stage === 'analyzing'
                ? c.status === 'processing' ? 'Juntando las tomas…' : 'Ordenando las tomas…'
                : badgeFor(stage, st);
              const when = new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, day: 'numeric', month: 'short' }).format(new Date(c.created_at));
              const media = (
                <div className="tile-media">
                  {url && <video src={`${url}#t=0.6`} muted playsInline preload="metadata" />}
                  <span className="tile-badge" style={stage === 'review' ? { background: '#8fd0ff', color: '#08081e' } : undefined}>{badge}</span>
                </div>
              );
              const caption = (
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {projectName(c.title, ordinal.get(c.id)!)}
                  </span>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {when} · {c.kind === 'talking' ? 'Hablando' : c.kind === 'broll' ? 'De fondo' : 'Por clasificar'}
                  </span>
                </span>
              );
              if (c.status === 'ready' && c.kind === 'unknown') {
                return (
                  <div key={c.id} className="tile">
                    {media}
                    {caption}
                    <KindButtons clipId={c.id} />
                  </div>
                );
              }
              return (
                <a key={c.id} className="tile" href={`/proyectos/${c.id}`}>
                  {media}
                  {caption}
                </a>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}

const shortDay = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, weekday: 'short', day: 'numeric' }).format(new Date(iso)).replace('.', '');

function badgeFor(stage: ProjectStage, st?: Stats) {
  switch (stage) {
    case 'analyzing': return 'Analizando…';
    case 'failed': return 'No se ha podido leer';
    case 'classify': return '¿De fondo o hablando?';
    case 'creating': return 'Creando 10 vídeos…';
    case 'rendering': return `Montando ${st!.ready}/${st!.ready + st!.working}`;
    case 'review': return `✓ ${st!.ready} listos · revisar`;
    case 'scheduled': return `Programado · ${shortDay(st!.first!)}`;
    case 'published': return 'Publicado';
  }
}

function Shortcut({ href, label, icon }: { href: string; label: string; icon: React.ReactNode }) {
  return (
    <a href={href} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textDecoration: 'none', color: 'var(--text-2)' }}>
      <span className="card" style={{ width: '100%', padding: 0, minHeight: 64, display: 'grid', placeItems: 'center', borderRadius: 16 }}>
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {icon}
        </svg>
      </span>
      <span style={{ fontSize: 12, fontWeight: 600, textAlign: 'center' }}>{label}</span>
    </a>
  );
}
