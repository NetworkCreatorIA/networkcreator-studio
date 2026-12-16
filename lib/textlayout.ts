// Cómo se colocan los textos en el vídeo: líneas, tamaños y alturas.
//
// Lo usan los dos lados, para que no se separen nunca:
// - el worker (worker/style.mjs), que lo convierte en el .ass que pinta FFmpeg;
// - la vista previa del editor (app/proyectos/[id]/TextPreview.tsx).
// Puro y sin dependencias (el worker lo carga tal cual con Node).
//
// Reglas de "Mi estilo" (títulos y ganchos de texto):
// - cortes por sentido (la frase trae los saltos de línea), nunca de borde a borde;
// - jerarquía: lo clave grande y el resto pequeño, nunca todo al mismo tamaño;
// - sin caja maciza.

export const OUT_W = 1080;
export const OUT_H = 1920;
export const SAFE_TOP = 220;
export const MAX_TEXT_W = 900;

/**
 * Maquetaciones:
 * - bloque: texto pequeño + la palabra clave enorme debajo de su parte.
 * - titular (formato A): tres niveles; frase pequeña, palabra de enlace en
 *   cursiva fina y la palabra clave enorme.
 * - palabra: como bloque, pero las palabras aparecen una a una.
 * - franja (formato B): el vídeo baja y arriba queda una franja negra con el
 *   título en 2 líneas, fijo todo el vídeo.
 * - serif: frase en serif con la palabra clave en cursiva.
 */
export const LAYOUT_KEYS = ['bloque', 'titular', 'palabra', 'franja', 'serif'] as const;
export type LayoutKey = (typeof LAYOUT_KEYS)[number];

/** Vídeos antiguos con la "caja" (retirada): pasan a la franja. */
export function normalizeLayout(x: unknown): LayoutKey {
  if (x === 'caja') return 'franja';
  return (LAYOUT_KEYS as readonly unknown[]).includes(x) ? (x as LayoutKey) : 'bloque';
}

/** Formato B: alto de la franja negra y centro del título dentro de ella. */
export const BAND_H = 400;
export const BAND_TEXT_Y = 300;

const STOP = new Set(
  ('que de la el en y a los las se del por un una con no es lo para como mas más pero sus le ya o este esta ' +
    'si porque muy sin sobre también me hasta hay donde quien desde todo nos durante todos uno les ni contra ' +
    'otros ese eso ante ellos e esto mí antes algunos qué unos yo otro otras otra él tanto esa estos mucho ' +
    'quienes nada muchos cual poco ella estar estas algunas algo nosotros mi mis tú te ti tu tus ellas ' +
    'cuando entonces también vale bueno pues tengo tiene tienes hacer hace estoy estás está están era eres ' +
    'puedes puede cosas cosa vamos voy vas ser sido había haber decir dice digo creo sabes')
    .split(' ')
);
export const bare = (w: string) => w.toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]/gu, '');
export const isStopWord = (w: string) => STOP.has(bare(w));

/** Palabras en mayúsculas sostenidas → minúsculas (nada de texto gritado). */
export const noShout = (t: string) => t.replace(/\p{Lu}{4,}/gu, (w) => w.toLocaleLowerCase('es'));

/**
 * Frase → palabras y dónde empieza cada línea marcada a mano (corte por
 * sentido). El corte llega como salto de línea o como " / ". Sin llaves ni
 * barras invertidas: van a un .ass.
 */
export function phraseWords(text: string): { words: string[]; breaks: number[] } {
  const t = String(text ?? '').replace(/[{}\\]/g, '').replace(/\s+\/\s+/g, '\n');
  const words: string[] = [];
  const breaks: number[] = [];
  for (const seg of t.split(/\n+/)) {
    const ws = noShout(seg.replace(/\s+/g, ' ').trim()).split(' ').filter(Boolean);
    if (!ws.length) continue;
    if (words.length) breaks.push(words.length);
    words.push(...ws);
  }
  return { words, breaks };
}

/** Palabra clave de un texto: la más larga con significado (≥ 4 letras). */
export function pickKeyword(words: string[]): number {
  let best = -1;
  let bestLen = 3;
  words.forEach((w, i) => {
    const b = bare(w);
    if (STOP.has(b)) return;
    if (b.length > bestLen) {
      best = i;
      bestLen = b.length;
    }
  });
  return best;
}

/** Índice de la palabra clave indicada (o la elegida a mano si no aparece). */
export function keywordIndex(words: string[], keyword?: string | null): number {
  const k = bare(keyword ?? '');
  if (k) {
    const i = words.findIndex((w) => bare(w) === k);
    if (i >= 0) return i;
    const j = words.findIndex((w) => bare(w).startsWith(k) || (k.length >= 4 && bare(w).includes(k)));
    if (j >= 0) return j;
  }
  return pickKeyword(words);
}

