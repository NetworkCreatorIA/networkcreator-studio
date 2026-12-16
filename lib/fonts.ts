// Juegos de letra de los vídeos (Mi estilo/Reglas-de-estilo.md, «Tipografía»).
// Lo usan el worker (worker/style.mjs, para el .ass) y la vista previa de la app.
// Todas son OFL (uso comercial libre): worker/fonts y public/fonts, con su OFL-*.txt.
//
// libass mide el tamaño por la altura total de la fuente (ascendente +
// descendente de Windows: win) y no por el "em" como el navegador. Cada letra
// lleva un factor para que el ojo de la letra quede como en Montserrat
// ExtraBold (k en la grande; s en la pequeña, la de enlace y la serif).
// En el navegador: font-size = tamaño del .ass × factor / win.

export type Face = {
  /** Familia para libass (fontconfig). */
  family: string;
  weight: number;
  italic?: boolean;
  /** Factor de tamaño respecto a la letra de base. */
  k: number;
  /** Altura win / em de la fuente que usa el worker. */
  win: number;
  /** Familia CSS de la vista previa (public/fonts, globals.css). */
  css: string;
};

export type FontSet = {
  /** Nombre que ve el usuario. */
  label: string;
  /** Titular y palabra grande. */
  big: Face;
  /** Texto pequeño, subtítulos, franja y listas (por defecto Inter 600). */
  small: Face;
  /** Palabra de enlace del formato A (por defecto Inter 400 cursiva). */
  link: Face;
  /** Letra de la maquetación serif (sus palabras clave, en cursiva). */
  serif: Face;
  serifKey: Face;
  /** La palabra grande va en mayúsculas. */
  caps?: boolean;
  /** Todo el texto en mayúsculas (cartel). */
  allCaps?: boolean;
  /** Fuerza la maquetación serif (la letra es la serif). */
  serifOnly?: boolean;
  /** En los vídeos hablando, los subtítulos salen palabra a palabra. */
  perWord?: boolean;
};

const INTER_SB: Face = { family: 'Inter', weight: 600, k: 1, win: 1.21, css: "'NC Inter', Inter, sans-serif" };
const INTER_LINK: Face = { family: 'Inter', weight: 400, italic: true, k: 1, win: 1.21, css: "'NC Inter', Inter, sans-serif" };
const MONT_XB: Face = { family: 'Montserrat', weight: 800, k: 1, win: 1.379, css: "'NC Montserrat', Montserrat, sans-serif" };
const ISERIF: Face = { family: 'Instrument Serif', weight: 400, k: 1, win: 1.3, css: "'NC Serif', 'Instrument Serif', serif" };
const ISERIF_I: Face = { ...ISERIF, italic: true };

const base = { small: INTER_SB, link: INTER_LINK, serif: ISERIF, serifKey: ISERIF_I };

