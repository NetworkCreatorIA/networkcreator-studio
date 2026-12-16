import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

// Una llamada a Claude con salida JSON validada. Modelo configurable con
// STUDIO_MODEL; si el modelo rechaza la petición, el servidor prueba con otro
// (fallbacks) y, si aun así se niega, lanzamos error.

export const MODEL = process.env.STUDIO_MODEL || 'claude-opus-5-5';

export async function structuredCall<T extends z.ZodType>(opts: {
  system: string;
  user: string;
  schema: T;
  maxTokens?: number;
  /** Imágenes JPEG en base64 que van antes del texto (p. ej. fotogramas del clip). */
  images?: string[];
}): Promise<z.infer<T>> {
  const client = new Anthropic();
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: opts.maxTokens ?? 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: { type: 'json_schema', schema: z.toJSONSchema(opts.schema) } },
    system: [{ type: 'text', text: opts.system, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        ...(opts.images ?? []).map((data) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data } })),
        { type: 'text' as const, text: opts.user },
      ],
    }],
  });
  if (response.stop_reason === 'refusal') throw new Error('El modelo no ha querido generar esto');
  if (response.stop_reason === 'max_tokens') throw new Error('Respuesta cortada');
  const text = response.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  return opts.schema.parse(JSON.parse(text));
}
