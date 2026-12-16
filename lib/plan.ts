// 1 clip = 1 día de publicaciones = 10 variantes (plan Básico).
export const PLANS = {
  none: { label: 'Sin plan', dailyLimit: 0 },
  basico: { label: 'Básico', dailyLimit: 10 },
  pro: { label: 'Pro', dailyLimit: 20 },
} as const;

export type PlanId = keyof typeof PLANS;

export const VARIANTS_PER_CLIP = 10;

export function contentForecast(unusedClips: number, dailyLimit: number) {
  const clips = Math.max(0, Math.floor(unusedClips));
  const videos = clips * VARIANTS_PER_CLIP;
  const days = dailyLimit > 0 ? Math.floor(videos / dailyLimit) : 0;
  return { clips, videos, days };
}
