// Pega las tomas de un vídeo hablando en un solo clip vertical (1080x1920,
// 30 fps, AAC 48 kHz). Cada toma va de su tramo bueno (trimWindow en
// lib/takes.ts) y el audio lleva un fundido mínimo en cada unión para que no
// haga «clic».

import { run, OUT_W, OUT_H } from './render.mjs';

const FADE_S = 0.04;

/**
 * Argumentos de FFmpeg para pegar las tomas. Puro. parts: [{ file, start, end }]
 * audio=false (clips de fondo): solo imagen, su sonido no se usa nunca.
 */
export function assembleArgs(parts, output, { audio = true } = {}) {
  if (!parts.length) throw new Error('sin tomas');
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  const graph = [];
  const pairs = [];
  parts.forEach((p, i) => {
    const len = +(p.end - p.start).toFixed(3);
    if (!(len > 0)) throw new Error(`toma ${i + 1} sin duración`);
    // -ss/-t antes de la entrada: solo se lee el tramo que se usa.
    args.push('-ss', String(+p.start.toFixed(3)), '-t', String(len), '-i', p.file);
    graph.push(`[${i}:v]${VNORM}[v${i}]`);
    if (audio) {
      graph.push(
        `[${i}:a]asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,` +
          `afade=t=in:d=${FADE_S},afade=t=out:st=${Math.max(0, len - FADE_S).toFixed(3)}:d=${FADE_S}[a${i}]`
      );
    }
    pairs.push(audio ? `[v${i}][a${i}]` : `[v${i}]`);
  });
  graph.push(`${pairs.join('')}concat=n=${parts.length}:v=1:a=${audio ? 1 : 0}${audio ? '[v][a]' : '[v]'}`);
  args.push('-filter_complex', graph.join(';'), '-map', '[v]');
  if (audio) args.push('-map', '[a]');
  args.push(...VENC);
  if (audio) args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
  else args.push('-an');
  args.push('-movflags', '+faststart', output);
  return args;
}

const VNORM = `setpts=PTS-STARTPTS,scale=${OUT_W}:${OUT_H}:force_original_aspect_ratio=increase,crop=${OUT_W}:${OUT_H},fps=30,setsar=1,format=yuv420p`;
const VENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-profile:v', 'high'];

/** Tramo central de un clip de fondo (para el vídeo base del proyecto). Puro. */
export function middleWindow(durationS, maxS = 4) {
  const d = Math.max(0, Number(durationS) || 0);
  const len = Math.min(d, maxS);
  const start = +((d - len) / 2).toFixed(3);
  return { start, end: +(start + len).toFixed(3) };
}

// ---- Clips de fondo mezclados: cada variante, un montaje distinto ----------

// Generador pequeño y estable (cada variante, siempre igual).
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0x100000000;
  };
}

// Transiciones: sobre todo cortes secos; a veces una suave. [nombre xfade, duración]
const TRANSITIONS = [['cut', 0], ['cut', 0], ['cut', 0], ['fade', 0.3], ['smoothleft', 0.3], ['zoomin', 0.3], ['fadewhite', 0.2], ['hblur', 0.3]];
/** Transición pedida por un patrón del radar → la de FFmpeg con su duración («negro»: 0,5 s a negro). */
export const PATTERN_TRANSITIONS = {
  corte: ['cut', 0], fundido: ['fade', 0.3], deslizar: ['smoothleft', 0.3], zoom: ['zoomin', 0.3],
  destello: ['fadewhite', 0.2], desenfoque: ['hblur', 0.3], negro: ['fadeblack', 0.5],
};

/**
 * Montaje de una variante a partir de las tomas. Puro.
 *   takes: [{ id, durationS }] (las que van)
 *   h: número de la variante; targetS: lo que debe durar más o menos
 * Unas variantes usan una sola toma (cada una, otra distinta: «versiones») y
 * otras mezclan de 2 a 4 tomas en distinto orden.
 * Devuelve { mode, segments: [{ id, start, len }], transitions: [[nombre, dur]] }.
 */
export function planCutList({ takes, h = 0, targetS = 8, firstCutS = null, cutEveryS = null, transition = null, cutAtS = null }) {
  const usable = takes.filter((t) => t.durationS > 0.8);
  if (!usable.length) throw new Error('sin tomas que usar');
  const r = rng(h * 2246822519 + 3);
  const target = Math.max(4, Math.min(20, targetS));
  // Audio en tendencia con compases: un corte seco en cada compás (y el golpe, siempre),
  // para que al añadir el audio en Instagram todo quede cuadrado.
  const beats = beatSegments({ usable, r, target, cutAtS, drop: Number(firstCutS) });
  if (beats) return beats;
  // Audio en tendencia: el cambio de escena fuerte (corte seco) cae donde va su golpe.
  const drop = Number(firstCutS);
  const dropOk = Number.isFinite(drop) && drop >= 1 && drop <= target - 1.2 &&
    usable.filter((t) => t.durationS >= 1.2).length >= 2 && usable.some((t) => t.durationS >= drop);
  const every = Number(cutEveryS) >= 0.4 ? Number(cutEveryS) : null;
  const pref = PATTERN_TRANSITIONS[transition] ?? null;
  const single = !dropOk && !(every && usable.length > 1) && (usable.length === 1 || r() < 0.3);
  if (single) {
    const t = usable[(h >>> 4) % usable.length];
    const len = Math.min(t.durationS, target + 1);
    const start = +((t.durationS - len) * r() * 0.6).toFixed(3);
    return { mode: 'single', segments: [{ id: t.id, start, len: +len.toFixed(3) }], transitions: [] };
  }
  const order = [...usable];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  // Con ritmo de patrón (un corte cada «every» s), las tomas se repiten desde otro segundo si hacen falta.
  const k = every ? Math.max(2, Math.min(30, Math.round(target / every))) : Math.min(order.length, 2 + Math.floor(r() * 3));
  const per = every ?? Math.max(1.6, Math.min(4, target / k));
  if (every) while (order.length < k) order.push(order[order.length % usable.length]);
  if (dropOk) {
    // La primera toma (una que llegue) dura justo hasta el golpe y entra la siguiente en seco.
    const first = order.findIndex((t) => t.durationS >= drop);
    order.unshift(...order.splice(first, 1));
  }
  const segments = order.slice(0, k).map((t, i) => {
    const len = dropOk && i === 0 ? drop : Math.min(t.durationS, per);
    return { id: t.id, start: +((t.durationS - len) * r()).toFixed(3), len: +len.toFixed(3) };
  });
  // Transición del patrón: en el primer cambio (el de la estructura «clip → 0,5 s a negro → montaje»);
  // con ritmo rápido, el resto en seco al beat. El golpe del audio en tendencia va siempre en seco.
  const transitions = segments.slice(1).map((_, i) => {
    if (dropOk && i === 0) return ['cut', 0];
    if (pref && i === (dropOk ? 1 : 0)) return pref;
    if (every) return ['cut', 0];
    return TRANSITIONS[Math.floor(r() * TRANSITIONS.length) % TRANSITIONS.length];
  });
  return { mode: 'mix', segments, transitions, ...(dropOk ? { dropCutS: +drop.toFixed(3) } : {}) };
}

