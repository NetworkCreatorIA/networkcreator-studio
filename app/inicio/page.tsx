import { createClient } from '@/utils/supabase/server';
import { scheduleAhead } from '@/utils/autoschedule';
import { localDate, DEFAULT_TZ } from '@/lib/schedule';
import Nav from '@/app/Nav';
import AutoRefresh from '@/app/AutoRefresh';
import Uploader from '@/app/biblioteca/Uploader';
import KindButtons from '@/app/biblioteca/KindButtons';
import AutoGenerate from '@/app/biblioteca/AutoGenerate';

const BUCKET = 'studio-clips';

type Clip = {
  id: string;
  kind: 'broll' | 'talking' | 'unknown';
  file_name: string | null;
  status: string;
  storage_path: string;
  autogen_at: string | null;
  created_at: string;
};
type Stats = { ready: number; working: number; scheduled: number; failed: number; thumb: string | null };

export default async function InicioPage({ searchParams }: { searchParams: { idea?: string } }) {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;
  await supabase.from('studio_profiles').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });

  const { data: profile } = await supabase.from('studio_profiles').select('plan, daily_limit').eq('user_id', userId).maybeSingle();
  // Lo que ya está montado se reparte solo por el calendario.
  await scheduleAhead(userId, profile?.daily_limit ?? 0);

  const [{ data: clips }, { data: variantRows }, { data: last }] = await Promise.all([
    supabase
      .from('studio_clips')
      .select('id, kind, file_name, status, storage_path, autogen_at, created_at')
      .order('created_at', { ascending: false })
      .limit(120),
    supabase.from('studio_variants').select('clip_id, status, output_path').order('created_at', { ascending: true }).limit(3000),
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
    const e = perClip.get(v.clip_id) ?? { ready: 0, working: 0, scheduled: 0, failed: 0, thumb: null };
    if (v.status === 'queued' || v.status === 'rendering') e.working++;
    else if (v.status === 'failed') e.failed++;
    else {
      e.ready++;
      if (v.status === 'scheduled' || v.status === 'published') e.scheduled++;
      if (!e.thumb && v.output_path) e.thumb = v.output_path;
    }
    perClip.set(v.clip_id, e);
  }

  const list = (clips ?? []) as Clip[];
  // Miniaturas: el primer vídeo ya montado del proyecto (con su texto); si no, el clip.
  const thumbs = list.map((c) => perClip.get(c.id)?.thumb ?? c.storage_path);
  const signed = new Map<string, string>();
  if (thumbs.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(thumbs.slice(0, 60), 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }

  const { data: idea } = searchParams.idea
    ? await supabase.from('studio_ideas').select('id, hook').eq('id', searchParams.idea).neq('status', 'recorded').maybeSingle()
    : { data: null };

  const analyzing = list.filter((c) => c.status === 'uploaded' || c.status === 'processing').length;
  const rendering = [...perClip.values()].reduce((n, e) => n + e.working, 0);
  const pending = list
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

      <section style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <h1 style={{ fontSize: 28 }}>Inicio</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          {untilLabel
            ? <>Tienes vídeos programados hasta el <strong style={{ color: 'var(--text)' }}>{untilLabel}</strong>.</>
            : 'Crea un proyecto: subes tus clips y nosotros montamos y programamos los vídeos.'}
        </p>
      </section>

      <nav aria-label="Atajos" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
        <Shortcut href="/ideas" label="Ideas para grabar" icon={<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" />} />
        <Shortcut href="/calendario" label="Calendario" icon={<><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>} />
        <Shortcut href="/perfil" label="Tu historia" icon={<><path d="M5 4h11l3 3v13H5z" /><path d="M8 10h8M8 14h8M8 18h5" /></>} />
      </nav>

      <Uploader userId={userId} idea={idea} />

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ fontSize: 20 }}>Proyectos</h2>
        {list.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Aún no hay ninguno. Toca «Nuevo proyecto» y sube 2 o 3 clips.</p>
        ) : (
          <div className="grid-916">
            {list.map((c) => {
              const st = perClip.get(c.id);
              const path = st?.thumb ?? c.storage_path;
              const url = signed.get(path);
              const badge = badgeFor(c, st);
              const when = new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, day: 'numeric', month: 'short' }).format(new Date(c.created_at));
              const media = (
                <div className="tile-media">
                  {url && <video src={`${url}#t=0.6`} muted playsInline preload="metadata" />}
                  <span className="tile-badge">{badge}</span>
                </div>
              );
              const caption = (
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.file_name ?? 'clip'}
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
                <a key={c.id} className="tile" href={st ? `/variantes?clip=${c.id}` : `/biblioteca/${c.id}`}>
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

function badgeFor(c: Clip, st?: Stats) {
  if (c.status === 'uploaded' || c.status === 'processing') return 'Analizando…';
  if (c.status === 'failed') return 'No se ha podido leer';
  if (c.kind === 'unknown') return '¿De fondo o hablando?';
  if (!st) return 'Creando 10 vídeos…';
  if (st.working) return `Montando ${st.ready}/${st.ready + st.working}`;
  if (st.scheduled === st.ready && st.ready) return `${st.ready} vídeos · programados`;
  return `${st.ready} vídeos listos`;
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
