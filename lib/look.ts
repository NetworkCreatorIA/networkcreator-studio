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

/**
 * "Mi estilo": se guarda en el perfil y se aplica a los proyectos nuevos.
 * Sin posición: depende de cada clip (la elige el worker donde mejor se lee).
 */
export type MyStyle = { accent?: AccentKey; ink?: InkKey; font?: FontKey };
export function parseStyle(x: unknown): MyStyle {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return {
    ...(isAccent(o.accent) ? { accent: o.accent } : {}),
    ...(isInk(o.ink) ? { ink: o.ink } : {}),
    ...(isFont(o.font) ? { font: o.font } : {}),
  };
}

export const MAX_PHRASE = 220;
export const MAX_PHRASE_LINES = 10;
/**
 * Limpia una frase escrita por el usuario (sin llaves ni barras: van a un .ass).
 * Mantiene los saltos de línea (corte por sentido), sin líneas vacías.
 */
export function cleanPhrase(raw: string): string {
  return String(raw ?? '')
    .replace(/[{}\\]/g, '')
    .replace(/\s+\/\s+/g, '\n')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, MAX_PHRASE_LINES)
    .join('\n')
    .slice(0, MAX_PHRASE);
}

// ---------------------------------------------------------------------------
// Colocación: la misma que usa el worker (lib/textlayout.ts).
// ---------------------------------------------------------------------------

export {
  OUT_W, OUT_H, LAYOUT_KEYS, BAND_H, SUB_Y, SUB_Y_BAND, SUB_SIZE, normalizeLayout, layoutText, keywordIndex, pickKeyword,
  wrapWords, bigSize, noShout, phraseWords,
} from './textlayout.ts';
export type { LayoutKey, Line as PreviewLine } from './textlayout.ts';
import type { LayoutKey } from './textlayout.ts';
import { normalizeLayout } from './textlayout.ts';

export const ANCHOR_Y = { arriba: 400, centro: 860, abajo: 1220 } as const;
/** Gancho de los vídeos hablando: arriba, al 80 %. */
export const HOOK_TOP = 230;

/** Maquetación final según la letra (igual que worker/style.mjs resolveLayout). */
export function resolveLayout(layout: LayoutKey | 'caja', font?: FontKey | null): LayoutKey {
  if (font === 'elegante') return 'serif';
  const l = normalizeLayout(layout);
  if (font && l === 'serif') return 'titular';
  return l;
}
