'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/utils/auth';
import { createAdminClient } from '@/utils/supabase/admin';
import { generatePhrases, TREND_FORMATS } from '@/lib/ai/phrases';
import { isTranscript } from '@/lib/transcript';
import { planVariants, COLORS, MUSIC_STYLES, PACES, SUB_STYLES, type Color, type MusicStyle, type Pace, type SubStyle } from '@/lib/variants';
import { VARIANTS_PER_CLIP } from '@/lib/plan';
import { isProfileComplete, type ContentProfile } from '@/lib/profile';
import { parseStyle } from '@/lib/look';
import { loadTrends } from '@/lib/trends-db';
import { trendsForPrompt, trendFormats, trendAudios, audiosForVariants } from '@/lib/trends';

export type GenerateInput = {
  clipId: string;
  description: string;
  formats: string[];
  colors: Color[];
  music: MusicStyle[];
  paces: Pace[];
  subs: SubStyle[];
  talkingMusic: boolean;
};

export type GenerateResult = { ok: true; created: number } | { ok: false; error: string };

const only = <T,>(xs: unknown, all: readonly T[]) => (Array.isArray(xs) ? xs.filter((x): x is T => all.includes(x as T)) : []);

export async function generateVariants(input: GenerateInput): Promise<GenerateResult> {
  try {
    const { supabase, userId } = await requireUser();
    return await createVariants(supabase, userId, input);
  } catch (e) {
    console.error('generateVariants', e);
    return { ok: false, error: 'No se han podido generar las variantes. Prueba otra vez.' };
  }
}

/** Opciones por defecto: todo variado, la IA elige frases y formatos en tendencia. */
const AUTO: Omit<GenerateInput, 'clipId'> = {
  description: '',
  formats: [...TREND_FORMATS],
  colors: [...COLORS],
  music: [...MUSIC_STYLES],
  paces: [...PACES],
  subs: [...SUB_STYLES],
  talkingMusic: true,
};

/**
 * Las 10 variantes de un clip recién analizado, sin que el usuario elija nada.
 * Se marca autogen_at de forma atómica: aunque se llame dos veces, se genera una.
 */
export async function autoGenerate(clipId: string): Promise<GenerateResult | { ok: true; created: 0; skipped: true }> {
  const { supabase, userId } = await requireUser();
  const admin = createAdminClient();
  const { data: claimed } = await admin
    .from('studio_clips')
    .update({ autogen_at: new Date().toISOString() })
    .eq('id', clipId)
    .eq('user_id', userId)
    .eq('status', 'ready')
    .in('kind', ['broll', 'talking'])
    .is('autogen_at', null)
    .select('id');
  if (!claimed?.length) return { ok: true, created: 0, skipped: true };
  const { count } = await admin.from('studio_variants').select('id', { count: 'exact', head: true }).eq('clip_id', clipId);
  if (count) return { ok: true, created: 0, skipped: true };
  let r: GenerateResult;
  try {
    r = await createVariants(supabase, userId, { clipId, ...AUTO });
  } catch (e) {
    console.error('autoGenerate', e);
    r = { ok: false, error: 'No se han podido crear los vídeos. Lo reintentamos al volver a entrar.' };
  }
  // Si falla, se quita la marca para reintentar la próxima vez.
  if (!r.ok) await admin.from('studio_clips').update({ autogen_at: null }).eq('id', clipId);
  revalidatePath('/inicio');
  return r;
}

type Supa = Awaited<ReturnType<typeof requireUser>>['supabase'];

/** Fotogramas del clip en base64 (worker/index.mjs los guarda al analizarlo). Sin ellos, []. */
async function clipFrames(userId: string, clipId: string): Promise<string[]> {
  const admin = createAdminClient();
  const out: string[] = [];
  for (let i = 0; i < 3; i++) {
    const { data } = await admin.storage.from('studio-clips').download(`${userId}/frames/${clipId}/${i}.jpg`);
    if (!data) continue;
    const buf = Buffer.from(await data.arrayBuffer());
    if (buf.length > 1000 && buf.length < 400_000) out.push(buf.toString('base64'));
  }
  return out;
}

