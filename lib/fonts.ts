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
  /** Todo el texto en mayúsculas (todas las sans: en minúsculas queda flojo, Marc 17-12-2026). */
  allCaps?: boolean;
  /** Fuerza la maquetación serif (la letra es la serif). */
  serifOnly?: boolean;
  /** En los vídeos hablando, los subtítulos salen palabra a palabra. */
  perWord?: boolean;
};

const INTER_SB: Face = { family: 'Inter', weight: 600, k: 1, win: 1.21, css: "'NC Inter', Inter, sans-serif" };
const INTER_LINK: Face = { family: 'Inter', weight: 400, italic: true, k: 1, win: 1.21, css: "'NC Inter', Inter, sans-serif" };
const INTER_XB: Face = { family: 'Inter', weight: 800, k: 0.88, win: 1.21, css: "'NC Inter', Inter, sans-serif" };
const MONT_XB: Face = { family: 'Montserrat', weight: 800, k: 1, win: 1.379, css: "'NC Montserrat', Montserrat, sans-serif" };
const ISERIF: Face = { family: 'Instrument Serif', weight: 400, k: 1, win: 1.3, css: "'NC Serif', 'Instrument Serif', serif" };
const ISERIF_I: Face = { ...ISERIF, italic: true };

/** Una letra: familia, peso, factor y la familia CSS de la vista previa. */
const face = (family: string, weight: number, k: number, win: number, css: string, italic = false): Face =>
  ({ family, weight, k, win, css: `'${css}', '${family}', sans-serif`, ...(italic ? { italic } : {}) });

// Como mucho 2 familias por vídeo: si la pequeña no es Inter, la palabra de
// enlace va en la misma pequeña en cursiva (libass la inclina si no hay cursiva).
const sans = (label: string, small: Face, big: Face, extra: Partial<FontSet> = {}): FontSet => ({
  label, small, big, link: small === INTER_SB ? INTER_LINK : { ...small, italic: true }, serif: ISERIF, serifKey: ISERIF_I, caps: true, allCaps: true, ...extra,
});
// Serif: la frase en serif; los subtítulos de los hablados, en Inter (2 familias).
const serifSet = (label: string, serif: Face, serifKey: Face): FontSet => ({
  label, small: INTER_SB, link: INTER_LINK, big: INTER_XB, serif, serifKey, serifOnly: true, caps: true, allCaps: true,
});

// Factores medidos con fontTools (ojo de la letra igual que la base y sin pasar
// del ancho que admite cada maquetación). Lista: Mi estilo/top-25-tipografias.
const TIKTOK_SB = face('TikTok Sans', 600, 1.11, 1.36, 'NC TikTok');
const POPPINS_SB = face('Poppins', 600, 1.43, 1.762, 'NC Poppins');
const DMSANS_SB = face('DM Sans', 600, 1.09, 1.322, 'NC DM Sans');
const JAKARTA_SB = face('Plus Jakarta Sans', 600, 1.3, 1.652, 'NC Jakarta');
const MANROPE_SB = face('Manrope', 600, 1.14, 1.366, 'NC Manrope');

