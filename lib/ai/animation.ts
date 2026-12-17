import 'server-only';
import { z } from 'zod';
import { profileForPrompt, type ContentProfile } from '@/lib/profile';
import { PIECES, SOUND_CATS, normalizePlan, prepareScript, type ScenePlan } from '@/lib/animation';
import { structuredCall } from './client';

// Formato C: 3 guiones para elegir (y editar) y, una vez aprobado, el plan de escenas.

const Speech = z.object({ titulo: z.string(), lineas: z.array(z.string()) });
const SpeechesOut = z.object({ guiones: z.array(Speech) });
export type Speech = { titulo: string; lineas: string[] };

const SPEECH_SYSTEM = `Escribes guiones de voz en off para Reels animados en español (vídeo «tablero vivo»: todo lo que dice la voz se dibuja).
Estructura obligatoria (storytelling):
1. Gancho con dato o autoridad (≤ 4 s): un número o una pregunta que pare el scroll.
2. Nombrar la idea en una frase.
3. El lado malo (lo que vive la mayoría): 2-4 frases cortas, cada una dibujable.
4. El giro: «Pero…».
5. El lado bueno explicado con un mecanismo visual (algo que crece, se duplica, se cruza, se llena).
6. La frase para guardar (reencuadre).
7. CTA de compartir (≤ 3 s): «Envíaselo a … que …». Pide compartir, no seguir.
Reglas:
- Una frase por línea, de 4 a 12 palabras. Un número o una palabra fuerte por frase.
- Números, siglas y símbolos escritos como se dicen («veinticuatro horas», «diez por ciento»).
- 9-16 frases (30-45 s). Nada de emojis ni hashtags.
- Copia la ESTRUCTURA de lo que funciona, nunca el texto de otro creador. Nada de personajes ni material de terceros.
- No prometas dinero fácil ni resultados garantizados. Datos solo si son de conocimiento general; si no, plantéalos como ejemplo.
- Los 3 guiones tienen que ser distintos entre sí (ángulo, gancho y mecanismo diferentes).`;

export async function generateSpeeches(input: {
  profile: ContentProfile;
  topic: string;
  details?: string;
  trends?: string;
  avoid?: string[];
}): Promise<Speech[]> {
  const user = [
    `Perfil del creador:\n${profileForPrompt(input.profile)}`,
    `Tema del vídeo: ${input.topic}`,
    input.details ? `Detalles que quiere el creador (respétalos): ${input.details}` : '',
    input.trends ? `Formatos y ganchos que funcionan ahora (copia la estructura, nunca el texto):\n${input.trends}` : '',
    input.avoid?.length ? `No repitas estos ganchos:\n- ${input.avoid.join('\n- ')}` : '',
    'Escribe 3 guiones. titulo: 2-5 palabras que resuman el ángulo.',
  ].filter(Boolean).join('\n\n');
  const out = await structuredCall({ system: SPEECH_SYSTEM, user, schema: SpeechesOut, maxTokens: 3000 });
  return out.guiones
    .map((g) => ({ titulo: g.titulo.trim().slice(0, 60), lineas: prepareScript(g.lineas.join('\n')).lines }))
    .filter((g) => g.lineas.length >= 4)
    .slice(0, 3);
}

const SceneOut = z.object({
  frase: z.number(),
  clave: z.string(),
  rotulo: z.string(),
  pieza: z.string(),
  accion: z.string(),
  en_palabra: z.string(),
  detalle_json: z.string(),
  sonido_categoria: z.string(),
  sonido_en_palabra: z.string(),
});
const PlanOut = z.object({ escenas: z.array(SceneOut), ganchos: z.array(z.string()) });

const PLAN_SYSTEM = `Eres director de animación de Reels «tablero vivo» (fondo oscuro con rejilla, piezas neón dibujadas con código).
Recibes el guion numerado (una frase por número). Para CADA frase decides qué se dibuja justo cuando se dice.

Piezas disponibles (pieza: cuándo usarla y su detalle):
${Object.entries(PIECES).map(([k, v]) => `- ${k}: ${v}`).join('\n')}

Reglas:
- Cada sustantivo concreto o número que diga la voz tiene que verse. Una pieza nueva cada 1-2 frases; si la idea sigue, usa «sigue» con una accion para transformar la anterior.
- en_palabra: la palabra EXACTA de esa frase en la que entra la pieza (tal cual está escrita).
- clave: UNA palabra exacta de la frase (el número o la palabra fuerte), se marca en amarillo en los subtítulos.
- rotulo: rótulo de sección corto en mayúsculas (2-5 palabras) cuando empieza una idea nueva; vacío si sigue la misma.
- Colores con significado: rosa = lo malo (horas, coste, trampa), verde = lo bueno (libertad, sistema, activo), amarillo = «TÚ» o lo que hay que mirar.
- Textos dentro de las piezas: cortos, en MAYÚSCULAS, máx. 3 palabras.
- La primera frase nunca es «sigue». La última (el CTA de compartir) es «avion».
- detalle_json: el detalle de la pieza como JSON en una línea ("{}" si no hace falta).
- sonido_categoria: una de ${SOUND_CATS.join(', ')}; o vacío. Que el sonido tenga que ver con lo que se ve. Entre un tercio y la mitad de las frases SIN sonido. Nunca la misma categoría dos veces seguidas.
- ganchos: 3 primeras frases alternativas para el gancho (mismo dato o idea, distinta forma; 4-12 palabras; números en letra).`;

export async function planAnimation(lines: string[]): Promise<ScenePlan> {
  const user = `Guion:\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`;
  const out = await structuredCall({ system: PLAN_SYSTEM, user, schema: PlanOut, maxTokens: 6000 });
  return normalizePlan(
    {
      ganchos: out.ganchos,
      escenas: out.escenas.map((s) => {
        let detalle: Record<string, unknown> = {};
        try {
          const d = JSON.parse(s.detalle_json || '{}');
          if (d && typeof d === 'object' && !Array.isArray(d)) detalle = d;
        } catch { /* sin detalle */ }
        return {
          frase: s.frase,
          clave: s.clave,
          rotulo: s.rotulo || undefined,
          pieza: s.pieza as ScenePlan['escenas'][number]['pieza'],
          accion: s.accion || undefined,
          en_palabra: s.en_palabra || undefined,
          detalle,
          sonido: s.sonido_categoria ? { categoria: s.sonido_categoria, en_palabra: s.sonido_en_palabra || undefined } : null,
        };
      }),
    },
    lines,
  );
}
