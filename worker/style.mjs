// Estilo de los textos de los vídeos (Reels virales). Puro: solo genera .ass.
//
// Sale de la guía de estilo de la marca (Mi estilo/Reglas-de-estilo.md):
// - Texto pequeño en Inter SemiBold, en blanco con sombra suave.
// - UNA palabra clave por frase, grande, en Montserrat ExtraBold y en el color
//   de acento del vídeo (amarillo, dorado o arena; uno por vídeo), con brillo.
// - Entrada de 0,25 s: aparece, sube 8-14 px y se enfoca. La palabra clave
//   entra un poco más grande (115 %) y se asienta. Sin rebotes ni emojis.
// - Nunca texto sobre la cara (y 300-900 en hablando) ni bajo la interfaz de
//   Instagram (220 px arriba, 380 abajo).
//
// Colores ASS: &HAABBGGRR (AA = 00 opaco, FF transparente).

import { OUT_W, OUT_H } from './render.mjs';
import { SUB_STYLES } from './subtitles.mjs';

export const ACCENTS = {
  amarillo: '#FCEB0D',
  dorado: '#F0D459',
  arena: '#D39F6C',
  blanco: '#FFFFFF',
  rosa: '#FF7AB6',
  verde: '#7CF29A',
  azul: '#8FD0FF',
  violeta: '#9D7BFF',
};
/** Color del resto del texto (lo elige el usuario; por defecto blanco). */
export const INKS = { blanco: '#FFFFFF', crema: '#F6EEDC', negro: '#111111' };
/** Maquetaciones del texto de un clip de fondo (y del gancho de los vídeos hablando). */
export const LAYOUTS = ['bloque', 'titular', 'palabra', 'caja', 'serif'];
/** Dónde va el texto en un clip de fondo. */
export const POSITIONS = ['centro', 'arriba', 'abajo'];

// Familias + peso (libass elige el fichero por peso; así no depende de cómo
// se llame cada versión: "Inter SemiBold" / "Inter Semi Bold").
export const FONT_SMALL = { family: 'Inter', weight: 600 };
export const FONT_BIG = { family: 'Montserrat', weight: 800 };
// Serif fina tipo "Edits": la frase entera, y la palabra clave en cursiva y en color.
export const FONT_SERIF = { family: 'Instrument Serif', weight: 400 };

/**
 * Letra de los titulares y la palabra grande que puede elegir el usuario.
 * k: libass mide el tamaño por la altura total de la fuente (ascendente +
 * descendente de Windows); Anton la tiene muy alta y saldría pequeña, así que
 * se compensa para que el ojo de la letra quede como en Montserrat.
 * "elegante" no es una fuente aparte: es la maquetación serif.
 */
export const DISPLAY_FONTS = {
  gruesa: { family: 'Montserrat', weight: 800, k: 1 },
  impacto: { family: 'Anton', weight: 400, k: 1.25 },
  limpia: { family: 'Inter', weight: 800, k: 0.88 },
  elegante: { family: 'Montserrat', weight: 800, k: 1 },
};
const fontOf = (key) => (Object.hasOwn(DISPLAY_FONTS, key) ? DISPLAY_FONTS[key] : DISPLAY_FONTS.gruesa);

/** Maquetación final según la letra elegida: elegante = serif; el resto, nunca serif. */
export function resolveLayout(layout, font) {
  if (font === 'elegante') return 'serif';
  if (Object.hasOwn(DISPLAY_FONTS, font) && layout === 'serif') return 'titular';
  return layout;
}

const INK = '#08081e';
const CX = OUT_W / 2;
const SAFE_TOP = 220;
const SAFE_BOTTOM = OUT_H - 380;
const MAX_TEXT_W = 900;

export const assColor = (hex) => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex));
  if (!m) throw new Error(`color inválido: ${hex}`);
  return `&H00${m[3]}${m[2]}${m[1]}&`.toUpperCase();
};

export const assTime = (s) => {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const sec = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};

// El texto nunca debe poder meter etiquetas ASS.
export const clean = (t) => String(t ?? '').replace(/[{}]/g, '').replace(/\\/g, '/').replace(/\s+/g, ' ').trim();

// Palabras en mayúsculas sostenidas → minúsculas (nada de texto gritado).
const noShout = (t) => t.replace(/\p{Lu}{4,}/gu, (w) => w.toLocaleLowerCase('es'));

const bare = (w) => w.toLocaleLowerCase('es').replace(/[^\p{L}\p{N}]/gu, '');

