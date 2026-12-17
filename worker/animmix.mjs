// Formato C · mezcla: voz + música muy baja (con ducking suave) + efectos con sentido,
// sobre el tablero ya pintado. Niveles del Kit 03 §5: música ~18-20 dB por debajo de
// la voz, efectos ~12 dB por debajo; máster −14 LUFS / −1,5 dBTP (render.mjs).

import { run, masterAudio } from './render.mjs';
import { sfxFiles, LIBRARY } from './sfx.mjs';
import { loudnessOf } from './audiocheck.mjs';

export const MUSIC_UNDER_DB = 18;
export const SFX_BOOST_DB = 9; // sfx.mjs deja 20-22 dB bajo la voz; aquí van ~12

/**
 * Momentos con sonido: nunca dos en el mismo medio segundo, como mucho 6 cada 15 s,
 * nunca la misma categoría dos veces seguidas. Puro.
 */
export function spaceEvents(events, durationS) {
  const out = [];
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    if (!(e.at >= 0 && e.at < durationS - 0.3)) continue;
    const prev = out.at(-1);
    if (prev && (e.at - prev.at < 0.5 || prev.cat === e.cat)) continue;
    if (out.filter((x) => x.at > e.at - 15).length >= 6) continue;
    out.push(e);
  }
  return out;
}

/** Ganancia de la música para que quede MUSIC_UNDER_DB por debajo de la voz. Puro. */
export function animMusicGain(voiceLufs, musicLufs, extraDb = 0) {
  if (!Number.isFinite(voiceLufs) || !Number.isFinite(musicLufs) || voiceLufs < -70 || musicLufs < -70) return -18 + extraDb;
  return Math.max(-40, Math.min(10, +(voiceLufs - MUSIC_UNDER_DB - musicLufs + extraDb).toFixed(2)));
}

/**
 * Une vídeo mudo + voz + música + efectos en `out` (ya masterizado).
 *   music: { file, startS, gainDb } | null; sfx: [{ file, at, rate, gainDb }]
 */
export async function mixAnimation({ video, voice, music, sfx = [], durationS, out, tmp }) {
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-i', voice];
  if (music) args.push('-stream_loop', '-1', '-ss', String(music.startS || 0), '-i', music.file);
  for (const e of sfx) args.push('-i', e.file);
  const D = durationS.toFixed(3);
  const parts = [`[1:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${D}[vo]`];
  const mixIn = [];
  if (music) {
    parts.push(`[vo]asplit=2[v1][vsc]`);
    parts.push(
      `[2:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${D},asetpts=PTS-STARTPTS,volume=${music.gainDb}dB,` +
        `afade=t=in:d=0.3,afade=t=out:st=${Math.max(0, durationS - 0.8).toFixed(3)}:d=0.8[mu]`,
    );
    parts.push(`[mu][vsc]sidechaincompress=threshold=0.05:ratio=3:attack=40:release=250[md]`);
    mixIn.push('[v1]', '[md]');
  } else mixIn.push('[vo]');
  const base = music ? 3 : 2;
  sfx.forEach((e, i) => {
    const ms = Math.round(e.at * 1000);
    parts.push(
      `[${base + i}:a]aresample=48000,aformat=channel_layouts=stereo,asetrate=${Math.round(48000 * (e.rate || 1))},aresample=48000,` +
        `volume=${e.gainDb}dB,adelay=${ms}|${ms}[s${i}]`,
    );
    mixIn.push(`[s${i}]`);
  });
  parts.push(`${mixIn.join('')}amix=inputs=${mixIn.length}:normalize=0:dropout_transition=0,atrim=0:${D}[a]`);
  const raw = `${tmp}-raw.mp4`;
  args.push('-filter_complex', parts.join(';'), '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'pcm_s16le', '-t', D);
  await run('ffmpeg', [...args, raw.replace(/\.mp4$/, '.mov')]);
  const m = await masterAudio(raw.replace(/\.mp4$/, '.mov'), out);
  // loudnorm a veces deja el pico real por encima de −1 dBTP (revisar_audio lo rechaza). Se mide
  // el archivo YA masterizado (como revisar_audio, no la medida de antes del máster) y se baja lo justo;
  // si aun así no basta, un limitador suave (sin tocar casi el volumen, que sigue en −14 ± 1).
  for (let pass = 0; pass < 2; pass++) {
    const tp = (await loudnessOf(out)).tp;
    const cut = peakCutDb(tp);
    if (!cut) break;
    const fixed = `${tmp}-pico${pass}.mp4`;
    const af = pass === 0 ? `volume=-${cut}dB` : 'alimiter=limit=0.72:attack=1:release=50:level=0';
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', out, '-map', '0:v', '-map', '0:a', '-c:v', 'copy',
      '-af', af, '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', fixed]);
    await run('mv', [fixed, out]);
  }
  return m;
}

/** dB que hay que bajar para dejar el pico real en −1,4 dBTP (0 si ya está bien; como mucho 0,9). Puro. */
export function peakCutDb(tp) {
  if (!Number.isFinite(tp) || tp <= -1.3) return 0;
  return +Math.min(0.9, tp + 1.4).toFixed(2);
}

/** De los momentos del tablero a archivos de la librería (con tono y volumen). */
export function animSfx(events, { voiceLufs, durationS, h = 0, library = LIBRARY }) {
  return sfxFiles(spaceEvents(events, durationS), { ref: 'voz', refLufs: voiceLufs, h, library }).map((e) => ({
    ...e,
    gainDb: +Math.min(12, e.gainDb + SFX_BOOST_DB).toFixed(2),
  }));
}
