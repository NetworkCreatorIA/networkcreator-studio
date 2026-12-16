// Motor de render de variantes con FFmpeg.
//
// Reglas de producto que aplica:
// - Clip de fondo ("broll"): el audio original se ELIMINA entero. Solo suena la
//   música, para que nunca se pisen dos audios.
// - Clip hablando ("talking"): se mantiene la voz. Si lleva música, va baja y
//   se agacha sola cuando hay voz (sidechain).
// - Salida para Reels: 1080x1920, H.264, AAC 48 kHz, 30 fps.

import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SIZE_RATIO } from '../lib/overlays.ts';

export const OUT_W = 1080;
export const OUT_H = 1920;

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

export const DEFAULT_FONT = process.env.STUDIO_FONT || '/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf';

/** Parte la frase en líneas de ~maxChars sin cortar palabras (máx. 4 líneas). */
export function wrapPhrase(phrase, maxChars = 18, maxLines = 4) {
  const words = String(phrase).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const head = lines.slice(0, maxLines - 1);
    head.push(lines.slice(maxLines - 1).join(' '));
    return head;
  }
  return lines;
}

/**
 * Construye los argumentos de FFmpeg. Puro (no toca disco): los textos de
 * cada línea van en ficheros (lineFiles) para evitar problemas de escapado.
 */
