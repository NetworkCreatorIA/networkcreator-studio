// Motor de render de variantes con FFmpeg.
//
// Reglas de producto que aplica:
// - Clip de fondo ("broll"): el audio original se ELIMINA entero. Solo suena la
//   música, para que nunca se pisen dos audios.
// - Clip hablando ("talking"): se mantiene la voz. Si lleva música, va baja y
//   se agacha sola cuando hay voz (sidechain).
// - Salida para Reels: 1080x1920, H.264, AAC 48 kHz, 30 fps.
// - Vídeo hablando: se quitan las pausas largas (lib/cuts.ts) y la voz pasa por
//   filtro de graves, reducción de ruido y compresión suave.
// - Música 12 dB por debajo de la voz, se agacha al hablar, entra en 0,6 s y
//   sale en 1,5 s. Máster final a -14 LUFS / -1,5 dBTP medido sobre el MP4.

import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SIZE_RATIO } from '../lib/overlays.ts';
import { totalLength } from '../lib/cuts.ts';
import { renderScenes } from './scenes.mjs';

// Cadena de voz para los vídeos hablando.
export const VOICE_CHAIN = 'highpass=f=80,afftdn=nf=-30:nr=8,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=140:makeup=2';
export const MASTER = { lufs: -14, truePeak: -1.5, lra: 11 };
const AUDIO_FADE_S = 0.012; // en cada corte, para que no haga "clic"

export const OUT_W = 1080;
export const OUT_H = 1920;

/** Tarjeta final con logo (Reglas-de-estilo): 1,2 s, logo de 360 px. */
export const END_CARD_S = 1.2;
export const END_CARD_LOGO_W = 360;

export const COLOR_FILTERS = {
  original: null,
  oscuro: 'eq=brightness=-0.08:contrast=1.15:saturation=1.05',
  claro: 'eq=brightness=0.07:contrast=0.95',
  opaco: 'eq=contrast=0.85:saturation=0.6',
  calido: 'colorbalance=rs=0.08:gs=0.02:bs=-0.08',
  bn: 'hue=s=0',
};

// Factor de velocidad del vídeo. Solo se aplica a clips de fondo: a un clip
// hablando no se le cambia el ritmo para no deformar la voz.
export const PACE_SPEED = { normal: 1, rapido: 1.15, lento: 0.8 };

// Carpeta con las fuentes de la marca (Montserrat ExtraBold va en el repo; Inter
// viene del sistema). libass la usa además de las fuentes instaladas.
export const FONTS_DIR = process.env.STUDIO_FONTS_DIR || fileURLToPath(new URL('./fonts/', import.meta.url));

// Vídeo hablando sin filtro elegido: el grado cálido de la marca.
export const WARM_GRADE = 'eq=contrast=1.05:saturation=1.08,colorbalance=rm=0.03:bm=-0.03';

/**
 * Construye los argumentos de FFmpeg. Puro (no toca disco): los textos van en
 * un .ass ya generado (worker/style.mjs), así no hay problemas de escapado.
 */
