// Revisión de una imagen clave de escena animada: Claude mira si el paso de la técnica
// está bien dibujado y sitúa en la imagen las «marcas» (flecha + rótulo) que señalan el
// detalle fino. Lo usan el worker (worker/keyframes.mjs) y la ruta /api/frame-check
// (cuando la clave de Claude solo está en Vercel). Sin dependencias: el worker lo carga tal cual.

export const CHECK_SYSTEM = `Eres un experto en la técnica o el oficio del vídeo (deportes de combate, barbería, cocina, fitness, lo que toque) y revisas imágenes de dibujos animados para tutoriales.
Recibes una imagen y lo que debe enseñar (la frase de la voz y la descripción de la escena). Comprueba con ojo de experto si la imagen enseña ese paso de la técnica:
la posición general de los cuerpos, la zona donde se trabaja y el estado visible (qué está rapado, dónde queda la línea, etc.), y que el encuadre deje verlo.
- ok: true si la idea principal del paso se reconoce sin dudas y NADA la contradice. Contradicciones que la invalidan: la herramienta en otra zona (la máquina en la nariz o en la coronilla cuando el paso es en los lados), una postura distinta (abrazo en vez de control de espalda), el estado de otro paso (el degradado ya terminado cuando toca marcar la línea), un niño, cuerpos deformes. Los detalles finos que la IA no clava (qué mano agarra exactamente qué, la altura exacta en centímetros) NO la invalidan si no se contradicen: para eso van las marcas con flecha.
- fallos: en español, corto, qué está mal (vacío si ok).
- correccion: en INGLÉS, instrucción concreta y física para que el siguiente intento quede bien (p. ej. "the attacker must be seated BEHIND the partner, both facing the same direction, attacker's right forearm across the front of the partner's neck"). Vacío si ok.
- marcas: si te piden marcas, para cada una el punto de la imagen donde está eso (x e y entre 0 y 1, desde la esquina de arriba a la izquierda), con el mismo texto. Si no se ve en la imagen, no la pongas. Vacío si no hay marcas pedidas o si ok es false.`;

export const CHECK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: { type: 'boolean' },
    fallos: { type: 'string' },
    correccion: { type: 'string' },
    marcas: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: { texto: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } },
        required: ['texto', 'x', 'y'],
      },
    },
  },
  required: ['ok', 'fallos', 'correccion', 'marcas'],
} as const;

export type Marca = { texto: string; x: number; y: number };
export type FrameVerdict = { ok: boolean; fallos: string; correccion: string; marcas: Marca[] };

/** Qué señalar en la imagen: { texto (rótulo, ≤ 3 palabras), objetivo (en inglés, qué es) }. */
export type MarcaPedida = { texto: string; objetivo: string };

/** Texto que acompaña a la imagen: lo que debe verse en ese paso y las marcas a situar. */
export function checkText(line: string, tema: string, ver: string, marcas: MarcaPedida[] = []): string {
  const s = (x: unknown, n: number) => String(x ?? '').slice(0, n);
  const m = marcas.slice(0, 2).map((k, i) => `${i + 1}) «${s(k.texto, 30)}» → ${s(k.objetivo, 160)}`).join('\n');
  return `Frase de la voz: «${s(line, 400)}»\nTema del vídeo: ${s(tema, 400)}\nLo que debe verse: ${s(ver, 900)}${m ? `\nMarcas a situar:\n${m}` : ''}`;
}

const num01 = (v: unknown) => Math.min(1, Math.max(0, Number(v)));

export function toVerdict(out: unknown): FrameVerdict {
  const o = (out && typeof out === 'object' ? out : {}) as Record<string, unknown>;
  const ok = Boolean(o.ok);
  const marcas = ok && Array.isArray(o.marcas)
    ? o.marcas
      .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object' && Number.isFinite(Number((m as Record<string, unknown>).x)) && Number.isFinite(Number((m as Record<string, unknown>).y)))
      .map((m) => ({ texto: String(m.texto ?? '').slice(0, 30), x: num01(m.x), y: num01(m.y) }))
      .filter((m) => m.texto)
      .slice(0, 2)
    : [];
  return { ok, fallos: String(o.fallos ?? '').slice(0, 400), correccion: String(o.correccion ?? '').slice(0, 600), marcas };
}
