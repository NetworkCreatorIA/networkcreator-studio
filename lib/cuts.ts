// Cortes de los vídeos hablando: quita las pausas largas y deja una pequeña
// respiración. Lo usa el worker (render) y es puro, sin dependencias.
// Parámetros: pausa > 0,4 s se corta, con 0,1 s de aire a cada lado.

import type { Word } from './transcript.ts';

export type Segment = { start: number; end: number };

export const CUT_DEFAULTS = { pauseMin: 0.4, breath: 0.1, tail: 0.35 };

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Tramos del clip original que se quedan. Sin palabras, el clip entero. */
export function planCuts(words: Word[], durationS: number, opts: Partial<typeof CUT_DEFAULTS> = {}): Segment[] {
  const { pauseMin, breath, tail } = { ...CUT_DEFAULTS, ...opts };
  const ws = words.filter((w) => Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start);
  if (!ws.length || !(durationS > 0)) return [{ start: 0, end: r3(Math.max(0, durationS)) }];

  const segs: Segment[] = [];
  let start = Math.max(0, ws[0].start - breath);
  for (let i = 1; i < ws.length; i++) {
    const prevEnd = ws[i - 1].end;
    if (ws[i].start - prevEnd > pauseMin) {
      segs.push({ start, end: prevEnd + breath });
      start = ws[i].start - breath;
    }
  }
  segs.push({ start, end: Math.min(durationS, ws[ws.length - 1].end + tail) });

  return segs
    .map((s) => ({ start: r3(Math.max(0, s.start)), end: r3(Math.min(durationS, s.end)) }))
    .filter((s) => s.end - s.start > 0.05);
}

export const totalLength = (segs: Segment[]) => r3(segs.reduce((a, s) => a + (s.end - s.start), 0));

/** Tiempo del clip original → tiempo del vídeo cortado (lo que cae en un hueco va al siguiente tramo). */
export function mapTime(segs: Segment[], t: number): number {
  let acc = 0;
  for (const s of segs) {
    if (t < s.start) return r3(acc);
    if (t <= s.end) return r3(acc + (t - s.start));
    acc += s.end - s.start;
  }
  return r3(acc);
}

export function remapWords(words: Word[], segs: Segment[]): Word[] {
  return words.map((w) => ({ ...w, start: mapTime(segs, w.start), end: mapTime(segs, w.end) }));
}
