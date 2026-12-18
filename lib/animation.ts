// Formato C · vídeo animado con voz en off («tablero vivo», Kit 03-ANIMACION-CON-VOZ-EN-OFF.md).
// Puro: lo usan la app (preparar el guion, variantes) y el worker (plan → tablero).

import { voiceForVariant, type Gender } from './voices.ts';

// --- Guion -----------------------------------------------------------------------

export const WORDS_PER_S = 2.8; // ritmo medido en la referencia (2,7-2,9)
export const MAX_WORDS = 210; // ~75 s a 2,8 palabras/s
export const MIN_LINE_WORDS = 4;
export const MAX_LINE_WORDS = 12;
export const CTA_DEFAULT = 'Envíaselo a alguien que lo necesite.';

/** ¿El vídeo es un anuncio (vender algo)? Entonces el final es la llamada a la acción del anuncio, no «envíaselo». */
export function isAd(text: string | null | undefined): boolean {
  return /\b(anuncio|anunciar|publicidad|publicitari|promo(ci[oó]n|cionar)?|vender|venta|oferta|descuento|lanzamiento|inscr[ií]bete|plazas)\b/i.test(String(text ?? ''));
}

const UNITS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece',
  'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés',
  'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos',
  'ochocientos', 'novecientos'];

/** Número entero en letra (español). Hasta 999 999 999. */
export function numberToWords(n: number): string {
  n = Math.trunc(Math.abs(n));
  if (n < 30) return UNITS[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` y ${UNITS[n % 10]}` : '');
  if (n === 100) return 'cien';
  if (n < 1000) return HUNDREDS[Math.floor(n / 100)] + (n % 100 ? ` ${numberToWords(n % 100)}` : '');
  if (n < 1_000_000) {
    const k = Math.floor(n / 1000);
    const head = k === 1 ? 'mil' : `${numberToWords(k).replace(/uno$/, 'un')} mil`;
    return head + (n % 1000 ? ` ${numberToWords(n % 1000)}` : '');
  }
  const m = Math.floor(n / 1_000_000);
  const head = m === 1 ? 'un millón' : `${numberToWords(m).replace(/uno$/, 'un')} millones`;
  return head + (n % 1_000_000 ? ` ${numberToWords(n % 1_000_000)}` : '');
}

const AFTER: Record<string, string> = {
  '%': 'por ciento', '€': 'euros', $: 'dólares', h: 'horas', k: 'mil', min: 'minutos', s: 'segundos', x: 'veces',
};

/** Números y símbolos como se dicen: «24h» → «veinticuatro horas», «10%» → «diez por ciento», «$500» → «quinientos dólares». */
export function sayNumbers(text: string): string {
  return text
    .replace(/([$€])\s?(\d[\d.]*)/g, (_, sym, num) => `${num} ${sym}`)
    .replace(/(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?(?:\s?(%|€|\$|h\b|k\b|min\b|s\b|x\b))?/g, (_, int: string, dec: string | undefined, unit?: string) => {
      const n = Number(int.replace(/\./g, ''));
      let out = numberToWords(n);
      if (dec) out += ` coma ${dec.split('').map((d) => UNITS[Number(d)]).join(' ')}`;
      if (unit) out += ` ${AFTER[unit] ?? unit}`;
      return out;
    })
    .replace(/(\d+) ([$€])/g, (_, n, sym) => `${n} ${AFTER[sym]}`)
    .replace(/\s+/g, ' ')
    .trim();
}

const wordsOf = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));

