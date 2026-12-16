// Plan de variantes de un clip: qué color, música y ritmo lleva cada una.
// Buscamos que las variantes se parezcan lo menos posible entre sí: cada nueva
// elige la combinación más distinta (en nº de dimensiones) a las ya elegidas.

export const COLORS = ['original', 'oscuro', 'claro', 'opaco', 'calido', 'bn'] as const;
export const MUSIC_STYLES = ['energetica', 'chill', 'epica', 'lofi'] as const;
export const PACES = ['normal', 'rapido', 'lento'] as const;
/** Estilos de subtítulo (solo vídeos hablando). Ver worker/subtitles.mjs. */
export const SUB_STYLES = ['clasico', 'amarillo', 'marca'] as const;

// Aspecto del texto (worker/style.mjs). Se reparte entre las variantes para
// que ninguna empiece igual: otro color de acento, otra maquetación, otra
// posición, otro movimiento de cámara y otro segundo de arranque.
export const ACCENTS = ['amarillo', 'dorado', 'arena'] as const;
export const LAYOUTS = ['bloque', 'titular', 'palabra', 'caja', 'serif'] as const;
export const POSITIONS = ['centro', 'arriba', 'abajo'] as const;
export const MOTIONS = ['acercar', 'golpe', 'alejar'] as const;
export const STARTS = [0, 0.15, 0.3] as const;
/** Amarillo en al menos la mitad de los vídeos (guía de estilo). */
const ACCENT_CYCLE = ['amarillo', 'dorado', 'amarillo', 'arena'] as const;
/** Subtítulos de los vídeos hablando → acento de su palabra grande. */
export const SUB_ACCENT: Record<SubStyle, Accent> = { amarillo: 'amarillo', marca: 'dorado', clasico: 'arena' };

export type Color = (typeof COLORS)[number];
export type MusicStyle = (typeof MUSIC_STYLES)[number];
export type Pace = (typeof PACES)[number];
export type SubStyle = (typeof SUB_STYLES)[number];
export type Accent = (typeof ACCENTS)[number];
export type Layout = (typeof LAYOUTS)[number];

export type Look = {
  accent: Accent;
  layout: Layout;
  position: (typeof POSITIONS)[number];
  motion: (typeof MOTIONS)[number];
  start: number; // fracción del clip de fondo donde empieza
};

export type VariantPlan = {
  color: Color;
  music: MusicStyle | null; // null = sin música (solo vídeos hablando)
  pace: Pace;
  subs: SubStyle | null; // subtítulos: solo vídeos hablando
  phraseIndex: number; // índice de la frase (fondo) o del gancho (hablando) generado
  look: Look;
};

export type PlanOptions = {
  kind: 'broll' | 'talking';
  count: number;
  colors?: readonly Color[];
  music?: readonly MusicStyle[];
  paces?: readonly Pace[];
  subs?: readonly SubStyle[];
  /** Vídeos hablando: ¿música de fondo con ducking? */
  talkingMusic?: boolean;
  seed?: number;
};

// PRNG pequeño y determinista para que el plan sea reproducible en tests.
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(allowed: readonly T[] | undefined, all: readonly T[]): T[] {
  const set = (allowed ?? all).filter((x) => all.includes(x));
  return set.length ? [...new Set(set)] : [...all];
}

type Combo = { color: Color; music: MusicStyle | null; pace: Pace; subs: SubStyle | null };

const distance = (a: Combo, b: Combo) =>
  Number(a.color !== b.color) + Number(a.music !== b.music) + Number(a.pace !== b.pace) + Number(a.subs !== b.subs);

export function planVariants(opts: PlanOptions): VariantPlan[] {
  const count = Math.max(0, Math.min(50, Math.floor(opts.count)));
  const rand = mulberry32(opts.seed ?? Date.now());
  const colors = pick(opts.colors, COLORS);
  // Fondo: SIEMPRE con música (el audio original se quita). Hablando: opcional.
  const music: (MusicStyle | null)[] =
    opts.kind === 'broll' || opts.talkingMusic ? pick(opts.music, MUSIC_STYLES) : [null];
  // El ritmo solo cambia en clips de fondo: en hablando la voz iría acelerada.
  const paces: Pace[] = opts.kind === 'broll' ? pick(opts.paces, PACES) : ['normal'];
  // Los vídeos hablando llevan SIEMPRE subtítulos; los de fondo, la frase.
  const subs: (SubStyle | null)[] = opts.kind === 'talking' ? pick(opts.subs, SUB_STYLES) : [null];

  const all: Combo[] = [];
  for (const c of colors)
    for (const m of music) for (const p of paces) for (const st of subs) all.push({ color: c, music: m, pace: p, subs: st });
  // Barajamos para que el desempate no sea siempre el mismo.
  for (let i = all.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }

  const chosen: Combo[] = [];
  const uses = new Map<Combo, number>();
  while (chosen.length < count) {
    let best = all[0];
    let bestScore = -Infinity;
    for (const cand of all) {
      // Primero las combinaciones menos repetidas; luego la más distinta a la más parecida ya elegida;
      // y si empatan, la que más se aleja de la anterior.
      const minD = chosen.length ? Math.min(...chosen.map((c) => distance(c, cand))) : 4;
      const lastD = chosen.length ? distance(chosen[chosen.length - 1], cand) : 4;
      const score = -(uses.get(cand) ?? 0) * 100 + minD * 10 + lastD;
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    chosen.push(best);
    uses.set(best, (uses.get(best) ?? 0) + 1);
  }

  // Cada dimensión del aspecto rota con un desfase al azar y a su propio ritmo,
  // así dos variantes seguidas no comparten casi nada.
  const off = () => Math.floor(rand() * 12);
  const [o1, o2, o3, o4, o5] = [off(), off(), off(), off(), off()];
  return chosen.map((c, i) => ({
    ...c,
    phraseIndex: i,
    look: {
      accent: c.subs ? SUB_ACCENT[c.subs] : ACCENT_CYCLE[(i + o1) % ACCENT_CYCLE.length],
      layout: LAYOUTS[(i + o2) % LAYOUTS.length],
      position: POSITIONS[(i + o3) % POSITIONS.length],
      motion: MOTIONS[(i + o4) % MOTIONS.length],
      start: STARTS[(i + o5) % STARTS.length],
    },
  }));
}
