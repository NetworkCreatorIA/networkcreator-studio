// Efectos de sonido: cada cosa que se ve, suena (pero no todo).
//
// Los archivos son de Pixabay (uso comercial sin atribución) y SOLO se usan
// dentro del render, en el servidor: van en la imagen del worker, nunca en un
// bucket, en la app ni en una lista que el usuario pueda ver o descargar.
//
// Reglas (Mi estilo/Reglas-de-estilo.md, «Diseño de sonido»):
// - el sonido sale del movimiento que se ve (palabra que aterriza → golpe;
//   texto que se escribe → teclado; salto de zoom → whoosh corto);
// - nunca el mismo sonido dos veces seguidas y como mucho 2 veces por vídeo
//   (se alterna archivo, tono y ±3 dB);
// - no todo suena: entre 1 de cada 3 y 1 de cada 2 momentos van en silencio;
// - nunca 2 efectos en el mismo medio segundo y como mucho 5 en 15 s;
// - niveles: con voz, 20–25 dB por debajo de la voz; sin voz, 10–14 dB por
//   debajo de la música.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SFX_DIR = process.env.STUDIO_SFX_DIR || path.join(here, '..', '.claude', 'skills', 'media-use', 'audio', 'assets', 'sfx');

// Sonoridad de cada archivo (máximo momentáneo, LUFS), medida una vez.
const FILES = {
  'impact-bass-1': -4.0,
  'impact-bass-2': -1.7,
  whoosh: -15.2,
  pop: -21.2,
  ping: -23.6,
  typing: -28.3,
  click: -25.8,
};

/** Qué archivos sirven para cada movimiento. */
export const LIBRARY = {
  golpe: ['impact-bass-1', 'impact-bass-2'],
  whoosh: ['whoosh'],
  pop: ['pop', 'ping'],
  teclado: ['typing'],
  clic: ['click'],
};

// Variantes de tono para no repetir el mismo sonido (1 = original).
const RATES = [1, 0.92, 1.08];

/** dB por debajo de la referencia (voz o música) para cada tipo. */
const UNDER = {
  voz: { golpe: 20, whoosh: 23, pop: 22, teclado: 22, clic: 22 },
  musica: { golpe: 10, whoosh: 13, pop: 12, teclado: 11, clic: 12 },
};

// Generador pequeño y estable (cada variante, siempre igual).
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0x100000000;
  };
}

/**
 * Momentos que suenan. Puro.
 *   kind: 'broll' | 'talking'
 *   layout: maquetación efectiva del texto ('titular', 'bloque', 'palabra', 'franja', 'serif', 'lista') o null
 *   words: palabras del texto (para lo que dura la escritura)
 *   jumps: segundos en que el vídeo hablando salta de zoom
 *   durationS: duración final
 *   h: número de la variante
 * Devuelve [{ cat, at, len }] ordenado por tiempo.
 */
export function planSfx({ kind, layout = null, words = 0, jumps = [], durationS, h = 0 }) {
  const r = rng(h * 2654435761);
  const ev = [];
  if (layout) {
    if (layout === 'palabra') {
      // Se escribe palabra a palabra (110 ms cada una).
      ev.push({ cat: 'teclado', at: 0, len: Math.min(3, words * 0.11 + 0.2), must: true });
    } else if (layout === 'titular' || layout === 'bloque') {
      // La palabra grande aterriza.
      ev.push({ cat: 'golpe', at: 0.12, must: kind === 'talking' });
    } else {
      // Franja, serif o lista: entran suaves; a veces sin sonido.
      ev.push({ cat: 'whoosh', at: 0, must: false });
    }
  }
  // Saltos de zoom: whoosh corto 30 ms antes. Suena más o menos la mitad.
  for (const t of jumps) ev.push({ cat: r() < 0.5 ? 'whoosh' : 'pop', at: Math.max(0, t - 0.03), must: false });

  const out = [];
  for (const e of ev.sort((a, b) => a.at - b.at)) {
    if (!(e.at < durationS - 0.3)) continue;
    if (!e.must && r() < 0.45) continue; // silencio
    if (out.length && e.at - out[out.length - 1].at < 0.5) continue; // gana el primero
    const in15 = out.filter((o) => e.at - o.at < 15).length;
    if (in15 >= 5) continue;
    out.push({ cat: e.cat, at: +e.at.toFixed(3), ...(e.len ? { len: +e.len.toFixed(3) } : {}) });
  }
  return out;
}

/**
 * De momentos a archivos con tono y volumen. Puro.
 *   ref: 'voz' | 'musica'; refLufs: sonoridad de la voz o de la música
 * Nunca el mismo (archivo + tono) dos veces seguidas ni más de 2 veces.
 * Devuelve [{ file, at, len, rate, gainDb }].
 */
export function sfxFiles(plan, { ref, refLufs, h = 0, dir = SFX_DIR }) {
  const r = rng(h * 40503 + 7);
  const used = new Map();
  let prev = null;
  const lufs = Number.isFinite(refLufs) && refLufs > -70 ? refLufs : -16;
  const out = [];
  for (const e of plan) {
    const opts = [];
    for (const name of LIBRARY[e.cat] ?? []) for (const rate of RATES) opts.push({ name, rate, key: `${name}@${rate}` });
    const ok = opts.filter((o) => o.key !== prev && (used.get(o.key) ?? 0) < 2);
    if (!ok.length) continue;
    const o = ok[Math.floor(r() * ok.length) % ok.length];
    used.set(o.key, (used.get(o.key) ?? 0) + 1);
    prev = o.key;
    const jitter = (r() * 2 - 1) * 3;
    const gainDb = lufs - UNDER[ref][e.cat] - FILES[o.name] + jitter;
    out.push({
      file: path.join(dir, `${o.name}.mp3`),
      at: e.at,
      len: e.len ?? 0,
      rate: o.rate,
      gainDb: +Math.max(-40, Math.min(12, gainDb)).toFixed(2),
    });
  }
  return out;
}