export function buildRenderArgs({
  input,
  output,
  kind,
  music = null,
  lineFiles = [],
  color = 'original',
  pace = 'normal',
  durationS,
  fontFile = DEFAULT_FONT,
  subsFile = null,
  overlays = [], // [{ file, start_s, end_s, position, size }] en tiempos del clip original
}) {
  if (kind !== 'broll' && kind !== 'talking') throw new Error(`kind inválido: ${kind}`);
  if (!(color in COLOR_FILTERS)) throw new Error(`color inválido: ${color}`);
  if (!(pace in PACE_SPEED)) throw new Error(`ritmo inválido: ${pace}`);
  if (kind === 'broll' && !music) throw new Error('un clip de fondo necesita música');
  if (!(durationS > 0)) throw new Error('durationS es obligatorio');
  if (subsFile && kind !== 'talking') throw new Error('los subtítulos son para vídeos hablando');

  const speed = kind === 'broll' ? PACE_SPEED[pace] : 1;
  const outDuration = +(durationS / speed).toFixed(3);

  const v = [
    `scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase`,
    `crop=${OUT_W}:${OUT_H}`,
    'setsar=1',
  ];
  if (speed !== 1) v.push(`setpts=PTS/${speed}`);
  if (COLOR_FILTERS[color]) v.push(COLOR_FILTERS[color]);

  // Lo que va por encima de las fotos: la frase y los subtítulos siempre se leen.
  const top = [];

  const fontSize = 76;
  const lineH = Math.round(fontSize * 1.22);
  const blockTop = Math.round(OUT_H * 0.36 - (lineFiles.length * lineH) / 2);
  lineFiles.forEach((file, i) => {
    top.push(
      [
        `drawtext=fontfile='${fontFile}'`,
        `textfile='${file}'`,
        'expansion=none',
        `fontsize=${fontSize}`,
        'fontcolor=white',
        'borderw=5',
        'bordercolor=black@0.55',
        'x=(w-text_w)/2',
        `y=${blockTop + i * lineH}`,
      ].join(':')
    );
  });
  // Subtítulos (.ass ya generado). La carpeta de la fuente se pasa para no depender del sistema.
  if (subsFile) top.push(`ass=filename='${subsFile}':fontsdir='${path.dirname(fontFile)}'`);
  top.push('fps=30', 'format=yuv420p');

  const fadeStart = Math.max(0, outDuration - 0.8).toFixed(3);
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', input];
  if (music) args.push('-stream_loop', '-1', '-i', music);

  // Fotos / logo: cada una es una entrada más y se pinta solo entre sus segundos.
  // Con el ritmo cambiado (clips de fondo), los tiempos se ajustan a la velocidad.
  const graph = [];
  let last = 'base';
  graph.push(`[0:v]${v.join(',')}[base]`);
  const firstImg = music ? 2 : 1;
  overlays.forEach((o, i) => {
    if (!(o.size in SIZE_RATIO)) throw new Error(`tamaño inválido: ${o.size}`);
    const start = +(o.start_s / speed).toFixed(3);
    const end = +(Math.min(o.end_s / speed, outDuration)).toFixed(3);
    if (!(end > start)) return;
    const fade = Math.min(0.25, (end - start) / 4).toFixed(3);
    const w = Math.round(OUT_W * SIZE_RATIO[o.size] / 2) * 2;
    args.push('-loop', '1', '-framerate', '30', '-t', String(outDuration), '-i', o.file);
    graph.push(
      `[${firstImg + i}:v]scale=${w}:-2,format=rgba,` +
        `fade=t=in:st=${start}:d=${fade}:alpha=1,fade=t=out:st=${(end - +fade).toFixed(3)}:d=${fade}:alpha=1[img${i}]`
    );
    const pos =
      o.position === 'arriba' ? 'x=(W-w)/2:y=H*0.10'
      : o.position === 'esquina' ? 'x=W-w-60:y=150'
      : 'x=(W-w)/2:y=(H-h)/2';
    graph.push(`[${last}][img${i}]overlay=${pos}:enable='between(t,${start},${end})'[o${i}]`);
    last = `o${i}`;
  });
  graph.push(`[${last}]${top.join(',')}[v]`);

  if (kind === 'broll') {
    // Solo la música: el audio del clip (input 0) no se mapea nunca.
    graph.push(`[1:a]atrim=0:${outDuration},asetpts=PTS-STARTPTS,afade=t=out:st=${fadeStart}:d=0.8,volume=0.9[a]`);
  } else if (music) {
    graph.push(
      '[0:a]asplit=2[voz1][voz2]',
      '[1:a]volume=0.25[m]',
      '[m][voz1]sidechaincompress=threshold=0.03:ratio=10:attack=20:release=300[mduck]',
      '[voz2][mduck]amix=inputs=2:duration=first:normalize=0[a]'
    );
  } else {
    graph.push('[0:a]anull[a]');
  }

  args.push(
    '-filter_complex', graph.join(';'),
    '-map', '[v]', '-map', '[a]',
    '-t', String(outDuration),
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

export async function probe(file) {
  const { out } = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]);
  const j = JSON.parse(out);
  const video = j.streams.find((s) => s.codec_type === 'video');
  const audio = j.streams.find((s) => s.codec_type === 'audio');
  return {
    durationS: Number(j.format.duration),
    width: video?.width ?? null,
    height: video?.height ?? null,
    hasAudio: Boolean(audio),
  };
}

/** Renderiza una variante. Devuelve la ruta de salida. */
export async function renderVariant({ input, output, kind, music, phrase = '', color, pace, fontFile, subtitlesAss = null, overlays = [] }) {
  const { durationS, hasAudio } = await probe(input);
  if (kind === 'talking' && !hasAudio) throw new Error('el vídeo hablando no tiene audio');
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-'));
  try {
    const lines = phrase ? wrapPhrase(phrase) : [];
    const lineFiles = [];
    for (let i = 0; i < lines.length; i++) {
      const f = path.join(dir, `l${i}.txt`);
      await writeFile(f, lines[i], 'utf8');
      lineFiles.push(f);
    }
    let subsFile = null;
    if (subtitlesAss) {
      subsFile = path.join(dir, 'subs.ass');
      await writeFile(subsFile, subtitlesAss, 'utf8');
    }
    await run('ffmpeg', buildRenderArgs({ input, output, kind, music, lineFiles, color, pace, durationS, fontFile, subsFile, overlays }));
    return output;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