export const FONT_SETS = {
  // ── Las 7 de siempre (≈ 80 % de los vídeos) ──
  // Base de la guía: Inter SemiBold pequeño + Montserrat ExtraBold grande.
  gruesa: sans('Gruesa', INTER_SB, MONT_XB),
  // «Mayúsculas con brillo»: Montserrat Black, la clave en mayúsculas.
  negra: sans('Negra', INTER_SB, face('Montserrat', 900, 1, 1.562, 'NC Montserrat')),
  // TikTok Sans: el subtítulo «nativo» (el del vídeo de 180 k).
  nativa: sans('Nativa', TIKTOK_SB, face('TikTok Sans', 800, 1, 1.36, 'NC TikTok')),
  // «Palabra a palabra»: Poppins; en los hablados, una palabra cada vez.
  redonda: sans('Redonda', POPPINS_SB, face('Poppins', 700, 1.24, 1.762, 'NC Poppins'), { perWord: true }),
  // Anton: ganchos en mayúsculas de alta energía.
  impacto: sans('Impacto', INTER_SB, face('Anton', 400, 1, 1.733, 'NC Anton')),
  // «Tres niveles»: Inter Display grande y enlace en Instrument Serif cursiva.
  display: sans('Display', INTER_SB, face('Inter Display', 700, 0.87, 1.21, 'NC Inter Display'), { link: { ...ISERIF_I, k: 1.15 } }),
  // Serif fina tipo Edits (Instrument Serif; la clave en cursiva).
  elegante: serifSet('Elegante', ISERIF, ISERIF_I),
  // Editorial: Playfair Display Medium y la clave en Bold Italic.
  editorial: serifSet('Editorial',
    face('Playfair Display', 500, 1.07, 1.41, 'NC Playfair'),
    face('Playfair Display', 700, 1.07, 1.41, 'NC Playfair', true)),

  // ── Alternativas para variar (≈ 20 %) ──
  limpia: sans('Limpia', DMSANS_SB, face('DM Sans', 800, 1.03, 1.322, 'NC DM Sans')),
  premium: sans('Premium', JAKARTA_SB, face('Plus Jakarta Sans', 800, 1.19, 1.652, 'NC Jakarta')),
  espartana: sans('Espartana', INTER_SB, face('League Spartan', 800, 1, 1.49, 'NC Spartan')),
  contundente: sans('Contundente', INTER_SB, face('Archivo Black', 400, 1, 1.347, 'NC Archivo Black')),
  moderna: sans('Moderna', INTER_SB, face('Bricolage Grotesque', 800, 1.16, 1.56, 'NC Bricolage')),
  cifras: sans('Cifras', MANROPE_SB, face('Outfit', 700, 1.02, 1.26, 'NC Outfit')),
  tecno: sans('Tecno', INTER_SB, face('Space Grotesk', 600, 1.17, 1.442, 'NC Space Grotesk')),
  pantalla: sans('Pantalla', INTER_SB, face('Sora', 600, 1.13, 1.54, 'NC Sora')),
  condensada: sans('Condensada', INTER_SB, face('Oswald', 600, 1, 1.702, 'NC Oswald')),
  lujo: sans('Lujo', INTER_SB, face('Bodoni Moda', 700, 0.92, 1.525, 'NC Bodoni')),
  atrevida: sans('Atrevida', INTER_SB, face('Syne', 800, 0.86, 1.45, 'NC Syne')),
  ancha: sans('Ancha', INTER_SB, face('Unbounded', 800, 1, 1.548, 'NC Unbounded')),
  fuerte: serifSet('Serif fuerte',
    face('DM Serif Display', 400, 0.93, 1.371, 'NC DM Serif'),
    face('DM Serif Display', 400, 0.93, 1.371, 'NC DM Serif', true)),
  calida: serifSet('Cálida',
    face('Fraunces', 500, 0.94, 1.474, 'NC Fraunces'),
    face('Fraunces', 600, 0.94, 1.474, 'NC Fraunces', true)),
  cita: serifSet('Cita',
    face('Cormorant Garamond', 600, 1.21, 1.38, 'NC Cormorant', true),
    face('Cormorant Garamond', 700, 1.21, 1.38, 'NC Cormorant', true)),
  libro: serifSet('Libro',
    face('EB Garamond', 500, 1.13, 1.437, 'NC Garamond'),
    face('EB Garamond', 500, 1.13, 1.437, 'NC Garamond', true)),
} satisfies Record<string, FontSet>;

export type FontKey = keyof typeof FONT_SETS;
export const FONT_KEYS = Object.keys(FONT_SETS) as FontKey[];
export const isFont = (x: unknown): x is FontKey => typeof x === 'string' && Object.hasOwn(FONT_SETS, x);
export const fontSet = (key: unknown): FontSet => (isFont(key) ? FONT_SETS[key] : FONT_SETS.gruesa);

/** Pasa a mayúsculas (en español) si el juego de letra lo pide. */
export const upper = (t: string, on: boolean | undefined) => (on ? t.toLocaleUpperCase('es') : t);

/** Tamaño en px de CSS de un texto que en el .ass mide `size`. */
export const cssSize = (size: number, f: Face) => (size * f.k) / f.win;

// Rotación: 8 de cada 10 vídeos con las de siempre y 2 con una alternativa.
const BASE_BROLL: FontKey[] = ['gruesa', 'nativa', 'negra', 'redonda', 'impacto', 'display', 'gruesa', 'nativa'];
const BASE_TALK: FontKey[] = ['gruesa', 'nativa', 'negra', 'redonda', 'display', 'gruesa', 'nativa', 'negra'];
const ALT: FontKey[] = ['limpia', 'premium', 'espartana', 'contundente', 'moderna', 'cifras', 'tecno', 'pantalla', 'condensada', 'lujo', 'atrevida', 'ancha'];
const SERIF_ALT: FontKey[] = ['fuerte', 'calida', 'cita', 'libro'];

/**
 * Letra de un vídeo que nadie ha elegido: uno por vídeo, nunca mezclados.
 * h: número estable de la variante. Serif solo con la maquetación serif.
 * Las alternativas tocan ≈ 2 de cada 10 (cada una, < 1 de cada 20).
 */
export function autoFont({ h, kind, layout }: { h: number; kind: 'broll' | 'talking'; layout: string; words?: number }): FontKey {
  const alt = h % 10 >= 8;
  const n = Math.floor(h / 10);
  const pick = (list: FontKey[]) => list[n % list.length];
  if (layout === 'serif') return alt ? pick(SERIF_ALT) : n % 3 === 2 ? 'editorial' : 'elegante';
  if (alt) return pick(ALT);
  return pick(kind === 'talking' ? BASE_TALK : BASE_BROLL);
}
