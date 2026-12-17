// Voces en off del formato C (Kit para la app · 04-VOCES.md).
//
// Gratis: corren en el worker (Kokoro y Piper, worker/tts/voz.py), sin cuentas
// ni claves. Piper y espeak-ng son GPL: solo en el servidor, nunca en la app.
// Premium («mi propia voz»): ElevenLabs con la clave en las variables del worker.
// Nunca se copian voces de personas reales: solo catálogo o la del propio usuario.

export type Gender = 'hombre' | 'mujer';

export type FreeVoice = {
  id: string;
  name: string;
  label: string; // como se enseña: «Hombre 1 · Dave»
  gender: Gender;
  accent: string;
  engine: 'kokoro' | 'piper';
  license: string;
  attribution: string | null; // va en la página de Créditos (no en el vídeo)
};

const SHARVARD = 'Voz basada en el corpus Sharvard (Aubanel et al., Universidad de Edimburgo), licencia CC BY 3.0.';

// Las 6 que se enseñan. El orden es el de la app: la primera de cada género es la de por defecto.
export const VOICES: readonly FreeVoice[] = [
  { id: 'hombre-dave', name: 'Dave', label: 'Hombre 1 · Dave', gender: 'hombre', accent: 'España', engine: 'piper', license: 'datos CC0', attribution: null },
  { id: 'hombre-alex', name: 'Alex', label: 'Hombre 2 · Alex', gender: 'hombre', accent: 'neutro', engine: 'kokoro', license: 'Apache-2.0', attribution: null },
  { id: 'hombre-santa', name: 'Santa', label: 'Hombre 3 · Santa', gender: 'hombre', accent: 'neutro, grave', engine: 'kokoro', license: 'Apache-2.0', attribution: null },
  { id: 'mujer-dora', name: 'Dora', label: 'Mujer 1 · Dora', gender: 'mujer', accent: 'neutro', engine: 'kokoro', license: 'Apache-2.0', attribution: null },
  { id: 'mujer-sara', name: 'Sara', label: 'Mujer 2 · Sara', gender: 'mujer', accent: 'España', engine: 'piper', license: 'datos CC BY 3.0', attribution: SHARVARD },
  { id: 'mujer-valeria', name: 'Valeria', label: 'Mujer 3 · Valeria', gender: 'mujer', accent: 'México', engine: 'piper', license: 'Apache-2.0', attribution: null },
];

export const DEFAULT_VOICE: Record<Gender, string> = { hombre: 'hombre-dave', mujer: 'mujer-dora' };

/** Velocidad que elige el usuario (multiplica la de la voz, que ya va a ritmo de reel). */
export const SPEEDS = { lenta: 0.95, normal: 1, rapida: 1.1 } as const;
export type Speed = keyof typeof SPEEDS;

/** Prefijo de una voz clonada del usuario: 'propia:<uuid de studio_voices>'. */
export const OWN_PREFIX = 'propia:';

export const voiceById = (id: string | null | undefined) => VOICES.find((v) => v.id === id) ?? null;
export const isFreeVoice = (id: unknown): id is string => typeof id === 'string' && VOICES.some((v) => v.id === id);
export const isOwnVoice = (id: unknown): id is string =>
  typeof id === 'string' && /^propia:[0-9a-f-]{36}$/i.test(id);
export const voicesOf = (g: Gender) => VOICES.filter((v) => v.gender === g);
export const sampleUrl = (id: string) => `/voces/${id}.m4a`;

/**
 * Voz de cada una de las 10 variantes (§8): si el usuario eligió una, todas con
 * esa; si eligió solo el género, se rotan las 3 de ese género; si nada, las 6.
 */
export function voiceForVariant(i: number, choice: { voice?: string | null; gender?: Gender | null } = {}): string {
  if (choice.voice && (isFreeVoice(choice.voice) || isOwnVoice(choice.voice))) return choice.voice;
  const pool = choice.gender ? voicesOf(choice.gender) : VOICES;
  return pool[((i % pool.length) + pool.length) % pool.length].id;
}

/** Atribuciones que pide la licencia de las voces (página de Créditos). */
export const VOICE_CREDITS = VOICES.filter((v) => v.attribution).map((v) => ({ voice: v.label, text: v.attribution! }));

