// Vídeo hablando grabado en varias tomas: en qué orden van, cuáles sobran
// (repetidas) y cómo se pegan. Puro: lo usan la app y el worker.

import type { Word } from './transcript';

export type TakeInfo = {
  id: string;
  fileName: string | null;
  recordedAt: string | null; // metadatos del vídeo (cuándo se grabó)
  createdAt: string; // cuándo se subió
  durationS: number;
  words: Word[];
};

export type TakeSlot = { id: string; skip: boolean; why?: string };

/** Margen que se deja antes de la primera palabra y después de la última. */
export const LEAD_S = 0.25;
export const TAIL_S = 0.4;
export const MAX_TAKES = 60;

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

/** Orden en que se grabaron: metadatos; si no hay, nombre de archivo (IMG_0012 < IMG_0103); si no, orden de subida. */
export function recordingOrder<T extends Pick<TakeInfo, 'recordedAt' | 'fileName' | 'createdAt'>>(takes: T[]): T[] {
  return [...takes].sort((a, b) => {
    if (a.recordedAt && b.recordedAt && a.recordedAt !== b.recordedAt) return a.recordedAt.localeCompare(b.recordedAt);
    const byName = collator.compare(a.fileName ?? '', b.fileName ?? '');
    if (byName) return byName;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export const takeText = (words: Word[]) => words.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim();

const norm = (w: string) => w.toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]/g, '');

/** Parecido entre dos tomas (0..1): palabras de más de 3 letras en común. */
export function similarity(a: Word[], b: Word[]): number {
  const set = (ws: Word[]) => new Set(ws.map((w) => norm(w.text)).filter((w) => w.length > 3));
  const A = set(a);
  const B = set(b);
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / Math.min(A.size, B.size);
}

/**
 * Orden sin IA: el de grabación. Una toma que repite lo mismo que otra grabada
 * después se queda fuera (la buena suele ser la última). Sin voz, fuera.
 */
export function fallbackOrder(takes: TakeInfo[]): TakeSlot[] {
  const rec = recordingOrder(takes);
  return rec.map((t, i) => {
    if (t.words.length < 2) return { id: t.id, skip: true, why: 'No se oye a nadie hablar' };
    const later = rec.slice(i + 1).find((u) => u.words.length >= 2 && similarity(t.words, u.words) >= 0.6);
    if (later) return { id: t.id, skip: true, why: 'Repites lo mismo en una toma posterior' };
    return { id: t.id, skip: false };
  });
}

/**
 * Comprueba un orden (de la IA o del usuario): cada toma una vez, al menos una dentro.
 * Devuelve el orden limpio o null.
 */
export function checkOrder(slots: unknown, ids: string[]): TakeSlot[] | null {
  if (!Array.isArray(slots) || slots.length !== ids.length) return null;
  const seen = new Set<string>();
  const out: TakeSlot[] = [];
  for (const s of slots) {
    if (!s || typeof s !== 'object') return null;
    const { id, skip, why } = s as TakeSlot;
    if (typeof id !== 'string' || !ids.includes(id) || seen.has(id)) return null;
    seen.add(id);
    out.push({ id, skip: Boolean(skip), ...(typeof why === 'string' && why ? { why: why.slice(0, 140) } : {}) });
  }
  return out.some((s) => !s.skip) ? out : null;
}

/** Tramo de una toma que se usa: de la primera palabra a la última, con margen. */
export function trimWindow(words: Word[], durationS: number): { start: number; end: number } {
  const d = Math.max(0, Number(durationS) || 0);
  if (!words.length) return { start: 0, end: d };
  const start = Math.max(0, words[0].start - LEAD_S);
  const end = Math.min(d || Infinity, words[words.length - 1].end + TAIL_S);
  return end > start ? { start: +start.toFixed(3), end: +end.toFixed(3) } : { start: 0, end: d };
}

/** Palabras del vídeo montado: las de cada toma, desplazadas a su sitio. */
export function mergeWords(parts: { words: Word[]; start: number; end: number }[]): Word[] {
  const out: Word[] = [];
  let offset = 0;
  for (const p of parts) {
    for (const w of p.words) {
      if (w.end <= p.start || w.start >= p.end) continue;
      out.push({
        text: w.text,
        start: +(Math.max(w.start, p.start) - p.start + offset).toFixed(3),
        end: +(Math.min(w.end, p.end) - p.start + offset).toFixed(3),
      });
    }
    offset += p.end - p.start;
  }
  return out;
}

/** ¿Ya se pueden ordenar? Todas subidas y analizadas (o subida abandonada hace 30 min). */
export function takesReady(montage: { takes_expected: number | null }, takes: { status: string; created_at: string }[], now = Date.now()) {
  if (!takes.length) return false;
  if (takes.some((t) => t.status === 'uploaded' || t.status === 'processing')) return false;
  if (montage.takes_expected != null) return takes.length >= montage.takes_expected;
  const last = Math.max(...takes.map((t) => new Date(t.created_at).getTime()));
  return now - last > 30 * 60 * 1000;
}