/** Parte una frase larga por «, y / pero / porque / que» hasta que todas tengan ≤ 12 palabras. */
function splitLong(sentence: string): string[] {
  const w = wordsOf(sentence);
  if (w.length <= MAX_LINE_WORDS) return [sentence];
  const tokens = sentence.split(/\s+/);
  // Mejor corte: el más cercano a la mitad, en coma o antes de un conector.
  const mid = tokens.length / 2;
  let best = -1;
  let bestD = Infinity;
  for (let i = MIN_LINE_WORDS; i <= tokens.length - MIN_LINE_WORDS; i++) {
    const prev = tokens[i - 1];
    const cur = tokens[i].toLowerCase();
    const ok = /[,;]$/.test(prev) || ['y', 'pero', 'porque', 'que', 'aunque', 'cuando', 'mientras'].includes(cur);
    if (ok && Math.abs(i - mid) < bestD) {
      best = i;
      bestD = Math.abs(i - mid);
    }
  }
  if (best < 0) best = Math.round(mid);
  const a = tokens.slice(0, best).join(' ').replace(/[,;]$/, '');
  const b = tokens.slice(best).join(' ');
  return [...splitLong(a), ...splitLong(b.charAt(0).toUpperCase() + b.slice(1))];
}

export type PreparedScript = {
  lines: string[];
  words: number;
  seconds: number;
  warnings: string[];
};

/**
 * Prepara el texto del usuario para la voz sin cambiarle el sentido (Kit 03 §2):
 * frases de 4-12 palabras, una por línea; números como se dicen; aviso si pasa de ~75 s
 * o si no empieza con gancho. El final no se toca: el CTA lo decide el guion (un anuncio
 * no acaba con «envíaselo»).
 */
