// Efectos de sonido: cada cosa que se ve o se dice, suena (pero no todo).
//
// Dos librerías:
// - worker/sfx/: sonidos CC0 (créditos en worker/sfx/CREDITOS.json) y
//   sintetizados propios, por categorías (manifest.json).
// - Pixabay (uso comercial sin atribución): SOLO dentro del render, en el
//   servidor. Van en la imagen del worker, nunca en un bucket, en la app ni
//   en una lista que el usuario pueda ver o descargar.
//
// Reglas (Mi estilo/Reglas-de-estilo.md, «Diseño de sonido»):
// - el sonido tiene lógica: sale de lo que se DICE (dinero → caja registradora,
//   tiempo → reloj, éxito → logro…) o de lo que se VE (palabra que aterriza →
//   golpe; texto que se escribe → teclado; lista → papel; salto de zoom →
//   whoosh / deslizar);
// - nunca el mismo archivo dos veces en un vídeo si hay donde elegir, ni la
//   misma categoría genérica dos veces seguidas; tono y ±3 dB cambian;
// - no todo suena: entre 1 de cada 3 y 1 de cada 2 transiciones van en silencio;
// - nunca 2 efectos en el mismo medio segundo y como mucho 5 en 15 s;
// - niveles: con voz, 20–25 dB por debajo de la voz; sin voz, 10–14 dB por
//   debajo de la música.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SFX_DIR = process.env.STUDIO_SFX_DIR || path.join(here, 'sfx');
export const PIXABAY_DIR = process.env.STUDIO_PIXABAY_DIR || path.join(here, '..', '.claude', 'skills', 'media-use', 'audio', 'assets', 'sfx');

// Pixabay: sonoridad (máximo momentáneo, LUFS) medida una vez.
const PIXABAY = {
  golpe: [['impact-bass-1', -4.0], ['impact-bass-2', -1.7]],
  whoosh: [['whoosh', -15.2]],
  pop: [['pop', -21.2], ['ping', -23.6]],
  teclado: [['typing', -28.3]],
  clic: [['click', -25.8]],
};

/** { categoría: [{ file (ruta absoluta), lufs }] } */
export function loadLibrary({ dir = SFX_DIR, pixabayDir = PIXABAY_DIR } = {}) {
  const lib = {};
  let manifest = {};
  try {
    manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  } catch {
    manifest = {};
  }
  for (const [cat, files] of Object.entries(manifest)) {
    lib[cat] = files.map((f) => ({ file: path.join(dir, f.file), lufs: f.lufs }));
  }
  for (const [cat, files] of Object.entries(PIXABAY)) {
    lib[cat] = (lib[cat] ?? []).concat(files.map(([n, lufs]) => ({ file: path.join(pixabayDir, `${n}.mp3`), lufs })));
  }
  return lib;
}

export const LIBRARY = loadLibrary();
export const PIXABAY_FILES = Object.values(PIXABAY).flat().map(([n]) => `${n}.mp3`);

/** Lo que se dice → categoría de sonido. Raíces sin tildes. */
const THEMES = [
  ['dinero', ['dinero', 'euro', 'pasta', 'pagar', 'pague', 'pago', 'cobrar', 'cobro', 'cobrando', 'vender', 'vendo', 'vendi', 'vende', 'venta', 'factur', 'ingreso', 'millon', 'sueldo', 'precio', 'invert', 'inversion', 'ahorr', 'rico', 'riqueza', 'cash']],
  ['tic', ['tiempo', 'reloj', 'hora', 'minuto', 'plazo', 'fecha']],
  ['cuenta-atras', ['cuenta atras', 'quedan', 'faltan']],
  ['exito', ['exito', 'logro', 'lograr', 'logre', 'logrado', 'consegu', 'ganar', 'gane', 'gano', 'ganado', 'gananc', 'meta', 'objetivo', 'viral', 'record', 'triunf']],
  ['error', ['error', 'fallo', 'falle', 'fracas', 'equivoc', 'perder', 'perdi', 'perdido', 'perdiendo']],
  ['publico', ['publico', 'aplaus', 'escenario', 'evento', 'ovacion']],
  ['camara', ['foto', 'camara', 'grabar', 'grabando', 'grabe']],
  ['notificacion', ['mensaje', 'notificacion', 'whatsapp', 'movil', 'telefono', 'correo', 'email']],
  ['alarma', ['alarma', 'despert', 'madrug']],
  ['latido', ['corazon', 'miedo', 'nervio', 'ansiedad', 'latido']],
  ['papel', ['libro', 'pagina', 'leer', 'leyendo', 'apunt', 'contrato', 'papel', 'lista']],
  ['sello', ['firma', 'firmar', 'firmado', 'aprobad', 'sello']],
  ['escritura', ['escrib', 'nota']],
  ['brillo', ['idea', 'magia', 'secreto', 'brill']],
  ['coche', ['coche', 'conduc', 'carretera']],
  ['agua', ['agua', 'mar', 'playa', 'nadar', 'ducha']],
  ['gimnasio', ['gimnasio', 'gym', 'entren', 'pesas']],
  ['scratch', ['espera', 'stop']],
];

