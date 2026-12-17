// Chat de edición con IA: el usuario pide cambios con sus palabras («texto más grande»,
// «música más épica», «quita la tercera frase») y la IA los traduce a estos cambios
// cerrados. Aquí solo lo puro: qué se puede cambiar, cómo se aplica y cómo se cuenta.

import { COLORS, MUSIC_STYLES, PACES, SUB_STYLES, LAYOUTS, MOTIONS } from './variants.ts';
import { ACCENT_KEYS, INK_KEYS, POSITION_KEYS } from './look.ts';
import { FONT_KEYS, FONT_SETS } from './fonts.ts';
import { PALETTES } from './animation.ts';

export const EDIT_MESSAGES_PER_DAY = 40;
export const TEXT_SCALE = { min: 0.75, max: 1.3 } as const;
export const DURATION = { min: 5, max: 60 } as const;
export const CUT_EVERY = { min: 0.5, max: 6 } as const;
export const SPEED = { min: 0.9, max: 1.2 } as const;

/** Cambios posibles en un vídeo de clip (fondo o hablando). null = no se toca. */
export type VariantEdit = {
  frase: string | null;
  palabra_clave: string | null;
  posicion: (typeof POSITION_KEYS)[number] | 'auto' | null;
  letra: string | null;
  color_texto: string | null;
  color_destacado: string | null;
  maquetacion: string | null;
  tamano_texto: number | null;
  movimiento: string | null;
  color_clip: string | null;
  musica: string | null;
  velocidad: string | null;
  subtitulos: string | null;
  duracion_s: number | null;
  corte_cada_s: number | null;
  a_todas: boolean;
};

/** Cambios posibles en un vídeo animado. */
export type AnimEdit = {
  guion: string[] | null;
  voz: string | null;
  velocidad_voz: number | null;
  paleta: string | null;
  subtitulos: string | null;
  final: string | null;
  musica: string | null;
  a_todas: boolean;
};

export const ANIM_MUSIC = ['lofi', 'chill', 'epica'] as const;
export const ANIM_SUBS = ['karaoke', 'palabra'] as const;
export const ANIM_FINAL = ['bucle', 'frase'] as const;
export const PALETTE_KEYS = Object.keys(PALETTES) as (keyof typeof PALETTES)[];

const inList = <T extends string>(list: readonly T[], x: unknown): x is T => typeof x === 'string' && (list as readonly string[]).includes(x);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

/** Lo que se puede tocar en cada tipo de vídeo (para el prompt y para validar). */
export function variantOptions(kind: 'broll' | 'talking', opts: { trendAudio: boolean; montage: boolean }) {
  return {
    frase: true,
    palabra_clave: true,
    posicion: kind === 'broll',
    letra: true,
    color_texto: true,
    color_destacado: true,
    maquetacion: true,
    tamano_texto: kind === 'broll',
    movimiento: kind === 'broll',
    color_clip: true,
    musica: !opts.trendAudio, // con audio en tendencia va sin música de la librería (regla)
    velocidad: true,
    subtitulos: kind === 'talking',
    duracion_s: kind === 'broll',
    corte_cada_s: kind === 'broll' && opts.montage,
  };
}

type Params = Record<string, unknown>;

/**
 * Aplica los cambios a los params de una variante. Devuelve los params nuevos y la
 * lista de lo que ha cambiado (vacía = nada que volver a montar). Ignora lo que no
 * se puede tocar en ese vídeo o lo que no es un valor válido.
 */
