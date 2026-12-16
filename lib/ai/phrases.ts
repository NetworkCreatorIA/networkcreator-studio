import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { normalizeHashtags, HASHTAG_COUNT } from '@/lib/hashtags';

// Genera, para un clip de fondo, frases nuevas en formatos que están en
// tendencia + título + exactamente 5 hashtags. Copiamos el FORMATO ("POV: …",
// "Nadie habla de…"), nunca el texto literal de otro creador.

const MODEL = process.env.STUDIO_MODEL || 'claude-opus-5-5';

export const TREND_FORMATS = ['POV: …', 'Nadie habla de…', 'Cosas que…', 'Si ves esto…'] as const;

const Output = z.object({
  phrases: z
    .array(
      z.object({
        format: z.string(),
        text: z.string(),
      })
    )
    .min(1),
  title: z.string(),
  hashtags: z.array(z.string()).min(HASHTAG_COUNT),
});
export type PhrasesResult = {
  phrases: { format: string; text: string }[];
  title: string;
  hashtags: string[]; // siempre 5
};

const SYSTEM = `Eres guionista de Reels virales en español para Network Creator Studio.
El usuario tiene un clip de fondo (sin voz: su audio se quita y solo suena música) y queremos
textos cortos para ponerle encima.

Reglas:
- Usa SOLO los formatos que te pidan. Copia la estructura del formato, nunca frases literales de otros creadores.
- Cada frase: máximo 60 caracteres, se tiene que leer en 2 segundos, sin emojis.
- Adapta las frases al nicho y al clip descrito. Nada de promesas falsas ni datos inventados.
- Título: una línea que invite a guardar o comentar, sin hashtags.
- Hashtags: da al menos ${HASHTAG_COUNT + 3}, del más específico del nicho al más general, sin repetir.`;

export async function generatePhrases(input: {
  niche: string;
  clipDescription: string;
  formats: string[];
  count: number;
  /** Vídeo hablando: no lleva texto encima, solo título y hashtags. */
  talking?: boolean;
}): Promise<PhrasesResult> {
  const client = new Anthropic();
  const schema = z.toJSONSchema(Output);

  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'user',
        content:
          `Nicho de la cuenta: ${input.niche}\n` +
          `Qué se ve en el clip: ${input.clipDescription}\n` +
          `Formatos a usar: ${input.formats.join(' | ')}\n` +
          `Número de frases: ${input.count} (repártelas entre los formatos).` +
          (input.talking
            ? '\nOjo: este es un vídeo HABLANDO (se mantiene la voz). La frase es solo un gancho de referencia; lo importante es el título y los hashtags.'
            : ''),
      },
    ],
  });

  if (response.stop_reason === 'refusal') {
    throw new Error('El modelo no ha querido generar estas frases');
  }
  const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  const parsed = Output.parse(JSON.parse(text));

  const hashtags = normalizeHashtags(parsed.hashtags);
  if (!hashtags) throw new Error('No han salido 5 hashtags válidos');

  return {
    phrases: parsed.phrases.slice(0, input.count).map((p) => ({ format: p.format, text: p.text.trim().slice(0, 80) })),
    title: parsed.title.trim(),
    hashtags,
  };
}
