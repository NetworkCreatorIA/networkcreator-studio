import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPattern, fontFor, currentPatterns, editPlan, patternGroups, settingsFor, patternsForPrompt, type Pattern } from './patterns.ts';

let n = 0;
const p = (o: Partial<Pattern>): Pattern => ({
  id: `p${++n}`, semana: '2026-12-13', formato: 'frase_clip', parametro: 'texto_posicion', valor: 'arriba', fichas: 5, multiplo: 2, notas: null, ...o,
});
const settings = (o: Partial<Pattern>) => {
  const r = readPattern(p(o));
  return r.ok && 'settings' in r ? r.settings : r;
};

test('lee lo que la app sabe hacer y deja pendiente lo que no', () => {
  assert.deepEqual(settings({ parametro: 'duracion_s', valor: '11 s' }), { target_s: 11 });
  assert.deepEqual(settings({ parametro: 'corte_cada_s', valor: '0,6' }), { cut_every_s: 0.6 });
  assert.deepEqual(settings({ parametro: 'texto_posicion', valor: 'Rótulo fijo abajo' }), { position: 'abajo' });
  assert.deepEqual(settings({ parametro: 'texto_estilo', valor: 'serif' }), { layout: 'serif' });
  assert.deepEqual(settings({ parametro: 'transicion', valor: '0,5 s a negro' }), { transition: 'negro' });
  assert.deepEqual(settings({ parametro: 'transicion', valor: 'Desenfoque' }), { transition: 'desenfoque' });
  assert.deepEqual(settings({ parametro: 'movimiento', valor: 'zoom lento' }), { motion: 'acercar' });
  assert.deepEqual(settings({ parametro: 'texto_color', valor: 'Blanco' }), { ink: 'blanco' });
  assert.deepEqual(settings({ parametro: 'drop_s', valor: '3.0' }), { music_drop_s: 3 });
  for (const o of [
    { parametro: 'texto_estilo', valor: 'caja blanca' },
    { parametro: 'encuadre', valor: 'plano medio' },
    { parametro: 'texto_tamano', valor: 'grande' },
    { parametro: 'duracion_s', valor: '30', formato: 'cabeza_parlante' },
    { parametro: 'texto_posicion', valor: 'arriba', formato: 'animacion' },
    { parametro: 'transicion', valor: 'barrido de tinta' },
    { parametro: 'musica_entrada_s', valor: '1,5' },
  ] as Partial<Pattern>[]) {
    const r = readPattern(p(o));
    assert.equal(r.ok, false, `${o.parametro} ${o.valor}`);
  }
});

test('tipografía: solo las del TOP-25 (por nombre o familia)', () => {
  assert.equal(fontFor('Montserrat'), 'gruesa');
  assert.equal(fontFor('anton'), 'impacto');
  assert.equal(fontFor('Elegante'), 'elegante');
  assert.equal(fontFor('Comic Sans'), null);
  const r = readPattern(p({ parametro: 'tipografia', valor: 'Comic Sans' }));
  assert.ok(!r.ok && /TOP-25/.test(r.reason));
});

test('vigentes: la tanda más reciente de cada formato dentro de 14 días, de más a menos fuerte', () => {
  const rows = [
    p({ semana: '2026-11-29', valor: 'centro' }), // vieja
    p({ semana: '2026-12-06', valor: 'abajo', fichas: 40 }), // tanda anterior: fuera
    p({ semana: '2026-12-13', valor: 'arriba', fichas: 3, multiplo: 1 }),
    p({ semana: '2026-12-13', parametro: 'duracion_s', valor: '11', fichas: 10, multiplo: 3 }),
    p({ semana: '2026-12-06', formato: 'cabeza_parlante', parametro: 'movimiento', valor: 'golpe' }),
  ];
  const got = currentPatterns(rows, '2026-12-17');
  assert.deepEqual(got.map((x) => x.valor), ['11', 'golpe', 'arriba']);
});

test('plan de edición: el más fuerte por parámetro, el segundo como alternativa, y pendientes', () => {
  const rows = currentPatterns([
    p({ valor: 'arriba', fichas: 20 }),
    p({ valor: 'abajo', fichas: 8 }),
    p({ parametro: 'estructura', valor: 'clip 3 s con frase → negro → montaje al beat' }),
    p({ parametro: 'encuadre', valor: 'plano medio' }),
  ], '2026-12-17');
  const plan = editPlan(rows, 'frase_clip')!;
  assert.deepEqual(plan.settings, { position: 'arriba' });
  assert.deepEqual(plan.alternates, { position: 'abajo' });
  assert.equal(plan.pending.length, 1);
  assert.equal(plan.context.length, 1);
  assert.match(patternsForPrompt(plan), /Nunca copies/);
  assert.deepEqual(settingsFor(plan, 0), { position: 'arriba' });
  assert.deepEqual(settingsFor(plan, 2), { position: 'abajo' });
  assert.equal(editPlan(rows, 'cabeza_parlante'), null);
});

test('reparto: 7 siguen los patrones y 3 prueban lo que sube', () => {
  const g = patternGroups(10, true);
  assert.equal(g.filter((x) => x === 'prueba').length, 3);
  assert.deepEqual(g.map((x, i) => (x === 'prueba' ? i : -1)).filter((i) => i >= 0), [2, 5, 9]);
  assert.ok(patternGroups(10, false).every((x) => x === 'patron'));
});

test('animación: gancho, estructura y duración van de contexto; el diseño no', () => {
  assert.deepEqual(readPattern(p({ parametro: 'gancho_3s', valor: 'pregunta directa', formato: 'animacion' })), { ok: true, context: { param: 'gancho_3s', valor: 'pregunta directa' } });
  assert.deepEqual(readPattern(p({ parametro: 'duracion_s', valor: '35', formato: 'animacion' })), { ok: true, context: { param: 'duracion_s', valor: '35 s' } });
  assert.equal(readPattern(p({ parametro: 'tipografia', valor: 'Anton', formato: 'animacion' })).ok, false);
  const plan = editPlan([{ ...p({ parametro: 'estructura', valor: 'problema, giro, solución', formato: 'animacion' }), id: 'x' }], 'animacion');
  assert.match(patternsForPrompt(plan), /Estructura: problema, giro, solución/);
});
