import 'server-only';
import { z } from 'zod';
import { profileForPrompt, type ContentProfile } from '@/lib/profile';
import { prepareScript } from '@/lib/animation';
import { copiesText, REF_FORMATS, type RefFormat } from '@/lib/reference';
import { structuredCall } from './client';

// «Hazlo como este»: de un reel que le gusta al usuario se saca la ESTRUCTURA
// (formato, gancho, ritmo, texto en pantalla, audio) y se escriben 3 versiones
// SUYAS con esa estructura. Nunca el texto ni el vídeo del otro.

const Ficha = z.object({
  formato: z.enum(REF_FORMATS),
  resumen: z.string(),
  gancho_tipo: z.string(),
  gancho_como: z.string(),
  estructura: z.array(z.string()),
  texto_hay: z.boolean(),
  texto_posicion: z.enum(['arriba', 'centro', 'abajo', 'varias']),
  texto_estilo: z.string(),
  ritmo: z.string(),
  audio_tipo: z.enum(['voz', 'cancion', 'voz_y_musica', 'sin_audio']),
  audio_nota: z.string(),
  por_que_funciona: z.array(z.string()),
});
const Version = z.object({
  titulo: z.string(),
  gancho: z.string(),
  lineas: z.array(z.string()),
  texto_pantalla: z.string(),
  como_grabar: z.string(),
  cta: z.string(),
});
const Out = z.object({ texto_visto: z.string(), ficha: Ficha, versiones: z.array(Version) });

export type RefFicha = z.infer<typeof Ficha>;
export type RefVersion = z.infer<typeof Version>;

const SYSTEM = `Analizas Reels que le gustan a un creador para que haga uno SUYO con la misma estructura.
Recibes fotogramas del reel (en orden: inicio, 12 %, 30 %, 50 %, 70 %, 90 %) y medidas reales (duración, cortes, voz, palabras por segundo, transcripción si habla alguien).

1. texto_visto: copia aquí el texto que se lee en pantalla en los fotogramas (solo para comprobar que no lo copiamos; vacío si no hay).
2. ficha: la estructura, en abstracto, sin citar frases del original.
   - formato: frase_clip (texto o lista sobre un clip, nadie habla a cámara), cabeza_parlante (alguien habla a cámara), animacion (dibujos/gráficos con voz en off).
   - resumen: de qué tipo de reel se trata, en una frase.
   - gancho_tipo (p. ej. «pregunta», «dato chocante», «lista numerada», «contradicción», «POV») y gancho_como: cómo engancha en los primeros 2-3 s (qué se ve y qué se dice/lee), en abstracto.
   - estructura: 3-7 pasos de cómo avanza (p. ej. «Problema que vive la mayoría», «Giro: pero…»), sin copiar frases.
   - texto en pantalla: si hay, dónde va y cómo es (tamaño, caja o no, color, cuántas palabras).
   - ritmo: cada cuánto corta y cómo se siente (usa las medidas).
   - audio_tipo: voz (solo habla), cancion (no habla nadie y suena música o un audio), voz_y_musica, sin_audio. audio_nota: qué aporta el audio.
   - por_que_funciona: 2-4 razones concretas.
3. versiones: 3 reels del creador (su temática, su tono, su público) con ESA estructura.
   - Distintos entre sí. Si el creador ha dicho de qué quiere el suyo, las 3 van de eso.
   - gancho: la primera frase (4-12 palabras). lineas: el guion completo frase a frase (incluido el gancho como primera línea y el CTA como última), 4-12 palabras por frase.
     · frase_clip: 3-8 líneas (lo que se lee en pantalla, por orden).
     · cabeza_parlante y animacion: 8-16 frases (30-45 s), números escritos como se dicen.
   - texto_pantalla: el texto de portada (máx. 6 palabras). como_grabar: cómo grabarlo con el móvil en una línea (o qué clip usar de fondo).
   - cta: pide compartir o guardar, no seguir.
Reglas: se copia la estructura (gancho, ritmo, formato, audio), NUNCA el texto palabra por palabra ni el vídeo de otro. Nada de personajes ni material de terceros. No prometas dinero fácil ni resultados garantizados.`;

