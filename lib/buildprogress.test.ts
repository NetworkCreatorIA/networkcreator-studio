import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectProgress, etaText } from './buildprogress.ts';

const base = { kind: 'talking' as const, durationS: 22, uploadedAt: 0, generatedAt: null, ready: 0, working: 0 };

test('progreso: sube por fases y nunca se pasa', () => {
  const a0 = projectProgress({ ...base, stage: 'analyzing', now: 1000 });
  const a1 = projectProgress({ ...base, stage: 'analyzing', now: 60_000 });
  const aLate = projectProgress({ ...base, stage: 'analyzing', now: 3600_000 });
  assert.ok(a0.pct < a1.pct && a1.pct <= 25 && aLate.pct <= 24);
  assert.ok(a0.etaS > a1.etaS);
  assert.equal(aLate.slow, true);
  const c = projectProgress({ ...base, stage: 'creating', generatedAt: 0, now: 10_000 });
  assert.ok(c.pct >= 25 && c.pct <= 35);
  const r = projectProgress({ ...base, stage: 'rendering', ready: 5, working: 5, now: 0 });
  assert.ok(r.pct > 60 && r.pct < 75);
  assert.equal(projectProgress({ ...base, stage: 'rendering', ready: 10, working: 0, now: 0 }).pct, 99);
});

test('etaText', () => {
  assert.equal(etaText(30), 'menos de 1 min');
  assert.equal(etaText(150), '≈ 3 min');
});