const bare = (w) => String(w).toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ ]/g, '');

/**
 * Categoría temática de una palabra (o null). Las raíces de hasta 4 letras
 * solo valen como palabra entera (o su plural): «mar» sí, «marca» no. Puro.
 */
export function themeOf(word, next = '') {
  const w = bare(word);
  const two = `${w} ${bare(next)}`;
  // «15 días», «3 horas»: cuenta atrás.
  if (/^\d+$/.test(w) && /^(dias?|horas?|semanas?|mes|meses|minutos?)$/.test(bare(next))) return 'cuenta-atras';
  if (w.length < 3) return null;
  for (const [cat, roots] of THEMES) {
    for (const r of roots) {
      if (r.includes(' ')) {
        if (two.startsWith(r)) return cat;
      } else if (r.length <= 4 ? w === r || w === `${r}s` || w === `${r}es` : w.startsWith(r)) {
        return cat;
      }
    }
  }
  return null;
}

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

// Transiciones (lo que se mueve): se alternan.
const MOTION = ['whoosh', 'whoosh-suave', 'deslizar'];

/**
 * Momentos que suenan. Puro.
 *   kind: 'broll' | 'talking'
 *   layout: maquetación efectiva del texto ('titular', 'bloque', 'palabra', 'franja', 'serif', 'lista') o null
 *   text: la frase (clip de fondo) o el gancho (hablando)
 *   spoken: palabras dichas [{ text, start }] en segundos del vídeo final (hablando)
 *   jumps: segundos en que el vídeo hablando salta de zoom
 *   durationS: duración final
 *   h: número de la variante
 *   library: categorías disponibles (para no pedir lo que no hay)
 * Devuelve [{ cat, at, len?, why }] ordenado por tiempo.
 */
/** Sonido con que entra cada escena animada (lib/scenes.ts). */
export const SCENE_SFX = {
  semana: 'tic', lista: 'clic', fechas: 'pop', cifra: 'golpe', versus: 'deslizar', cita: 'whoosh-suave',
  aviso: 'notificacion', progreso: 'riser', contador: 'tic',
};

