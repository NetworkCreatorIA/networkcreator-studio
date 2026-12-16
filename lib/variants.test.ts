import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planVariants, SUB_ACCENT } from './variants.ts';

const key = (v: { color: string; music: string | null; pace: string }) => `${v.color}|${v.music}|${v.pace}`;

test('fondo: 10 variantes, todas con música y todas distintas', () => {
  const plan = planVariants({ kind: 'broll', count: 10, seed: 1 });
  assert.equal(plan.length, 10);
  assert.ok(plan.every((v) => v.music !== null));
  assert.equal(new Set(plan.map(key)).size, 10);
  assert.deepEqual(plan.map((v) => v.phraseIndex), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('fondo: dos variantes seguidas cambian al menos 2 cosas', () => {
  const plan = planVariants({ kind: 'broll', count: 20, seed: 7 });
  for (let i = 1; i < plan.length; i++) {
    const a = plan[i - 1];
    const b = plan[i];
    const d = Number(a.color !== b.color) + Number(a.music !== b.music) + Number(a.pace !== b.pace);
    assert.ok(d >= 2, `variantes ${i - 1} y ${i} demasiado parecidas`);
  }
});

test('fondo: usa los 6 colores y los 4 estilos de música en 10 variantes', () => {
  const plan = planVariants({ kind: 'broll', count: 10, seed: 3 });
  assert.equal(new Set(plan.map((v) => v.color)).size, 6);
  assert.equal(new Set(plan.map((v) => v.music)).size, 4);
});

test('hablando: sin música por defecto, ritmo normal, un gancho distinto y siempre con subtítulos', () => {
  const plan = planVariants({ kind: 'talking', count: 10, seed: 2 });
  assert.ok(plan.every((v) => v.music === null && v.pace === 'normal' && v.subs !== null));
  assert.deepEqual(plan.map((v) => v.phraseIndex), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  // El acento de la palabra grande va con el estilo de subtítulos.
  assert.ok(plan.every((v) => v.look.accent === SUB_ACCENT[v.subs!]));
  assert.equal(new Set(plan.map((v) => `${v.color}|${v.subs}`)).size, 10);
  assert.equal(new Set(plan.map((v) => v.subs)).size, 3);
});

test('fondo: nunca lleva subtítulos', () => {
  assert.ok(planVariants({ kind: 'broll', count: 10, seed: 4 }).every((v) => v.subs === null));
});

test('hablando con música: la lleva, pero el ritmo no cambia', () => {
  const plan = planVariants({ kind: 'talking', count: 6, talkingMusic: true, seed: 2 });
  assert.ok(plan.every((v) => v.music !== null && v.pace === 'normal'));
});

test('respeta los filtros elegidos y repite si no hay combinaciones suficientes', () => {
  const plan = planVariants({ kind: 'broll', count: 5, colors: ['bn'], music: ['chill'], paces: ['lento'], seed: 1 });
  assert.equal(plan.length, 5);
  assert.ok(plan.every((v) => key(v) === 'bn|chill|lento'));
});

test('mismo seed, mismo plan', () => {
  assert.deepEqual(planVariants({ kind: 'broll', count: 10, seed: 9 }), planVariants({ kind: 'broll', count: 10, seed: 9 }));
});

test('aspecto: dos variantes seguidas nunca empiezan igual y el amarillo sale en la mitad', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const plan = planVariants({ kind: 'broll', count: 10, seed });
    for (let i = 1; i < plan.length; i++) {
      const a = plan[i - 1].look;
      const b = plan[i].look;
      assert.notEqual(a.layout, b.layout);
      assert.notEqual(a.motion, b.motion);
    }
    assert.ok(plan.filter((v) => v.look.accent === 'amarillo').length >= 5, `seed ${seed}`);
    assert.equal(new Set(plan.map((v) => v.look.layout)).size, 5);
    // La posición no se reparte aquí: la elige el worker mirando el clip.
    assert.ok(plan.every((v) => !('position' in v.look)));
  }
});