async function createVariants(supabase: Supa, userId: string, input: GenerateInput): Promise<GenerateResult> {
  {

    const { data: profile } = await supabase
      .from('studio_profiles')
      .select('plan, daily_limit, content_description, topics, tone, audience, about, style')
      .eq('user_id', userId)
      .maybeSingle();
    if (!profile || profile.plan === 'none' || !profile.daily_limit) {
      return { ok: false, error: 'Activa un plan para generar variantes.' };
    }
    if (!isProfileComplete(profile as ContentProfile)) {
      return { ok: false, error: 'Completa antes tu perfil de contenido (de qué van tus vídeos).' };
    }

    const { data: clip } = await supabase
      .from('studio_clips')
      .select('id, kind, status, file_name, duration_s, transcript, idea:studio_ideas(title, hook, content)')
      .eq('id', input.clipId)
      .maybeSingle();
    if (!clip) return { ok: false, error: 'No encuentro ese clip.' };
    if (clip.status !== 'ready') return { ok: false, error: 'El clip aún se está analizando.' };
    if (clip.kind !== 'broll' && clip.kind !== 'talking') {
      return { ok: false, error: 'Dinos primero si el clip es de fondo o hablando.' };
    }

    // Tope de coste: como mucho 2 días de vídeos generados en 24 h.
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count: recent } = await supabase
      .from('studio_variants')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', since);
    if ((recent ?? 0) + VARIANTS_PER_CLIP > profile.daily_limit * 2) {
      return { ok: false, error: 'Has llegado al máximo de variantes por hoy. Mañana más.' };
    }

    const kind = clip.kind as 'broll' | 'talking';
    const plan = planVariants({
      kind,
      count: VARIANTS_PER_CLIP,
      colors: only(input.colors, COLORS),
      music: only(input.music, MUSIC_STYLES),
      paces: only(input.paces, PACES),
      subs: only(input.subs, SUB_STYLES),
      talkingMusic: true, // kit: en los hablados la música no se quita (revisar_audio no deja huecos)
    });

    // Sin música en la librería los vídeos de fondo fallarían: mejor avisar ya.
    if (plan.some((v) => v.music)) {
      const { count: tracks } = await createAdminClient()
        .from('studio_tracks')
        .select('id', { count: 'exact', head: true })
        .eq('active', true);
      if (!tracks) {
        return {
          ok: false,
          error: kind === 'broll'
            ? 'Aún no hay música en la librería: súbela en Equipo → Subir música. Mientras, prueba con un vídeo hablando.'
            : 'Aún no hay música en la librería: desmarca "con música" o súbela en Equipo.',
        };
      }
    }

    const formats = only(input.formats, TREND_FORMATS as readonly string[]);
    // Si el vídeo hablando salió de una idea, el título y los hashtags salen de su guion.
    const idea = (Array.isArray(clip.idea) ? clip.idea[0] : clip.idea) as
      | { title: string; hook: string; content: { beats?: string[] } }
      | null;
    // Si no, lo que dice de verdad (transcripción): así los ganchos encajan con el vídeo.
    const said = isTranscript(clip.transcript) ? clip.transcript.words.map((w) => w.text).join(' ').slice(0, 1500) : '';
    const script = idea ? [idea.hook, ...(idea.content?.beats ?? [])].join('\n') : said || undefined;

    // "El clip manda": la IA ve 3 fotogramas del clip de fondo (los guarda el worker al analizarlo).
    // Radar: tendencias vigentes (14 días, no obsoletas). Sus ganchos y formatos van antes que la lista fija.
    const [frames, trends] = await Promise.all([kind === 'broll' ? clipFrames(userId, clip.id) : Promise.resolve([]), loadTrends(supabase)]);
    const radarFormats = trendFormats(trends);

    const ai = await generatePhrases({
      profile: profile as ContentProfile,
      script,
      frames,
      durationS: clip.duration_s,
      clipDescription: input.description.trim().slice(0, 300) || idea?.title || clip.file_name || 'clip',
      formats: [...new Set([...radarFormats, ...(formats.length ? formats : TREND_FORMATS)])],
      trends: trendsForPrompt(trends) || undefined,
      count: VARIANTS_PER_CLIP, // un gancho distinto por vídeo (fondo y hablando)
      talking: kind === 'talking',
      transcript: said || undefined,
    });

    // Gradación: la que le va al clip según la IA, salvo que el usuario eligiera colores.
    if (ai.grades.length && !only(input.colors, COLORS).length) {
      plan.forEach((v, i) => { v.color = ai.grades[i % ai.grades.length]; });
    }

    // "Mi estilo" (colores que eligió al editar): manda sobre el reparto automático.
    const mine = parseStyle(profile.style);
    // Audio en tendencia que el usuario añade EN INSTAGRAM al publicar (nunca se descarga ni va en el vídeo).
    // La mitad lo lleva y sale SIN música de la librería (si no, al añadirlo sonarían dos);
    // la otra mitad sigue con nuestra música. audio_grupo los marca para compararlos después.
    const audios = audiosForVariants(trendAudios(trends), plan.length);
    const compare = audios.some(Boolean);
    const rows = plan.map((v, i) => {
      const trend = audios[i];
      const phrase = ai.phrases[v.phraseIndex % ai.phrases.length];
      return {
        user_id: userId,
        clip_id: clip.id,
        params: {
          color: v.color, music: trend ? null : v.music, pace: v.pace, subs: v.subs,
          ...(ai.scene ? { scene: ai.scene } : {}), // lo que la IA vio en el clip
          ...(ai.illustrations.length ? { illustrations: ai.illustrations } : {}), // qué ilustrar con tarjetas animadas (hablando)
          phrase: phrase?.text ?? null, format: phrase?.format ?? null, keyword: phrase?.keyword ?? null,
          ...v.look, // acento, maquetación, movimiento y arranque; la posición la elige el worker mirando el clip
          ...mine, // letra y colores del usuario, si los eligió
          ...(trend ? { trend_audio: trend } : {}),
          ...(compare ? { audio_grupo: trend ? 'tendencia' : 'app' } : {}),
        },
        caption: ai.title,
        hashtags: ai.hashtags, // siempre 5
        status: 'queued',
      };
    });

    // Variantes y trabajos solo los escribe el servidor.
    const admin = createAdminClient();
    const { data: created, error } = await admin.from('studio_variants').insert(rows).select('id');
    if (error) throw new Error(error.message);
    const jobs = created.map((v) => ({ user_id: userId, type: 'render_variant', payload: { variant_id: v.id } }));
    const jobErr = (await admin.from('studio_jobs').insert(jobs)).error;
    if (jobErr) throw new Error(jobErr.message);

    revalidatePath(`/proyectos/${input.clipId}`);
    revalidatePath('/inicio');
    return { ok: true, created: created.length };
  }
}
