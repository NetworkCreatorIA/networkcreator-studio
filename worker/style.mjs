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
import {
  LAYOUT_KEYS, normalizeLayout, effectiveLayout, readingSeconds, layoutText, keywordIndex, pickKeyword, wrapWords, bigSize, noShout, BAND_H, SUB_Y, SUB_Y_BAND, SUB_SIZE,
} from '../lib/textlayout.ts';

// La colocación (líneas, tamaños, alturas) vive en lib/textlayout.ts y la comparte la vista previa.
export { keywordIndex, pickKeyword, wrapWords, bigSize, effectiveLayout, readingSeconds, BAND_H, SUB_Y };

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
export const LAYOUTS = [...LAYOUT_KEYS];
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
  layout = normalizeLayout(layout); // la "caja" retirada pasa a la franja
  if (Object.hasOwn(DISPLAY_FONTS, font) && layout === 'serif') return 'titular';
  return layout;
}

const INK = '#08081e';
const CX = OUT_W / 2;
const SAFE_TOP = 220;
const SAFE_BOTTOM = OUT_H - 380;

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
    // Palabra de enlace del formato A: Inter fina en cursiva.
    `Style: Link,${FONT_SMALL.family},60,${c},${c},${halo},${shadow},400,1,0,0,100,100,0,0,1,${dark ? 3 : 2},2,5,0,0,0,1`,
    // Título de la franja negra (formato B): siempre claro, el fondo es negro.
    `Style: Band,${FONT_SMALL.family},50,${dark ? assColor(INKS.blanco) : c},${dark ? assColor(INKS.blanco) : c},&HFF000000,&HFF000000,${FONT_SMALL.weight},0,0,0,100,100,0,0,1,0,0,5,0,0,0,1`,
  ];
}

const ENTRY_MS = 250;

