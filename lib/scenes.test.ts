import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanIdea, detectScenes, findSaid, planScenes, readNumber, sceneBudget } from './scenes.ts';

const W = (text: string) => text.split(' ').map((t, i) => ({ text: t, start: 0.3 + i * 0.33, end: 0.6 + i * 0.33 }));

test('números: cifras, miles con punto, «2k» y en letra', () => {
  assert.equal(readNumber('15'), 15);
  assert.equal(readNumber('12.000'), 12000);
  assert.equal(readNumber('2k'), 2000);
  assert.equal(readNumber('quince'), 15);
  assert.ok(Number.isNaN(readNumber('casa')));
});

test('detección sin IA: días, dinero, años y unidades', () => {
  const words = W('el precio de la disciplina es que todos los días se ven idénticos y en 2024 2025 y 2026 gané 12.000 euros con 15 días de trabajo');
  const found = detectScenes(words).map((d) => d.idea);
  assert.ok(found.some((i) => i.type === 'semana'));
  assert.deepEqual(found.find((i) => i.type === 'fechas')?.items, ['2024', '2025', '2026']);
  assert.ok(found.some((i) => i.type === 'contador' && i.to === 12000 && i.suffix === ' €'));
  assert.ok(found.some((i) => i.type === 'cifra' && i.value === '15 DÍAS'));
});

test('lo que propone la IA se limpia: tipos válidos, textos cortos y nada vacío', () => {
  assert.equal(cleanIdea({ type: 'explosión', said: 'hola' }), null);
  assert.equal(cleanIdea({ type: 'lista', said: 'tres cosas', items: ['una'] }), null);
  assert.equal(cleanIdea({ type: 'contador', said: 'gané', from: 0, to: 0 }), null);
  const c = cleanIdea({ type: 'cita', said: 'el precio', text: '<b>El precio</b> de la {disciplina}', label: '' });
  assert.deepEqual(c, { type: 'cita', said: 'el precio', text: 'bEl precio/b de la disciplina' });
  const a = cleanIdea({ type: 'aviso', said: 'me pagaron', title: 'Has recibido 1.200 €', text: '', app: '' });
  assert.equal(a?.app, 'Notificación');
});

test('la IA no tiene que copiar letra a letra: se encuentra igual', () => {
  const words = W('El otro día escuché una frase que me voló la cabeza');
  assert.equal(findSaid(words, 'me voló la cabeza'), 7);
  assert.equal(findSaid(words, 'Me volo la CABEZA!'), 7);
  assert.equal(findSaid(words, 'nada que ver aquí'), -1);
});

test('plan de un vídeo: sin solaparse, fuera del gancho, distinto entre variantes', () => {
  const words = W('el otro día escuché una frase el precio de la disciplina es que todos los días se ven idénticos y en 2024 2025 y 2026 gané 12.000 euros con 15 días de trabajo y ahora tengo 40 clientes');
  const ideas = [{ type: 'cita' as const, said: 'el precio de la disciplina', text: 'El precio de la disciplina' }];
  const plans = Array.from({ length: 10 }, (_, h) => planScenes({ words, ideas, durationS: 16, h }));
  for (const p of plans) {
    assert.ok(p.length >= 1 && p.length <= sceneBudget(16));
    p.forEach((s, i) => {
      assert.ok(s.start >= 1.5 && s.end <= 15.8);
      assert.ok(s.end - s.start >= 1.59);
      if (i) assert.ok(s.start >= p[i - 1].end + 0.29, 'se pisan');
    });
  }
  assert.ok(new Set(plans.map((p) => p.map((s) => s.type).join())).size > 1, 'todas las variantes iguales');
  assert.deepEqual(planScenes({ words: [], durationS: 10 }), []);
});
