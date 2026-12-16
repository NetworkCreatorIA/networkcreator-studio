// Barra de progreso de un proyecto: porcentaje y tiempo que falta (aproximado).
// Puro: lo calcula la página y lo anima el navegador entre recargas.
//
// Fases: analizar el clip (0-25 %), escribir las 10 frases (25-35 %) y montar
// los vídeos (35-100 %). El montaje cuenta los vídeos que ya están; el resto,
// por el tiempo que suele tardar cada fase.

export type ProgressInput = {
  stage: 'analyzing' | 'creating' | 'rendering';
  kind: 'broll' | 'talking' | 'unknown';
  /** Duración del clip en segundos (null si aún no se sabe). */
  durationS: number | null;
  /** Cuándo empezó cada fase (ms). */
  uploadedAt: number;
  generatedAt: number | null;
  ready: number;
  working: number;
  now: number;
};

export type Progress = { pct: number; etaS: number; slow: boolean };

const A_END = 25;
const C_END = 35;
/** Segundos que suele tardar en analizarse (los hablados se transcriben). */
export function analysisSeconds(kind: ProgressInput['kind'], durationS: number | null) {
  const d = durationS ?? 30;
  return kind === 'talking' ? 25 + d * 2.5 : 20;
}
/** Segundos por vídeo montado (2 a la vez). */
export function renderSeconds(kind: ProgressInput['kind'], durationS: number | null) {
  const d = durationS ?? 20;
  // Medido en Railway (dic. 2026): hablado de 22 s ≈ 36 s por vídeo; de fondo ≈ 10 s.
  return kind === 'talking' ? Math.max(15, d * 1.6) : 10;
}
const WRITE_S = 35;

/** Avanza hacia el final de la fase sin llegar nunca (no promete lo que no ha pasado). */
const ease = (t: number, total: number) => Math.min(0.95, t / Math.max(1, total));

export function projectProgress(p: ProgressInput): Progress {
  const A = analysisSeconds(p.kind, p.durationS);
  const per = renderSeconds(p.kind, p.durationS);
  const total = p.ready + p.working || 10;
  if (p.stage === 'analyzing') {
    const t = (p.now - p.uploadedAt) / 1000;
    return { pct: Math.round(A_END * ease(t, A)), etaS: Math.round(Math.max(10, A - t) + WRITE_S + total * per), slow: t > A * 3 + 120 };
  }
  if (p.stage === 'creating') {
    const t = p.generatedAt ? (p.now - p.generatedAt) / 1000 : 0;
    return { pct: Math.round(A_END + (C_END - A_END) * ease(t, WRITE_S)), etaS: Math.round(Math.max(5, WRITE_S - t) + total * per), slow: t > 300 };
  }
  // Montando: los que ya están + el que va por la mitad.
  const done = p.ready / total;
  const left = p.working * per;
  return { pct: Math.min(99, Math.round(C_END + (100 - C_END) * done)), etaS: Math.round(Math.max(5, left)), slow: false };
}

/** «≈ 2 min», «menos de 1 min». */
export function etaText(s: number) {
  if (s < 60) return 'menos de 1 min';
  return `≈ ${Math.round(s / 60)} min`;
}
