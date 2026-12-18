import { notFound } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import Nav from '@/app/Nav';
import AutoRefresh from '@/app/AutoRefresh';
import AnimProgress, { ProgressPoller } from '../AnimProgress';
import { VOICES, DEFAULT_VOICE, OWN_PREFIX, voiceById } from '@/lib/voices';
import { PALETTES, STATUS_LABEL, type AnimVariant } from '@/lib/animation';
import { ScriptEditor, VersionActions, VariantButtons } from '../AnimClient';
import { EditChatButton } from '@/app/EditChat';
import AnimSchedule, { AnimUnschedule } from '../AnimSchedule';
import { takenSlots } from '@/lib/schedule-db';
import { localDate, DEFAULT_TZ } from '@/lib/schedule';

const BUCKET = 'studio-clips';
const PALETTE_NAME: Record<string, string> = { neon: 'neón', crema: 'crema', blanco: 'blanco' };

type Row = {
  id: string; topic: string; status: string; speeches: { titulo: string; lineas: string[] }[]; script: string[] | null;
  voice: string | null; variant: Partial<AnimVariant> & { qc?: { ok?: boolean }; reales?: { pedidas: number; puestas: number; motivo: string | null } | null }; output_path: string | null; error: string | null; duration_s: number | null;
  scheduled_for: string | null;
  progress: number | null;
  stage: string | null;
};

/** Se puede pedir cambios mientras no esté programado ni haciéndose. */
const canChat = (r: { status: string; scheduled_for?: string | null }) => ['ready', 'approved', 'failed'].includes(r.status) && !r.scheduled_for;

const REAL_WHY: Record<string, string> = {
  sin_claves: 'Las imágenes reales todavía no están activadas en el servidor; en su lugar va el tablero dibujado.',
  sin_saldo: 'El servicio de imágenes se ha quedado sin saldo; van con el tablero dibujado.',
  tope: 'Has llegado al tope de imágenes nuevas de este mes; las que faltan van con el tablero dibujado.',
  no_encontradas: 'Para algunas escenas no hemos encontrado un vídeo que encaje; van con el tablero dibujado.',
};

function RealNote({ r }: { r: Row['variant']['reales'] }) {
  if (!r || r.puestas >= r.pedidas) return null;
  return (
    <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: 'center', color: '#f5c46b' }}>
      Imágenes reales: {r.puestas} de {r.pedidas}. {REAL_WHY[r.motivo ?? ''] ?? REAL_WHY.no_encontradas}
    </p>
  );
}

function describe(v: Row['variant'], voice: string | null) {
  const own = voice?.startsWith(OWN_PREFIX);
  return [
    own ? 'tu voz' : voiceById(voice)?.name,
    v.paleta && PALETTE_NAME[v.paleta],
    v.subtitulos === 'palabra' ? 'subtítulo palabra a palabra' : 'subtítulos karaoke',
    v.final === 'bucle' ? 'final en bucle' : 'final con frase',
    v.gancho ? `gancho ${v.gancho + 1}` : null,
    v.musica,
  ].filter(Boolean).join(' · ');
}

