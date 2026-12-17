import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { TREND_FORMATS } from '@/lib/ai/phrases';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import { localDate, suggestStart, DEFAULT_TZ } from '@/lib/schedule';
import { projectName, projectStage, type VariantCounts } from '@/lib/project';
import { FONT_SETS, isAccent, isFont, isInk, isPosition, normalizeLayout, type AccentKey } from '@/lib/look';
import { isTranscript } from '@/lib/transcript';
import Nav from '@/app/Nav';
import AutoRefresh from '@/app/AutoRefresh';
import ProjectProgress from './ProjectProgress';
import AutoGenerate from '@/app/biblioteca/AutoGenerate';
import KindButtons from '@/app/biblioteca/KindButtons';
import GenerateForm from '@/app/variantes/GenerateForm';
import ProjectTitle from './ProjectTitle';
import ReviewSchedule, { type ReviewVideo } from './ReviewSchedule';
import { isTrendAudio } from '@/lib/trends';
import Unschedule from './Unschedule';
import TakesEditor, { type TakeView } from './TakesEditor';
import AutoOrderTakes from '../AutoOrderTakes';
import { recordingOrder, takesReady, takeText, type TakeSlot } from '@/lib/takes';

const BUCKET = 'studio-clips';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const SUB_ACCENT: Record<string, AccentKey> = { amarillo: 'amarillo', marca: 'dorado', clasico: 'arena' };

const SCENE_NAME: Record<string, string> = {
  semana: 'semana', fechas: 'fechas', contador: 'contador', cifra: 'cifra', lista: 'lista',
  versus: 'antes/después', cita: 'cita', aviso: 'notificación', progreso: 'progreso',
};

type Variant = {
  id: string;
  params: {
    phrase?: string | null; keyword?: string | null; color?: string; music?: string | null; pace?: string; subs?: string | null;
    accent?: string; ink?: string; font?: string; auto_font?: string; layout?: string; position?: string; auto_position?: string; scene?: string;
    edit?: { mode: 'single' | 'mix'; takes: number; transitions?: string[] };
    illustrated?: { type: string }[];
    blurs?: number;
    end_card_done?: boolean;
    trend_audio?: unknown;
    drop_scene?: { at: number; how: string } | null;
    grupo_patron?: 'patron' | 'prueba';
  } | null;
  status: string;
  output_path: string | null;
  scheduled_for: string | null;
};

const TRANSITION_NAME: Record<string, string> = { fade: 'fundido', smoothleft: 'deslizar', zoomin: 'zoom', fadewhite: 'destello', hblur: 'desenfoque', fadeblack: 'negro' };

const STEPS = ['Subido', 'Montando', 'Revisar', 'Programado'] as const;