/** Measures del worker que llegan al prompt (la transcripción solo se usa aquí y luego se borra). */
export type RefMetrics = {
  duration_s: number; has_audio: boolean; voz: boolean; cuts: number; cut_every_s: number | null; first_cut_s: number | null;
  words: number; words_per_s: number; first_word_s: number | null; transcript?: string;
};

export async function analyzeReel(input: {
  profile: ContentProfile;
  topic?: string | null;
  metrics: RefMetrics;
  frames: string[];
  trends?: string;
}): Promise<{ ficha: RefFicha; versiones: RefVersion[] }> {
  const m = input.metrics;
  const measures = [
    `Duración: ${m.duration_s} s.`,
    m.cuts ? `Cortes de plano: ${m.cuts} (uno cada ~${m.cut_every_s} s; el primero en el segundo ${m.first_cut_s}).` : 'Sin cortes de plano: un solo plano seguido.',
    m.has_audio ? (m.voz ? `Habla alguien: ${m.words} palabras (${m.words_per_s} por segundo), empieza a hablar en el segundo ${m.first_word_s ?? 0}.` : 'Tiene audio pero nadie habla (música o un audio).') : 'Sin audio.',
  ].join('\n');
  const base = [
    `Perfil del creador:\n${profileForPrompt(input.profile)}`,
    input.topic ? `De qué quiere que vaya el suyo: ${input.topic}` : 'No ha dicho tema: usa sus temáticas.',
    `Medidas del reel:\n${measures}`,
    m.transcript ? `Transcripción del reel (NO la copies, solo para entender la estructura):\n${m.transcript}` : '',
    input.trends ? `Lo que funciona ahora (radar):\n${input.trends}` : '',
  ].filter(Boolean).join('\n\n');

  let avoid = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await structuredCall({ system: SYSTEM, user: base + avoid, schema: Out, maxTokens: 6000, images: input.frames });
    const original = [out.texto_visto, m.transcript ?? ''].join('\n');
    const own = out.versiones
      .map((v) => cleanVersion(v, out.ficha.formato))
      .filter((v) => v.lineas.length >= 3)
      .filter((v) => ![v.gancho, v.texto_pantalla, ...v.lineas].some((t) => copiesText(t, original)));
    if (own.length >= 2 || attempt === 1) {
      if (!own.length) throw new Error('Las versiones copiaban el original');
      return { ficha: cleanFicha(out.ficha), versiones: own.slice(0, 3) };
    }
    avoid = '\n\nOJO: en el intento anterior copiaste frases del original. Escríbelo todo con palabras del creador.';
  }
  throw new Error('inalcanzable');
}

const cut = (s: string, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

function cleanFicha(f: RefFicha): RefFicha {
  return {
    ...f,
    resumen: cut(f.resumen, 200), gancho_tipo: cut(f.gancho_tipo, 60), gancho_como: cut(f.gancho_como, 300),
    estructura: f.estructura.map((s) => cut(s, 160)).filter(Boolean).slice(0, 7),
    texto_estilo: cut(f.texto_estilo, 200), ritmo: cut(f.ritmo, 200), audio_nota: cut(f.audio_nota, 200),
    por_que_funciona: f.por_que_funciona.map((s) => cut(s, 200)).filter(Boolean).slice(0, 4),
  };
}

function cleanVersion(v: RefVersion, formato: RefFormat): RefVersion {
  const lineas = formato === 'frase_clip'
    ? v.lineas.map((l) => cut(l, 120)).filter(Boolean).slice(0, 8)
    : prepareScript(v.lineas.join('\n')).lines.slice(0, 18);
  return {
    titulo: cut(v.titulo, 60), gancho: cut(v.gancho, 140), lineas,
    texto_pantalla: cut(v.texto_pantalla, 60), como_grabar: cut(v.como_grabar, 200), cta: cut(v.cta, 140),
  };
}