const STOP = new Set(
  ('que de la el en y a los las se del por un una con no es lo para como mas más pero sus le ya o este esta ' +
    'si porque muy sin sobre también me hasta hay donde quien desde todo nos durante todos uno les ni contra ' +
    'otros ese eso ante ellos e esto mí antes algunos qué unos yo otro otras otra él tanto esa estos mucho ' +
    'quienes nada muchos cual poco ella estar estas algunas algo nosotros mi mis tú te ti tu tus ellas ' +
    'cuando entonces también vale bueno pues tengo tiene tienes hacer hace estoy estás está están era eres ' +
    'puedes puede cosas cosa vamos voy vas ser sido había haber decir dice digo creo sabes')
    .split(' ')
);

/** Palabra clave de un texto: la más larga con significado (≥ 4 letras). */
export function pickKeyword(words) {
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
export function keywordIndex(words, keyword) {
  const k = bare(keyword ?? '');
  if (k) {
    const i = words.findIndex((w) => bare(w) === k);
    if (i >= 0) return i;
    const j = words.findIndex((w) => bare(w).startsWith(k) || (k.length >= 4 && bare(w).includes(k)));
    if (j >= 0) return j;
  }
  return pickKeyword(words);
}

/** Parte en líneas de ~maxChars sin cortar palabras. */
export function wrapWords(words, maxChars, maxLines = 4) {
  const lines = [];
  let cur = [];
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

/** Tamaño de la palabra grande para que no pase de 900 px (Montserrat ExtraBold ≈ 0,7 em por letra). */
export function bigSize(word, max = 160, min = 96) {
  const n = Math.max(1, [...String(word)].length);
  return Math.max(min, Math.min(max, Math.floor(MAX_TEXT_W / (n * 0.68))));
}

function header(styles) {
  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${OUT_W}`,
    `PlayResY: ${OUT_H}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styles,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
}

/**
 * Estilos con la tinta elegida. Sobre texto claro, halo oscuro; sobre texto
 * negro, halo claro (si no, no se lee encima del vídeo).
 */
export function stylesFor(ink = INKS.blanco, font = 'gruesa') {
  const c = assColor(ink);
  const F = fontOf(font);
  const dark = ink.toUpperCase() === INKS.negro;
  const halo = dark ? '&H50FFFFFF' : '&HA0000000';
  const shadow = dark ? '&HD0FFFFFF' : '&H8C000000';
  return [
    // Texto pequeño: halo suave (borde difuminado) y sombra.
    `Style: Small,${FONT_SMALL.family},60,${c},${c},${halo},${shadow},${FONT_SMALL.weight},0,0,0,100,100,0,0,1,${dark ? 3 : 2},2,5,0,0,0,1`,
    // Palabra grande / titular.
    `Style: Big,${F.family},140,${c},${c},${halo},${shadow},${F.weight},0,0,0,100,100,0,0,1,${dark ? 3 : 2},3,5,0,0,0,1`,
    // Serif: sombra suave, sin contorno duro.
    `Style: Serif,${FONT_SERIF.family},120,${c},${c},${dark ? '&H60FFFFFF' : '&HB4000000'},${shadow},${FONT_SERIF.weight},0,0,0,100,100,0,0,1,${dark ? 2.5 : 1.5},2,5,0,0,0,1`,
    // Etiqueta con caja de color (BorderStyle 3: el "borde" es la caja).
    `Style: Box,${F.family},72,&H00FFFFFF,&H00FFFFFF,&H00FFFFFF,&H64000000,${F.weight},0,0,0,100,100,0,0,3,16,0,5,0,0,0,1`,
  ];
}

const ENTRY_MS = 250;

/** Línea pequeña con entrada suave. */
function smallLine({ start, end, y, text, size = 60, delay = 0 }) {
  const d = Math.round(delay * 1000);
  const tags =
    `\\an5\\fs${size}\\move(${CX},${y + 10},${CX},${y},${d},${d + ENTRY_MS})` +
    `\\alpha&HFF&\\t(${d},${d + ENTRY_MS},\\alpha&H00&)\\blur6\\t(${d},${d + ENTRY_MS},\\blur2)`;
  return `Dialogue: 1,${assTime(start)},${assTime(end)},Small,,0,0,0,,{${tags}}${text}`;
}

/** Palabra grande en el color de acento: capa de brillo + capa principal. */
function bigWord({ start, end, y, text, size, accent, delay = 0, glow = true }) {
  const d = Math.round(delay * 1000);
  const c = assColor(accent);
  const enter = `\\fscx115\\fscy115\\t(${d},${d + 300},\\fscx100\\fscy100)\\alpha&HFF&\\t(${d},${d + ENTRY_MS},\\alpha&H00&)`;
  const out = [];
  if (glow) {
    // Brillo: solo el borde, ancho y difuminado, del color de acento al ~55 %.
    out.push(
      `Dialogue: 0,${assTime(start)},${assTime(end)},Big,,0,0,0,,` +
        `{\\an5\\pos(${CX},${y})\\fs${size}\\bord14\\shad0\\3c${c}\\blur18${enter}\\1a&HFF&\\3a&HFF&\\t(${d},${d + ENTRY_MS},\\3a&H73&)}${text}`
    );
  }
  out.push(
    `Dialogue: 1,${assTime(start)},${assTime(end)},Big,,0,0,0,,` +
      `{\\an5\\pos(${CX},${y})\\fs${size}\\1c${c}\\blur6\\t(${d},${d + 300},\\blur2)${enter}}${text}`
  );
  return out;
}

/**
 * Texto de un clip de fondo, o el gancho de un vídeo hablando.
 * Devuelve las líneas Dialogue (sin cabecera).
 *   layout: bloque | titular | palabra | caja
 *   anchor: y del centro del bloque (o, con top=true, y de su borde de arriba)
 */
export function textEvents({ text, keyword, accent = ACCENTS.amarillo, ink = INKS.blanco, font = 'gruesa', layout = 'bloque', start = 0, end, anchorY, top = false, scale = 1 }) {
  const words = noShout(clean(text)).split(' ').filter(Boolean);
  if (!words.length || !(end > start)) return [];
  if (!LAYOUTS.includes(layout)) throw new Error(`maquetación inválida: ${layout}`);
  const k = keywordIndex(words, keyword);
  const fk = fontOf(font).k;
  const ev = [];
  const place = (h) => Math.round(top ? anchorY : anchorY - h / 2);

  if (layout === 'bloque') {
    // Texto pequeño + la palabra clave enorme debajo de su parte de la frase.
    const small = Math.round(76 * scale);
    const big = Math.round(bigSize(k >= 0 ? words[k] : '', 210 * scale, 120 * scale));
    const before = k >= 0 ? words.slice(0, k) : words;
    const after = k >= 0 ? words.slice(k + 1) : [];
    const bl = wrapWords(before, 22, 3);
    const al = wrapWords(after, 22, 2);
    const lh = Math.round(small * 1.18);
    const gap = 8;
    const h = bl.length * lh + (k >= 0 ? big + gap * 2 : 0) + al.length * lh;
    let y = place(h);
    let delay = 0;
    for (const line of bl) {
      ev.push(smallLine({ start, end, y: y + lh / 2, text: line.join(' '), size: small, delay }));
      y += lh;
      delay += 0.08;
    }
    if (k >= 0) {
      y += gap;
      ev.push(...bigWord({ start, end, y: y + big / 2, text: words[k], size: Math.round(big * fk), accent, delay: delay + 0.05 }));
      y += big + gap;
      delay += 0.2;
    }
    for (const line of al) {
      ev.push(smallLine({ start, end, y: y + lh / 2, text: line.join(' '), size: small, delay }));
      y += lh;
      delay += 0.08;
    }
    return ev;
  }

  if (layout === 'titular' || layout === 'palabra') {
    // Titular grande en blanco con la palabra clave en el acento.
    // "palabra": las palabras aparecen una a una, como si se escribiera.
    const size = Math.round(Math.min(124, Math.max(92, 2300 / Math.max(18, words.join(' ').length))) * scale);
    const lines = wrapWords(words, Math.round(13 / scale), 4);
    const lh = Math.round(size * 1.1);
    const h = lines.length * lh;
    let y = place(h);
    let idx = 0;
    const c = assColor(accent);
    const base = assColor(ink);
    for (const line of lines) {
      const parts = line.map((w) => {
        const i = idx++;
        const color = i === k ? `\\1c${c}` : `\\1c${base}`;
        if (layout === 'palabra') {
          const t0 = Math.round(i * 110);
          return `{${color}\\alpha&HFF&\\t(${t0},${t0 + 140},\\alpha&H00&)}${w}`;
        }
        return `{${color}}${w}`;
      });
      const enter =
        layout === 'palabra'
          ? ''
          : `\\alpha&HFF&\\t(0,${ENTRY_MS},\\alpha&H00&)\\blur6\\t(0,${ENTRY_MS},\\blur2)`;
      const mv = layout === 'palabra' ? `\\pos(${CX},${y + lh / 2})` : `\\move(${CX},${y + lh / 2 + 14},${CX},${y + lh / 2},0,${ENTRY_MS})`;
      ev.push(
        `Dialogue: 1,${assTime(start)},${assTime(end)},Big,,0,0,0,,{\\an5${mv}\\fs${Math.round(size * fk)}${enter}}${parts.join(' ')}`
      );
      y += lh;
    }
    return ev;
  }

  if (layout === 'serif') {
    // Frase en serif, la palabra clave en cursiva con el acento. Entran línea a línea.
    const size = Math.round(Math.min(132, Math.max(100, 2600 / Math.max(18, words.join(' ').length))) * scale);
    const lines = wrapWords(words, Math.round(17 / scale), 5);
    const lh = Math.round(size * 0.98);
    let y = place(lines.length * lh);
    let idx = 0;
    const c = assColor(accent);
    const base = assColor(ink);
    lines.forEach((line, li) => {
      const d = li * 120;
      const parts = line.map((w) => (idx++ === k ? `{\\i1\\1c${c}}${w}{\\i0\\1c${base}}` : w));
      ev.push(
        `Dialogue: 1,${assTime(start)},${assTime(end)},Serif,,0,0,0,,` +
          `{\\an5\\fs${size}\\move(${CX},${y + lh / 2 + 12},${CX},${y + lh / 2},${d},${d + 320})` +
          `\\alpha&HFF&\\t(${d},${d + 320},\\alpha&H00&)\\blur5\\t(${d},${d + 320},\\blur1.5)}${parts.join(' ')}`
      );
      y += lh;
    });
    return ev;
  }

  // caja: etiquetas del color de acento con el texto oscuro, una por línea.
  const size = Math.round(84 * scale);
  const lines = wrapWords(words, Math.round(17 / scale), 4);
  const lh = Math.round(size * fk * 1.6);
  const h = lines.length * lh;
  let y = place(h);
  lines.forEach((line, i) => {
    const d = i * 90;
    ev.push(
      `Dialogue: 1,${assTime(start)},${assTime(end)},Box,,0,0,0,,` +
        `{\\an5\\fs${Math.round(size * fk)}\\1c${assColor(INK)}\\3c${assColor(accent)}` +
        `\\move(${CX},${y + lh / 2 + 12},${CX},${y + lh / 2},${d},${d + ENTRY_MS})\\alpha&HFF&\\t(${d},${d + ENTRY_MS},\\alpha&H00&)}${line.join(' ')}`
    );
    y += lh;
  });
  return ev;
}

const ANCHOR = { arriba: SAFE_TOP + 180, centro: 860, abajo: 1220 };

/** .ass del texto de un clip de fondo (todo el vídeo). */
export function brollAss({ text, keyword, accent, ink = INKS.blanco, font = 'gruesa', layout = 'bloque', position = 'centro', durationS }) {
  const anchorY = ANCHOR[position] ?? ANCHOR.centro;
  const events = textEvents({ text, keyword, accent, ink, font, layout, start: 0, end: durationS + 1, anchorY });
  return header(stylesFor(ink, font)).concat(events).join('\n') + '\n';
}

// Subtítulos de los vídeos hablando: a la altura del pecho, lejos de la cara.
export const SUB_Y = 1060;
const SUB_SIZE = 58;
const MIN_KEY_GAP_S = 1.2; // entre palabras grandes, para que no canse

/**
 * Elige qué frases llevan palabra grande: la última palabra de la frase, si
 * tiene significado (así se sigue leyendo en orden: texto pequeño y debajo la
 * palabra grande), dejando aire entre una y otra. Devuelve índices (o -1).
 */
export function planKeywords(chunks) {
  let lastEnd = -Infinity;
  return chunks.map((c) => {
    if (c.start - lastEnd < MIN_KEY_GAP_S || !c.words.length) return -1;
    const last = c.words.length - 1;
    if (pickKeyword([clean(c.words[last].text)]) !== 0) return -1;
    const i = last;
    lastEnd = c.end;
    return i;
  });
}

/**
 * .ass de un vídeo hablando: gancho arriba los primeros segundos y subtítulos
 * cortos en minúsculas con la palabra clave grande en el acento.
 */
export function talkingAss({ chunks, accent = ACCENTS.amarillo, ink = INKS.blanco, font = 'gruesa', hook = null, hookKeyword = null, hookLayout = 'titular', hookS = 3 }) {
  const events = [];
  if (hook) {
    const layout = hookLayout === 'caja' || hookLayout === 'serif' ? hookLayout : 'titular';
    // Arriba, por encima de la cara; un poco más pequeño para no taparla.
    events.push(
      ...textEvents({ text: hook, keyword: hookKeyword, accent, ink, font, layout, start: 0, end: hookS, anchorY: SAFE_TOP + 10, top: true, scale: 0.8 })
        .map((l) => l.replace('}', '\\fad(0,200)}'))
    );
  }
  const keys = planKeywords(chunks);
  chunks.forEach((c, ci) => {
    if (!(c.end > c.start)) return;
    const words = c.words.map((w) => clean(w.text).toLocaleLowerCase('es')).filter(Boolean);
    if (!words.length) return;
    const k = keys[ci];
    const small = k >= 0 ? words.filter((_, i) => i !== k) : words;
    if (small.length) {
      events.push(smallLine({ start: c.start, end: c.end, y: SUB_Y, text: small.join(' '), size: SUB_SIZE }));
    }
    if (k >= 0) {
      const size = bigSize(words[k], 150, 96);
      const y = small.length ? SUB_Y + SUB_SIZE / 2 + 8 + size / 2 : SUB_Y + size / 4;
      events.push(...bigWord({ start: c.start, end: c.end, y: Math.round(y), text: words[k], size: Math.round(size * fontOf(font).k), accent, delay: small.length ? 0.06 : 0 }));
    }
  });
  return header(stylesFor(ink, font)).concat(events).join('\n') + '\n';
}

/**
 * Zoom del vídeo (expresión de FFmpeg en función de t, 1 = sin zoom).
 * - hablando: entra con un empujón (108 % → 100 % en 1,2 s) y salta 100 % ↔ 110 %
 *   cada dos frases.
 * - fondo: "acercar" (100 → 108 % lento), "golpe" (112 → 100 % al empezar) o "alejar".
 */
export function zoomExpr({ kind, motion = 'acercar', chunks = [], durationS = 10 }) {
  const D = Math.max(0.5, +durationS.toFixed(3));
  if (kind === 'talking') {
    const wins = [];
    for (let i = 2; i < chunks.length && wins.length < 60; i += 4) {
      const a = chunks[i].start;
      const b = chunks[Math.min(i + 1, chunks.length - 1)].end;
      if (b > a && a >= 1.2) wins.push(`between(t,${a.toFixed(2)},${b.toFixed(2)})`);
    }
    const jumps = wins.length ? `+0.1*(${wins.join('+')})` : '';
    return `min(1.12,1+0.08*pow(max(0,1-t/1.2),2)${jumps})`;
  }
  if (motion === 'golpe') return '1+0.12*pow(max(0,1-t/0.6),2)';
  if (motion === 'alejar') return `1.08-0.08*min(1,t/${D})`;
  return `1+0.08*min(1,t/${D})`;
}

export const MOTIONS = ['acercar', 'golpe', 'alejar'];

// Número estable a partir del id: variantes antiguas sin "look" en params
// reciben uno igualmente, y siempre el mismo.
export function hashOf(id) {
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
const oneOf = (list, value, h) => (list.includes(value) ? value : list[h % list.length]);

/** Aspecto de una variante: acento, tinta, letra, maquetación, posición, movimiento y arranque. Puro. */
export function lookFor(variantId, p, kind) {
  const h = hashOf(variantId);
  const accentKey =
    Object.hasOwn(ACCENTS, p.accent) ? p.accent
    : kind === 'talking' && p.subs in SUB_STYLES ? SUB_STYLES[p.subs]
    : ['amarillo', 'dorado', 'amarillo', 'arena'][h % 4];
  return {
    accent: ACCENTS[accentKey],
    ink: Object.hasOwn(INKS, p.ink) ? INKS[p.ink] : INKS.blanco,
    font: Object.hasOwn(DISPLAY_FONTS, p.font) ? p.font : 'gruesa',
    layout: resolveLayout(oneOf(LAYOUTS, p.layout, h >>> 3), p.font),
    // Sin posición elegida a mano: la decide el worker mirando el clip (placement.mjs).
    position: POSITIONS.includes(p.position) ? p.position : null,
    motion: oneOf(MOTIONS, p.motion, h >>> 9),
    startFrac: Number.isFinite(p.start) ? Math.max(0, Math.min(0.5, p.start)) : [0, 0.15, 0.3][(h >>> 12) % 3],
  };
}