/**
 * Tramos entre compases (segundos del montaje): cada uno de una toma que llegue, en orden
 * barajado; todos los cambios en seco para no mover los tiempos. null si no hay con qué.
 */
function beatSegments({ usable, r, target, cutAtS, drop }) {
  if (!Array.isArray(cutAtS) || usable.length < 2) return null;
  const pts = [...new Set([...cutAtS, ...(Number.isFinite(drop) ? [drop] : [])].map((x) => +Number(x).toFixed(3)))]
    .filter((x) => x >= 0.8 && x <= target - 0.8)
    .sort((a, b) => a - b);
  if (!pts.length) return null;
  const order = [...usable];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const bounds = [0, ...pts, target];
  const segments = [];
  const kept = [];
  let k = 0;
  let from = 0;
  for (let i = 1; i < bounds.length; i++) {
    const len = +(bounds[i] - from).toFixed(3);
    // Una toma distinta de la anterior que dure lo bastante; si ninguna, el compás se salta.
    const pick = [...order.slice(k % order.length), ...order.slice(0, k % order.length)]
      .find((t) => t.durationS >= len && t.id !== segments[segments.length - 1]?.id);
    if (!pick) { if (i === bounds.length - 1 && segments.length) segments[segments.length - 1].len = +(segments[segments.length - 1].len + len).toFixed(3); continue; }
    segments.push({ id: pick.id, start: +((pick.durationS - len) * r()).toFixed(3), len });
    if (i < bounds.length - 1) kept.push(bounds[i]);
    from = bounds[i];
    k = order.indexOf(pick) + 1;
  }
  if (segments.length < 2) return null;
  const cutsAt = kept.slice(0, segments.length - 1);
  return {
    mode: 'mix', segments, transitions: segments.slice(1).map(() => ['cut', 0]),
    beatCutsS: cutsAt,
    ...(Number.isFinite(drop) && cutsAt.some((c) => Math.abs(c - drop) < 0.01) ? { dropCutS: +drop.toFixed(3) } : {}),
  };
}

/**
 * FFmpeg para el montaje de una variante (solo imagen). Puro.
 *   segments: [{ file, start, len }]; transitions: [[nombre, dur]] entre ellos
 * Devuelve { args, cuts } — cuts: segundos de cada transición suave (para el sonido).
 */
export function sequenceArgs(segments, transitions, output) {
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  const graph = [];
  segments.forEach((sg, i) => {
    args.push('-ss', String(+sg.start.toFixed(3)), '-t', String(+sg.len.toFixed(3)), '-i', sg.file);
    graph.push(`[${i}:v]${VNORM}[v${i}]`);
  });
  let acc = 'v0';
  let total = segments[0].len;
  const cuts = [];
  for (let j = 1; j < segments.length; j++) {
    const [name, d0] = transitions[j - 1] ?? ['cut', 0];
    const d = Math.min(d0, segments[j].len / 3, segments[j - 1].len / 3);
    const next = `x${j}`;
    if (name === 'cut' || !(d > 0)) {
      graph.push(`[${acc}][v${j}]concat=n=2:v=1:a=0[${next}]`);
      total += segments[j].len;
    } else {
      const offset = +(total - d).toFixed(3);
      graph.push(`[${acc}][v${j}]xfade=transition=${name}:duration=${d.toFixed(3)}:offset=${offset}[${next}]`);
      cuts.push(+(offset + d / 2).toFixed(3));
      total += segments[j].len - d;
    }
    acc = next;
  }
  // xfade puede cambiar el formato de píxel: se deja en el que acepta el encoder.
  graph.push(`[${acc}]format=yuv420p[out]`);
  args.push('-filter_complex', graph.join(';'), '-map', '[out]', ...VENC, '-an', '-movflags', '+faststart', output);
  return { args, cuts, durationS: +total.toFixed(3) };
}

export async function buildSequence(segments, transitions, output) {
  const { args, cuts, durationS } = sequenceArgs(segments, transitions, output);
  await run('ffmpeg', args);
  return { output, cuts, durationS };
}

export async function assembleTakes(parts, output, opts) {
  await run('ffmpeg', assembleArgs(parts, output, opts));
  return output;
}