// --- Guion → frases que la voz puede leer ------------------------------------

export const MAX_LINES = 80;
export const MAX_LINE_CHARS = 220;
export const TEST_MAX_CHARS = 240;

/** Limpia el guion: una frase por línea, sin vacías ni símbolos que la voz lee mal. */
export function cleanLines(raw: string | readonly string[]): string[] {
  const list = typeof raw === 'string' ? raw.split(/\r?\n/) : [...raw];
  return list
    .map((l) => String(l).replace(/<[^>]*>/g, ' ').replace(/[<>{}\\`*_#|~]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_LINE_CHARS))
    .filter((l) => /[\p{L}\p{N}]/u.test(l))
    .slice(0, MAX_LINES);
}

// --- «Mi propia voz» -----------------------------------------------------------

/** Lo que acepta el usuario, tal cual se guarda en studio_voices.consent_text. */
export const CLONE_CONSENT =
  'Confirmo que esta es mi voz y autorizo a Network Creator Studio a usarla para generar mis vídeos.';
export const CLONE_MIN_S = 60;
export const CLONE_MAX_S = 180;

// --- Control de calidad de la voz (04-VOCES.md §1) -----------------------------
// Se transcribe la voz generada y cada frase se compara con el guion. La que no
// coincide se vuelve a generar sola (primero un 5 % más lenta).

const UNITS_ES: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiuno: 21, veintiun: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400,
  quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900,
};
const fold = (w: string) => w.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ%]/g, '');

/** Palabras normalizadas; los números (en cifra o en letra) pasan a cifra para comparar «nueve» con «9». */
export function speechTokens(text: string): string[] {
  const raw = text.split(/\s+/).map(fold).filter(Boolean);
  const out: string[] = [];
  let acc: number | null = null;
  const flush = () => {
    if (acc !== null) out.push(String(acc));
    acc = null;
  };
  for (const w of raw) {
    if (w in UNITS_ES) {
      const v = UNITS_ES[w];
      acc = acc === null ? v : acc % 100 === 0 && v < 100 ? acc + v : acc >= 20 && acc % 10 === 0 && v < 10 ? acc + v : (flush(), v);
    } else if (w === 'y' && acc !== null && acc >= 20 && acc % 10 === 0) {
      continue; // «treinta y dos»
    } else if (w === 'mil' && (acc ?? 1) < 1000) {
      acc = (acc ?? 1) * 1000;
    } else if (/^\d+%?$/.test(w)) {
      flush();
      out.push(w.replace('%', ''));
      if (w.endsWith('%')) out.push('porciento');
    } else {
      flush();
      out.push(w);
    }
  }
  flush();
  // «por ciento» y «%» se comparan igual
  return out.flatMap((t, i, a) => (t === 'por' && a[i + 1] === '100' ? ['porciento'] : t === '100' && a[i - 1] === 'por' ? [] : [t]));
}

/** Qué parte de las palabras del guion se oye (0–1), en orden. */
export function lineMatch(script: string, heard: string): number {
  const want = speechTokens(script);
  const have = speechTokens(heard);
  if (!want.length) return 1;
  // Subsecuencia común más larga: tolera palabras de más y en otro trozo.
  const dp = Array.from({ length: want.length + 1 }, () => new Array<number>(have.length + 1).fill(0));
  for (let i = 1; i <= want.length; i++)
    for (let j = 1; j <= have.length; j++)
      dp[i][j] = want[i - 1] === have[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[want.length][have.length] / want.length;
}

export const LINE_OK = 0.8;

type Timed = { s: number; e: number; text: string };
type HeardWord = { start: number; end: number; text: string };

/** Frases que no se oyen bien (índices desde 0), repartiendo lo transcrito por tiempos. */
export function badLines(lines: readonly Timed[], heard: readonly HeardWord[], ok = LINE_OK): number[] {
  const bad: number[] = [];
  lines.forEach((l, i) => {
    const mid = (w: HeardWord) => (w.start + w.end) / 2;
    const said = heard.filter((w) => mid(w) >= l.s - 0.2 && mid(w) <= l.e + 0.2).map((w) => w.text).join(' ');
    if (lineMatch(l.text, said) < ok) bad.push(i);
  });
  return bad;
}
