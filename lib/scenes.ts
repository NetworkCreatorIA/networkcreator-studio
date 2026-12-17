// Escenas animadas que ilustran lo que se dice (Reglas-de-estilo.md → «Ilustrar
// lo que se dice»): tarjetas que entran bajo el pecho cuando el vídeo nombra
// algo concreto (una cifra, unos días, unos años, una lista…).
//
// Puro y sin dependencias: lo usan la app (la IA propone escenas) y el worker
// (las coloca en el tiempo y las pinta con worker/scenes.mjs).

export const SCENE_TYPES = ['semana', 'fechas', 'contador', 'cifra', 'lista', 'versus', 'cita', 'aviso', 'progreso'] as const;
export type SceneType = (typeof SCENE_TYPES)[number];

export type SceneProps = {
  /** semana: días marcados (por defecto los 7). */
  days?: number;
  /** fechas / lista: 2–4 elementos. */
  items?: string[];
  /** contador: de → a, con prefijo/sufijo (« €», «%», « días»). */
  from?: number;
  to?: number;
  prefix?: string;
  suffix?: string;
  /** cifra: el número o la palabra grande («15 DÍAS», «2027»). */
  value?: string;
  /** Línea pequeña de contexto. */
  label?: string;
  /** versus: las dos columnas. */
  left?: string;
  right?: string;
  leftLabel?: string;
  rightLabel?: string;
  /** cita / aviso. */
  text?: string;
  title?: string;
  app?: string;
};

/** Escena colocada en el vídeo final (segundos). */
export type Scene = { type: SceneType; start: number; end: number; props: SceneProps; why?: string };

/** Lo que propone la IA: el tipo, las palabras exactas en que debe entrar y sus datos. */
export type SceneIdea = { type: SceneType; said: string } & SceneProps;

type Word = { start: number; end: number; text: string };

export const isSceneType = (t: unknown): t is SceneType => (SCENE_TYPES as readonly string[]).includes(t as string);

const clip = (s: unknown, n: number) => String(s ?? '').replace(/[<>{}\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN);

/** Limpia lo que propone la IA: tipo válido, textos cortos, números de verdad. Devuelve null si no sirve. */
export function cleanIdea(raw: unknown): SceneIdea | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isSceneType(r.type)) return null;
  const said = clip(r.said, 80);
  if (!said) return null;
  const out: SceneIdea = { type: r.type, said };
  const label = clip(r.label, 34);
  if (label) out.label = label;
  const items = Array.isArray(r.items) ? r.items.map((x) => clip(x, r.type === 'fechas' ? 10 : 26)).filter(Boolean).slice(0, 4) : [];
  switch (r.type) {
    case 'semana': {
      const d = num(r.days);
      if (d >= 1 && d <= 7) out.days = Math.round(d);
      return out;
    }
    case 'fechas':
    case 'lista':
      if (items.length < 2) return null;
      out.items = items;
      return out;
    case 'contador': {
      const to = num(r.to);
      if (!Number.isFinite(to) || Math.abs(to) > 1e9) return null;
      out.to = to;
      const from = num(r.from);
      out.from = Number.isFinite(from) && Math.abs(from) <= 1e9 ? from : 0;
      if (out.from === out.to) return null;
      const prefix = clip(r.prefix, 4);
      const suffix = clip(r.suffix, 12);
      if (prefix) out.prefix = prefix;
      if (suffix) out.suffix = suffix;
      return out;
    }
    case 'cifra': {
      const value = clip(r.value, 10);
      if (!value) return null;
      out.value = value;
      return out;
    }
    case 'versus': {
      const left = clip(r.left, 22);
      const right = clip(r.right, 22);
      if (!left || !right) return null;
      Object.assign(out, { left, right, leftLabel: clip(r.leftLabel, 12) || 'ANTES', rightLabel: clip(r.rightLabel, 12) || 'AHORA' });
      return out;
    }
    case 'cita': {
      const text = clip(r.text, 90);
      if (!text) return null;
      out.text = text;
      return out;
    }
    case 'aviso': {
      const title = clip(r.title, 32);
      const text = clip(r.text, 60);
      if (!title && !text) return null;
      Object.assign(out, { title: title || text, ...(title && text ? { text } : {}), app: clip(r.app, 16) || 'Notificación' });
      return out;
    }
    case 'progreso': {
      const v = num(r.to);
      if (!(v > 0 && v <= 100)) return null;
      out.to = Math.round(v);
      return out;
    }
  }
}

// ── Encontrar en la transcripción el momento en que se dice algo ──