export function buildRenderArgs({
  input,
  output,
  kind,
  music = null,
  color = 'original',
  pace = 'normal',
  durationS,
  subsFile = null, // .ass con la frase (fondo) o el gancho + subtítulos (hablando)
  fontsDir = FONTS_DIR,
  zoom = null, // expresión de zoom en función de t (style.mjs → zoomExpr); null = sin zoom
  inputStartS = 0, // fondo: desde qué segundo del clip empieza (cada variante arranca distinto)
  overlays = [], // [{ file, start_s, end_s, position, size }] en tiempos del clip (ya cortado, si hay cortes)
  segments = null, // vídeo hablando: tramos del original que se quedan (lib/cuts.ts)
  musicStartS = 0, // desde dónde suena la música (su parte con energía)
  musicGainDb = -12, // vídeo hablando: ganancia de la música para quedar ~12 dB bajo la voz (musicGainFor)
  band = 0, // formato B: el vídeo baja tantos px y arriba queda una franja negra para el título
  maxOutS = 0, // fondo: como mucho estos segundos (que leer la frase dure más que el clip y se vea en bucle)
  sfx = [], // efectos (sfx.mjs → sfxFiles): [{ file, at, len, rate, gainDb }] en segundos del vídeo final
  scenes = [], // escenas animadas ya pintadas (scenes.mjs → renderScenes): [{ pattern, start, end, y }]
  blurAt = [], // transición con desenfoque: segundos del vídeo final en que el encuadre pasa borroso
  endCard = null, // tarjeta final: { logo, alpha } (logo blanco sobre #0A0A0A, END_CARD_S)
  muted = false, // fondo con audio en tendencia: mudo a propósito (pista de silencio, sin música ni efectos)
  musicDelayS = 0, // patrón del radar: la música entra en este segundo del vídeo (antes, solo el resto)
}) {
  if (kind !== 'broll' && kind !== 'talking') throw new Error(`kind inválido: ${kind}`);
  if (muted && (kind !== 'broll' || music)) throw new Error('solo un clip de fondo sin música puede salir mudo');
  if (!(color in COLOR_FILTERS)) throw new Error(`color inválido: ${color}`);
  if (!(pace in PACE_SPEED)) throw new Error(`ritmo inválido: ${pace}`);
  if (kind === 'broll' && !music && !muted) throw new Error('un clip de fondo necesita música');
  if (!(durationS > 0)) throw new Error('durationS es obligatorio');
  if (inputStartS && kind !== 'broll') throw new Error('el inicio desplazado es para clips de fondo');

  if (segments && kind !== 'talking') throw new Error('los cortes son para vídeos hablando');
  const cut = Array.isArray(segments) && segments.length > 0;
  const speed = kind === 'broll' ? PACE_SPEED[pace] : 1;
  const full = cut ? totalLength(segments) : +((durationS - inputStartS) / speed).toFixed(3);
  const outDuration = kind === 'broll' && maxOutS > 0 ? Math.min(full, +maxOutS.toFixed(3)) : full;
  if (!(outDuration > 0)) throw new Error('el vídeo se queda sin duración');

  const v = [
    `scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase`,
    `crop=${OUT_W}:${OUT_H}`,
    'setsar=1',
  ];
  if (speed !== 1) v.push(`setpts=PTS/${speed}`);
  if (zoom) {
    // Zoom por fotograma hacia la cara (50 % / 30 %) y vuelta a 1080x1920.
    const z = `(${zoom})`;
    v.push(
      `scale=w='trunc(${OUT_W}*${z}/2)*2':h='trunc(${OUT_H}*${z}/2)*2':eval=frame`,
      `crop=${OUT_W}:${OUT_H}:(iw-${OUT_W})/2:(ih-${OUT_H})*0.3`
    );
  }
  const grade = kind === 'talking' && color === 'original' ? WARM_GRADE : COLOR_FILTERS[color];
  if (grade) v.push(grade);
  // Transición con desenfoque (Reglas-de-estilo): el encuadre se emborrona y vuelve en ~0,4 s,
  // en tres escalones por fotograma (≈ 30 px en el centro). Con tarjeta final, también justo antes.
  const blurs = [...blurAt.filter((t) => t > 0.2 && t < outDuration - 0.2), ...(endCard ? [outDuration] : [])];
  if (blurs.length) {
    const win = (d) => blurs.map((t) => `between(t,${(t - d).toFixed(3)},${(t + d).toFixed(3)})`).join('+');
    v.push(`gblur=sigma=3:enable='${win(0.2)}'`, `gblur=sigma=6:enable='${win(0.134)}'`, `gblur=sigma=9:enable='${win(0.067)}'`);
  }
  if (band > 0) {
    // Formato B: se queda la parte de arriba del encuadre (la cara) y se baja; abajo
    // se pierde lo que tapa la interfaz de Instagram.
    const b = Math.round(band / 2) * 2;
    v.push(`crop=${OUT_W}:${OUT_H - b}:0:0`, `pad=${OUT_W}:${OUT_H}:0:${b}:color=black`);
  }

  // Lo que va por encima de las fotos: la frase y los subtítulos siempre se leen.
  const top = [];

  // Textos (.ass). La carpeta de fuentes se pasa para no depender del sistema.
  if (subsFile) top.push(`ass=filename='${subsFile}':fontsdir='${fontsDir}'`);
  top.push('fps=30', 'format=yuv420p');

  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  if (inputStartS > 0) args.push('-ss', String(+inputStartS.toFixed(3)));
  args.push('-i', input);
  if (music) {
    if (musicStartS > 0) args.push('-ss', String(+musicStartS.toFixed(3)));
    args.push('-stream_loop', '-1', '-i', music);
  }

  // Fotos / logo: cada una es una entrada más y se pinta solo entre sus segundos.
  // Con el ritmo cambiado (clips de fondo), los tiempos se ajustan a la velocidad.
  const graph = [];
  let last = 'base';
  let srcV = '0:v';
  let srcA = '0:a';
  if (cut) {
    // Cada tramo se recorta y se pegan todos; el audio con un fundido mínimo en cada corte.
    const parts = [];
    segments.forEach((sg, i) => {
      const len = +(sg.end - sg.start).toFixed(3);
      const outSt = Math.max(0, len - AUDIO_FADE_S).toFixed(3);
      graph.push(`[0:v]trim=start=${sg.start}:end=${sg.end},setpts=PTS-STARTPTS[cv${i}]`);
      graph.push(
        `[0:a]atrim=start=${sg.start}:end=${sg.end},asetpts=PTS-STARTPTS,` +
          `afade=t=in:d=${AUDIO_FADE_S},afade=t=out:st=${outSt}:d=${AUDIO_FADE_S}[ca${i}]`
      );
      parts.push(`[cv${i}][ca${i}]`);
    });
    graph.push(`${parts.join('')}concat=n=${segments.length}:v=1:a=1[cutv][cuta]`);
    srcV = 'cutv';
    srcA = 'cuta';
  }
  graph.push(`[${srcV}]${v.join(',')}[base]`);
  overlays.forEach((o, i) => {
    if (!(o.size in SIZE_RATIO)) throw new Error(`tamaño inválido: ${o.size}`);
    const start = +(o.start_s / speed).toFixed(3);
    const end = +(Math.min(o.end_s / speed, outDuration)).toFixed(3);
    if (!(end > start)) return;
    const fade = Math.min(0.25, (end - start) / 4).toFixed(3);
    const w = Math.round(OUT_W * SIZE_RATIO[o.size] / 2) * 2;
    args.push('-loop', '1', '-framerate', '30', '-t', String(outDuration), '-i', o.file);
    const idx = args.filter((x) => x === '-i').length - 1;
    graph.push(
      `[${idx}:v]scale=${w}:-2,format=rgba,` +
        `fade=t=in:st=${start}:d=${fade}:alpha=1,fade=t=out:st=${(end - +fade).toFixed(3)}:d=${fade}:alpha=1[img${i}]`
    );
    const pos =
      o.position === 'arriba' ? 'x=(W-w)/2:y=H*0.10'
      : o.position === 'esquina' ? 'x=W-w-60:y=150'
      : 'x=(W-w)/2:y=(H-h)/2';
    graph.push(`[${last}][img${i}]overlay=${pos}:enable='between(t,${start},${end})'[o${i}]`);
    last = `o${i}`;
  });
  // Escenas animadas (tarjetas con transparencia): cada una entra en su segundo.
  scenes.forEach((sc, i) => {
    const start = +(+sc.start).toFixed(3);
    const end = +Math.min(+sc.end, outDuration).toFixed(3);
    if (!(end > start) || !sc.pattern) return;
    args.push('-framerate', '30', '-i', sc.pattern);
    const idx = args.filter((x) => x === '-i').length - 1;
    graph.push(`[${idx}:v]format=rgba,setpts=PTS-STARTPTS+${start}/TB[scn${i}]`);
    graph.push(`[${last}][scn${i}]overlay=x=0:y=${Math.round(+sc.y || 0)}:eof_action=pass:enable='between(t,${start},${end})'[sc${i}]`);
    last = `sc${i}`;
  });
  const total = endCard ? +(outDuration + END_CARD_S).toFixed(3) : outDuration;
  if (endCard) {
    // Tarjeta final: logo blanco (si tiene transparencia) centrado, 360 px, sobre #0A0A0A; entra con fundido de 0,4 s.
    graph.push(`[${last}]${[...top, 'setsar=1'].join(',')}[vmain]`);
    args.push('-loop', '1', '-framerate', '30', '-t', String(END_CARD_S), '-i', endCard.logo);
    const idx = args.filter((x) => x === '-i').length - 1;
    graph.push(
      `color=c=0x0A0A0A:s=${OUT_W}x${OUT_H}:r=30:d=${END_CARD_S}[cardbg]`,
      `[${idx}:v]scale=${END_CARD_LOGO_W}:-2,format=rgba${endCard.alpha ? ',lutrgb=r=255:g=255:b=255' : ''},fade=t=in:st=0:d=0.4:alpha=1[logo]`,
      '[cardbg][logo]overlay=(W-w)/2:(H-h)/2:shortest=1,fps=30,format=yuv420p,setsar=1[card]',
      '[vmain][card]concat=n=2:v=1:a=0[v]'
    );
  } else {
    graph.push(`[${last}]${top.join(',')}[v]`);
  }

  // Con tarjeta final la música sigue y se apaga sobre la tarjeta; la voz se alarga con silencio.
  const fadeOut = endCard ? END_CARD_S + 0.3 : Math.min(1.5, outDuration / 3);
  const fadeOutSt = Math.max(0, total - fadeOut).toFixed(3);
  const pad = endCard ? `,apad=whole_dur=${total}` : '';
  const delay = Number(musicDelayS) > 0 && musicDelayS < outDuration - 1 ? +(+musicDelayS).toFixed(3) : 0;
  const musicChain = (fadeIn) =>
    `[1:a]atrim=0:${(total - delay).toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo,` +
    `afade=t=in:d=${fadeIn}` +
    (delay ? `,adelay=${Math.round(delay * 1000)}:all=1,apad=whole_dur=${total}` : '') +
    `,afade=t=out:st=${fadeOutSt}:d=${fadeOut.toFixed(3)}`;
  const fx = muted ? [] : sfx.filter((e) => e && e.file && e.at >= 0 && e.at < outDuration - 0.1);
  const A = fx.length ? 'amain' : 'a';
  if (muted) {
    // Mudo a propósito: el audio en tendencia se añade en Instagram. La pista existe
    // (AAC 48 kHz estéreo, misma duración) pero es silencio.
    graph.push(`anullsrc=r=48000:cl=stereo,atrim=0:${total},asetpts=PTS-STARTPTS[${A}]`);
  } else if (kind === 'broll') {
    // Solo la música: el audio del clip (input 0) no se mapea nunca.
    graph.push(`${musicChain(0.2)}[${A}]`);
  } else if (music) {
    graph.push(
      `[${srcA}]${VOICE_CHAIN},aformat=channel_layouts=stereo${pad},asplit=2[voz1][voz2]`,
      `${musicChain(0.6)},volume=${(+musicGainDb).toFixed(2)}dB[m]`, // ~12 dB por debajo de la voz
      '[m][voz1]sidechaincompress=threshold=0.05:ratio=3:attack=40:release=250[mduck]', // baja al hablar y vuelve rápido en las pausas (kit: mezclar.py)
      `[voz2][mduck]amix=inputs=2:duration=first:normalize=0[${A}]`
    );
  } else {
    graph.push(`[${srcA}]${VOICE_CHAIN},aformat=channel_layouts=stereo${pad}[${A}]`);
  }
  if (fx.length) {
    // Efectos: cada uno es una entrada más, con su tono, volumen y momento.
    let idx = args.filter((x) => x === '-i').length;
    const labels = [];
    fx.forEach((e, i) => {
      args.push('-i', e.file);
      const rate = Number(e.rate) > 0 ? +e.rate : 1;
      const chain = ['aformat=sample_rates=48000:channel_layouts=stereo'];
      if (rate !== 1) chain.push(`asetrate=${Math.round(48000 * rate)}`, 'aresample=48000');
      if (e.len > 0) chain.push(`atrim=0:${(+e.len).toFixed(3)}`, `afade=t=out:st=${Math.max(0, e.len - 0.15).toFixed(3)}:d=0.15`);
      const ms = Math.round(e.at * 1000);
      chain.push(`volume=${(+e.gainDb || 0).toFixed(2)}dB`, `adelay=${ms}|${ms}`);
      graph.push(`[${idx}:a]${chain.join(',')}[fx${i}]`);
      labels.push(`[fx${i}]`);
      idx++;
    });
    graph.push(`[amain]${labels.join('')}amix=inputs=${fx.length + 1}:duration=first:normalize=0[a]`);
  }

  args.push(
    '-filter_complex', graph.join(';'),
    '-map', '[v]', '-map', '[a]',
    '-t', String(total),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart',
    output
  );
  return args;
}

