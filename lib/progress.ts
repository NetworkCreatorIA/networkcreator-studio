// Progreso del creador para Estadísticas: cuenta vídeos por día y elige el
// mensaje de ánimo. Puro (sin red), para poder probarlo.

import { addDays, localDate } from './schedule.ts';

export type VideoRow = { created_at: string; status: string; scheduled_for: string | null };

/** Vídeos creados (montados) por día, los últimos `n` días hasta hoy incluido. */
export function perDay(rows: VideoRow[], today: string, n = 30) {
  const counts = new Map<string, number>();
  for (const r of rows) {
    if (r.status === 'failed' || r.status === 'queued' || r.status === 'rendering') continue;
    const d = localDate(new Date(r.created_at));
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(today, i - (n - 1));
    return { date, count: counts.get(date) ?? 0 };
  });
}

/** Días seguidos, desde hoy, que tienen al menos un vídeo programado. */
export function coveredStreak(rows: VideoRow[], today: string) {
  const days = new Set(rows.filter((r) => r.scheduled_for).map((r) => localDate(new Date(r.scheduled_for!))));
  let n = 0;
  while (days.has(addDays(today, n))) n++;
  return n;
}

/** Mensaje de felicitación según cómo va esta semana frente a la anterior. */
export function cheer({ week, prevWeek, total, streak }: { week: number; prevWeek: number; total: number; streak: number }) {
  if (total === 0) return { title: 'Tu progreso empieza aquí', text: 'Crea tu primer proyecto y aquí verás cómo creces semana a semana.' };
  if (week > 0 && prevWeek > 0 && week > prevWeek) {
    const pct = Math.round(((week - prevWeek) / prevWeek) * 100);
    return { title: `¡+${pct} % esta semana!`, text: `Llevas ${week} vídeos en 7 días, más que la semana pasada (${prevWeek}). Así se crece.` };
  }
  if (week > 0 && prevWeek === 0) return { title: '¡Gran arranque!', text: `${week} vídeos creados esta semana. Lo difícil es empezar y ya lo has hecho.` };
  if (streak >= 7) return { title: `${streak} días seguidos cubiertos`, text: 'Tu cuenta publica cada día sin que tengas que pensar. La constancia es lo que hace crecer.' };
  if (week > 0) return { title: '¡Sigue así!', text: `${week} vídeos esta semana y ${total} en total. Cada vídeo es una oportunidad más de hacerse viral.` };
  return { title: 'Te echamos de menos', text: `Llevas ${total} vídeos en total. Sube 2 o 3 clips nuevos y vuelve a llenar tu calendario.` };
}