export function applyVariantEdit(params: Params, e: Partial<VariantEdit>, kind: 'broll' | 'talking', opts: { montage?: boolean } = {}): { params: Params; changed: string[] } {
  const p: Params = { ...params };
  const trend = Boolean(p.trend_audio && typeof p.trend_audio === 'object' && (p.trend_audio as { nombre?: unknown }).nombre);
  const can = variantOptions(kind, { trendAudio: trend, montage: Boolean(opts.montage) });
  const changed: string[] = [];
  const set = (key: string, value: unknown, label: string) => {
    if (JSON.stringify(p[key]) === JSON.stringify(value)) return;
    p[key] = value;
    changed.push(label);
  };

  if (can.frase && typeof e.frase === 'string') {
    const phrase = e.frase.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 220);
    if (phrase.length >= 3) {
      set('phrase', phrase, 'frase');
      // La palabra destacada se queda si sigue en la frase.
      const k = typeof p.keyword === 'string' ? p.keyword.toLocaleLowerCase('es') : '';
      if (k && !phrase.toLocaleLowerCase('es').includes(k)) p.keyword = null;
    }
  }
  if (can.palabra_clave && typeof e.palabra_clave === 'string') {
    const k = e.palabra_clave.trim().slice(0, 30);
    if (k && typeof p.phrase === 'string' && p.phrase.toLocaleLowerCase('es').includes(k.toLocaleLowerCase('es'))) set('keyword', k, 'palabra destacada');
  }
  if (can.posicion && e.posicion) {
    if (e.posicion === 'auto') { if ('position' in p) { delete p.position; changed.push('posición'); } }
    else if (inList(POSITION_KEYS, e.posicion)) set('position', e.posicion, 'posición');
  }
  if (can.letra && inList(FONT_KEYS, e.letra)) set('font', e.letra, 'letra');
  if (can.color_texto && inList(INK_KEYS, e.color_texto)) set('ink', e.color_texto, 'color del texto');
  if (can.color_destacado && inList(ACCENT_KEYS, e.color_destacado)) set('accent', e.color_destacado, 'color destacado');
  if (can.maquetacion && inList(LAYOUTS, e.maquetacion)) set('layout', e.maquetacion, 'estilo del texto');
  if (can.tamano_texto && typeof e.tamano_texto === 'number' && Number.isFinite(e.tamano_texto)) {
    set('text_scale', round(clamp(e.tamano_texto, TEXT_SCALE.min, TEXT_SCALE.max)), 'tamaño del texto');
  }
  if (can.movimiento && inList(MOTIONS, e.movimiento)) set('motion', e.movimiento, 'movimiento');
  if (can.color_clip && inList(COLORS, e.color_clip)) set('color', e.color_clip, 'color del clip');
  if (can.musica && inList(MUSIC_STYLES, e.musica)) set('music', e.musica, 'música');
  if (can.velocidad && inList(PACES, e.velocidad)) set('pace', e.velocidad, 'ritmo');
  if (can.subtitulos && inList(SUB_STYLES, e.subtitulos)) set('subs', e.subtitulos, 'subtítulos');
  const pat = { ...((p.patron && typeof p.patron === 'object' ? p.patron : {}) as Params) };
  let patChanged = false;
  if (can.duracion_s && typeof e.duracion_s === 'number' && Number.isFinite(e.duracion_s)) {
    const d = Math.round(clamp(e.duracion_s, DURATION.min, DURATION.max));
    if (pat.target_s !== d) { pat.target_s = d; patChanged = true; changed.push('duración'); }
  }
  if (can.corte_cada_s && typeof e.corte_cada_s === 'number' && Number.isFinite(e.corte_cada_s)) {
    const c = round(clamp(e.corte_cada_s, CUT_EVERY.min, CUT_EVERY.max), 1);
    if (pat.cut_every_s !== c) { pat.cut_every_s = c; patChanged = true; changed.push('ritmo de cortes'); }
  }
  if (patChanged) p.patron = pat;
  if (changed.length) p.edited = true;
  return { params: p, changed };
}

/** Lo que se copia a los demás vídeos del proyecto con «a todas»: el estilo, nunca la frase ni la posición. */
export const SHARED_VARIANT_KEYS = ['font', 'ink', 'accent', 'layout', 'text_scale', 'color', 'pace', 'subs', 'motion'] as const;

export function shareStyle(from: Params, to: Params): Params {
  const out = { ...to };
  for (const k of SHARED_VARIANT_KEYS) if (k in from) out[k] = from[k];
  return out;
}

export type AnimState = { script: string[]; voice: string; speed: number; variant: Params };

/**
 * Aplica los cambios a un vídeo animado. `newVoice` indica si hay que volver a
 * grabar la voz (guion, voz o velocidad) y `newPlan` si hay que volver a planear
 * las escenas (guion). `validVoice` dice qué voces existen.
 */
export function applyAnimEdit(a: AnimState, e: Partial<AnimEdit>, validVoice: (v: string) => boolean):
  { state: AnimState; changed: string[]; newVoice: boolean; newPlan: boolean } {
  const s: AnimState = { ...a, variant: { ...a.variant } };
  const changed: string[] = [];
  let newVoice = false;
  let newPlan = false;
  if (Array.isArray(e.guion)) {
    const lines = e.guion.map((l) => String(l).replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 40);
    if (lines.length >= 3 && lines.join('\n') !== a.script.join('\n')) {
      s.script = lines;
      changed.push('guion');
      newVoice = newPlan = true;
    }
  }
  if (typeof e.voz === 'string' && e.voz !== a.voice && validVoice(e.voz)) {
    s.voice = e.voz;
    s.variant.voz = e.voz;
    changed.push('voz');
    newVoice = true;
  }
  if (typeof e.velocidad_voz === 'number' && Number.isFinite(e.velocidad_voz)) {
    const v = round(clamp(e.velocidad_voz, SPEED.min, SPEED.max));
    if (v !== a.speed) { s.speed = v; s.variant.velocidad = v; changed.push('velocidad de la voz'); newVoice = true; }
  }
  const setV = (key: string, ok: boolean, value: unknown, label: string) => {
    if (!ok || s.variant[key] === value) return;
    s.variant[key] = value;
    changed.push(label);
  };
  setV('paleta', inList(PALETTE_KEYS, e.paleta), e.paleta, 'colores');
  setV('subtitulos', inList(ANIM_SUBS, e.subtitulos), e.subtitulos, 'subtítulos');
  setV('final', inList(ANIM_FINAL, e.final), e.final, 'final');
  setV('musica', inList(ANIM_MUSIC, e.musica), e.musica, 'música');
  return { state: s, changed, newVoice, newPlan };
}

/** Lo que se copia a las otras versiones con «a todas»: solo el aspecto (cada una mantiene su voz y su gancho). */
export function shareAnimStyle(from: Params, to: Params): Params {
  const out = { ...to };
  for (const k of ['paleta', 'subtitulos', 'final', 'musica']) if (k in from) out[k] = from[k];
  return out;
}

/** Nombres de las letras para el prompt. */
export const FONT_LABELS = FONT_KEYS.map((k) => `${k} (${FONT_SETS[k].label})`).join(', ');