export function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) =>
      code === 0 ? resolve({ out, err }) : reject(new Error(`${cmd} salió con ${code}: ${err.slice(-800)}`))
    );
  });
}

function validDate(x) {
  const d = x ? new Date(x) : null;
  return d && Number.isFinite(d.getTime()) && d.getFullYear() > 2005 ? d.toISOString() : null;
}

export async function probe(file) {
  const { out } = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]);
  const j = JSON.parse(out);
  const video = j.streams.find((s) => s.codec_type === 'video');
  const audio = j.streams.find((s) => s.codec_type === 'audio');
  return {
    durationS: Number(j.format.duration),
    videoS: video?.duration ? Number(video.duration) : null,
    width: video?.width ?? null,
    height: video?.height ?? null,
    hasAudio: Boolean(audio),
    // Cuándo se grabó (metadatos del móvil), si viene.
    createdAt: validDate(j.format?.tags?.creation_time ?? video?.tags?.creation_time ?? j.format?.tags?.['com.apple.quicktime.creationdate']),
  };
}

/** Mide la sonoridad integrada (LUFS) y el pico real de un fichero. */
export async function measureLoudness(file, extra = '') {
  const af = `loudnorm=I=${MASTER.lufs}:TP=${MASTER.truePeak}:LRA=${MASTER.lra}${extra}:print_format=json`;
  const { err } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', af, '-f', 'null', '-']);
  const json = err.slice(err.lastIndexOf('{'), err.lastIndexOf('}') + 1);
  return JSON.parse(json);
}

