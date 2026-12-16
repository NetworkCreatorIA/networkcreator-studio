// Transcripción de los vídeos hablando: palabras con tiempos (segundos).
// Lo usan la app (editor de subtítulos) y el worker (render), así que es puro
// y sin dependencias.

export type Word = { start: number; end: number; text: string };
export type Chunk = { start: number; end: number; words: Word[] };
export type Transcript = { language: string | null; words: Word[]; edited?: boolean };

/**
 * Agrupa palabras en frases cortas para leer de un vistazo: máx. 3 palabras /
 * 18 caracteres; corta en pausas largas y después de un punto o coma.
 */
export function chunkWords(words: Word[], { maxWords = 3, maxChars = 18, maxGap = 0.6 } = {}): Chunk[] {
  const chunks: Chunk[] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (cur.length) chunks.push({ start: cur[0].start, end: cur[cur.length - 1].end, words: cur });
    cur = [];
  };
  for (const w of words) {
    if (cur.length) {
      const prev = cur[cur.length - 1];
      const len = cur.map((x) => x.text).join(' ').length + 1 + w.text.length;
      if (cur.length >= maxWords || len > maxChars || w.start - prev.end > maxGap || /[.,;:!?…]$/.test(prev.text)) flush();
    }
    cur.push(w);
  }
  flush();
  // Sin parpadeos: si el hueco con la siguiente frase es pequeño, la alargamos.
  for (let i = 0; i < chunks.length - 1; i++) {
    if (chunks[i + 1].start - chunks[i].end < 0.3) chunks[i].end = chunks[i + 1].start;
  }
  return chunks;
}

const tokens = (text: string) =>
  String(text).replace(/[{}\\]/g, '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).map((t) => t.slice(0, 40));

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Aplica las correcciones del editor (texto por frase) a las palabras.
 * Si la frase conserva el nº de palabras, se mantienen sus tiempos; si no, se
 * reparten a partes iguales en el tiempo que ocupaba. Texto vacío = se quita.
 */
export function applyChunkEdits(words: Word[], edits: { index: number; text: string }[]): Word[] {
  const chunks = chunkWords(words);
  const byIndex = new Map(edits.map((e) => [e.index, e.text]));
  const out: Word[] = [];
  chunks.forEach((c, i) => {
    if (!byIndex.has(i)) {
      out.push(...c.words);
      return;
    }
    const toks = tokens(byIndex.get(i)!.slice(0, 120));
    if (!toks.length) return;
    if (toks.length === c.words.length) {
      toks.forEach((t, j) => out.push({ ...c.words[j], text: t }));
      return;
    }
    const start = c.words[0].start;
    const end = c.words[c.words.length - 1].end;
    const step = (end - start) / toks.length;
    toks.forEach((t, j) => out.push({ start: round(start + step * j), end: round(start + step * (j + 1)), text: t }));
  });
  return out;
}

/** Comprueba que lo guardado tiene forma de transcripción (viene del cliente o de la BD). */
export function isTranscript(x: unknown): x is Transcript {
  if (!x || typeof x !== 'object') return false;
  const w = (x as Transcript).words;
  return Array.isArray(w) && w.every((y) => y && typeof y.text === 'string' && Number.isFinite(y.start) && Number.isFinite(y.end));
}
