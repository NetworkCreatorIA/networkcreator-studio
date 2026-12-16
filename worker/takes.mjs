// Pega las tomas de un vídeo hablando en un solo clip vertical (1080x1920,
// 30 fps, AAC 48 kHz). Cada toma va de su tramo bueno (trimWindow en
// lib/takes.ts) y el audio lleva un fundido mínimo en cada unión para que no
// haga «clic».

import { run, OUT_W, OUT_H } from './render.mjs';

const FADE_S = 0.04;

/** Argumentos de FFmpeg para pegar las tomas. Puro. parts: [{ file, start, end }] */
export function assembleArgs(parts, output) {
  if (!parts.length) throw new Error('sin tomas');
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  const graph = [];
  const pairs = [];
  parts.forEach((p, i) => {
    const len = +(p.end - p.start).toFixed(3);
    if (!(len > 0)) throw new Error(`toma ${i + 1} sin duración`);
    // -ss/-t antes de la entrada: solo se lee el tramo que se usa.
    args.push('-ss', String(+p.start.toFixed(3)), '-t', String(len), '-i', p.file);
    graph.push(
      `[${i}:v]setpts=PTS-STARTPTS,scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase,crop=${OUT_W}:${OUT_H},fps=30,setsar=1,format=yuv420p[v${i}]`,
      `[${i}:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,` +
        `afade=t=in:d=${FADE_S},afade=t=out:st=${Math.max(0, len - FADE_S).toFixed(3)}:d=${FADE_S}[a${i}]`
    );
    pairs.push(`[v${i}][a${i}]`);
  });
  graph.push(`${pairs.join('')}concat=n=${parts.length}:v=1:a=1[v][a]`);
  args.push(
    '-filter_complex', graph.join(';'),
    '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-profile:v', 'high',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart',
    output
  );
  return args;
}

export async function assembleTakes(parts, output) {
  await run('ffmpeg', assembleArgs(parts, output));
  return output;
}
