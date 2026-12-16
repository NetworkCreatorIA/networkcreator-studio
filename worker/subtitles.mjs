// Subtítulos de los vídeos hablando: transcribe con whisper.cpp (local, sin
// coste por minuto) y genera un .ass con frases cortas y la palabra que se
// está diciendo resaltada, al estilo de los Reels.
//
// Variables: STUDIO_WHISPER_BIN (por defecto "whisper-cli"),
// STUDIO_WHISPER_MODEL (ruta a ggml-*.bin; en producción "small" o "medium").

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { run, OUT_W, OUT_H } from './render.mjs';
// Misma agrupación que el editor de subtítulos de la app.
import { chunkWords } from '../lib/transcript.ts';

export { chunkWords };

export const SUB_STYLES = {
  // Colores ASS: &HAABBGGRR
  clasico: { text: '&H00FFFFFF', active: null },
  amarillo: { text: '&H00FFFFFF', active: '&H004DE1FF' }, // #FFE14D
  marca: { text: '&H00FFFFFF', active: '&H00FFD08F' }, // #8fd0ff
};

/**
 * Nombre con el que libass encuentra la fuente de los subtítulos. Cambia según
 * la versión de Inter ("Inter ExtraBold" / "Inter Extra Bold"), así que se lee
 * del propio fichero. Si no se puede, se usa el de siempre.
 */
export async function detectSubFont(fontFile) {
  try {
    const { out } = await run('fc-scan', ['--format', '%{fullname[0]}', fontFile]);
    return out.trim() || 'Inter ExtraBold';
  } catch {
    return 'Inter ExtraBold';
  }
}

/** Transcribe el audio del vídeo. Devuelve { language, words: [{ start, end, text }] } en segundos. */
export async function transcribe(input, opts = {}) {
  const bin = opts.bin || process.env.STUDIO_WHISPER_BIN || 'whisper-cli';
  const model = opts.model || process.env.STUDIO_WHISPER_MODEL;
  if (!model) throw new Error('Falta STUDIO_WHISPER_MODEL');
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-stt-'));
  try {
    const wav = path.join(dir, 'a.wav');
    await run('ffmpeg', ['-v', 'error', '-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav]);
    const base = path.join(dir, 'out');
    await run(bin, [
      '-m', model, '-f', wav, '-l', opts.language || 'auto',
      '-ml', '1', '-sow', // un segmento por palabra, con su tiempo
      '-oj', '-of', base, '-np', '-t', String(Math.min(8, availableParallelism())),
    ]);
    const json = JSON.parse(await readFile(base + '.json', 'utf8'));
    return { language: json.result?.language ?? null, words: parseWhisperWords(json) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** JSON de whisper-cli (-ml 1 -sow -oj) → palabras con tiempos en segundos. */
export function parseWhisperWords(json) {
  const words = [];
  for (const seg of json.transcription ?? []) {
    const text = String(seg.text ?? '').trim();
    if (!text || /^\[.*\]$/.test(text) || /^\(.*\)$/.test(text)) continue; // vacío, [Música], (risas)…
    const { from, to } = seg.offsets;
    const start = from / 1000;
    const end = (to > from ? to : from + 50) / 1000;
    // Puntuación suelta: se pega a la palabra anterior.
    if (/^[.,;:!?¡¿…]+$/.test(text) && words.length) {
      words[words.length - 1].text += text;
      words[words.length - 1].end = end;
      continue;
    }
    words.push({ start, end, text });
  }
  return words;
}

const assTime = (s) => {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const sec = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};

// El texto del usuario nunca debe poder meter etiquetas ASS.
const assText = (t) => String(t).replace(/[{}]/g, '').replace(/\\/g, '/').replace(/\s+/g, ' ').trim();

/** Fichero .ass completo (1080x1920). Puro. */
export function buildAss(chunks, { style = 'clasico', font = process.env.STUDIO_SUB_FONT || 'Inter ExtraBold' } = {}) {
  const st = SUB_STYLES[style];
  if (!st) throw new Error(`estilo de subtítulos inválido: ${style}`);
  // A la altura del pecho (franja 1260-1520 px), lejos de la cara y por encima
  // de la interfaz de Instagram; un poco más de margen a la derecha (botones).
  const marginV = 460;
  const head = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${OUT_W}`,
    `PlayResY: ${OUT_H}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Sub,${font},84,${st.text},${st.text},&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,6,2,2,80,150,${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const events = [];
  for (const c of chunks) {
    const texts = c.words.map((w) => assText(w.text));
    if (!st.active) {
      events.push(`Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Sub,,0,0,0,,${texts.join(' ')}`);
      continue;
    }
    // Una línea por palabra: la que suena va resaltada.
    c.words.forEach((w, i) => {
      const start = i === 0 ? c.start : w.start;
      const end = i === c.words.length - 1 ? c.end : c.words[i + 1].start;
      if (end <= start) return;
      const line = texts.map((t, j) => (j === i ? `{\\c${st.active}}${t}{\\c${st.text}}` : t)).join(' ');
      events.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Sub,,0,0,0,,${line}`);
    });
  }
  return head.concat(events).join('\n') + '\n';
}
