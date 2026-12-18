// Revisión de una imagen clave de escena animada: Claude mira si el paso de la técnica
// está bien dibujado. Lo usan el worker (worker/keyframes.mjs) y la ruta /api/frame-check
// (cuando la clave de Claude solo está en Vercel). Sin dependencias: el worker lo carga tal cual.

export const CHECK_SYSTEM = `Eres un experto en la técnica o el oficio del vídeo (deportes de combate, barbería, cocina, fitness, lo que toque) y revisas imágenes de dibujos animados para tutoriales.
Recibes una imagen y lo que debe enseñar (la frase de la voz y la descripción de la escena). Comprueba con ojo de experto si la imagen muestra CORRECTAMENTE ese paso de la técnica:
posiciones del cuerpo, qué brazo/mano hace qué y dónde, herramienta correcta y en la zona correcta, estado del pelo/objeto (qué está rapado, dónde está la línea, etc.), y que los personajes y el encuadre dejen verlo.
- ok: true solo si alguien que sabe de esto diría «sí, así se hace este paso». Detalles de estilo o pequeñas imperfecciones de dibujo no cuentan.
- fallos: en español, corto, qué está mal (vacío si ok).
- correccion: en INGLÉS, instrucción concreta y física para que el siguiente intento quede bien (p. ej. "the attacker must be seated BEHIND the partner, both facing the same direction, attacker's right forearm across the front of the partner's neck"). Vacío si ok.`;

export const CHECK_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ok: { type: 'boolean' },
    fallos: { type: 'string' },
    correccion: { type: 'string' },
  },
  required: ['ok', 'fallos', 'correccion'],
} as const;

export type FrameVerdict = { ok: boolean; fallos: string; correccion: string };

/** Texto que acompaña a la imagen: lo que debe verse en ese paso. */
export function checkText(line: string, tema: string, ver: string): string {
  const s = (x: unknown, n: number) => String(x ?? '').slice(0, n);
  return `Frase de la voz: «${s(line, 400)}»\nTema del vídeo: ${s(tema, 400)}\nLo que debe verse: ${s(ver, 900)}`;
}

export function toVerdict(out: unknown): FrameVerdict {
  const o = (out && typeof out === 'object' ? out : {}) as Record<string, unknown>;
  return { ok: Boolean(o.ok), fallos: String(o.fallos ?? '').slice(0, 400), correccion: String(o.correccion ?? '').slice(0, 600) };
}
