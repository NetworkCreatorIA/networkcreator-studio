// Instagram deja un máximo de 5 hashtags por publicación y en Studio siempre
// usamos los 5. Aquí se limpian (minúsculas, sin acentos ni símbolos, sin
// duplicados) y se exige que queden exactamente 5.

export const HASHTAG_COUNT = 5;

export function cleanHashtag(raw: string): string {
  const body = raw
    .trim()
    .replace(/^#+/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_ñ]/g, '');
  return body ? `#${body}` : '';
}

/** Devuelve exactamente 5 hashtags limpios y únicos, o null si no llegan a 5. */
export function normalizeHashtags(raw: string[]): string[] | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of raw) {
    const tag = cleanHashtag(r);
    if (tag && tag.length <= 40 && !seen.has(tag)) {
      seen.add(tag);
      out.push(tag);
    }
    if (out.length === HASHTAG_COUNT) return out;
  }
  return null;
}

/** Texto final del post: título + los 5 hashtags. */
export function buildCaption(title: string, hashtags: string[]): string {
  if (hashtags.length !== HASHTAG_COUNT) {
    throw new Error(`Hacen falta exactamente ${HASHTAG_COUNT} hashtags`);
  }
  return `${title.trim()}\n\n${hashtags.join(' ')}`;
}