export function prepareScript(raw: string): PreparedScript {
  const clean = String(raw ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>{}\\`*_#|~"«»“”]/g, ' ')
    .replace(/\r/g, '');
  const sentences = clean
    .split(/\n+|(?<=[.?!:…])\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => /[\p{L}\p{N}]/u.test(s))
    .map(sayNumbers);
  let lines = sentences.flatMap(splitLong);
  // Frases muy cortas: se pegan a la siguiente (salvo la primera, que puede ser un gancho seco).
  const merged: string[] = [];
  for (const l of lines) {
    const prev = merged[merged.length - 1];
    if (prev && merged.length > 1 && wordsOf(prev).length < 3 && wordsOf(prev).length + wordsOf(l).length <= MAX_LINE_WORDS) {
      merged[merged.length - 1] = `${prev.replace(/[.]$/, ',')} ${l.charAt(0).toLowerCase()}${l.slice(1)}`;
    } else merged.push(l);
  }
  lines = merged.slice(0, 79);
  const warnings: string[] = [];
  const first = lines[0] ?? '';
  if (first && !/[?¿]|\b(nueve|diez|cien|mil|millón|millones|por ciento|de cada|sabías|nadie|todos|nunca|deja)\b/i.test(first)) {
    warnings.push('La primera frase no parece un gancho: empieza con un dato o una pregunta.');
  }
  const words = lines.reduce((n, l) => n + wordsOf(l).length, 0);
  if (words > MAX_WORDS) warnings.push(`Son ${words} palabras (~${Math.round(words / WORDS_PER_S)} s): recorta hasta ~${MAX_WORDS} para no pasar de 75 s.`);
  return { lines, words, seconds: Math.round(words / WORDS_PER_S), warnings };
}

// --- Piezas (Kit 03 §4) y sonidos ---------------------------------------------------

export const PIECES = {
  personas: 'un porcentaje o «X de cada Y»: rejilla de personas que se colorean una a una. detalle: { total, marcadas, color, etiqueta }',
  reloj: 'horas, tiempo, jornada, sueldo: reloj con aguja + barra que se llena. detalle: { etiqueta, color }. accion "parar" = algo se corta',
  anillo: 'un límite o un techo: anillo que se llena con contador. detalle: { desde, hasta, unidad, etiqueta, color }',
  titular: 'un cambio, «pero», «distinto», el nombre de una idea: barrido de luz y titular grande. detalle: { texto (≤ 3 palabras), color, etiqueta }',
  arbol: 'personas, equipo, recomendar, duplicar: árbol de nodos que se duplica. detalle: { niveles (2-4) }',
  curvas: 'comparar dos caminos en el tiempo: dos curvas que se cruzan. detalle: { mala, buena }',
  barras: 'coste, inversión, riesgo, comparar cantidades: barras que crecen. detalle: { items: [{ etiqueta, valor (0-100), color }] }',
  cita: 'un libro, una cita, un autor: tarjeta-portada. detalle: { titulo, autor }',
  cifra: 'dinero o un número grande: contador que rueda. detalle: { valor, prefijo, sufijo, color, etiqueta }',
  cuadricula: '4 opciones o categorías: cuadrícula 2×2 de letras grandes. detalle: { letras: [4], colores: [4] }',
  tu: '«tú», el espectador: ficha amarilla TÚ que se mueve de casilla. detalle: { texto }',
  avion: 'compartir, enviar (el CTA): avión de papel y pill. detalle: { texto }',
  lista: 'pasos o varias cosas: pills que entran una a una. detalle: { items: [≤ 4 textos cortos], color }',
  versus: 'dos opciones frente a frente: dos tarjetas con VS. detalle: { izq, der }',
  escena: 'algo que se HACE o se VE (un oficio, una técnica de deporte, un paso de un tutorial, un evento, un lugar): escena de dibujos animados con los personajes haciendo exactamente lo que dice la frase, a pantalla completa con los subtítulos encima. detalle: { buscar (en INGLÉS, 2-5 palabras clave: "barber fade clippers side"), prompt (en INGLÉS, la FOTO FIJA exacta de ese paso, 2-4 frases: posición de cada personaje y de cada brazo/mano/pierna, qué toca qué, la herramienta y en qué zona, el ESTADO visible en ese momento (pelo: qué zona rapada al cero, dónde está la línea, qué queda largo) y el ángulo de cámara que mejor lo enseña), continua (true si es el MISMO plano que la escena anterior y solo cambia el estado: pasos seguidos de una técnica, como línea → difuminado → resultado; si no, false), marcas (0-2 flechas con rótulo que señalan el detalle fino del paso que la imagen no deja claro solo: [{ texto: en español, MAYÚSCULAS, ≤ 3 palabras, p. ej. "MANO AL BÍCEPS", "LÍNEA AQUÍ"; objetivo: en INGLÉS, qué parte exacta de la imagen señala, p. ej. "the right hand of the attacker on his left biceps" }]), etiqueta (opcional, ≤ 3 palabras) }',
  sigue: 'la misma pieza de la frase anterior continúa (se transforma). Usa accion: "parar" | "resaltar" | "subir"',
} as const;
export type Piece = keyof typeof PIECES;
export const PIECE_IDS = Object.keys(PIECES) as Piece[];

/** Categorías de sonido (estilo/SONIDOS.md) que la IA puede pedir. */
export const SOUND_CATS = ['pop', 'whoosh', 'whoosh-suave', 'golpe', 'dinero', 'tic', 'error', 'exito', 'brillo', 'deslizar',
  'clic', 'papel', 'notificacion', 'campana', 'rebote', 'cuenta-atras'] as const;

export type SceneColor = 'rosa' | 'verde' | 'amarillo';
export type Scene = {
  frase: number; // 1..n
  clave: string;
  rotulo?: string;
  pieza: Piece;
  accion?: string;
  en_palabra?: string;
  detalle?: Record<string, unknown>;
  sonido?: { categoria: string; en_palabra?: string } | null;
};
export type ScenePlan = { escenas: Scene[]; ganchos?: string[]; reparto?: string; escenario?: string };

const clip = (s: unknown, n: number) => String(s ?? '').replace(/[<>]/g, '').trim().slice(0, n);

/** Máximo de escenas reales por vídeo (cada una es una búsqueda y, si no hay, una imagen generada). */
export const MAX_REAL_SCENES = 10;

/** Detalle de una «escena» real: búsqueda y prompt en inglés, sin caracteres raros. */
function realDetail(d: unknown): Record<string, unknown> {
  const o = d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
  const plain = (x: unknown, n: number) => String(x ?? '').replace(/[^\p{L}\p{N} ,.'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const marcas = (Array.isArray(o.marcas) ? o.marcas : [])
    .map((m) => (m && typeof m === 'object' ? (m as Record<string, unknown>) : {}))
    .map((m) => ({ texto: plain(m.texto, 24), objetivo: plain(m.objetivo, 160) }))
    .filter((m) => m.texto && m.objetivo)
    .slice(0, 2);
  return { ...o, buscar: plain(o.buscar, 60), prompt: plain(o.prompt || o.buscar, 450), etiqueta: o.etiqueta ? plain(o.etiqueta, 30) : undefined, continua: o.continua === true, marcas };
}

/**
 * Limpia el plan de la IA: una escena por frase (las que falten → «sigue»), piezas
 * válidas, la primera no puede ser «sigue», sonidos solo de la lista y como mucho
 * en la mitad de las escenas (Kit: entre un tercio y la mitad sin sonido).
 */
export function normalizePlan(plan: Partial<ScenePlan> | null | undefined, lines: readonly string[]): ScenePlan {
  const byLine = new Map<number, Scene>();
  for (const s of plan?.escenas ?? []) {
    const frase = Math.round(Number(s?.frase));
    if (!(frase >= 1 && frase <= lines.length) || byLine.has(frase)) continue;
    const pieza = (PIECE_IDS as string[]).includes(String(s.pieza)) ? (s.pieza as Piece) : 'titular';
    const cat = s.sonido && (SOUND_CATS as readonly string[]).includes(String(s.sonido.categoria)) ? String(s.sonido.categoria) : null;
    byLine.set(frase, {
      frase,
      clave: clip(s.clave, 40),
      rotulo: s.rotulo ? clip(s.rotulo, 40).toUpperCase() : undefined,
      pieza,
      accion: s.accion ? clip(s.accion, 30) : undefined,
      en_palabra: s.en_palabra ? clip(s.en_palabra, 40) : undefined,
      detalle: pieza === 'escena' ? realDetail(s.detalle) : s.detalle && typeof s.detalle === 'object' ? s.detalle : {},
      sonido: cat ? { categoria: cat, en_palabra: s.sonido?.en_palabra ? clip(s.sonido.en_palabra, 40) : undefined } : null,
    });
  }
  const escenas: Scene[] = lines.map((line, i) => {
    const got = byLine.get(i + 1);
    if (got) return got;
    return { frase: i + 1, clave: '', pieza: 'sigue', accion: 'resaltar', detalle: {}, sonido: null };
  });
  // Escenas reales: con búsqueda y como mucho MAX_REAL_SCENES (las demás, titular).
  let reales = 0;
  escenas.forEach((sc, i) => {
    if (sc.pieza !== 'escena') return;
    if (!sc.detalle?.buscar || ++reales > MAX_REAL_SCENES) {
      escenas[i] = { ...sc, pieza: 'titular', detalle: { texto: String(sc.detalle?.etiqueta || sc.clave || lines[i].split(/\s+/).slice(0, 3).join(' ')) } };
    }
  });
  if (escenas[0].pieza === 'sigue') escenas[0] = { ...escenas[0], pieza: 'titular', detalle: { texto: lines[0].split(/\s+/).slice(0, 3).join(' ') } };
  // Como mucho la mitad con sonido, quitando repartido (no todos los del final).
  const sounded = escenas.filter((s) => s.sonido);
  const maxSound = Math.ceil(escenas.length / 2);
  if (sounded.length > maxSound) {
    sounded.forEach((s, j) => {
      if (Math.floor(((j + 1) * maxSound) / sounded.length) === Math.floor((j * maxSound) / sounded.length)) s.sonido = null;
    });
  }
  const ganchos = (plan?.ganchos ?? []).map((g) => clip(g, 160)).filter((g) => g.split(/\s+/).length >= 3).slice(0, 3);
  const out: ScenePlan = { escenas, ganchos };
  if (plan?.reparto) out.reparto = clip(plan.reparto, 500);
  if (plan?.escenario) out.escenario = clip(plan.escenario, 300);
  return out;
}

export const STATUS_LABEL: Record<string, string> = {
  guiones: 'Elige el guion', queued: 'En cola', running: 'Generando…', ready: 'Lista', failed: 'Ha fallado', approved: 'Aprobada', discarded: 'Descartada', scheduled: 'Programada', published: 'Publicada',
};

// --- Las 10 variantes (Kit 03 §8) --------------------------------------------------

export const PALETTES = {
  neon: { bg: '#0A0E15', bg2: '#121a26', grid: 'rgba(255,255,255,.045)', ink: '#FFFFFF', said: '#8B93A1', label: '#5C6573', card: 'rgba(255,255,255,.025)', muted: '#3a4454', track: '#1d2430', bad: '#FF3D71', good: '#22E4A3', key: '#FCEB0D', glow: 1, keyText: '#FFFFFF' },
  crema: { bg: '#F3EBDD', bg2: '#FBF6EC', grid: 'rgba(31,59,45,.07)', ink: '#1F3B2D', said: '#7d8a80', label: '#7d8a80', card: 'rgba(255,255,255,.55)', muted: '#c9bfae', track: '#e4dccd', bad: '#D6455D', good: '#1E8A5F', key: '#E0A800', glow: 0, keyText: '#1F3B2D' },
  blanco: { bg: '#FFFFFF', bg2: '#F6F6F8', grid: 'rgba(0,0,0,.05)', ink: '#111418', said: '#8a9099', label: '#8a9099', card: 'rgba(0,0,0,.02)', muted: '#cfd3da', track: '#eceef2', bad: '#E5484D', good: '#12A57A', key: '#F5C400', glow: 0, keyText: '#111418' },
} as const;
export type PaletteId = keyof typeof PALETTES;

export type AnimVariant = {
  i: number;
  paleta: PaletteId;
  subtitulos: 'karaoke' | 'palabra';
  final: 'bucle' | 'frase';
  gancho: number; // 0 = el del guion; 1-3 = ganchos alternativos del plan
  musica: 'lofi' | 'chill' | 'epica';
  voz: string;
  velocidad: number;
};

/** La primera versión: lo que dice el Kit por defecto. */
export function firstVariant(voice: string): AnimVariant {
  return { i: 0, paleta: 'neon', subtitulos: 'karaoke', final: 'bucle', gancho: 0, musica: 'lofi', voz: voice, velocidad: 1.05 };
}

/**
 * Diez variantes que Instagram no vea iguales: cambian al menos 3 cosas cada una
 * (gancho, voz, velocidad, música, paleta —2 de 10 claras—, subtítulos, final).
 */
export function animVariants(n: number, choice: { voice?: string | null; gender?: Gender | null; hooks?: number } = {}): AnimVariant[] {
  const hooks = Math.max(1, Math.min(4, (choice.hooks ?? 0) + 1));
  const SPEEDS = [1.05, 1.0, 1.1, 1.08, 1.02, 1.12, 1.05, 1.0, 1.1, 1.06];
  const MUSIC = ['lofi', 'chill', 'epica'] as const;
  return Array.from({ length: n }, (_, i) => ({
    i,
    paleta: i === 3 ? 'crema' : i === 7 ? 'blanco' : 'neon',
    subtitulos: i % 3 === 2 ? 'palabra' : 'karaoke',
    final: i % 2 === 1 ? 'frase' : 'bucle',
    gancho: i % hooks,
    musica: MUSIC[i % MUSIC.length],
    voz: voiceForVariant(i, { voice: choice.voice, gender: choice.gender }),
    velocidad: SPEEDS[i % SPEEDS.length],
  }));
}

/** El guion de una variante: cambia la primera frase si hay gancho alternativo. */
export function scriptFor(script: readonly string[], plan: ScenePlan | null, v: Pick<AnimVariant, 'gancho'>): string[] {
  const alt = v.gancho > 0 ? plan?.ganchos?.[v.gancho - 1] : null;
  return alt ? [sayNumbers(alt), ...script.slice(1)] : [...script];
}
