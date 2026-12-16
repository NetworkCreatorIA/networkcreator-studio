// Estilo del texto que el usuario puede tocar: color de la palabra destacada
// (acento) y color del resto del texto (tinta). Los mismos valores están en
// worker/style.mjs (lo comprueba lib/look.test.ts).
//
// Además, una copia pura de cómo coloca el worker el texto (palabra clave,
// líneas, tamaños) para la vista previa en el navegador.

export const ACCENT_HEX = {
  amarillo: '#FCEB0D',
  dorado: '#F0D459',
  arena: '#D39F6C',
  blanco: '#FFFFFF',
  rosa: '#FF7AB6',
  verde: '#7CF29A',
  azul: '#8FD0FF',
  violeta: '#9D7BFF',
} as const;
export type AccentKey = keyof typeof ACCENT_HEX;
export const ACCENT_KEYS = Object.keys(ACCENT_HEX) as AccentKey[];

export const INK_HEX = { blanco: '#FFFFFF', crema: '#F6EEDC', negro: '#111111' } as const;
export type InkKey = keyof typeof INK_HEX;
export const INK_KEYS = Object.keys(INK_HEX) as InkKey[];

/** Letra de los titulares (worker/style.mjs DISPLAY_FONTS). k: ver allí. */
export const FONT_K = { gruesa: 1, impacto: 1.25, limpia: 0.88, elegante: 1 } as const;
export type FontKey = keyof typeof FONT_K;
export const FONT_KEYS = Object.keys(FONT_K) as FontKey[];
export const POSITION_KEYS = ['arriba', 'centro', 'abajo'] as const;
export type PositionKey = (typeof POSITION_KEYS)[number];

export const isFont = (x: unknown): x is FontKey => typeof x === 'string' && Object.hasOwn(FONT_K, x);
export const isPosition = (x: unknown): x is PositionKey => typeof x === 'string' && (POSITION_KEYS as readonly string[]).includes(x);

export const isAccent = (x: unknown): x is AccentKey => typeof x === 'string' && Object.hasOwn(ACCENT_HEX, x);
export const isInk = (x: unknown): x is InkKey => typeof x === 'string' && Object.hasOwn(INK_HEX, x);

/** "Mi estilo": se guarda en el perfil y se aplica a los proyectos nuevos. */
export type MyStyle = { accent?: AccentKey; ink?: InkKey; font?: FontKey; position?: PositionKey };
export function parseStyle(x: unknown): MyStyle {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return {
    ...(isAccent(o.accent) ? { accent: o.accent } : {}),
    ...(isInk(o.ink) ? { ink: o.ink } : {}),
    ...(isFont(o.font) ? { font: o.font } : {}),
    ...(isPosition(o.position) ? { position: o.position } : {}),
  };
}

export const MAX_PHRASE = 70;
/** Limpia una frase escrita por el usuario (sin llaves ni barras: van a un .ass). */
export function cleanPhrase(raw: string): string {
  return String(raw ?? '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_PHRASE);
}

// ---------------------------------------------------------------------------
// Colocación (igual que worker/style.mjs)
// ---------------------------------------------------------------------------

export const OUT_W = 1080;
export const OUT_H = 1920;
export const ANCHOR_Y = { arriba: 400, centro: 860, abajo: 1220 } as const;
/** Gancho de los vídeos hablando: arriba, al 80 %. */
export const HOOK_TOP = 230;

const STOP = new Set(
  ('que de la el en y a los las se del por un una con no es lo para como mas más pero sus le ya o este esta ' +
    'si porque muy sin sobre también me hasta hay donde quien desde todo nos durante todos uno les ni contra ' +
    'otros ese eso ante ellos e esto mí antes algunos qué unos yo otro otras otra él tanto esa estos mucho ' +
    'quienes nada muchos cual poco ella estar estas algunas algo nosotros mi mis tú te ti tu tus ellas ' +
    'cuando entonces también vale bueno pues tengo tiene tienes hacer hace estoy estás está están era eres ' +
    'puedes puede cosas cosa vamos voy vas ser sido había haber decir dice digo creo sabes')
    .split(' ')
);
const bare = (w: string) => w.toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]/gu, '');
export const noShout = (t: string) => t.replace(/\p{Lu}{4,}/gu, (w) => w.toLocaleLowerCase('es'));
export const splitWords = (t: string) => noShout(cleanPhrase(t)).split(' ').filter(Boolean);

