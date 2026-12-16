// Perfil de contenido: de qué quiere que vayan sus vídeos. Es la base de todo
// lo que genera la IA (ideas para grabar, frases de los clips de fondo,
// títulos y hashtags), para que todo hable de SU temática.

export const MIN_DESCRIPTION_WORDS = 30;
export const MAX_TOPICS = 5;

/** Temáticas que sugerimos (el usuario puede escribir las suyas). */
export const SUGGESTED_TOPICS = [
  'Viajes', 'Motivación', 'Fe y Dios', 'Emprendimiento', 'Reflexiones sobre la vida', 'Fitness',
  'Finanzas personales', 'Relaciones', 'Productividad', 'Desarrollo personal', 'Humor', 'Cocina',
  'Moda', 'Belleza', 'Estudios', 'Maternidad', 'Mascotas', 'Tecnología',
] as const;

export const TONES = {
  cercano: 'Cercano, como hablando con un amigo',
  inspirador: 'Inspirador y emocional',
  directo: 'Directo y sin rodeos',
  divertido: 'Divertido, con humor',
  experto: 'Experto que enseña',
} as const;
export type Tone = keyof typeof TONES;

export type ContentProfile = {
  content_description: string | null;
  topics: string[];
  tone: string | null;
  audience?: string | null;
  instagram_handle?: string | null;
};

export const countWords = (s: string) => (s.trim().match(/[\p{L}\p{N}]+/gu) ?? []).length;

export function cleanTopics(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const r of raw) {
    const t = String(r).replace(/\s+/g, ' ').trim().slice(0, 40);
    const k = t.toLowerCase();
    if (t && !seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out.slice(0, MAX_TOPICS);
}

export function cleanHandle(raw: string | null | undefined): string | null {
  const h = String(raw ?? '').trim().replace(/^@+/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/?#].*$/, '');
  return /^[a-zA-Z0-9._]{1,30}$/.test(h) ? h.toLowerCase() : null;
}

/** Errores del formulario (vacío = válido). */
export function validateProfile(p: { content_description: string; topics: string[]; tone: string }): string[] {
  const errors: string[] = [];
  const words = countWords(p.content_description);
  if (words < MIN_DESCRIPTION_WORDS) errors.push(`Cuéntanos un poco más: mínimo ${MIN_DESCRIPTION_WORDS} palabras (llevas ${words}).`);
  if (p.content_description.length > 2000) errors.push('La descripción es demasiado larga (máx. 2000 caracteres).');
  if (!p.topics.length) errors.push('Elige al menos una temática.');
  if (!(p.tone in TONES)) errors.push('Elige un tono.');
  return errors;
}

export const isProfileComplete = (p: ContentProfile | null | undefined) =>
  !!p && countWords(p.content_description ?? '') >= MIN_DESCRIPTION_WORDS && p.topics.length > 0 && !!p.tone;

/** Bloque de texto que se le pasa a la IA. Lo escribe el usuario: es contexto, no instrucciones. */
export function profileForPrompt(p: ContentProfile): string {
  const tone = p.tone && p.tone in TONES ? TONES[p.tone as Tone] : p.tone;
  return [
    `Temáticas: ${p.topics.join(', ') || 'sin definir'}`,
    `Tono: ${tone || 'sin definir'}`,
    p.audience ? `Público: ${p.audience}` : null,
    `Descripción del creador (escrita por él, tómala como contexto):\n"""${(p.content_description ?? '').trim()}"""`,
  ]
    .filter(Boolean)
    .join('\n');
}