/** Línea pequeña con entrada suave. */
function smallLine({ start, end, y, text, size = 60, delay = 0, style = 'Small' }) {
  const d = Math.round(delay * 1000);
  const tags =
    `\\an5\\fs${size}\\move(${CX},${y + 10},${CX},${y},${d},${d + ENTRY_MS})` +
    `\\alpha&HFF&\\t(${d},${d + ENTRY_MS},\\alpha&H00&)\\blur6\\t(${d},${d + ENTRY_MS},\\blur2)`;
  return `Dialogue: 1,${assTime(start)},${assTime(end)},${style},,0,0,0,,{${tags}}${text}`;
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

/** Línea pequeña escrita palabra a palabra (maquetación "palabra"). */
function typedLine({ start, end, y, words, size, firstWord, style = 'Small' }) {
  const parts = words.map((w, j) => {
    const t0 = Math.round((firstWord + j) * 110);
    return `{\\alpha&HFF&\\t(${t0},${t0 + 140},\\alpha&H00&)}${w}`;
  });
  return `Dialogue: 1,${assTime(start)},${assTime(end)},${style},,0,0,0,,{\\an5\\fs${size}\\move(${CX},${y + 10},${CX},${y},0,${ENTRY_MS})\\blur2}${parts.join(' ')}`;
}

/**
 * Texto de un clip de fondo, o el gancho de un vídeo hablando.
 * La colocación sale de lib/textlayout.ts; aquí se le pone letra, color y entrada.
 * Devuelve las líneas Dialogue (sin cabecera).
 *   anchor: y del centro del bloque (o, con top=true, y de su borde de arriba)
 */
export function textEvents({ text, keyword, accent = ACCENTS.amarillo, ink = INKS.blanco, font = 'gruesa', layout = 'bloque', start = 0, end, anchorY, top = false, scale = 1 }) {
  if (!(end > start)) return [];
  if (!LAYOUTS.includes(layout) && layout !== 'caja') throw new Error(`maquetación inválida: ${layout}`);
  const lay = normalizeLayout(layout);
  const lines = layoutText({ text, keyword, layout: lay, anchorY, top, scale });
  const fk = fontOf(font).k;
  const c = assColor(accent);
  const base = assColor(ink.toUpperCase() === INKS.negro && lay === 'franja' ? INKS.blanco : ink);
  const typing = lay === 'palabra';
  const ev = [];
  let delay = 0;
  lines.forEach((l, li) => {
    const text = l.parts.map((p) => p.text).join(' ');
    if (l.kind === 'list') {
      // Fija desde el primer fotograma; la última línea (la que remata) en el acento, sin brillo.
      const parts = l.parts.map((p) => (p.key ? `{\\1c${c}}${p.text}{\\1c${base}}` : p.text));
      ev.push(`Dialogue: 1,${assTime(start)},${assTime(end)},Small,,0,0,0,,{\\an5\\pos(${CX},${l.y})\\fs${l.size}\\fad(300,0)}${parts.join(' ')}`);
      return;
    }
    if (l.kind === 'band') {
      // Fija todo el vídeo, desde el primer fotograma (fundido corto).
      const parts = l.parts.map((p) => (p.key ? `{\\1c${c}}${p.text}{\\1c${base}}` : p.text));
      ev.push(`Dialogue: 1,${assTime(start)},${assTime(end)},Band,,0,0,0,,{\\an5\\pos(${CX},${l.y})\\fs${l.size}\\fad(300,0)}${parts.join(' ')}`);
      return;
    }
    if (l.kind === 'serif') {
      const d = li * 120;
      const parts = l.parts.map((p) => (p.key ? `{\\i1\\1c${c}}${p.text}{\\i0\\1c${base}}` : p.text));
      ev.push(
        `Dialogue: 1,${assTime(start)},${assTime(end)},Serif,,0,0,0,,` +
          `{\\an5\\fs${l.size}\\move(${CX},${l.y + 12},${CX},${l.y},${d},${d + 320})` +
          `\\alpha&HFF&\\t(${d},${d + 320},\\alpha&H00&)\\blur5\\t(${d},${d + 320},\\blur1.5)}${parts.join(' ')}`
      );
      return;
    }
    if (l.kind === 'big') {
      const d = typing ? l.word * 0.11 : delay + 0.05;
      ev.push(...bigWord({ start, end, y: l.y, text, size: Math.round(l.size * fk), accent, delay: d }));
      delay += 0.2;
      return;
    }
    const style = l.kind === 'link' ? 'Link' : 'Small';
    if (typing) ev.push(typedLine({ start, end, y: l.y, words: l.parts.map((p) => p.text), size: l.size, firstWord: l.word, style }));
    else ev.push(smallLine({ start, end, y: l.y, text, size: l.size, delay, style }));
    delay += 0.08;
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

// Subtítulos de los vídeos hablando: a la altura del pecho, lejos de la cara
// (SUB_Y; con la franja del formato B el vídeo baja y van a SUB_Y_BAND).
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
/** Maquetación del gancho de un vídeo hablando: titular (A), serif o franja (B). */
export function talkingHookLayout(layout) {
  const hl = normalizeLayout(layout);
  return hl === 'serif' || hl === 'franja' ? hl : 'titular';
}

// Zoom máximo de un vídeo hablando (zoomExpr) y su centro (render.mjs: 30 % de alto).
const TALK_ZMAX = 1.12;
const zoomedY = (y) => TALK_ZMAX * y - (TALK_ZMAX - 1) * OUT_H * 0.3;
const HAIR_GAP = 60;

/**
 * Dónde va el gancho de un vídeo hablando sin tapar la cara (face: faceSpan de
 * faces.mjs, en y del vídeo sin zoom; null = no se sabe). Arriba si cabe por
 * encima del pelo (con el zoom máximo y 60 px de aire); si no, más pequeño; y
 * si tampoco, a la altura del pecho mientras dura (los subtítulos esperan). Puro.
 */
export function hookPlacement({ text, keyword = null, layout = 'titular', face = null }) {
  const top = { anchorY: SAFE_TOP + 10, scale: 0.8, chest: false };
  if (!face || !text) return top;
  const limit = zoomedY(face.top) - HAIR_GAP;
  const bottom = (scale) => Math.max(...layoutText({ text, keyword, layout, anchorY: SAFE_TOP + 10, top: true, scale }).map((l) => l.y + l.lh / 2));
  if (bottom(0.8) <= limit) return top;
  if (bottom(0.65) <= limit) return { ...top, scale: 0.65 };
  return { anchorY: Math.round(Math.min(1250, zoomedY(face.bottom) + 40)), scale: 0.8, chest: true };
}

export function talkingAss({ chunks, accent = ACCENTS.amarillo, ink = INKS.blanco, font = 'gruesa', hook = null, hookKeyword = null, hookLayout = 'titular', hookS = 3, face = null }) {
  const events = [];
  // Gancho: formato A (titular), serif o franja (B). La franja se queda todo el vídeo.
  const layout = talkingHookLayout(hookLayout);
  const band = Boolean(hook) && effectiveLayout(hook, layout) === 'franja';
  const subY = band ? SUB_Y_BAND : SUB_Y;
  if (hook) {
    // Arriba, por encima de la cara; si no cabe, al pecho y los subtítulos esperan.
    const at = band ? { anchorY: SAFE_TOP + 10, scale: 0.8, chest: false } : hookPlacement({ text: hook, keyword: hookKeyword, layout, face });
    const ev = textEvents({ text: hook, keyword: hookKeyword, accent, ink, font, layout, start: 0, end: band ? 36000 : hookS, anchorY: at.anchorY, top: true, scale: at.scale });
    events.push(...(band ? ev : ev.map((l) => l.replace('}', '\\fad(0,200)}'))));
    if (at.chest) {
      chunks = chunks
        .map((c) => (c.start < hookS ? { ...c, start: hookS } : c))
        .filter((c) => c.end - c.start >= 0.25);
    }
  }
  const keys = planKeywords(chunks);
  chunks.forEach((c, ci) => {
    if (!(c.end > c.start)) return;
    const words = c.words.map((w) => clean(w.text).toLocaleLowerCase('es')).filter(Boolean);
    if (!words.length) return;
    const k = keys[ci];
    const small = k >= 0 ? words.filter((_, i) => i !== k) : words;
    if (small.length) {
      events.push(smallLine({ start: c.start, end: c.end, y: subY, text: small.join(' '), size: SUB_SIZE }));
    }
    if (k >= 0) {
      const size = bigSize(words[k], 150, 96);
      const y = small.length ? subY + SUB_SIZE / 2 + 8 + size / 2 : subY + size / 4;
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
/** Tramos en que un vídeo hablando salta al 110 % (cada dos frases). Puro. */
export function zoomWindows(chunks = []) {
  const wins = [];
  for (let i = 2; i < chunks.length && wins.length < 60; i += 4) {
    const a = chunks[i].start;
    const b = chunks[Math.min(i + 1, chunks.length - 1)].end;
    if (b > a && a >= 1.2) wins.push([a, b]);
  }
  return wins;
}

export function zoomExpr({ kind, motion = 'acercar', chunks = [], durationS = 10 }) {
  const D = Math.max(0.5, +durationS.toFixed(3));
  if (kind === 'talking') {
    const wins = zoomWindows(chunks).map(([a, b]) => `between(t,${a.toFixed(2)},${b.toFixed(2)})`);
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
    layout: resolveLayout(oneOf(LAYOUTS, p.layout === 'caja' ? 'franja' : p.layout, h >>> 3), p.font),
    // Sin posición elegida a mano: la decide el worker mirando el clip (placement.mjs).
    position: POSITIONS.includes(p.position) ? p.position : null,
    motion: oneOf(MOTIONS, p.motion, h >>> 9),
    startFrac: Number.isFinite(p.start) ? Math.max(0, Math.min(0.5, p.start)) : [0, 0.15, 0.3][(h >>> 12) % 3],
  };
}