/**
 * Parte en líneas de ~maxChars sin cortar palabras. breaks: índices (en la
 * frase entera; offset = índice de words[0]) donde empieza una línea sí o sí.
 */
export function wrapWords(words: string[], maxChars: number, maxLines = 4, breaks: number[] = [], offset = 0): string[][] {
  const lines: string[][] = [];
  let cur: string[] = [];
  words.forEach((w, i) => {
    const len = cur.join(' ').length;
    if (cur.length && (breaks.includes(offset + i) || len + 1 + w.length > maxChars)) {
      lines.push(cur);
      cur = [];
    }
    cur.push(w);
  });
  if (cur.length) lines.push(cur);
  if (lines.length > maxLines) {
    const head = lines.slice(0, maxLines - 1);
    head.push(lines.slice(maxLines - 1).flat());
    return head;
  }
  return lines;
}

/** Ancho de las mayúsculas respecto a las minúsculas: el texto sans va siempre en mayúsculas. */
export const CAPS_W = 0.85;

/** Tamaño de la palabra grande para que no pase de 900 px (Montserrat ExtraBold en mayúsculas ≈ 0,8 em por letra). */
export function bigSize(word: string, max = 160, min = 96): number {
  const n = Math.max(1, [...String(word)].length);
  return Math.max(min, Math.min(max, Math.floor(MAX_TEXT_W / (n * 0.8))));
}

export type Part = { text: string; key: boolean };
/**
 * Una línea de texto. y = centro de la línea. size = tamaño en el .ass (la
 * palabra grande, sin compensar la letra elegida). word = índice de su primera palabra.
 *   small: Inter 600 · link: Inter 400 cursiva · big: letra de titular en el acento
 *   serif: Instrument Serif · band: Inter 600 dentro de la franja negra
 */
export type Line = { y: number; size: number; lh: number; kind: 'small' | 'link' | 'big' | 'serif' | 'band' | 'list'; parts: Part[]; word: number };

/** Lista (formato frase sobre clip): a partir de 3 líneas marcadas, hasta 10. */
export const LIST_MIN_LINES = 3;
export const MAX_LINES = 10;
/** Zona donde puede ir una lista (por encima de la interfaz de abajo, lejos del borde de arriba). */
const LIST_TOP = 380;
const LIST_BOTTOM = 1300;
const SAFE_BOTTOM = OUT_H - 380;

/** ¿La frase es una lista? (3 líneas marcadas o más: manda sobre la maquetación, también sobre la franja). */
export function isList(text: string): boolean {
  return phraseWords(text).breaks.length + 1 >= LIST_MIN_LINES;
}

/** Maquetación que de verdad se pinta (una lista se pinta como lista). */
export function effectiveLayout(text: string, layout: unknown): LayoutKey | 'lista' {
  return isList(text) ? 'lista' : normalizeLayout(layout);
}

/** Segundos que se tarda en leer una frase (≈ 3 palabras por segundo). */
export function readingSeconds(text: string): number {
  return phraseWords(text).words.length / 3;
}

/**
 * Líneas del texto de un clip de fondo, o del gancho de un vídeo hablando.
 * anchorY: centro del bloque (o, con top, su borde de arriba). La franja va
 * siempre en su sitio, arriba.
 */