export function pickKeyword(words: string[]) {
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

export function keywordIndex(words: string[], keyword?: string | null) {
  const k = bare(keyword ?? '');
  if (k) {
    const i = words.findIndex((w) => bare(w) === k);
    if (i >= 0) return i;
    const j = words.findIndex((w) => bare(w).startsWith(k) || (k.length >= 4 && bare(w).includes(k)));
    if (j >= 0) return j;
  }
  return pickKeyword(words);
}

export function wrapWords(words: string[], maxChars: number, maxLines = 4): string[][] {
  const lines: string[][] = [];
  let cur: string[] = [];
  for (const w of words) {
    const len = cur.join(' ').length;
    if (cur.length && len + 1 + w.length > maxChars) {
      lines.push(cur);
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) lines.push(cur);
  if (lines.length > maxLines) {
    const head = lines.slice(0, maxLines - 1);
    head.push(lines.slice(maxLines - 1).flat());
    return head;
  }
  return lines;
}

export function bigSize(word: string, max = 160, min = 96) {
  const n = Math.max(1, [...String(word)].length);
  return Math.max(min, Math.min(max, Math.floor(900 / (n * 0.68))));
}

// ---------------------------------------------------------------------------
// Vista previa: las mismas líneas, tamaños y alturas que pinta el worker.
// ---------------------------------------------------------------------------

export const LAYOUT_KEYS = ['bloque', 'titular', 'palabra', 'caja', 'serif'] as const;
export type LayoutKey = (typeof LAYOUT_KEYS)[number];
export const SUB_Y = 1060;
export const SUB_SIZE = 58;

/** Maquetación final según la letra (igual que worker/style.mjs resolveLayout). */
export function resolveLayout(layout: LayoutKey, font?: FontKey | null): LayoutKey {
  if (font === 'elegante') return 'serif';
  if (font && layout === 'serif') return 'titular';
  return layout;
}

export type PreviewPart = { text: string; key: boolean };
/** size: tamaño del .ass sin compensar la letra (la vista previa aplica k). */
export type PreviewLine = { y: number; size: number; lh: number; font: 'small' | 'big' | 'serif' | 'box'; parts: PreviewPart[] };

/** Líneas del texto como las coloca worker/style.mjs (y = centro de la línea). */
export function previewLines(opts: {
  text: string; keyword?: string | null; layout: LayoutKey; anchorY: number; top?: boolean; scale?: number; font?: FontKey;
}): PreviewLine[] {
  const { layout, anchorY, top = false, scale = 1 } = opts;
  const fk = FONT_K[opts.font ?? 'gruesa'];
  const words = splitWords(opts.text);
  if (!words.length) return [];
  const k = keywordIndex(words, opts.keyword);
  const place = (h: number) => Math.round(top ? anchorY : anchorY - h / 2);
  const out: PreviewLine[] = [];
  let idx = 0;
  const mark = (line: string[]) => line.map((w) => ({ text: w, key: idx++ === k }));

  if (layout === 'bloque') {
    const small = Math.round(76 * scale);
    const big = Math.round(bigSize(k >= 0 ? words[k] : '', 210 * scale, 120 * scale));
    const bl = wrapWords(k >= 0 ? words.slice(0, k) : words, 22, 3);
    const al = wrapWords(k >= 0 ? words.slice(k + 1) : [], 22, 2);
    const lh = Math.round(small * 1.18);
    const gap = 8;
    const h = bl.length * lh + (k >= 0 ? big + gap * 2 : 0) + al.length * lh;
    let y = place(h);
    for (const line of bl) { out.push({ y: y + lh / 2, size: small, lh, font: 'small', parts: [{ text: line.join(' '), key: false }] }); y += lh; }
    if (k >= 0) { y += gap; out.push({ y: y + big / 2, size: big, lh: big, font: 'big', parts: [{ text: words[k], key: true }] }); y += big + gap; }
    for (const line of al) { out.push({ y: y + lh / 2, size: small, lh, font: 'small', parts: [{ text: line.join(' '), key: false }] }); y += lh; }
    return out;
  }
  const len = words.join(' ').length;
  if (layout === 'titular' || layout === 'palabra') {
    const size = Math.round(Math.min(124, Math.max(92, 2300 / Math.max(18, len))) * scale);
    const lines = wrapWords(words, Math.round(13 / scale), 4);
    const lh = Math.round(size * 1.1);
    let y = place(lines.length * lh);
    for (const line of lines) { out.push({ y: y + lh / 2, size, lh, font: 'big', parts: mark(line) }); y += lh; }
    return out;
  }
  if (layout === 'serif') {
    const size = Math.round(Math.min(132, Math.max(100, 2600 / Math.max(18, len))) * scale);
    const lines = wrapWords(words, Math.round(17 / scale), 5);
    const lh = Math.round(size * 0.98);
    let y = place(lines.length * lh);
    for (const line of lines) { out.push({ y: y + lh / 2, size, lh, font: 'serif', parts: mark(line) }); y += lh; }
    return out;
  }
  const size = Math.round(84 * scale);
  const lines = wrapWords(words, Math.round(17 / scale), 4);
  const lh = Math.round(size * fk * 1.6);
  let y = place(lines.length * lh);
  for (const line of lines) { out.push({ y: y + lh / 2, size, lh, font: 'box', parts: [{ text: line.join(' '), key: false }] }); y += lh; }
  return out;
}