const norm = (t: string) =>
  t.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ%€$]+/g, ' ').trim();

/** Índice de la palabra en que empieza `said` (o -1). Admite que la IA no lo copie letra a letra. */
export function findSaid(words: Word[], said: string): number {
  const want = norm(said).split(' ').filter(Boolean);
  if (!want.length) return -1;
  const have = words.map((w) => norm(w.text));
  let best = -1;
  let bestScore = 0;
  for (let i = 0; i < have.length; i++) {
    let score = 0;
    for (let j = 0; j < want.length && i + j < have.length; j++) if (have[i + j] && have[i + j] === want[j]) score++;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return bestScore >= Math.max(1, Math.ceil(want.length * 0.6)) ? best : -1;
}

// ── Detección sin IA: lo concreto que se nombra ──

const NUM_WORDS: Record<string, number> = {
  uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
  cien: 100, ciento: 100, doscientos: 200, trescientos: 300, quinientos: 500, mil: 1000,
};
const UNITS: Record<string, string> = {
  dia: 'DÍAS', dias: 'DÍAS', semana: 'SEMANAS', semanas: 'SEMANAS', mes: 'MESES', meses: 'MESES', ano: 'AÑOS', anos: 'AÑOS',
  hora: 'HORAS', horas: 'HORAS', minuto: 'MINUTOS', minutos: 'MINUTOS', kilo: 'KILOS', kilos: 'KILOS', km: 'KM',
  seguidores: 'SEGUIDORES', clientes: 'CLIENTES', personas: 'PERSONAS', veces: 'VECES', videos: 'VÍDEOS', reels: 'REELS',
  libros: 'LIBROS', paises: 'PAÍSES', ventas: 'VENTAS', visitas: 'VISITAS', likes: 'LIKES',
};
const MONEY = new Set(['€', 'euro', 'euros', 'dolar', 'dolares', '$', 'pavos', 'k']);
const DAILY = [['todos', 'los', 'dias'], ['cada', 'dia'], ['todas', 'las', 'semanas'], ['de', 'lunes', 'a']];

/** Lee un número de una palabra («15», «15.000», «quince», «2k»). */
export function readNumber(text: string): number {
  const t = norm(text).replace(/\s/g, '');
  if (!t) return Number.NaN;
  if (t in NUM_WORDS) return NUM_WORDS[t];
  const m = /^(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d+)?)(k|%|€|\$)?$/.exec(t);
  if (!m) return Number.NaN;
  let n = /^\d{1,3}([.,]\d{3})+$/.test(m[1]) ? Number(m[1].replace(/[.,]/g, '')) : Number(m[1].replace(',', '.'));
  if (m[2] === 'k') n *= 1000;
  return n;
}

const fmt = (n: number) => (Math.abs(n) >= 10000 ? n.toLocaleString('es-ES') : String(n));

/** Ideas de escena a partir de lo que se dice (sin IA). Cada una con la palabra en que entra. */
export function detectScenes(words: Word[]): { at: number; idea: SceneIdea }[] {
  const out: { at: number; idea: SceneIdea }[] = [];
  const n = words.map((w) => norm(w.text));
  const years: { at: number; y: string }[] = [];
  for (let i = 0; i < words.length; i++) {
    const raw = n[i];
    const next = n[i + 1] ?? '';
    // Años sueltos (2024, 2025…): si salen varios, una fila de fechas; si es uno, la cifra.
    if (/^(19|20)\d\d$/.test(raw)) {
      years.push({ at: i, y: raw });
      continue;
    }
    if (DAILY.some((seq) => seq.every((s, j) => n[i + j] === s))) {
      out.push({ at: i, idea: { type: 'semana', said: words.slice(i, i + 3).map((w) => w.text).join(' ') } });
      continue;
    }
    const v = readNumber(words[i].text);
    if (!Number.isFinite(v) || v <= 1) continue;
    const said = words.slice(i, i + 2).map((w) => w.text).join(' ');
    const pct = /%$/.test(norm(words[i].text).replace(/\s/g, '')) || next === '%' || next === 'por' && n[i + 2] === 'ciento';
    if (pct && v <= 100) {
      out.push({ at: i, idea: { type: 'progreso', said, to: v } });
    } else if (MONEY.has(next) || /[€$]$/.test(words[i].text)) {
      const to = next === 'k' ? v * 1000 : v;
      out.push({ at: i, idea: v >= 100 ? { type: 'contador', said, from: 0, to, suffix: ' €' } : { type: 'cifra', said, value: `${fmt(to)} €` } });
    } else if (next in UNITS) {
      out.push({ at: i, idea: v >= 100 ? { type: 'contador', said, from: 0, to: v, suffix: ` ${UNITS[next]}` } : { type: 'cifra', said, value: `${fmt(v)} ${UNITS[next]}`.slice(0, 10) } });
    } else if (v >= 1000) {
      out.push({ at: i, idea: { type: 'contador', said, from: 0, to: v } });
    }
  }
  if (years.length >= 2) {
    const uniq = [...new Set(years.map((y) => y.y))];
    if (uniq.length >= 2) {
      out.push({ at: years[0].at, idea: { type: 'fechas', said: words[years[0].at].text, items: uniq.slice(0, 4) } });
    } else {
      out.push({ at: years[0].at, idea: { type: 'cifra', said: words[years[0].at].text, value: uniq[0] } });
    }
  } else if (years.length === 1) {
    out.push({ at: years[0].at, idea: { type: 'cifra', said: words[years[0].at].text, value: years[0].y } });
  }
  return out.sort((a, b) => a.at - b.at);
}