/**
 * Máster en dos pasadas (solo audio; el vídeo se copia tal cual): mide y
 * corrige a -14 LUFS / -1,5 dBTP. Devuelve la medida del resultado final.
 */
export async function masterAudio(input, output) {
  const m = await measureLoudness(input);
  const I = Number(m.input_i);
  if (!Number.isFinite(I) || I < -70) {
    // Sin audio audible: no hay nada que normalizar.
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, '-c', 'copy', '-movflags', '+faststart', output]);
    return null;
  }
  // loudnorm alarga el audio un poco: se recorta a lo que dura el vídeo (revisar_audio: ± 0,05 s).
  const { videoS } = await probe(input);
  const af =
    `loudnorm=I=${MASTER.lufs}:TP=${MASTER.truePeak}:LRA=${MASTER.lra}` +
    `:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}` +
    `:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true` +
    (videoS > 0 ? `,atrim=0:${videoS}` : '');
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-i', input,
    '-map', '0:v', '-map', '0:a', '-c:v', 'copy', '-af', af,
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', output,
  ]);
  return measureLoudness(output);
}

/**
 * ¿El logo tiene transparencia de verdad? (PNG con fondo transparente). Solo entonces se
 * pinta en blanco; un JPG o un PNG con fondo se deja tal cual para no hacer un cuadro blanco.
 */
