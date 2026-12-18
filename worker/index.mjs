// Worker de render. Corre en un servidor propio (no en Vercel): coge trabajos
// de studio_jobs, descarga el clip, renderiza la variante y sube el resultado.
//
// Variables: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
// música desde la librería de la app (/admin; ver music.mjs) o, si está vacía,
// STUDIO_MUSIC_DIR (subcarpetas por estilo). STUDIO_FONTS_DIR (opcional), STUDIO_WHISPER_MODEL y
// STUDIO_WHISPER_BIN (subtítulos de los vídeos hablando, ver subtitles.mjs).

import { createClient } from '@supabase/supabase-js';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderVariant, probe, run, PACE_SPEED, measureLoudness, musicGainFor, logoHasAlpha } from './render.mjs';
import { classifyClip } from './classify.mjs';
import { transcribe, chunkWords, SUB_STYLES } from './subtitles.mjs';
import { brollAss, talkingAss, talkingHookLayout, zoomExpr, zoomWindows, beatWindows, lookFor, hashOf, INKS, BAND_H, effectiveLayout, readingSeconds } from './style.mjs';
import { clipZones, choosePosition, stillFrames } from './placement.mjs';
import { clipFaces } from './faces.mjs';
import { planSfx, sfxFiles } from './sfx.mjs';
import { checkAudio } from './audiocheck.mjs';
import { sceneTheme } from './scenes.mjs';
import { planScenes, cleanIdea } from '../lib/scenes.ts';
import { createMusicPicker, musicStartFor, musicDropStartFor } from './music.mjs';
import { planCuts, remapWords, mapTime, totalLength } from '../lib/cuts.ts';
import { trimWindow, mergeWords } from '../lib/takes.ts';
import { assembleTakes, middleWindow, planCutList, buildSequence } from './takes.mjs';
import { freeVoiceover, elevenVoiceover, cloneVoice, toM4a } from './voice.mjs';
import { isFreeVoice, isOwnVoice, OWN_PREFIX, badLines } from '../lib/voices.ts';
import { barTimes } from '../lib/trends.ts';
import { boardHtml, renderBoard, realScenes } from './board.mjs';
import { resolveReal, supabaseLibrary } from './stock.mjs';
import { mixAnimation, animSfx, animMusicGain } from './animmix.mjs';
import { igLoop } from './igpublish.mjs';
import { cutStats, parseSceneTimes, REF_MAX_S, REF_FRAMES } from '../lib/reference.ts';

const BUCKET = 'studio-clips';
const MAX_ATTEMPTS = 3;
const IDLE_MS = 5000;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const pickMusic = createMusicPicker({ supabase });

// Volumen (LUFS) de cada canción: se mide una vez por fichero.
const trackLufs = new Map();
function trackLoudness(file) {
  if (!trackLufs.has(file)) trackLufs.set(file, measureLoudness(file).then((m) => Number(m.input_i)).catch(() => NaN));
  return trackLufs.get(file);
}

// Caras del clip (para no poner texto encima). Si falla, se sigue sin ellas.
async function facesOf(key, file, durationS, id) {
  try {
    return await clipFaces(key, file, durationS);
  } catch (e) {
    console.error(`[variante ${id}] caras:`, e?.message ?? e);
    return null;
  }
}

/** Montaje de una variante a partir de las tomas de fondo de un proyecto. */
async function brollSequence(clip, h, targetS, dir, firstCutS = null, rhythm = {}) {
  const ids = (Array.isArray(clip.takes_order) ? clip.takes_order : []).filter((s) => s && !s.skip).map((s) => s.id);
  const { data: takes, error } = await supabase
    .from('studio_clips')
    .select('id, storage_path, duration_s, status')
    .eq('take_of', clip.id)
    .in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
  if (error) throw error;
  const ok = (takes ?? []).filter((t) => t.status === 'ready' && Number(t.duration_s) > 0);
  if (!ok.length) throw new Error('El proyecto no tiene tomas que usar');
  const plan = planCutList({ takes: ok.map((t) => ({ id: t.id, durationS: Number(t.duration_s) })), h, targetS, firstCutS, ...rhythm });
  const files = new Map();
  for (const sg of plan.segments) {
    if (files.has(sg.id)) continue;
    const t = ok.find((x) => x.id === sg.id);
    const dl = await supabase.storage.from(BUCKET).download(t.storage_path);
    if (dl.error) throw dl.error;
    const file = path.join(dir, `toma-${files.size}${path.extname(t.storage_path)}`);
    await writeFile(file, Buffer.from(await dl.data.arrayBuffer()));
    files.set(sg.id, file);
  }
  const seq = await buildSequence(plan.segments.map((sg) => ({ ...sg, file: files.get(sg.id) })), plan.transitions, path.join(dir, 'secuencia.mp4'));
  return { ...plan, ...seq };
}