// ── Plan de un vídeo ──

/** Cuánto se queda una escena en pantalla (s). */
export const SCENE_MIN_S = 1.6;
export const SCENE_MAX_S = 2.8;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Cuántas escenas le caben a un vídeo: < 20 s → 2–4; más largo, ~1 cada 6 s (máx. 8). */
export const sceneBudget = (durationS: number) => Math.max(1, Math.min(8, Math.round(durationS / (durationS < 20 ? 5 : 6))));

/**
 * Elige y coloca las escenas de un vídeo: primero las que propuso la IA (encontradas
 * en la transcripción), luego las que se detectan solas. Cada variante (h) se queda
 * con una selección distinta. Nunca dos a la vez ni pegadas, nunca en el primer
 * segundo y medio (gancho) ni pasado el final.
 */
export function planScenes({ words, ideas = [], durationS, h = 0, after = 1.5 }: {
  words: Word[]; ideas?: SceneIdea[]; durationS: number; h?: number; after?: number;
}): Scene[] {
  if (!words.length || !(durationS > 3)) return [];
  const r = rng(h * 2654435761 + 17);
  const cands: { at: number; idea: SceneIdea; ai: boolean }[] = [];
  for (const idea of ideas) {
    const at = findSaid(words, idea.said);
    if (at >= 0) cands.push({ at, idea, ai: true });
  }
  for (const c of detectScenes(words)) cands.push({ ...c, ai: false });
  // Una por momento: si la IA y la detección coinciden, gana la IA.
  const byWord = new Map<number, (typeof cands)[number]>();
  for (const c of cands) {
    const prev = byWord.get(c.at);
    if (!prev || (c.ai && !prev.ai)) byWord.set(c.at, c);
  }
  // Cada variante: un orden distinto de preferencia (la IA primero, con algo de azar).
  const pool = [...byWord.values()].map((c) => ({ ...c, w: (c.ai ? 1 : 0.6) * (0.55 + r()) }));
  pool.sort((a, b) => b.w - a.w);
  const budget = Math.min(sceneBudget(durationS), Math.max(1, Math.round(pool.length * (0.6 + r() * 0.4))));
  const chosen: Scene[] = [];
  const used = new Set<SceneType>();
  for (const c of pool) {
    if (chosen.length >= budget) break;
    const start = Math.max(0, words[c.at].start - 0.08);
    if (start < after || start > durationS - SCENE_MIN_S) continue;
    // Variedad: el mismo tipo solo se repite si no hay otra cosa.
    if (used.has(c.idea.type) && pool.some((o) => !used.has(o.idea.type) && o !== c && !chosen.some((s) => Math.abs(s.start - o.at) < 0.01))) {
      if (r() < 0.6) continue;
    }
    if (chosen.some((s) => start < s.end + 0.6 && start + SCENE_MIN_S > s.start - 0.6)) continue;
    const { type, said: _said, ...props } = c.idea;
    chosen.push({ type, start: +start.toFixed(3), end: +Math.min(durationS - 0.2, start + SCENE_MAX_S).toFixed(3), props, why: `dice «${c.idea.said}»` });
    used.add(type);
  }
  chosen.sort((a, b) => a.start - b.start);
  // Que una no pise a la siguiente.
  for (let i = 0; i < chosen.length - 1; i++) {
    chosen[i].end = +Math.max(chosen[i].start + SCENE_MIN_S, Math.min(chosen[i].end, chosen[i + 1].start - 0.3)).toFixed(3);
  }
  return chosen.filter((s) => s.end - s.start >= SCENE_MIN_S - 0.01);
}