export default async function ProyectoPage({ params }: { params: { id: string } }) {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) notFound();
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;

  const { data: clip } = await supabase
    .from('studio_clips')
    .select('id, kind, file_name, status, title, created_at, autogen_at, duration_s, storage_path, transcript, take_of, is_montage, takes_expected, takes_ordered_at, takes_order')
    .eq('id', params.id)
    .maybeSingle();
  if (!clip) notFound();
  // Una toma suelta no es un proyecto: se ve dentro de su montaje.
  if (clip.take_of) redirect(`/proyectos/${clip.take_of}`);
  type TakeRow = { id: string; file_name: string | null; recorded_at: string | null; created_at: string; duration_s: number | null; status: string; storage_path: string; transcript: unknown };
  const { data: takeData } = clip.is_montage
    ? await supabase.from('studio_clips').select('id, file_name, recorded_at, created_at, duration_s, status, storage_path, transcript').eq('take_of', clip.id).limit(60)
    : { data: [] as TakeRow[] };
  const takeRows = (takeData ?? []) as TakeRow[];

  const now = new Date();
  const [{ count: before }, { data: profile }, { data: vrows }, { data: takenRows }] = await Promise.all([
    supabase.from('studio_clips').select('id', { count: 'exact', head: true }).is('take_of', null).lte('created_at', clip.created_at),
    supabase.from('studio_profiles').select('plan, daily_limit, content_description, topics, tone').eq('user_id', userId).maybeSingle(),
    supabase
      .from('studio_variants')
      .select('id, params, status, output_path, scheduled_for')
      .eq('clip_id', clip.id)
      .order('created_at', { ascending: true })
      .limit(60),
    supabase
      .from('studio_variants')
      .select('scheduled_for')
      .not('scheduled_for', 'is', null)
      .gte('scheduled_for', new Date(now.getTime() - 24 * 3600 * 1000).toISOString())
      .limit(5000),
  ]);

  const variants = (vrows ?? []) as Variant[];
  const counts: VariantCounts = { ready: 0, working: 0, scheduled: 0, published: 0, failed: 0 };
  for (const v of variants) {
    if (v.status === 'queued' || v.status === 'rendering') counts.working++;
    else if (v.status in counts) counts[v.status as keyof VariantCounts]++;
  }
  const stage = projectStage(clip, counts);
  const stepIdx = stage === 'review' ? 2 : stage === 'scheduled' || stage === 'published' ? 3 : stage === 'rendering' || stage === 'creating' ? 1 : 0;
  const name = projectName(clip.title, before ?? 1);

  const montageWaiting = clip.is_montage && clip.status !== 'ready';
  const paths = [
    ...(montageWaiting ? [] : [clip.storage_path]),
    ...variants.map((v) => v.output_path).filter((p): p is string => !!p),
    ...takeRows.map((t) => t.storage_path),
  ];
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  const look = (v: Variant) => {
    const p = v.params ?? {};
    const e = p.edit;
    const edit = e ? (e.mode === 'single' ? '1 toma' : `${e.takes} tomas${e.transitions?.length ? ` · ${e.transitions.map((t) => TRANSITION_NAME[t] ?? t).join(', ')}` : ''}`) : null;
    const f = isFont(p.font) ? p.font : isFont(p.auto_font) ? p.auto_font : null;
    const n = Array.isArray(p.illustrated) ? p.illustrated.length : 0;
    const anim = n ? `${n} ${n === 1 ? 'animación' : 'animaciones'} (${[...new Set(p.illustrated!.map((x) => SCENE_NAME[x.type] ?? x.type))].join(', ')})` : null;
    const fx = [typeof p.blurs === 'number' && p.blurs > 0 ? `${p.blurs} desenfoque${p.blurs === 1 ? '' : 's'}` : null, p.end_card_done ? 'tarjeta final' : null].filter(Boolean).join(', ') || null;
    const grp = p.grupo_patron === 'patron' ? 'patrón del radar' : p.grupo_patron === 'prueba' ? 'prueba: formato que sube' : null;
    return [grp, edit, anim, fx, f ? `letra ${FONT_SETS[f].label.toLowerCase()}` : null, p.color, isTrendAudio(p.trend_audio) ? null : p.music ?? 'sin música', p.subs ? `subs ${p.subs}` : p.pace].filter(Boolean).join(' · ');
  };

  const toReview: ReviewVideo[] = variants
    .filter((v) => v.status === 'ready' && !v.scheduled_for)
    .map((v) => {
      const p = v.params ?? {};
      return {
        id: v.id,
        url: v.output_path ? signed.get(v.output_path) ?? null : null,
        phrase: p.phrase ?? null,
        keyword: p.keyword ?? null,
        look: look(v),
        trendAudio: isTrendAudio(p.trend_audio) ? p.trend_audio : null,
        music: isTrendAudio(p.trend_audio) ? null : p.music ?? null,
        sceneAtDrop: Boolean(p.drop_scene),
        layout: normalizeLayout(p.layout),
        // Elegida a mano, o la que escogió el worker mirando el clip.
        position: isPosition(p.position) ? p.position : isPosition(p.auto_position) ? p.auto_position : 'centro',
        positionAuto: !isPosition(p.position),
        accent: isAccent(p.accent) ? p.accent : (p.subs && SUB_ACCENT[p.subs]) || 'amarillo',
        ink: isInk(p.ink) ? p.ink : 'blanco',
        font: isFont(p.font) ? p.font : null,
        autoFont: isFont(p.auto_font) ? p.auto_font : null,
      };
    });
  // Un trozo de lo que dice (vídeos hablando) para enseñar los subtítulos en la vista previa.
  const subSample = clip.kind === 'talking' && isTranscript(clip.transcript)
    ? clip.transcript.words.slice(0, 6).map((w) => w.text).join(' ')
    : null;
  // Lo que la IA vio en el clip (clips de fondo con fotogramas).
  const scene = variants.map((v) => v.params?.scene).find((x): x is string => typeof x === 'string' && x.length > 0) ?? null;
  const planned = variants.filter((v) => v.scheduled_for).sort((a, b) => a.scheduled_for!.localeCompare(b.scheduled_for!));
  const limit = profile?.daily_limit ?? 0;
  const taken = (takenRows ?? []).map((t) => new Date(t.scheduled_for as string).getTime());
  const suggestion = toReview.length ? suggestStart({ taken, n: toReview.length, dailyLimit: limit, now }) : null;

  // Tomas: numeradas por orden de grabación; se enseñan en el orden del montaje.
  const takeNum = new Map(recordingOrder(takeRows.map((t) => ({ ...t, fileName: t.file_name, recordedAt: t.recorded_at, createdAt: t.created_at }))).map((t, i) => [t.id, i + 1]));
  const slots = (Array.isArray(clip.takes_order) ? clip.takes_order : []) as TakeSlot[];
  const takeViews: TakeView[] = slots
    .map((sl) => {
      const t = takeRows.find((r) => r.id === sl.id);
      if (!t) return null;
      return {
        id: t.id,
        n: takeNum.get(t.id) ?? 0,
        text: isTranscript(t.transcript) ? takeText(t.transcript.words) : '',
        durationS: Number(t.duration_s) || 0,
        skip: Boolean(sl.skip),
        why: sl.why ?? null,
        url: signed.get(t.storage_path) ?? null,
      };
    })
    .filter((t): t is TakeView => t !== null);
  const toOrder = clip.is_montage && clip.status === 'uploaded' && !clip.takes_ordered_at && takesReady(clip, takeRows) ? [clip.id] : [];
  const takesLocked = clip.status !== 'ready'
    ? 'Se está montando: espera a que termine para cambiar el orden.'
    : planned.length > 0 ? 'Hay vídeos programados de este proyecto: desprográmalos para cambiar las tomas.' : null;

  const when = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, ...o }).format(new Date(iso));
  const pendingGen = clip.status === 'ready' && clip.kind !== 'unknown' && !clip.autogen_at && variants.length === 0;

  return (
    <main className="wrap">
      <Nav active="proyectos" />
      <AutoRefresh
        active={stage === 'analyzing' || stage === 'rendering' || stage === 'creating'}
        label={stage === 'analyzing'
          ? clip.is_montage
            ? clip.status === 'processing' ? 'Juntando las tomas… se actualiza solo'
              : clip.kind === 'broll' ? `Preparando tus ${takeRows.length} tomas… se actualiza solo` : `Escuchando tus ${takeRows.length} tomas para ordenarlas… se actualiza solo`
            : 'Analizando el clip… se actualiza solo' : `Montando los vídeos (${counts.ready}/${counts.ready + counts.working})… aparecen solos`}
      />
      {pendingGen && <AutoGenerate clips={[{ id: clip.id, name }]} />}
      <AutoOrderTakes ids={toOrder} />

      <header style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <a href="/inicio" className="muted" style={{ fontSize: 13 }}>← Proyectos</a>
        <ProjectTitle clipId={clip.id} name={name} />
        <span className="muted" style={{ fontSize: 13 }}>
          {clip.kind === 'talking' ? 'Hablando' : clip.kind === 'broll' ? 'De fondo' : 'Por clasificar'} · {clip.file_name ?? 'clip'} ·{' '}
          {when(clip.created_at, { day: 'numeric', month: 'short' })}
        </span>
      </header>

      <ol aria-label="Pasos" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === stepIdx ? 'step' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ height: 4, borderRadius: 4, background: i <= stepIdx ? 'linear-gradient(90deg,#7b5cff,#8fd0ff)' : 'var(--border)' }} />
            <span style={{ fontSize: 11, fontWeight: 700, color: i === stepIdx ? 'var(--text)' : 'var(--muted)' }}>{s}</span>
          </li>
        ))}
      </ol>

      {stage === 'classify' && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p style={{ margin: 0 }}>¿Este clip es de fondo o estás hablando?</p>
          <KindButtons clipId={clip.id} />
        </div>
      )}
      {stage === 'failed' && <p className="card" style={{ margin: 0 }}>No hemos podido leer este vídeo. Prueba a subirlo otra vez en MP4.</p>}
      {(stage === 'creating' || stage === 'rendering' || stage === 'analyzing') && (
        <ProjectProgress
          stage={stage}
          kind={clip.kind === 'broll' || clip.kind === 'talking' ? clip.kind : 'unknown'}
          durationS={clip.duration_s != null ? Number(clip.duration_s) : null}
          uploadedAt={new Date(clip.created_at).getTime()}
          generatedAt={clip.autogen_at ? new Date(clip.autogen_at).getTime() : null}
          ready={counts.ready}
          working={counts.working}
          montage={Boolean(clip.is_montage)}
        />
      )}

      {takeViews.length > 0 && <TakesEditor key={JSON.stringify(slots)} montageId={clip.id} takes={takeViews} locked={takesLocked} kind={clip.kind === 'broll' ? 'broll' : 'talking'} />}

      {scene && (
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          👀 <strong>Lo que he visto en tu clip:</strong> {scene} Las frases y el color salen de ahí.
        </p>
      )}
      {stage !== 'rendering' && toReview.length > 0 && (
        <ReviewSchedule clipId={clip.id} videos={toReview} today={localDate(now)} suggestion={suggestion} taken={taken} dailyLimit={limit} hasPlan={limit > 0}
          kind={clip.kind === 'talking' ? 'talking' : 'broll'} clipUrl={signed.get(clip.storage_path) ?? null} subSample={subSample} />
      )}

      {planned.length > 0 && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ fontSize: 20 }}>✓ Programados · {planned.length}</h2>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            {cap(when(planned[0].scheduled_for!, { weekday: 'long', day: 'numeric', month: 'long' }))}, de{' '}
            {when(planned[0].scheduled_for!, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })} a{' '}
            {when(planned[planned.length - 1].scheduled_for!, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}.
          </p>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {planned.map((v) => (
              <li key={v.id} style={{ display: 'flex', gap: 10, fontSize: 14, alignItems: 'baseline' }}>
                <span style={{ fontFamily: 'Space Mono, monospace', color: '#8fd0ff', flex: 'none', width: 48 }}>
                  {when(v.scheduled_for!, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}
                </span>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                  {v.params?.phrase ?? 'Vídeo hablando'}
                </span>
                <span className="muted" style={{ fontSize: 12, flex: 'none' }}>{v.status === 'published' ? 'Publicado' : 'Programado'}</span>
              </li>
            ))}
          </ul>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a className="btn" href={`/calendario?dia=${localDate(new Date(planned[0].scheduled_for!))}`} style={{ fontSize: 14 }}>Ver en el calendario</a>
            {counts.scheduled > 0 && <Unschedule clipId={clip.id} />}
          </div>
        </section>
      )}

      {counts.failed > 0 && (
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>{counts.failed} vídeo{counts.failed === 1 ? '' : 's'} no se ha{counts.failed === 1 ? '' : 'n'} podido montar.</p>
      )}

      {clip.status === 'ready' && clip.kind !== 'unknown' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <a className="btn" href={`/biblioteca/${clip.id}`} style={{ fontSize: 14 }}>Editar subtítulos, fotos y logo del clip</a>
          <details className="card" style={{ padding: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>Hacer otros 10 a mi gusto (frase, color, música, ritmo)</summary>
            <div style={{ marginTop: 12 }}>
              <GenerateForm
                clipId={clip.id}
                kind={clip.kind as 'broll' | 'talking'}
                hasPlan={!!profile && profile.plan !== 'none'}
                profileComplete={isProfileComplete(profile as ContentProfile | null)}
                formats={[...TREND_FORMATS]}
              />
            </div>
          </details>
        </section>
      )}
    </main>
  );
}