export async function logoHasAlpha(file) {
  try {
    const { err } = await run('ffmpeg', ['-hide_banner', '-v', 'info', '-i', file, '-frames:v', '1',
      '-vf', 'format=rgba,alphaextract,signalstats,metadata=print:key=lavfi.signalstats.YMIN', '-f', 'null', '-']);
    const m = /lavfi\.signalstats\.YMIN=(\d+)/.exec(err);
    return m ? Number(m[1]) < 250 : false;
  } catch {
    return false;
  }
}

export const MUSIC_UNDER_VOICE_DB = 12;

/**
 * Ganancia (dB) para que la música quede 12 dB por debajo de la voz, sea cual
 * sea el volumen de cada canción (las hay de -6 y de -16 LUFS). Puro.
 */
export function musicGainFor(voiceLufs, musicLufs) {
  if (!Number.isFinite(voiceLufs) || !Number.isFinite(musicLufs) || voiceLufs < -70 || musicLufs < -70) return -12;
  const g = voiceLufs - MUSIC_UNDER_VOICE_DB - musicLufs;
  return Math.max(-40, Math.min(10, +g.toFixed(2)));
}

/** Desde qué segundo arranca un clip de fondo: frac del clip, dejando al menos 4 s. Puro. */
export function startOffset(durationS, frac = 0) {
  if (!(durationS >= 6) || !(frac > 0)) return 0;
  return +Math.min(durationS * frac, durationS - 4).toFixed(3);
}