export function layoutText(opts: {
  text: string; keyword?: string | null; layout: LayoutKey; anchorY: number; top?: boolean; scale?: number;
}): Line[] {
  const { anchorY, top = false, scale = 1 } = opts;
  const layout = normalizeLayout(opts.layout);
  const { words, breaks } = phraseWords(opts.text);
  if (!words.length) return [];
  const k = keywordIndex(words, opts.keyword);
  // Nunca bajo la interfaz de Instagram (arriba ni abajo), por largo que sea el texto.
  const place = (h: number) => {
    const y0 = Math.round(top ? anchorY : anchorY - h / 2);
    return Math.max(SAFE_TOP, Math.min(y0, SAFE_BOTTOM - h));
  };
  const out: Line[] = [];
  const parts = (from: number, ws: string[]): Part[] => ws.map((w, j) => ({ text: w, key: from + j === k }));

  // Varias líneas iguales una debajo de otra.
  const stack = (lines: string[][], from: number, y: number, size: number, lh: number, kind: Line['kind']) => {
    let i = from;
    for (const line of lines) {
      out.push({ y: y + lh / 2, size, lh, kind, parts: parts(i, line), word: i });
      i += line.length;
      y += lh;
    }
    return y;
  };

  // Lista: una idea por línea, Inter 600 sin caja; la última línea remata en el
  // color de acento. Aparece fija desde el primer fotograma.
  if (isList(opts.text)) {
    // Una idea por línea: en mayúsculas no se parte, se baja la letra (mínimo 44).
    const lines = wrapWords(words, 30, MAX_LINES, breaks);
    const longest = Math.max(...lines.map((l) => l.join(' ').length));
    const size = Math.max(MIN_TEXT, Math.min(Math.round((lines.length > 7 ? 46 : 54) * scale), Math.floor(MAX_TEXT_W / (longest * 0.72))));
    const lh = Math.round(size * 1.3);
    const h = lines.length * lh;
    let y = Math.round(top ? anchorY : anchorY - h / 2);
    y = Math.max(top ? SAFE_TOP : LIST_TOP, Math.min(y, (top ? SAFE_BOTTOM : LIST_BOTTOM) - h));
    let i = 0;
    lines.forEach((line, li) => {
      const last = li === lines.length - 1;
      out.push({ y: y + lh / 2, size, lh, kind: 'list', parts: line.map((w) => ({ text: w, key: last })), word: i });
      i += line.length;
      y += lh;
    });
    return out;
  }

  if (layout === 'franja') {
    const lines0 = wrapWords(words, Math.round(30 * CAPS_W), 3, breaks);
    const size = lines0.length > 2 ? 44 : 50;
    const lh = Math.round(size * 1.28);
    stack(lines0, 0, Math.round(BAND_TEXT_Y - (lines0.length * lh) / 2), size, lh, 'band');
    return out;
  }

  if (layout === 'serif') {
    const len = words.join(' ').length;
    const size = Math.round(Math.min(132, Math.max(100, 2600 / Math.max(18, len))) * scale);
    const lines = wrapWords(words, Math.round(17 / scale), 5, breaks);
    const lh = Math.round(size * 0.98);
    stack(lines, 0, place(lines.length * lh), size, lh, 'serif');
    return out;
  }

  if (layout === 'titular' && k >= 0) {
    // Formato A: frase pequeña + palabra de enlace en cursiva + palabra enorme.
    const link = k >= 1 && isStopWord(words[k - 1]) ? k - 1 : -1;
    const small = Math.max(MIN_TEXT, Math.round(54 * scale));
    const lhS = Math.round(small * 1.2);
    const linkSize = Math.max(MIN_TEXT, Math.round(66 * scale));
    const lhL = Math.round(linkSize * 1.15);
    const big = Math.round(bigSize(words[k], 200 * scale, 120 * scale));
    const gap = 6;
    const beforeEnd = link >= 0 ? link : k;
    const bl = wrapWords(words.slice(0, beforeEnd), Math.round(24 * CAPS_W), 2, breaks, 0);
    const al = wrapWords(words.slice(k + 1), Math.round(24 * CAPS_W), 2, breaks, k + 1);
    const h = bl.length * lhS + (link >= 0 ? lhL : 0) + gap + big + gap + al.length * lhS;
    let y = stack(bl, 0, place(h), small, lhS, 'small');
    if (link >= 0) {
      out.push({ y: y + lhL / 2, size: linkSize, lh: lhL, kind: 'link', parts: parts(link, [words[link]]), word: link });
      y += lhL;
    }
    y += gap;
    out.push({ y: y + big / 2, size: big, lh: big, kind: 'big', parts: parts(k, [words[k]]), word: k });
    y += big + gap;
    stack(al, k + 1, y, small, lhS, 'small');
    return out;
  }

  // bloque / palabra (y titular sin palabra clave).
  const small = Math.max(MIN_TEXT, Math.round(76 * scale));
  const big = Math.round(bigSize(k >= 0 ? words[k] : '', 210 * scale, 120 * scale));
  const bl = wrapWords(k >= 0 ? words.slice(0, k) : words, Math.round(22 * CAPS_W), 3, breaks, 0);
  const al = wrapWords(k >= 0 ? words.slice(k + 1) : [], Math.round(22 * CAPS_W), 2, breaks, k + 1);
  const lh = Math.round(small * 1.18);
  const gap = 8;
  const h = bl.length * lh + (k >= 0 ? big + gap * 2 : 0) + al.length * lh;
  let y = stack(bl, 0, place(h), small, lh, 'small');
  if (k >= 0) {
    y += gap;
    out.push({ y: y + big / 2, size: big, lh: big, kind: 'big', parts: parts(k, [words[k]]), word: k });
    y += big + gap;
  }
  stack(al, k + 1, y, small, lh, 'small');
  return out;
}

/** Ningún texto baja de 44 px en 1080×1920 (guía de tipografías, regla 5). */
export const MIN_TEXT = 44;

/** Subtítulos de los vídeos hablando: a la altura del pecho (más abajo si el vídeo lleva franja). */
export const SUB_Y = 1060;
export const SUB_Y_BAND = 1330;
export const SUB_SIZE = 58;