async function renderJob({ variant_id }) {
  const { data: variant, error } = await supabase
    .from('studio_variants')
    .select('id, user_id, params, clip:studio_clips(id, kind, storage_path, times_used, transcript, overlays, is_montage, takes_order)')
    .eq('id', variant_id)
    .single();
  if (error) throw error;
  const clip = variant.clip;
  if (clip.kind === 'unknown') throw new Error('El clip aún no está clasificado');

  await supabase.from('studio_variants').update({ status: 'rendering' }).eq('id', variant.id);
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-job-'));
  try {
    const p = variant.params ?? {};
    // Audio en tendencia (se añade en Instagram): el vídeo sale SIN música de la librería
    // y, si es de fondo, mudo. Su golpe va en el segundo drop_s del vídeo: ahí, cambio de escena.
    const trend = p.trend_audio && typeof p.trend_audio === 'object' && p.trend_audio.nombre ? p.trend_audio : null;
    const dropS = trend && Number(trend.drop_s) > 0 ? Number(trend.drop_s) : null;
    const muted = Boolean(trend) && clip.kind === 'broll';
    // Compases fuertes del audio en tendencia (segundos del vídeo): ahí van los cortes y cambios de escena.
    const bars = trend ? barTimes(trend, 90) : [];
    // Patrón de edición del radar (lib/patterns.ts): duración, ritmo de cortes, transición y música.
    const pat = p.patron && typeof p.patron === 'object' ? p.patron : {};
    const patTarget = Number(pat.target_s) >= 3 ? Math.min(90, Number(pat.target_s)) : null;
    const patEvery = Number(pat.cut_every_s) >= 0.3 ? Number(pat.cut_every_s) : null;
    const patTransition = typeof pat.transition === 'string' ? pat.transition : null;
    // Clips de fondo mezclados: cada variante es un montaje distinto de las tomas
    // (una sola toma, o varias en otro orden con cortes y alguna transición).
    let input;
    let cuts = [];
    let mixed = null;
    if (clip.is_montage && clip.kind === 'broll') {
      const target = patTarget ?? (p.phrase ? Math.max(5, readingSeconds(p.phrase) * 0.9) : 8);
      // El montaje va a la velocidad del ritmo elegido: el golpe del vídeo final está en dropS × velocidad.
      const speed = PACE_SPEED[p.pace] ?? 1;
      mixed = await brollSequence(clip, hashOf(variant.id) >>> 3, target, dir, dropS ? dropS * speed : null,
        bars.length
          ? { cutAtS: bars.map((b) => b * speed) }
          : { cutEveryS: patEvery ? patEvery * speed : null, transition: patTransition });
      input = mixed.output;
      cuts = mixed.cuts;
    } else {
      const dl = await supabase.storage.from(BUCKET).download(clip.storage_path);
      if (dl.error) throw dl.error;
      input = path.join(dir, 'in' + path.extname(clip.storage_path));
      await writeFile(input, Buffer.from(await dl.data.arrayBuffer()));
    }

    // Hablado sin audio en tendencia: siempre con música suave debajo (kit: en el formato B la música
    // no se quita; sin ella las pausas de la voz son huecos que revisar_audio no deja pasar).
    const musicStyle = p.music || (clip.kind === 'talking' ? 'chill' : 'energetica');
    let music = trend ? null : await pickMusic(musicStyle);
    const output = path.join(dir, 'out.mp4');

    // Vídeos hablando: se transcribe una vez por clip y se guarda. Con las
    // palabras se quitan las pausas largas y se ponen los subtítulos.
    const look = lookFor(variant.id, p, clip.kind);
    let textAss = null;
    let zoom = null;
    let zoomJumps = [];
    let spoken = [];
    let segments = null;
    let scenes = null; // (duración final) → escenas animadas (lib/scenes.ts)
    let sceneLook = {};
    let blurAt = []; // saltos de zoom que pasan con desenfoque (Reglas-de-estilo)
    const { durationS } = await probe(input);
    let autoPosition = null;
    let beatScene = []; // cambios de escena puestos en compases (para el informe)
    // Frase sobre clip: el vídeo dura algo menos de lo que se tarda en leer el
    // texto (≈ 3 palabras/s), así se ve dos veces. Nunca menos de 5 s.
    const maxOutS = clip.kind === 'broll' ? (patTarget ?? (p.phrase ? Math.max(5, readingSeconds(p.phrase) * 0.9) : 0)) : 0;
    // Formato B (franja negra arriba con el título): el vídeo baja.
    const band = p.phrase && effectiveLayout(p.phrase, look.layout) === 'franja' ? BAND_H : 0;
    if (clip.kind === 'broll') {
      if (p.phrase) {
        // Sin posición elegida a mano: donde el clip esté más tranquilo (la franja va siempre arriba).
        let position = look.position;
        if (!position && band) position = 'centro';
        if (!position) {
          try {
            const key = mixed ? `${clip.storage_path}#${variant.id}` : clip.storage_path;
            const zones = await clipZones(key, input, durationS);
            const face = await facesOf(key, input, durationS, variant.id);
            position = autoPosition = choosePosition(zones, hashOf(variant.id) >>> 6, { lightInk: look.ink !== INKS.negro, face });
          } catch (e) {
            console.error(`[variante ${variant.id}] posición:`, e?.message ?? e);
            position = 'centro';
          }
        }
        textAss = (outS) => brollAss({ text: p.phrase, keyword: p.keyword, accent: look.accent, ink: look.ink, font: look.font, layout: look.layout, position, durationS: outS, scale: p.text_scale ?? 1 });
      }
      // Clip único con audio en tendencia: un golpe de zoom en cada compás (el golpe fuerte, con desenfoque).
      const punches = !mixed && bars.length ? bars.filter((b) => !dropS || Math.abs(b - dropS) > 0.05) : [];
      zoom = (outS) => zoomExpr({ kind: 'broll', motion: look.motion, durationS: outS, punches });
      if (punches.length) beatScene = punches;
    }
    if (clip.kind === 'talking') {
      let transcript = clip.transcript;
      if (!transcript) {
        transcript = await transcribe(input);
        await supabase.from('studio_clips').update({ transcript }).eq('id', clip.id);
      }
      const words = transcript.words ?? [];
      let chunks = [];
      if (words.length) {
        segments = planCuts(words, durationS);
        chunks = chunkWords(remapWords(words, segments));
      }
      const subs = p.subs && p.subs in SUB_STYLES ? chunks : [];
      // Gancho arriba los primeros segundos + subtítulos con la palabra clave grande.
      if (subs.length || p.phrase) {
        const hookS = Math.min(3, Math.max(2, chunks[1]?.end ?? 2.5));
        const face = p.phrase ? await facesOf(clip.storage_path, input, durationS, variant.id) : null;
        const ass = talkingAss({ chunks: subs, accent: look.accent, ink: look.ink, font: look.font, hook: p.phrase || null, hookKeyword: p.keyword, hookLayout: look.layout, hookS, face });
        textAss = () => ass;
      }
      // Con audio en tendencia, los saltos de zoom van en sus compases; si no, por frases (o el ritmo del patrón).
      const wins = bars.length ? beatWindows(bars, segments ? totalLength(segments) : durationS) : zoomWindows(chunks, patEvery);
      zoom = zoomExpr({ kind: 'talking', chunks, everyS: patEvery, windows: wins });
      zoomJumps = wins.map(([a]) => a);
      if (bars.length) beatScene = zoomJumps;
      // Uno de cada tres saltos se hace con desenfoque de 0,2 s; el resto, corte seco.
      // Patrón del radar: «desenfoque» → todos; «corte» → ninguno.
      const hb = hashOf(variant.id) >>> 13;
      if (p.blur !== false && patTransition !== 'corte') {
        blurAt = patTransition === 'desenfoque' ? [...zoomJumps] : zoomJumps.filter((_, i) => (hb + i) % 3 === 0);
      }
      spoken = chunks.flatMap((c) => c.words ?? []);
      // Ilustrar lo que se dice: tarjetas animadas bajo el pecho cuando nombra algo concreto.
      // Con la franja del formato B los subtítulos bajan a esa zona: ahí no caben.
      const bandHook = Boolean(p.phrase) && effectiveLayout(p.phrase, talkingHookLayout(look.layout)) === 'franja';
      if (p.illustrate !== false && !bandHook && spoken.length) {
        const ideas = (Array.isArray(p.illustrations) ? p.illustrations : []).map(cleanIdea).filter(Boolean);
        const hs = hashOf(variant.id) >>> 11;
        scenes = (outS) => planScenes({ words: spoken, ideas, durationS: outS, h: hs });
        sceneLook = { accent: look.accent, font: look.font, theme: sceneTheme(hs) };
      }
    }

    // Golpe del audio en tendencia sin montaje con cortes: el cambio de escena es un desenfoque en ese segundo.
    if (dropS && !mixed?.dropCutS) blurAt = [...blurAt.filter((t) => Math.abs(t - dropS) > 0.6), dropS].sort((a, b) => a - b);

    // Fotos / logo que el usuario puso en este clip.
    const overlays = [];
    const wanted = Array.isArray(clip.overlays) ? clip.overlays : [];
    if (wanted.length) {
      const { data: assets, error: aErr } = await supabase
        .from('studio_assets')
        .select('id, storage_path')
        .eq('user_id', variant.user_id)
        .in('id', wanted.map((o) => o.asset_id));
      if (aErr) throw aErr;
      const byId = new Map((assets ?? []).map((a) => [a.id, a.storage_path]));
      for (const [i, o] of wanted.entries()) {
        const sp = byId.get(o.asset_id);
        if (!sp) continue; // la borró: se renderiza sin ella
        const img = await supabase.storage.from(BUCKET).download(sp);
        if (img.error) throw img.error;
        const file = path.join(dir, `img${i}${path.extname(sp)}`);
        await writeFile(file, Buffer.from(await img.data.arrayBuffer()));
        // Con cortes, sus segundos pasan a los del vídeo ya cortado.
        overlays.push(segments ? { ...o, start_s: mapTime(segments, o.start_s), end_s: mapTime(segments, o.end_s), file } : { ...o, file });
      }
    }

    // Tarjeta final con el logo del usuario (solo vídeos hablando: los de fondo van en bucle).
    let endCard = null;
    if (clip.kind === 'talking' && p.end_card !== false) {
      const { data: logos } = await supabase
        .from('studio_assets')
        .select('storage_path')
        .eq('user_id', variant.user_id)
        .eq('is_logo', true)
        .order('created_at', { ascending: false })
        .limit(1);
      const sp = logos?.[0]?.storage_path;
      if (sp) {
        const img = await supabase.storage.from(BUCKET).download(sp);
        if (!img.error) {
          const logo = path.join(dir, `logo${path.extname(sp) || '.png'}`);
          await writeFile(logo, Buffer.from(await img.data.arrayBuffer()));
          endCard = { logo, alpha: await logoHasAlpha(logo) };
        }
      }
    }

    // La música empieza en su parte con energía (según lo que dure el vídeo).
    let musicStartS = 0;
    let musicDropDone = false;
    let musicGainDb = -12;
    let voiceLufs = null;
    const speedM = clip.kind === 'broll' ? PACE_SPEED[p.pace] ?? 1 : 1;
    const need = segments ? totalLength(segments) : durationS / speedM;
    if (clip.kind === 'talking' && music) voiceLufs = Number((await measureLoudness(input).catch(() => null))?.input_i);
    const setupMusic = async (useDrop) => {
      musicDropDone = false;
      if (clip.kind === 'talking') musicGainDb = musicGainFor(voiceLufs, await trackLoudness(music));
      musicStartS = await musicStartFor(music, need + 2);
      // Patrón: el golpe de la música en el segundo X del vídeo (si la pista tiene un golpe claro y sin huecos).
      if (useDrop && Number(pat.music_drop_s) > 0) {
        const at = await musicDropStartFor(music, Number(pat.music_drop_s), need + 1);
        if (at !== null) { musicStartS = at; musicDropDone = true; }
      }
    };
    if (music) await setupMusic(true);

    // Efectos de sonido (solo dentro del render; ver sfx.mjs).
    const h = hashOf(variant.id) >>> 9;
    const textLayout = p.phrase ? effectiveLayout(p.phrase, clip.kind === 'talking' ? talkingHookLayout(look.layout) : look.layout) : null;
    let refLufs = NaN; // las sfx leen su valor al renderizar (cambia si se cambia de pista)
    if (clip.kind === 'broll' && music) refLufs = await trackLoudness(music);
    if (clip.kind === 'talking') refLufs = voiceLufs ?? Number((await measureLoudness(input).catch(() => null))?.input_i);
    const sfx = muted ? null : (outS, shown = []) => sfxFiles(
      planSfx({ kind: clip.kind, layout: textLayout, text: p.phrase || '', spoken, jumps: mixed ? cuts : zoomJumps, durationS: outS, h, scenes: shown }),
      { ref: clip.kind === 'talking' ? 'voz' : 'musica', refLufs, h }
    );

    // Control de audio del kit (revisar_audio): con alguna ✗ el vídeo no se entrega.
    // Si lo que falla es la música (huecos), se prueba otra pista/tramo hasta 2 veces más;
    // si sigue fallando, el trabajo se reintenta y al final la variante queda fallida.
    const report = {};
    let qc = null;
    for (let tryN = 0; tryN < 3; tryN++) {
      await renderVariant({
        input, output, kind: clip.kind, music, color: p.color, pace: p.pace, textAss, overlays, segments, musicStartS, musicGainDb,
        zoom, startFrac: mixed ? 0 : look.startFrac, band, maxOutS, sfx, scenes, sceneLook, report, blurAt, endCard, muted,
      });
      qc = await checkAudio(output, {
        music: music ? { file: music, startS: musicStartS } : null,
        voice: clip.kind === 'talking',
        muted,
        gaps: !(trend && clip.kind === 'talking'),
      });
      if (qc.ok || !music || !qc.problems.every((x) => /música tiene huecos|el audio se cae/.test(x))) break;
      console.error(`[variante ${variant.id}] audio ✗ (${qc.problems.join(' | ')}): otra pista`);
      music = await pickMusic(musicStyle);
      if (clip.kind === 'broll') refLufs = await trackLoudness(music);
      await setupMusic(false);
    }
    if (!qc.ok) {
      await supabase.from('studio_variants').update({ params: { ...p, qc: { ok: false, problems: qc.problems } } }).eq('id', variant.id);
      throw new Error(`Control de audio: ${qc.problems.map((x) => `✗ ${x}`).join(' · ')}`);
    }

    // ¿Cayó el cambio de escena en el golpe? (si el vídeo es más corto que drop_s, no)
    const dropDone = dropS && report.outS > dropS + 0.2
      ? (mixed?.dropCutS ? 'corte' : report.blurAt?.some((t) => Math.abs(t - dropS) < 0.05) ? 'desenfoque' : null)
      : null;

    const outPath = `${variant.user_id}/out/${variant.id}.mp4`;
    const up = await supabase.storage
      .from(BUCKET)
      .upload(outPath, await readFile(output), { contentType: 'video/mp4', upsert: true });
    if (up.error) throw up.error;

    // auto_position: dónde quedó el texto, para que la app lo enseñe al editar.
    const extra = {
      ...(autoPosition ? { auto_position: autoPosition } : {}),
      ...(look.autoFont ? { auto_font: look.font } : {}),
      ...(report.scenes?.length ? { illustrated: report.scenes } : {}),
      ...(endCard ? { end_card_done: true } : {}),
      ...(blurAt.length ? { blurs: blurAt.length } : {}),
      ...(dropDone ? { drop_scene: { at: dropS, how: dropDone } } : {}),
      ...(mixed?.beatCutsS?.length || beatScene.length ? { beat_scenes: (mixed?.beatCutsS?.length ? mixed.beatCutsS.map((c) => +(c / (PACE_SPEED[p.pace] ?? 1)).toFixed(3)) : beatScene).filter((t) => t < report.outS) } : {}),
      ...(trend ? { trend_mix: muted ? 'mudo' : 'voz' } : {}),
      ...(musicDropDone ? { patron_drop_ok: true } : {}),
      qc: { ok: true, lufs: Number.isFinite(qc.I) ? qc.I : null, tp: Number.isFinite(qc.tp) ? qc.tp : null },
      ...(mixed ? { edit: { mode: mixed.mode, takes: mixed.segments.length, transitions: mixed.transitions.filter((t) => t[0] !== 'cut').map((t) => t[0]) } } : {}),
    };
    const done = { status: 'ready', output_path: outPath, ...(Object.keys(extra).length ? { params: { ...p, ...extra } } : {}) };
    await supabase.from('studio_variants').update(done).eq('id', variant.id);
    await supabase.from('studio_clips').update({ times_used: clip.times_used + 1 }).eq('id', clip.id);
  } catch (e) {
    await supabase.from('studio_variants').update({ status: 'failed' }).eq('id', variant.id);
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Lee duración y tamaño del clip y, si el usuario lo subió "mezclado",
// decide si es de fondo o hablando. Si hay dudas se queda en "unknown" y la
// app le pide al usuario que lo confirme.
/** Dónde se guardan los fotogramas de un clip (solo los lee el servidor, para la IA). */
const framePath = (userId, clipId, i) => `${userId}/frames/${clipId}/${i}.jpg`;

async function classifyJob({ clip_id }) {
  const { data: clip, error } = await supabase
    .from('studio_clips')
    .select('id, user_id, kind, storage_path, take_of')
    .eq('id', clip_id)
    .single();
  if (error) throw error;
  await supabase.from('studio_clips').update({ status: 'processing' }).eq('id', clip.id);
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-cls-'));
  try {
    const dl = await supabase.storage.from(BUCKET).download(clip.storage_path);
    if (dl.error) throw dl.error;
    const input = path.join(dir, 'in' + path.extname(clip.storage_path));
    await writeFile(input, Buffer.from(await dl.data.arrayBuffer()));
    const meta = await probe(input);
    const update = { duration_s: meta.durationS, width: meta.width, height: meta.height, recorded_at: meta.createdAt, status: 'ready' };
    // "El clip manda": 3 fotogramas para que la IA vea qué sale (tema de la frase y gradación).
    // Si falla, la IA escribe sin verlo, como antes.
    // (Las tomas sueltas no: los fotogramas se sacan del vídeo ya montado.)
    if (!clip.take_of) try {
      const stills = await stillFrames(input, meta.durationS);
      for (const [i, buf] of stills.entries()) {
        const up = await supabase.storage.from(BUCKET).upload(framePath(clip.user_id, clip.id, i), buf, { contentType: 'image/jpeg', upsert: true });
        if (up.error) throw up.error;
      }
    } catch (e) {
      console.error(`[clip ${clip.id}] fotogramas:`, e?.message ?? e);
    }
    if (clip.kind === 'unknown') {
      const r = await classifyClip(input);
      update.kind = r.kind;
      update.kind_source = 'auto';
    }
    // Vídeo hablando: transcribimos ya, para que pueda revisar los subtítulos
    // antes de generar variantes. Si falla, se reintenta al renderizar.
    if ((update.kind ?? clip.kind) === 'talking') {
      try {
        update.transcript = await transcribe(input);
      } catch (e) {
        console.error(`[clip ${clip.id}] transcripción:`, e?.message ?? e);
      }
    }
    await supabase.from('studio_clips').update(update).eq('id', clip.id);
  } catch (e) {
    await supabase.from('studio_clips').update({ status: 'failed' }).eq('id', clip.id);
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// El usuario marcó a mano un clip como "hablando": falta su transcripción.
async function transcribeJob({ clip_id }) {
  const { data: clip, error } = await supabase
    .from('studio_clips')
    .select('id, kind, storage_path, transcript')
    .eq('id', clip_id)
    .single();
  if (error) throw error;
  if (clip.kind !== 'talking' || clip.transcript) return;
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-stt-job-'));
  try {
    const dl = await supabase.storage.from(BUCKET).download(clip.storage_path);
    if (dl.error) throw dl.error;
    const input = path.join(dir, 'in' + path.extname(clip.storage_path));
    await writeFile(input, Buffer.from(await dl.data.arrayBuffer()));
    const transcript = await transcribe(input);
    // Solo si nadie la ha escrito mientras tanto.
    await supabase.from('studio_clips').update({ transcript }).eq('id', clip.id).is('transcript', null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Vídeo grabado en tomas: se pegan en el orden decidido (takes_order), cada
// una de su primera palabra a la última, y el resultado es el clip del proyecto.
async function assembleJob({ clip_id }) {
  const { data: m, error } = await supabase
    .from('studio_clips')
    .select('id, user_id, kind, storage_path, is_montage, takes_order')
    .eq('id', clip_id)
    .single();
  if (error) throw error;
  if (!m.is_montage) throw new Error('No es un vídeo en tomas');
  const broll = m.kind === 'broll';
  const ids = (Array.isArray(m.takes_order) ? m.takes_order : []).filter((s) => s && !s.skip).map((s) => s.id);
  if (!ids.length) throw new Error('No hay tomas que montar');
  const { data: takes, error: tErr } = await supabase
    .from('studio_clips')
    .select('id, storage_path, duration_s, transcript, status')
    .eq('take_of', m.id)
    .in('id', ids);
  if (tErr) throw tErr;
  const byId = new Map((takes ?? []).map((t) => [t.id, t]));
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-takes-'));
  try {
    const parts = [];
    for (const [i, id] of ids.entries()) {
      const t = byId.get(id);
      if (!t || t.status !== 'ready') continue;
      const dl = await supabase.storage.from(BUCKET).download(t.storage_path);
      if (dl.error) throw dl.error;
      const file = path.join(dir, `t${i}${path.extname(t.storage_path)}`);
      await writeFile(file, Buffer.from(await dl.data.arrayBuffer()));
      const meta = await probe(file);
      // Clips de fondo: el vídeo base es un trozo de cada toma (para la miniatura y
      // para que la IA vea todas); cada variante se monta luego a su manera.
      if (broll) {
        parts.push({ file, words: [], ...middleWindow(meta.durationS) });
        continue;
      }
      if (!meta.hasAudio) continue;
      const words = Array.isArray(t.transcript?.words) ? t.transcript.words : [];
      parts.push({ file, words, ...trimWindow(words, meta.durationS) });
    }
    if (!parts.length) throw new Error('Ninguna toma se puede montar');
    const out = path.join(dir, 'montaje.mp4');
    await assembleTakes(parts, out, { audio: !broll });
    const meta = await probe(out);
    const up = await supabase.storage
      .from(BUCKET)
      .upload(m.storage_path, await readFile(out), { contentType: 'video/mp4', upsert: true });
    if (up.error) throw up.error;
    try {
      const stills = await stillFrames(out, meta.durationS);
      for (const [i, buf] of stills.entries()) {
        await supabase.storage.from(BUCKET).upload(framePath(m.user_id, m.id, i), buf, { contentType: 'image/jpeg', upsert: true });
      }
    } catch (e) {
      console.error(`[montaje ${m.id}] fotogramas:`, e?.message ?? e);
    }
    const transcript = broll ? null : { language: takes.find((t) => t.transcript?.language)?.transcript.language ?? null, words: mergeWords(parts) };
    const { error: uErr } = await supabase
      .from('studio_clips')
      .update({ status: 'ready', duration_s: meta.durationS, width: meta.width, height: meta.height, transcript })
      .eq('id', m.id);
    if (uErr) throw uErr;
  } catch (e) {
    await supabase.from('studio_clips').update({ status: 'failed' }).eq('id', clip_id);
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// ---- Voz en off (formato C) ----------------------------------------------------

/** Genera la voz en off de un guion, la revisa con whisper y la sube. */
async function voiceoverJob({ voiceover_id }) {
  const { data: vo, error } = await supabase.from('studio_voiceovers').select('*').eq('id', voiceover_id).single();
  if (error) throw error;
  await supabase.from('studio_voiceovers').update({ status: 'running', error: null }).eq('id', vo.id);
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-voz-'));
  try {
    const wav = path.join(dir, 'voz.wav');
    let timings;
    if (isFreeVoice(vo.voice)) {
      timings = await freeVoiceover({ lines: vo.lines, voice: vo.voice, speed: vo.speed, outWav: wav });
      // Control de calidad: cada frase tiene que oírse como está escrita. La que no,
      // se repite un 5 % más lenta (una vez); si sigue mal, se avisa sin bloquear.
      if (process.env.STUDIO_WHISPER_MODEL) {
        const heard = (await transcribe(wav, { language: 'es' })).words;
        let bad = badLines(timings.lines, heard);
        if (bad.length) {
          const lineSpeed = vo.lines.map((_, i) => (bad.includes(i) ? 0.95 : 1));
          timings = await freeVoiceover({ lines: vo.lines, voice: vo.voice, speed: vo.speed, outWav: wav, lineSpeed });
          bad = badLines(timings.lines, (await transcribe(wav, { language: 'es' })).words);
        }
        timings.qc = { checked: true, bad };
      }
    } else if (isOwnVoice(vo.voice)) {
      const { data: own, error: oErr } = await supabase
        .from('studio_voices')
        .select('provider_voice_id, status')
        .eq('id', vo.voice.slice(OWN_PREFIX.length))
        .eq('user_id', vo.user_id)
        .single();
      if (oErr) throw oErr;
      if (own.status !== 'ready' || !own.provider_voice_id) throw new Error('Tu voz todavía no está lista');
      timings = await elevenVoiceover({ lines: vo.lines, voiceId: own.provider_voice_id, speed: vo.speed, outWav: wav });
    } else {
      throw new Error(`Voz desconocida: ${vo.voice}`);
    }
    const m4a = path.join(dir, 'voz.m4a');
    await toM4a(wav, m4a);
    const audioPath = `${vo.user_id}/voz/${vo.id}.m4a`;
    const up = await supabase.storage.from(BUCKET).upload(audioPath, await readFile(m4a), { contentType: 'audio/mp4', upsert: true });
    if (up.error) throw up.error;
    await supabase.from('studio_voiceovers').update({ status: 'ready', audio_path: audioPath, timings }).eq('id', vo.id);
  } catch (e) {
    await supabase.from('studio_voiceovers').update({ status: 'failed', error: String(e?.message ?? e).slice(0, 500) }).eq('id', vo.id);
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** «Mi propia voz»: clona en ElevenLabs la grabación del usuario (aceptó el permiso al subirla). */
async function cloneVoiceJob({ voice_id }) {
  const { data: v, error } = await supabase.from('studio_voices').select('*').eq('id', voice_id).single();
  if (error) throw error;
  if (!v.consent_text || !v.consented_at) throw new Error('Sin permiso del usuario: no se clona');
  await supabase.from('studio_voices').update({ status: 'running', error: null }).eq('id', v.id);
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-clone-'));
  try {
    const dl = await supabase.storage.from(BUCKET).download(v.sample_path);
    if (dl.error) throw dl.error;
    const raw = path.join(dir, 'muestra' + (path.extname(v.sample_path) || '.m4a'));
    await writeFile(raw, Buffer.from(await dl.data.arrayBuffer()));
    const sample = path.join(dir, 'muestra.mp3');
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-vn', '-ac', '1', '-ar', '44100', '-b:a', '192k', sample]);
    const id = await cloneVoice({ name: `${v.name} · ${v.id.slice(0, 8)}`, sample });
    await supabase.from('studio_voices').update({ status: 'ready', provider_voice_id: id }).eq('id', v.id);
  } catch (e) {
    await supabase.from('studio_voices').update({ status: 'failed', error: String(e?.message ?? e).slice(0, 500) }).eq('id', v.id);
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Formato C · vídeo animado: voz (frase a frase, con tiempos) → tablero animado
 * (board.mjs) → voz + música muy baja + efectos → máster → revisar_audio → listo.
 */
async function renderAnimationJob({ animation_id }) {
  const { data: an, error } = await supabase.from('studio_animations').select('*').eq('id', animation_id).single();
  if (error) throw error;
  if (!an.script?.length || !an.voice || !an.plan) throw new Error('A la animación le falta el guion, la voz o el plan');
  await supabase.from('studio_animations').update({ status: 'running', error: null, progress: 2, stage: 'Empezando' }).eq('id', an.id);
  // Progreso en vivo para la app: voz 0-15 %, dibujo 15-80 %, vídeo 80-85 %, mezcla 85-95 %, subida 95-100 %.
  let lastP = 2;
  let lastAt = 0;
  let lastStage = '';
  const progress = (p, stage) => {
    const pct = Math.max(lastP, Math.min(99, Math.round(p)));
    if (stage === lastStage && (pct - lastP < 2 || Date.now() - lastAt < 1500)) return;
    lastP = pct;
    lastAt = Date.now();
    lastStage = stage;
    supabase.from('studio_animations').update({ progress: pct, stage }).eq('id', an.id).then(() => {}, () => {});
  };
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-anim-'));
  try {
    const v = an.variant ?? {};
    // 1. Voz (se reutiliza si ya se hizo en un intento anterior).
    let voId = an.voiceover_id;
    let vo = voId ? (await supabase.from('studio_voiceovers').select('*').eq('id', voId).maybeSingle()).data : null;
    if (vo?.status !== 'ready') {
      progress(5, 'Poniendo la voz');
      const ins = await supabase
        .from('studio_voiceovers')
        .insert({ user_id: an.user_id, voice: an.voice, lines: an.script, speed: an.speed, purpose: 'animacion' })
        .select('id')
        .single();
      if (ins.error) throw ins.error;
      voId = ins.data.id;
      await supabase.from('studio_animations').update({ voiceover_id: voId }).eq('id', an.id);
      await voiceoverJob({ voiceover_id: voId });
      vo = (await supabase.from('studio_voiceovers').select('*').eq('id', voId).single()).data;
    }
    const dl = await supabase.storage.from(BUCKET).download(vo.audio_path);
    if (dl.error) throw dl.error;
    const voiceFile = path.join(dir, 'voz.m4a');
    await writeFile(voiceFile, Buffer.from(await dl.data.arrayBuffer()));
    const timings = vo.timings;

    // 2. Tablero.
    // Escenas reales (vídeo/foto de Pexels o imagen generada): solo dentro de esta carpeta temporal.
    const wanted = realScenes(an.plan, timings);
    let reales = {};
    const realReport = {};
    if (wanted.length) {
      progress(12, 'Buscando imágenes reales');
      const prof = (await supabase.from('studio_profiles').select('plan').eq('user_id', an.user_id).maybeSingle()).data;
      reales = await resolveReal(wanted, { dir, userId: an.user_id, plan: prof?.plan ?? 'none', library: supabaseLibrary(supabase), report: realReport,
        mode: process.env.STUDIO_SCENE_MODE || 'animado', cast: [an.plan?.reparto, an.plan?.escenario && `Setting: ${an.plan.escenario}`].filter(Boolean).join('. '), topic: [an.topic, an.details].filter(Boolean).join(' · '), style: v.escenas === '2d' ? '2d' : '3d' }).catch((e) => (console.warn('[escena]', e?.message ?? e), {}));
    }
    const board = boardHtml(an.plan, timings, { paleta: v.paleta, subtitulos: v.subtitulos, final: v.final, reales });
    progress(15, 'Dibujando las escenas');
    const video = await renderBoard(board, { dir, onProgress: (f) => progress(15 + f * 65, 'Dibujando las escenas') });
    progress(85, 'Mezclando voz, música y sonidos');

    // 3. Mezcla + control de audio (hasta 3 intentos: más música si hay huecos, otra pista si la música los tiene).
    const voiceLufs = Number((await measureLoudness(voiceFile).catch(() => null))?.input_i);
    const sfx = animSfx(board.events, { voiceLufs, durationS: board.duration, h: hashOf(an.id) });
    const output = path.join(dir, 'out.mp4');
    // Pista sin huecos: si revisar_audio marca la música, se prueba otra distinta (primero del
    // mismo estilo y luego de cualquiera); si se cae el audio en las pausas, la música sube 3 dB.
    const tried = new Set();
    const styles = [v.musica || 'lofi', 'lofi', 'chill', 'epica', 'energetica'];
    const nextTrack = async () => {
      for (const st of styles) {
        for (let k = 0; k < 4; k++) {
          const f = await pickMusic(st);
          if (!tried.has(f)) return f;
        }
      }
      return [...tried][0];
    };
    let musicFile = await nextTrack();
    let extraDb = 0;
    let qc = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      tried.add(musicFile);
      const music = {
        file: musicFile,
        startS: await musicStartFor(musicFile, board.duration + 1),
        gainDb: animMusicGain(voiceLufs, await trackLoudness(musicFile), extraDb),
      };
      progress(85 + attempt * 3, attempt ? 'Ajustando el audio' : 'Mezclando voz, música y sonidos');
      await mixAnimation({ video, voice: voiceFile, music, sfx, durationS: board.duration, out: output, tmp: path.join(dir, `mix${attempt}`) });
      qc = await checkAudio(output, { music: { file: music.file, startS: music.startS }, voice: true });
      if (qc.ok) break;
      if (qc.problems.some((p) => p.startsWith('la música tiene huecos'))) musicFile = await nextTrack();
      if (qc.problems.some((p) => p.startsWith('el audio se cae'))) extraDb = Math.min(6, extraDb + 3);
    }
    if (!qc.ok) {
      await supabase.from('studio_animations').update({ variant: { ...v, qc } }).eq('id', an.id);
      throw new Error(`revisar_audio: ${qc.problems.join(' · ')}`);
    }
    const outPath = `${an.user_id}/animaciones/${an.id}.mp4`;
    progress(95, 'Guardando el vídeo');
    const up = await supabase.storage.from(BUCKET).upload(outPath, await readFile(output), { contentType: 'video/mp4', upsert: true });
    if (up.error) throw up.error;
    await supabase
      .from('studio_animations')
      .update({
        status: 'ready', output_path: outPath, duration_s: +board.duration.toFixed(2), progress: 100, stage: null,
        variant: {
          ...v, qc: { ok: true, lufs: qc.I, tp: qc.tp }, sonidos: sfx.length,
          reales: wanted.length ? { pedidas: wanted.length, puestas: Object.keys(reales).length, motivo: realReport.motivo ?? null } : null,
        },
      })
      .eq('id', an.id);
  } catch (e) {
    await supabase.from('studio_animations').update({ status: 'failed', error: String(e?.message ?? e).slice(0, 500) }).eq('id', an.id);
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * «Hazlo como este»: mide el reel que le gusta al usuario (cortes, voz, ritmo de
 * palabras, fotogramas) y BORRA el vídeo enseguida. La IA (en la web) saca la
 * estructura de estas medidas; el vídeo de otro nunca se guarda ni se reutiliza.
 */
async function analyzeReferenceJob({ reference_id }) {
  const { data: ref, error } = await supabase.from('studio_references').select('*').eq('id', reference_id).single();
  if (error) throw error;
  if (!['queued', 'measuring'].includes(ref.status)) return;
  const set = (patch) => supabase.from('studio_references').update(patch).eq('id', ref.id);
  await set({ status: 'measuring', progress: 5, error: null });
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-ref-'));
  try {
    if (!ref.storage_path) throw new Error('El vídeo ya no está: vuelve a subirlo');
    const dl = await supabase.storage.from(BUCKET).download(ref.storage_path);
    if (dl.error) throw dl.error;
    const input = path.join(dir, 'in' + (path.extname(ref.storage_path) || '.mp4'));
    await writeFile(input, Buffer.from(await dl.data.arrayBuffer()));
    const meta = await probe(input);
    if (!(meta.durationS > 0)) throw new Error('No se puede leer el vídeo');
    if (meta.durationS > REF_MAX_S + 1) throw new Error(`Es muy largo (${Math.round(meta.durationS)} s): sube un reel de hasta 3 minutos`);
    await set({ progress: 20 });
    // Cortes de escena.
    const { err } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', input, '-an', '-vf', "scale=180:-2,select='gt(scene,0.3)',showinfo", '-f', 'null', '-']);
    const cuts = cutStats(parseSceneTimes(err), meta.durationS);
    await set({ progress: 40 });
    // Voz: ¿alguien habla? Si sí, qué dice (solo para entender la estructura; se borra al acabar).
    let kind = 'broll';
    let words = [];
    let language = null;
    if (meta.hasAudio) {
      try { kind = (await classifyClip(input)).kind; } catch (e) { console.error(`[ref ${ref.id}] voz:`, e?.message ?? e); }
      if (kind === 'talking') {
        try { const t = await transcribe(input); words = t.words; language = t.language; } catch (e) { console.error(`[ref ${ref.id}] transcripción:`, e?.message ?? e); }
      }
    }
    await set({ progress: 70 });
    const stills = await stillFrames(input, meta.durationS, [...REF_FRAMES]);
    for (const [i, buf] of stills.entries()) {
      const up = await supabase.storage.from(BUCKET).upload(`${ref.user_id}/referencias/${ref.id}/f${i}.jpg`, buf, { contentType: 'image/jpeg', upsert: true });
      if (up.error) throw up.error;
    }
    const spoken = words.filter((w) => w.text?.trim());
    const metrics = {
      duration_s: +meta.durationS.toFixed(1), has_audio: meta.hasAudio, voz: kind === 'talking',
      ...cuts, frames: stills.length, language,
      words: spoken.length, words_per_s: spoken.length ? +(spoken.length / meta.durationS).toFixed(2) : 0,
      first_word_s: spoken[0]?.start ?? null,
      transcript: spoken.map((w) => w.text.trim()).join(' ').slice(0, 3000),
    };
    await set({ status: 'measured', progress: 80, metrics });
  } catch (e) {
    await set({ status: 'failed', error: String(e?.message ?? e).slice(0, 500) });
    throw e;
  } finally {
    // El vídeo de otro creador no se queda: fuera en cuanto está medido (o falla).
    await supabase.storage.from(BUCKET).remove([ref.storage_path]).catch(() => {});
    await supabase.from('studio_references').update({ storage_path: null }).eq('id', ref.id);
    await rm(dir, { recursive: true, force: true });
  }
}

const HANDLERS = {
  render_variant: renderJob, classify_clip: classifyJob, transcribe_clip: transcribeJob, assemble_takes: assembleJob,
  voiceover: voiceoverJob, clone_voice: cloneVoiceJob, render_animation: renderAnimationJob,
  analyze_reference: analyzeReferenceJob,
};

async function tick() {
  const { data, error } = await supabase.rpc('studio_claim_job');
  if (error) throw error;
  const job = data?.[0];
  if (!job) return false;
  try {
    const handler = HANDLERS[job.type];
    if (!handler) throw new Error(`Tipo de trabajo desconocido: ${job.type}`);
    await handler(job.payload);
    await supabase.from('studio_jobs').update({ status: 'done', last_error: null }).eq('id', job.id);
  } catch (e) {
    const failed = job.attempts >= MAX_ATTEMPTS;
    await supabase
      .from('studio_jobs')
      .update({ status: failed ? 'failed' : 'pending', last_error: String(e?.message ?? e).slice(0, 1000) })
      .eq('id', job.id);
    console.error(`[job ${job.id}]`, e?.message ?? e);
  }
  return true;
}

// Varios vídeos a la vez (STUDIO_CONCURRENCY). Al recibir SIGTERM (docker stop,
// despliegue) deja de coger trabajos, termina los que tiene y sale.
let stopping = false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loop(n) {
  while (!stopping) {
    let worked = false;
    try {
      worked = await tick();
    } catch (e) {
      console.error(`[worker ${n}]`, e?.message ?? e);
    }
    if (!worked && !stopping) await sleep(IDLE_MS);
  }
}

/**
 * Hay un solo worker (railway.json: numReplicas 1): si al arrancar hay trabajos
 * "running", se quedaron a medias porque se cayó (p. ej. sin memoria). Se
 * vuelven a poner en cola ya, sin esperar los 30 min del bloqueo; al tercer
 * intento, fallan (y su clip también, para que la app lo diga).
 */
async function recoverOrphans() {
  const { data, error } = await supabase.from('studio_jobs').select('id, type, payload, attempts').eq('status', 'running');
  if (error) return console.error('recuperar trabajos:', error.message);
  for (const j of data ?? []) {
    const dead = j.attempts >= 3;
    await supabase
      .from('studio_jobs')
      .update({ status: dead ? 'failed' : 'pending', last_error: 'el worker se reinició a mitad (¿sin memoria?)' })
      .eq('id', j.id)
      .eq('status', 'running');
    if (dead && j.payload?.clip_id) await supabase.from('studio_clips').update({ status: 'failed' }).eq('id', j.payload.clip_id);
    if (dead && j.payload?.animation_id) await supabase.from('studio_animations').update({ status: 'failed' }).eq('id', j.payload.animation_id);
    if (dead && j.payload?.reference_id) await supabase.from('studio_references').update({ status: 'failed', error: 'No se pudo medir el vídeo' }).eq('id', j.payload.reference_id);
    if (dead && j.payload?.variant_id) await supabase.from('studio_variants').update({ status: 'failed' }).eq('id', j.payload.variant_id);
    console.log(`[job ${j.id}] ${j.type} a medias tras reiniciar: ${dead ? 'falla' : 'otra vez a la cola'}`);
  }
}

async function main() {
  const concurrency = Math.max(1, Math.min(8, Number(process.env.STUDIO_CONCURRENCY) || 1));
  for (const sig of ['SIGTERM', 'SIGINT']) {
    process.on(sig, () => {
      if (stopping) process.exit(1); // segundo aviso: salir ya
      stopping = true;
      console.log(`${sig}: termino lo que estoy haciendo y salgo`);
    });
  }
  console.log(`Worker de Studio en marcha (${concurrency} a la vez, estilo de texto v2)`);
  await recoverOrphans();
  await Promise.all([
    ...Array.from({ length: concurrency }, (_, i) => loop(i + 1)),
    // Subida a Instagram de lo programado (reels de prueba), una pasada por minuto.
    igLoop(supabase, { secret: process.env.STUDIO_TOKEN_KEY, isStopping: () => stopping }),
  ]);
  console.log('Worker parado');
  process.exit(0);
}

main();