export function planSfx({ kind, layout = null, text = '', spoken = [], jumps = [], durationS, h = 0, scenes = [], library = LIBRARY }) {
  const r = rng(h * 2654435761);
  const has = (c) => (library[c]?.length ?? 0) > 0;
  const textWords = String(text).split(/\s+/).filter(Boolean);
  const ev = [];

  // 1) Lo que se ve al entrar el texto.
  if (layout) {
    if (layout === 'palabra') {
      ev.push({ cat: r() < 0.5 || !has('escritura') ? 'teclado' : 'escritura', at: 0, len: Math.min(3, textWords.length * 0.11 + 0.2), pri: 3, why: 'texto que se escribe' });
    } else if (layout === 'titular' || layout === 'bloque') {
      ev.push({ cat: 'golpe', at: 0.12, pri: kind === 'talking' ? 3 : 2, why: 'palabra grande que aterriza' });
    } else if (layout === 'lista') {
      ev.push({ cat: 'papel', at: 0, pri: 1, why: 'lista que aparece' });
    } else {
      ev.push({ cat: 'whoosh-suave', at: 0, pri: 1, why: 'texto que entra suave' });
    }
  }

  // 2) Lo que se dice. Clip de fondo: la frase entera está en pantalla desde el
  // principio, así que el tema de la frase manda sobre el sonido de entrada.
  if (kind === 'broll' && layout) {
    const theme = textWords.map((w, i) => themeOf(w, textWords[i + 1])).find((c) => c && has(c));
    if (theme && ev.length && ev[0].cat !== 'teclado' && ev[0].cat !== 'escritura') {
      ev[0] = { cat: theme, at: 0.12, pri: 3, why: `la frase habla de ${theme}` };
    }
  }
  if (kind === 'talking') {
    const seen = new Set();
    spoken.forEach((w, i) => {
      const cat = themeOf(w.text, spoken[i + 1]?.text);
      if (!cat || seen.has(cat) || !has(cat) || !(w.start >= 0.4)) return;
      seen.add(cat);
      ev.push({ cat, at: Math.max(0, w.start - 0.02), pri: 2, why: `dice «${w.text}»` });
    });
  }

  // 2b) Las escenas animadas: cada una entra con su sonido (lo que se ve manda).
  for (const sc of scenes) {
    const money = sc.type === 'contador' && /€|\$/.test(`${sc.props?.prefix ?? ''}${sc.props?.suffix ?? ''}`);
    const cat = money ? 'dinero' : SCENE_SFX[sc.type];
    if (cat && has(cat)) ev.push({ cat, at: +(sc.start + 0.05).toFixed(3), pri: 3, why: `escena ${sc.type}` });
  }

  // 3) Saltos de zoom: whoosh, whoosh suave o deslizar, alternando; la mitad en silencio.
  let lastMotion = null;
  for (const t of jumps) {
    const opts = MOTION.filter((c) => c !== lastMotion && has(c));
    if (!opts.length) continue;
    const cat = opts[Math.floor(r() * opts.length) % opts.length];
    lastMotion = cat;
    ev.push({ cat, at: Math.max(0, t - 0.03), pri: 0, why: kind === 'broll' ? 'cambio de plano' : 'salto de zoom' });
  }

  // Primero lo importante; lo genérico solo si cabe. Como mucho 3 por lo que se dice.
  const out = [];
  let themed = 0;
  const order = ev.map((e, i) => ({ ...e, i })).sort((a, b) => b.pri - a.pri || a.at - b.at);
  for (const e of order) {
    if (!(e.at < durationS - 0.3)) continue;
    if (!has(e.cat)) continue;
    if (e.pri === 0 && r() < 0.5) continue; // silencio
    if (e.pri === 1 && r() < 0.35) continue;
    if (e.pri === 2 && kind === 'talking' && themed >= 3) continue;
    const gap = e.pri === 2 && kind === 'talking' ? 2.5 : 0.5;
    if (out.some((o) => Math.abs(o.at - e.at) < (o.pri === 2 && e.pri === 2 ? gap : 0.5))) continue;
    // Como mucho 5 en cualquier tramo de 15 s.
    const ts = out.map((o) => o.at).concat(e.at).sort((a, b) => a - b);
    if (ts.some((t, i) => ts.filter((u) => u >= t && u - t < 15).length > 5)) continue;
    if (e.pri === 2 && kind === 'talking') themed++;
    out.push(e);
  }
  return out
    .sort((a, b) => a.at - b.at)
    .map((e) => ({ cat: e.cat, at: +e.at.toFixed(3), ...(e.len ? { len: +e.len.toFixed(3) } : {}), why: e.why }));
}

// Variantes de tono (1 = original).
const RATES = [1, 0.94, 1.06];

/** dB por debajo de la referencia (voz o música). */
function under(ref, cat) {
  if (ref === 'voz') return cat === 'golpe' ? 20 : cat === 'teclado' || cat === 'escritura' ? 22 : 22;
  return cat === 'golpe' ? 10 : 12;
}

/**
 * De momentos a archivos con tono y volumen. Puro (con la librería que se le pase).
 *   ref: 'voz' | 'musica'; refLufs: sonoridad de la voz o de la música
 * Un archivo no se repite en el vídeo mientras haya otros de su categoría; si
 * hay que repetir, con otro tono y nunca seguido.
 * Devuelve [{ file, at, len, rate, gainDb, cat }].
 */
export function sfxFiles(plan, { ref, refLufs, h = 0, library = LIBRARY }) {
  const r = rng(h * 40503 + 7);
  const usedFile = new Map();
  const usedKey = new Set();
  let prevFile = null;
  const lufs = Number.isFinite(refLufs) && refLufs > -70 ? refLufs : -16;
  const out = [];
  for (const e of plan) {
    const files = library[e.cat] ?? [];
    if (!files.length) continue;
    const least = Math.min(...files.map((f) => usedFile.get(f.file) ?? 0));
    const pool = files.filter((f) => (usedFile.get(f.file) ?? 0) === least && f.file !== prevFile);
    if (!pool.length || least >= 2) continue;
    const f = pool[Math.floor(r() * pool.length) % pool.length];
    const rates = RATES.filter((x) => !usedKey.has(`${f.file}@${x}`));
    const rate = least === 0 ? RATES[Math.floor(r() * RATES.length) % RATES.length] : rates[Math.floor(r() * rates.length) % rates.length];
    usedFile.set(f.file, least + 1);
    usedKey.add(`${f.file}@${rate}`);
    prevFile = f.file;
    const jitter = (r() * 2 - 1) * 3;
    const gainDb = lufs - under(ref, e.cat) - f.lufs + jitter;
    out.push({ file: f.file, at: e.at, len: e.len ?? 0, rate, gainDb: +Math.max(-40, Math.min(12, gainDb)).toFixed(2), cat: e.cat });
  }
  return out;
}
