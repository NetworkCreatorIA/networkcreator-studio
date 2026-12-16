import 'server-only';
import { z } from 'zod';
import { structuredCall } from './client';
import { recordingOrder, takeText, checkOrder, type TakeInfo, type TakeSlot } from '../takes';

const SYSTEM = `Eres editor de vídeo. Te paso las tomas de UN vídeo hablando para Instagram, grabado a trozos, con la transcripción de cada una y en el orden en que se grabaron (que puede no ser el orden bueno).

Tu trabajo:
1. Ordena las tomas para que el discurso tenga sentido de principio a fin: gancho o presentación primero, desarrollo, y el cierre o la llamada a la acción al final.
2. Deja fuera las que sobran:
   - Repeticiones: si dos tomas dicen lo mismo (la misma frase repetida porque salió mal), quédate con la más completa y fluida; si están igual, con la grabada más tarde (suele ser la buena).
   - Tomas fallidas: se corta a media frase, dice «otra vez», «espera», se ríe y lo deja, o no se entiende.
   - Tomas sin voz.
3. No inventes nada ni cambies el orden de las palabras dentro de una toma.

Responde con TODAS las tomas exactamente una vez: las que van, en su orden, en "order"; las que no, en "skip" con el motivo en pocas palabras y en español (p. ej. «Repites lo mismo en la toma 5»). Al menos una toma tiene que ir.`;

const Output = z.object({
  order: z.array(z.number().int()),
  skip: z.array(z.object({ take: z.number().int(), why: z.string() })),
});

/** Orden de las tomas según lo que se dice. Lanza error si la respuesta no vale. */
export async function orderTakesAI(takes: TakeInfo[]): Promise<TakeSlot[]> {
  const rec = recordingOrder(takes);
  const user = rec
    .map((t, i) => `Toma ${i + 1} (${t.durationS.toFixed(1)} s): ${takeText(t.words) || '(sin voz)'}`)
    .join('\n\n');
  const out = await structuredCall({ system: SYSTEM, user, schema: Output, maxTokens: 3000 });
  const byNum = (n: number) => rec[n - 1]?.id;
  const slots = [
    ...out.order.map((n) => ({ id: byNum(n), skip: false })),
    ...out.skip.map((s) => ({ id: byNum(s.take), skip: true, why: s.why })),
  ];
  const ok = checkOrder(slots, rec.map((t) => t.id));
  if (!ok) throw new Error('Orden de tomas inválido');
  return ok;
}
