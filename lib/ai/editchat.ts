import 'server-only';
import { z } from 'zod';
import { structuredCall } from './client';
import { COLORS, MUSIC_STYLES, PACES, SUB_STYLES, LAYOUTS, MOTIONS } from '@/lib/variants';
import { ACCENT_KEYS, INK_KEYS } from '@/lib/look';
import {
  FONT_LABELS, PALETTE_KEYS, ANIM_MUSIC, ANIM_SUBS, ANIM_FINAL, TEXT_SCALE, DURATION, CUT_EVERY, SPEED,
  variantOptions, type VariantEdit, type AnimEdit,
} from '@/lib/editchat';

// Chat de edición: el usuario lo dice con sus palabras y la IA lo traduce a
// cambios cerrados (lib/editchat.ts los valida y aplica). Nunca inventa opciones.

const n = <T extends z.ZodType>(t: T) => t.nullable();
const VariantOut = z.object({
  respuesta: z.string(),
  cambios: z.object({
    frase: n(z.string()), palabra_clave: n(z.string()), posicion: n(z.string()), letra: n(z.string()),
    color_texto: n(z.string()), color_destacado: n(z.string()), maquetacion: n(z.string()), tamano_texto: n(z.number()),
    movimiento: n(z.string()), color_clip: n(z.string()), musica: n(z.string()), velocidad: n(z.string()),
    subtitulos: n(z.string()), duracion_s: n(z.number()), corte_cada_s: n(z.number()), a_todas: z.boolean(),
  }),
});
const AnimOut = z.object({
  respuesta: z.string(),
  cambios: z.object({
    guion: n(z.array(z.string())), voz: n(z.string()), velocidad_voz: n(z.number()), paleta: n(z.string()),
    subtitulos: n(z.string()), final: n(z.string()), musica: n(z.string()), a_todas: z.boolean(),
  }),
});

const COMMON = `Eres el editor de vídeo de Network Creator Studio. El creador te pide cambios sobre UN reel con sus palabras.
Tradúcelos a «cambios»: pon SOLO lo que cambia y deja a null todo lo demás. Usa exactamente los valores de las listas.
respuesta: 1-2 frases, tú, cercano y directo, en español: qué vas a cambiar («Hecho: …, lo vuelvo a montar»).
Si pide algo que no se puede hacer aquí, no inventes: dilo en la respuesta y ofrece lo más parecido que sí se puede.
Si no está claro, pregunta en la respuesta y no cambies nada.
a_todas: true solo si pide aplicarlo a todos los vídeos («en todos», «a las 10»).
Reglas que no se rompen: nunca audio de otros creadores ni canciones concretas (solo los estilos de música de la lista); el texto es del creador, nunca copiado de otro; si el vídeo lleva audio en tendencia no lleva música nuestra (el audio se pone en Instagram).`;

export type ChatTurn = { role: 'user' | 'assistant'; text: string };

const history = (h: ChatTurn[]) =>
  h.length ? `Conversación hasta ahora:\n${h.map((t) => `${t.role === 'user' ? 'Creador' : 'Tú'}: ${t.text}`).join('\n')}\n\n` : '';

