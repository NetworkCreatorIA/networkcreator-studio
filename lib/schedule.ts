// Horarios del día: repartimos las publicaciones entre las 9:00 y las 21:00
// (hora de Madrid por defecto) y alternamos clips para que no salgan seguidas
// dos variantes del mismo vídeo.

export const DEFAULT_TZ = 'Europe/Madrid';

/** Diferencia en minutos entre la hora local de `tz` y UTC en ese instante. */
function tzOffsetMinutes(at: Date, tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(at).map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** Instante UTC de una hora local (fecha 'YYYY-MM-DD', minutos desde las 00:00). */
export function localToUtc(date: string, minutes: number, tz = DEFAULT_TZ) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, 0, minutes));
  // Dos pasadas por si el cambio de hora cae justo en medio.
  let t = guess.getTime() - tzOffsetMinutes(guess, tz) * 60000;
  t = guess.getTime() - tzOffsetMinutes(new Date(t), tz) * 60000;
  return new Date(t);
}

/** Fecha local 'YYYY-MM-DD' de un instante. */
export function localDate(at: Date, tz = DEFAULT_TZ) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

/**
 * `n` horas repartidas a partes iguales entre `startHour` y `endHour`
 * (ambas incluidas), redondeadas a 5 minutos.
 */
export function daySlots(date: string, n: number, opts: { tz?: string; startHour?: number; endHour?: number } = {}) {
  const { tz = DEFAULT_TZ, startHour = 9, endHour = 21 } = opts;
  if (n <= 0) return [];
  const start = startHour * 60;
  const span = (endHour - startHour) * 60;
  return Array.from({ length: n }, (_, i) => {
    const raw = n === 1 ? start : start + (span * i) / (n - 1);
    return localToUtc(date, Math.round(raw / 5) * 5, tz);
  });
}

/** Ordena variantes alternando clips (round-robin) y se queda con `n`. */
export function interleaveByClip<T extends { clip_id: string }>(items: T[], n: number): T[] {
  const groups = new Map<string, T[]>();
  for (const it of items) {
    const g = groups.get(it.clip_id);
    if (g) g.push(it);
    else groups.set(it.clip_id, [it]);
  }
  const queues = [...groups.values()];
  const out: T[] = [];
  while (out.length < n && queues.some((q) => q.length)) {
    for (const q of queues) {
      const it = q.shift();
      if (it) out.push(it);
      if (out.length >= n) break;
    }
  }
  return out;
}

/** 'YYYY-MM-DD' + n días (sin líos de horario de verano: se cuenta en UTC). */
export function addDays(date: string, n: number) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Programar un proyecto con el visto bueno del usuario: elige día, hora de
// empezar y cada cuánto sale un reel. Puede pasar de medianoche (se publican
// aunque esté durmiendo).
// ---------------------------------------------------------------------------

/** Cada cuánto sale un reel (minutos). */
export const INTERVALS = [30, 60, 90, 120] as const;
export const RECOMMENDED_EVERY = 60;
export const RECOMMENDED_START = 9 * 60;
/** Margen mínimo entre dos vídeos de la misma cuenta. */
export const MIN_GAP_MIN = 10;

/** `n` instantes desde `startMin` (hora local de `date`) cada `everyMin` minutos. */
export function intervalSlots(date: string, startMin: number, everyMin: number, n: number, tz = DEFAULT_TZ) {
  return Array.from({ length: Math.max(0, n) }, (_, i) => localToUtc(date, startMin + i * everyMin, tz));
}

const hhmmTz = (at: Date, tz: string) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

/**
 * ¿Se puede programar así? Devuelve el motivo si no (en castellano, para el
 * usuario) o null. `taken`: instantes (ms) ya programados en la cuenta.
 */
export function checkPlan(opts: { slots: Date[]; taken: number[]; dailyLimit: number; now: Date; tz?: string }): string | null {
  const { slots, taken, dailyLimit, now, tz = DEFAULT_TZ } = opts;
  if (!slots.length) return 'Elige al menos un vídeo.';
  if (slots[0].getTime() < now.getTime() + 5 * 60000) return 'Esa hora ya ha pasado. Elige una hora más tarde u otro día.';
  for (const s of slots) {
    const hit = taken.find((t) => Math.abs(t - s.getTime()) < MIN_GAP_MIN * 60000);
    if (hit !== undefined) return `Choca con otro vídeo que ya sale a las ${hhmmTz(new Date(hit), tz)}. Empieza más tarde u otro día.`;
  }
  const perDay = new Map<string, number>();
  for (const t of taken) perDay.set(localDate(new Date(t), tz), (perDay.get(localDate(new Date(t), tz)) ?? 0) + 1);
  const mine = new Map<string, number>();
  for (const s of slots) mine.set(localDate(s, tz), (mine.get(localDate(s, tz)) ?? 0) + 1);
  for (const [day, n] of mine) {
    const before = perDay.get(day) ?? 0;
    if (before + n > dailyLimit) {
      const label = new Intl.DateTimeFormat('es-ES', { timeZone: tz, weekday: 'long', day: 'numeric' }).format(localToUtc(day, 12 * 60, tz));
      return before
        ? `El ${label} ya tienes ${before} vídeos y tu plan permite ${dailyLimit} al día. Elige otro día.`
        : `Tu plan permite ${dailyLimit} vídeos al día y aquí caen ${n} el ${label}. Elige otro intervalo.`;
    }
  }
  return null;
}

/**
 * Primera propuesta que cabe, desde hoy: a las 9:00; si ese día ya hay otro
 * proyecto, intercalado a las medias (9:30, 10:30…) o justo después del
 * último; si hoy ya es tarde, en la próxima media hora.
 */
export function suggestStart(opts: {
  taken: number[];
  n: number;
  dailyLimit: number;
  now: Date;
  everyMin?: number;
  days?: number;
  /** Empezar a buscar este día ('YYYY-MM-DD') en vez de hoy. */
  from?: string;
  tz?: string;
}): { date: string; startMin: number } | null {
  const { taken, n, dailyLimit, now, everyMin = RECOMMENDED_EVERY, days = 30, tz = DEFAULT_TZ } = opts;
  if (n <= 0 || dailyLimit <= 0) return null;
  const today = localDate(now, tz);
  const first = opts.from && opts.from > today ? opts.from : today;
  const up = (m: number, step: number) => Math.ceil(m / step) * step;
  for (let i = 0; i < days; i++) {
    const date = addDays(first, i);
    const d = date === today ? 0 : 1;
    const dayStart = localToUtc(date, 0, tz).getTime();
    const dayEnd = localToUtc(date, 24 * 60, tz).getTime();
    const lastOfDay = taken.filter((t) => t >= dayStart && t < dayEnd).sort((a, b) => b - a)[0];
    const earliest = d === 0 ? Math.max(RECOMMENDED_START, up((now.getTime() - dayStart) / 60000 + 15, 30)) : RECOMMENDED_START;
    const candidates = [earliest, earliest + 30, earliest + 15, earliest + 45];
    if (lastOfDay !== undefined) candidates.push(up((lastOfDay - dayStart) / 60000 + everyMin, 5));
    for (const start of candidates) {
      if (start > 23 * 60) continue;
      const slots = intervalSlots(date, start, everyMin, n, tz);
      if (!checkPlan({ slots, taken, dailyLimit, now, tz })) return { date, startMin: start };
    }
  }
  return null;
}