/**
 * Renderiza una variante. Devuelve la ruta de salida.
 * textAss: función (duración final en s) → contenido .ass, o null.
 */
export async function renderVariant({
  input, output, kind, music, color, pace, textAss = null, overlays = [], segments = null, musicStartS = 0,
  musicGainDb = -12, zoom = null, startFrac = 0, band = 0, maxOutS = 0, sfx = null,
  scenes = null, // (duración final) → escenas (lib/scenes.ts) a pintar con sceneLook
  sceneLook = {}, // { accent, font, theme }
  blurAt = [], // transiciones con desenfoque (s del vídeo final)
  endCard = null, // { logo, alpha }: tarjeta final con el logo
  muted = false, // fondo con audio en tendencia: sale mudo (pista de silencio)
  musicDelayS = 0, // la música entra en este segundo (patrón del radar)
  report = null, // si se pasa, aquí queda lo que se pintó (report.scenes)
}) {
  const { durationS, hasAudio } = await probe(input);
  if (kind === 'talking' && !hasAudio) throw new Error('el vídeo hablando no tiene audio');
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-'));
  try {
    const inputStartS = kind === 'broll' ? startOffset(durationS, startFrac) : 0;
    const speed = kind === 'broll' ? PACE_SPEED[pace] ?? 1 : 1;
    const full = segments?.length ? totalLength(segments) : (durationS - inputStartS) / speed;
    const outDuration = kind === 'broll' && maxOutS > 0 ? Math.min(full, maxOutS) : full;
    let subsFile = null;
    if (textAss) {
      subsFile = path.join(dir, 'text.ass');
      await writeFile(subsFile, textAss(outDuration), 'utf8');
    }
    const z = typeof zoom === 'function' ? zoom(outDuration) : zoom;
    const plan = typeof scenes === 'function' ? scenes(outDuration) : scenes ?? [];
    // Chromium pinta las tarjetas y se cierra antes de que arranque FFmpeg.
    const painted = plan.length ? await renderScenes(plan, { dir, ...sceneLook }) : [];
    if (report) {
      report.scenes = plan.map((sc) => ({ type: sc.type, start: sc.start, end: sc.end }));
      report.outS = +outDuration.toFixed(3);
      report.blurAt = blurAt.filter((t) => t > 0.2 && t < outDuration - 0.2);
    }
    const fx = typeof sfx === 'function' ? sfx(outDuration, plan) : sfx ?? [];
    const raw = path.join(dir, 'raw.mp4');
    await run('ffmpeg', buildRenderArgs({
      input, output: raw, kind, music, color, pace, durationS, subsFile, overlays, segments, musicStartS, musicGainDb,
      zoom: z, inputStartS, band, maxOutS, sfx: fx, scenes: painted, blurAt, endCard, muted, musicDelayS,
    }));
    await masterAudio(raw, output);
    return output;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