export async function variantChat(input: {
  kind: 'broll' | 'talking';
  montage: boolean;
  params: Record<string, unknown>;
  history: ChatTurn[];
  message: string;
}): Promise<{ reply: string; edit: VariantEdit }> {
  const p = input.params;
  const trend = Boolean(p.trend_audio && typeof p.trend_audio === 'object' && (p.trend_audio as { nombre?: unknown }).nombre);
  const can = variantOptions(input.kind, { trendAudio: trend, montage: input.montage });
  const opts = [
    can.frase && `- frase: el texto ${input.kind === 'broll' ? 'que se lee encima del clip (líneas con \\n, máx. 220 caracteres)' : 'del gancho de arriba (máx. 220 caracteres)'}.`,
    can.palabra_clave && '- palabra_clave: una palabra que esté en la frase, se destaca en color.',
    can.posicion && '- posicion: arriba | centro | abajo | auto (auto = donde mejor se lee).',
    can.letra && `- letra: ${FONT_LABELS}.`,
    can.color_texto && `- color_texto (resto del texto): ${INK_KEYS.join(' | ')}.`,
    can.color_destacado && `- color_destacado (palabra destacada): ${ACCENT_KEYS.join(' | ')}.`,
    can.maquetacion && `- maquetacion: ${LAYOUTS.join(' | ')} (bloque = texto centrado; titular = titular grande en 3 niveles; palabra = una palabra gigante; franja = franja arriba; serif = elegante).`,
    can.tamano_texto && `- tamano_texto: multiplicador del tamaño actual (${TEXT_SCALE.min}-${TEXT_SCALE.max}; 1 = normal; «más grande» ≈ 1.15-1.25 sobre el actual; «más pequeño» ≈ 0.85).`,
    can.movimiento && `- movimiento de cámara: ${MOTIONS.join(' | ')}.`,
    can.color_clip && `- color_clip (gradación del vídeo): ${COLORS.join(' | ')} (bn = blanco y negro).`,
    can.musica && `- musica (estilo de la librería con licencia): ${MUSIC_STYLES.join(' | ')}.`,
    can.velocidad && `- velocidad del vídeo: ${PACES.join(' | ')}.`,
    can.subtitulos && `- subtitulos: ${SUB_STYLES.join(' | ')}.`,
    can.duracion_s && `- duracion_s: ${DURATION.min}-${DURATION.max} segundos.`,
    can.corte_cada_s && `- corte_cada_s: un corte de plano cada tantos segundos (${CUT_EVERY.min}-${CUT_EVERY.max}).`,
  ].filter(Boolean).join('\n');
  const current = {
    tipo: input.kind === 'broll' ? 'clip de fondo (sin voz, texto + música)' : 'vídeo hablando (voz + subtítulos)',
    frase: p.phrase ?? null, palabra_clave: p.keyword ?? null, posicion: p.position ?? p.auto_position ?? 'auto',
    letra: p.font ?? p.auto_font ?? 'la de por defecto', color_texto: p.ink ?? 'blanco', color_destacado: p.accent ?? 'según subtítulos',
    maquetacion: p.layout ?? 'bloque', tamano_texto: p.text_scale ?? 1, movimiento: p.motion ?? null, color_clip: p.color ?? 'original',
    musica: trend ? 'ninguna: lleva audio en tendencia (se añade en Instagram)' : p.music ?? 'por defecto', velocidad: p.pace ?? 'normal',
    subtitulos: p.subs ?? null, patron: p.patron ?? null,
  };
  const user = `${history(input.history)}Ajustes actuales del vídeo:\n${JSON.stringify(current)}\n\nLo que se puede cambiar:\n${opts}\n\nMensaje nuevo del creador: ${input.message}`;
  const out = await structuredCall({ system: COMMON, user, schema: VariantOut, maxTokens: 1500 });
  return { reply: out.respuesta.trim().slice(0, 600), edit: out.cambios as VariantEdit };
}

export async function animationChat(input: {
  script: string[];
  voice: string;
  speed: number;
  variant: Record<string, unknown>;
  voices: { id: string; label: string }[];
  history: ChatTurn[];
  message: string;
}): Promise<{ reply: string; edit: AnimEdit }> {
  const opts = [
    '- guion: el guion COMPLETO nuevo, una frase por elemento (4-12 palabras cada una; números escritos como se dicen). Solo si pide cambiar lo que se dice; respeta el resto tal cual.',
    `- voz: una de estas ids: ${input.voices.map((v) => `${v.id} (${v.label})`).join(', ')}.`,
    `- velocidad_voz: ${SPEED.min}-${SPEED.max} (normal 1.05).`,
    `- paleta (colores del fondo): ${PALETTE_KEYS.join(' | ')} (neon = oscuro con neón; crema y blanco = claros).`,
    `- subtitulos: ${ANIM_SUBS.join(' | ')}.`,
    `- final: ${ANIM_FINAL.join(' | ')} (bucle = enlaza con el principio; frase = acaba con la frase para guardar).`,
    `- musica (muy baja, de la librería): ${ANIM_MUSIC.join(' | ')}.`,
  ].join('\n');
  const current = {
    tipo: 'vídeo animado con voz en off (los dibujos siguen al guion)',
    guion: input.script, voz: input.voice, velocidad_voz: input.speed,
    paleta: input.variant.paleta ?? 'neon', subtitulos: input.variant.subtitulos ?? 'karaoke', final: input.variant.final ?? 'bucle', musica: input.variant.musica ?? 'lofi',
  };
  const user = `${history(input.history)}Ajustes actuales del vídeo:\n${JSON.stringify(current)}\n\nLo que se puede cambiar:\n${opts}\n\nNo se puede: subir imágenes propias ni elegir canciones concretas. Los dibujos se rehacen solos si cambia el guion. El final del guion es el que tú pongas: si pide quitar el «envíaselo» o el cierre (p. ej. porque es un anuncio), quítalo del guion o cámbialo por la llamada a la acción que pida.\n\nMensaje nuevo del creador: ${input.message}`;
  const out = await structuredCall({ system: COMMON, user, schema: AnimOut, maxTokens: 3000 });
  return { reply: out.respuesta.trim().slice(0, 600), edit: out.cambios as AnimEdit };
}