export const FONT_SETS = {
  // Base de la guía: Inter SemiBold pequeño + Montserrat ExtraBold grande.
  gruesa: { label: 'Gruesa', ...base, big: MONT_XB },
  // Estilo 3 · «Mayúsculas con brillo»: Montserrat Black, la clave en mayúsculas.
  negra: {
    label: 'Negra', ...base, caps: true,
    big: { family: 'Montserrat', weight: 900, k: 1, win: 1.562, css: "'NC Montserrat', Montserrat, sans-serif" },
  },
  // Estilo 2 · «Palabra a palabra»: Poppins, redonda y amable.
  redonda: {
    label: 'Redonda', ...base, perWord: true,
    big: { family: 'Poppins', weight: 700, k: 1.24, win: 1.762, css: "'NC Poppins', Poppins, sans-serif" },
    small: { family: 'Poppins', weight: 600, k: 1.43, win: 1.762, css: "'NC Poppins', Poppins, sans-serif" },
  },
  // Estilo 4 · «Tres niveles»: Inter Display grande y enlace en serif cursiva.
  display: {
    label: 'Display', ...base,
    big: { family: 'Inter Display', weight: 700, k: 0.87, win: 1.21, css: "'NC Inter Display', 'Inter Display', Inter, sans-serif" },
    link: { ...ISERIF_I, k: 1.15 },
  },
  // Estilo 1 · «Limpio»: Instrument Sans pequeño (el «Classic» de Instagram) e Inter gruesa.
  limpia: {
    label: 'Limpia', ...base,
    big: { family: 'Inter', weight: 800, k: 0.88, win: 1.21, css: "'NC Inter', Inter, sans-serif" },
    small: { family: 'Instrument Sans', weight: 600, k: 1.18, win: 1.336, css: "'NC Instrument Sans', 'Instrument Sans', sans-serif" },
  },
  impacto: {
    label: 'Impacto', ...base,
    big: { family: 'Anton', weight: 400, k: 1.25, win: 1.733, css: "'NC Anton', Anton, sans-serif" },
  },
  // Cartel: frases de póster muy cortas, todo en mayúsculas (Bebas Neue).
  cartel: {
    label: 'Cartel', ...base, caps: true, allCaps: true,
    big: { family: 'Bebas Neue', weight: 400, k: 1.15, win: 1.3, css: "'NC Bebas', 'Bebas Neue', sans-serif" },
    small: { family: 'Bebas Neue', weight: 400, k: 1.6, win: 1.3, css: "'NC Bebas', 'Bebas Neue', sans-serif" },
  },
  // Serif fina tipo Edits (Instrument Serif; la clave en cursiva).
  elegante: { label: 'Elegante', ...base, big: MONT_XB, serifOnly: true },
  // Estilo 5 · «Editorial»: Playfair Display Medium y la clave en Bold Italic.
  editorial: {
    label: 'Editorial', ...base, big: MONT_XB, serifOnly: true,
    serif: { family: 'Playfair Display', weight: 500, k: 1.07, win: 1.41, css: "'NC Playfair', 'Playfair Display', serif" },
    serifKey: { family: 'Playfair Display', weight: 700, italic: true, k: 1.07, win: 1.41, css: "'NC Playfair', 'Playfair Display', serif" },
  },
} satisfies Record<string, FontSet>;

export type FontKey = keyof typeof FONT_SETS;
export const FONT_KEYS = Object.keys(FONT_SETS) as FontKey[];
export const isFont = (x: unknown): x is FontKey => typeof x === 'string' && Object.hasOwn(FONT_SETS, x);
export const fontSet = (key: unknown): FontSet => (isFont(key) ? FONT_SETS[key] : FONT_SETS.gruesa);

/** Pasa a mayúsculas (en español) si el juego de letra lo pide. */
export const upper = (t: string, on: boolean | undefined) => (on ? t.toLocaleUpperCase('es') : t);

/** Tamaño en px de CSS de un texto que en el .ass mide `size`. */
export const cssSize = (size: number, f: Face) => (size * f.k) / f.win;

/**
 * Letra de un vídeo que nadie ha elegido: rota entre los estilos de la guía
 * (uno por vídeo, nunca mezclados). h: número estable de la variante.
 * Serif: Instrument Serif dos de cada tres, Playfair una. Cartel (Bebas) solo
 * con frases de póster de 2-4 palabras y como mucho 1 de cada 10.
 */
export function autoFont({ h, kind, layout, words = 0 }: { h: number; kind: 'broll' | 'talking'; layout: string; words?: number }): FontKey {
  if (layout === 'serif') return h % 3 === 2 ? 'editorial' : 'elegante';
  const poster = kind === 'broll' && words >= 2 && words <= 4 && layout !== 'franja';
  if (poster && h % 10 === 7) return 'cartel';
  const bag: FontKey[] = kind === 'talking'
    ? ['gruesa', 'negra', 'redonda', 'gruesa', 'display', 'negra', 'redonda', 'limpia', 'display', 'gruesa']
    : ['gruesa', 'display', 'limpia', 'negra', 'gruesa', 'redonda', 'display', 'limpia', 'impacto', 'gruesa'];
  return bag[Math.floor(h / 10) % bag.length];
}