export default async function AnimacionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const cols = 'id, topic, status, speeches, script, voice, variant, output_path, error, duration_s, scheduled_for, progress, stage';
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;
  const now = new Date();
  const [{ data: an }, { data: kids }, { data: profile }, { data: own }, taken] = await Promise.all([
    supabase.from('studio_animations').select(`${cols}, parent_id`).eq('id', id).maybeSingle(),
    supabase.from('studio_animations').select(cols).eq('parent_id', id).order('created_at'),
    supabase.from('studio_profiles').select('default_voice, daily_limit').maybeSingle(),
    supabase.from('studio_voices').select('id, name').eq('status', 'ready'),
    takenSlots(supabase, userId, new Date(now.getTime() - 24 * 3600 * 1000)),
  ]);
  if (!an) notFound();
  const root = an as Row & { parent_id: string | null };
  const children = ((kids ?? []) as Row[]).sort((a, b) => (a.variant?.i ?? 0) - (b.variant?.i ?? 0));
  const all = [root, ...children];
  const paths = all.map((r) => r.output_path).filter(Boolean) as string[];
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  const busy = all.some((r) => r.status === 'queued' || r.status === 'running');
  const approved = all.filter((r) => r.status === 'approved' && r.output_path)
    .map((r) => ({ id: r.id, label: r === root ? 'Primera versión' : `Variante ${(r.variant?.i ?? 0) + 1} · ${describe(r.variant ?? {}, r.voice)}` }));
  const scheduled = all.filter((r) => r.status === 'scheduled' && r.scheduled_for).map((r) => r.scheduled_for as string).sort();
  const nextLabel = scheduled[0]
    ? new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, weekday: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(scheduled[0]))
    : null;
  const voices = [
    ...(own ?? []).map((v) => ({ id: `${OWN_PREFIX}${v.id}`, label: `Mi voz · ${v.name}` })),
    ...VOICES.map((v) => ({ id: v.id, label: `${v.label} (${v.accent})` })),
  ];

  const video = (r: Row, big = false) =>
    r.output_path && signed.get(r.output_path) ? (
      <video src={signed.get(r.output_path)} controls playsInline preload="metadata"
        style={{ width: '100%', maxWidth: big ? 360 : 220, aspectRatio: '9 / 16', borderRadius: 14, background: PALETTES.neon.bg, alignSelf: 'center' }} />
    ) : (
      <div className="muted" style={{ width: '100%', maxWidth: big ? 360 : 220, aspectRatio: '9 / 16', borderRadius: 14, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: 12, fontSize: 13, alignSelf: 'center' }}>
        {r.status === 'failed' ? `Ha fallado${r.error ? `: ${r.error.slice(0, 120)}` : ''}`
          : r.status === 'running' || r.status === 'queued' ? <AnimProgress id={r.id} status={r.status} progress={r.progress ?? 0} stage={r.stage} />
          : STATUS_LABEL[r.status]}
      </div>
    );

  return (
    <main className="wrap">
      <Nav active="animaciones" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <a href={root.parent_id ? `/animaciones/${root.parent_id}` : '/animaciones'} className="muted" style={{ fontSize: 13 }}>← Vídeos animados</a>
        <span className="eyebrow">Vídeo animado</span>
        <h1 style={{ fontSize: 24 }}>{root.topic}</h1>
      </header>
      {/* El progreso se actualiza cada 2 s; la página entera, cada 30 s por si acaso. */}
      <AutoRefresh active={busy} everyMs={30000} />
      <ProgressPoller ids={all.filter((r) => r.status === 'queued' || r.status === 'running').map((r) => r.id)} />

      {root.status === 'guiones' ? (
        <ScriptEditor id={root.id} speeches={root.speeches ?? []} voices={voices} voice={root.voice ?? profile?.default_voice ?? DEFAULT_VOICE.hombre} />
      ) : (
        <>
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span className="eyebrow">Primera versión</span>
            {video(root, true)}
            <p className="muted" style={{ margin: 0, fontSize: 13, textAlign: 'center' }}>{describe(root.variant ?? {}, root.voice)}</p>
            <RealNote r={root.variant?.reales} />
            {['ready', 'approved', 'scheduled', 'published', 'failed'].includes(root.status) && !root.parent_id && (
              <VersionActions id={root.id} canTen={root.status !== 'failed' && children.length === 0} />
            )}
            <VariantButtons id={root.id} status={root.status} />
            {canChat(root) && <EditChatButton kind="animation" id={root.id} title={root.topic} variant="animation" />}
          </section>
          {!root.parent_id && <AnimUnschedule rootId={root.id} count={scheduled.length} next={nextLabel} />}
          {!root.parent_id && (
            <AnimSchedule rootId={root.id} approved={approved} today={localDate(now)} taken={taken} dailyLimit={profile?.daily_limit ?? 0} />
          )}
          {root.script && (
            <details className="card">
              <summary style={{ cursor: 'pointer' }}>Guion</summary>
              <ol style={{ margin: '8px 0 0', paddingLeft: 20, fontSize: 14 }}>{root.script.map((l, i) => <li key={i}>{l}</li>)}</ol>
            </details>
          )}
          {children.length > 0 && (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h2 style={{ fontSize: 17, margin: 0 }}>Las 10 para trial reels</h2>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>Mismo guion; cambian gancho, voz, música, colores, subtítulos y final para que Instagram no las vea iguales. Aprueba las que quieras publicar.</p>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
                {children.map((c, i) => (
                  <li key={c.id} className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8, opacity: c.status === 'discarded' ? 0.5 : 1 }}>
                    <strong style={{ fontSize: 13 }}>{i + 1} · {STATUS_LABEL[c.status] ?? c.status}</strong>
                    {video(c)}
                    <span className="muted" style={{ fontSize: 12 }}>{describe(c.variant ?? {}, c.voice)}</span>
                    <VariantButtons id={c.id} status={c.status} />
                    {canChat(c) && <EditChatButton kind="animation" id={c.id} title={`Variante ${i + 1} · ${root.topic}`} variant="animation" compact />}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
