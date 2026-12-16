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

/**
 * Reparte las variantes listas por los próximos días: cada día hasta
 * `dailyLimit` vídeos, en sus horas libres (hoy solo las que aún no han
 * pasado), alternando clips dentro de cada día. Puro.
 * `taken`: instantes (ms) ya ocupados por vídeos programados.
 */
export function planAhead<T extends { clip_id: string }>(opts: {
  ready: T[];
  taken: number[];
  dailyLimit: number;
  now: Date;
  days?: number;
  tz?: string;
}): { item: T; at: Date }[] {
  const { ready, dailyLimit, now, days = 60, tz = DEFAULT_TZ } = opts;
  if (dailyLimit <= 0 || !ready.length) return [];
  const taken = new Set(opts.taken);
  const today = localDate(now, tz);
  let pool = [...ready];
  const out: { item: T; at: Date }[] = [];
  for (let d = 0; d < days && pool.length; d++) {
    const date = addDays(today, d);
    const slots = daySlots(date, dailyLimit, { tz });
    const used = slots.filter((s) => taken.has(s.getTime())).length;
    // Por si había vídeos a otras horas ese día (programados a mano o con otro plan).
    const dayStart = localToUtc(date, 0, tz).getTime();
    const dayEnd = localToUtc(date, 24 * 60, tz).getTime();
    const busy = Math.max(used, [...taken].filter((t) => t >= dayStart && t < dayEnd).length);
    const open = slots.filter((s) => !taken.has(s.getTime()) && s.getTime() > now.getTime() + 5 * 60000);
    const n = Math.min(open.length, dailyLimit - busy);
    if (n <= 0) continue;
    const pick = interleaveByClip(pool, n);
    const chosen = new Set(pick);
    pool = pool.filter((x) => !chosen.has(x));
    pick.forEach((item, i) => out.push({ item, at: open[i] }));
  }
  return out;
}
