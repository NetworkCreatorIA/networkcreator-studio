import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numberToWords, sayNumbers, prepareScript, normalizePlan, animVariants, scriptFor, isAd } from './animation.ts';

test('números en letra', () => {
  assert.equal(numberToWords(9), 'nueve');
  assert.equal(numberToWords(24), 'veinticuatro');
  assert.equal(numberToWords(35), 'treinta y cinco');
  assert.equal(numberToWords(100), 'cien');
  assert.equal(numberToWords(150), 'ciento cincuenta');
  assert.equal(numberToWords(1000), 'mil');
  assert.equal(numberToWords(2500), 'dos mil quinientos');
  assert.equal(numberToWords(1_000_000), 'un millón');
});

test('números y símbolos como se dicen', () => {
  assert.equal(sayNumbers('Trabajas 24h al día'), 'Trabajas veinticuatro horas al día');
  assert.equal(sayNumbers('El 10% lo consigue'), 'El diez por ciento lo consigue');
  assert.equal(sayNumbers('Ganó $500'), 'Ganó quinientos dólares');
  assert.equal(sayNumbers('Cuesta 1.200 €'), 'Cuesta mil doscientos euros');
  assert.equal(sayNumbers('9 de cada 10'), 'nueve de cada diez');
});

test('prepara el guion: frases cortas, CTA y aviso de longitud', () => {
  const p = prepareScript('¿Sabías que 9 de cada 10 personas cambian horas por dinero toda su vida y nunca se plantean que existe otra forma de ganarse la vida sin depender del reloj? Se llama apalancamiento.');
  assert.ok(p.lines.every((l) => l.split(/\s+/).length <= 12), p.lines.join(' | '));
  assert.match(p.lines[0], /nueve de cada diez/);
  assert.equal(p.lines.at(-1), 'Se llama apalancamiento.'); // el final no se toca
  assert.deepEqual(p.warnings, []);
  const long = prepareScript(Array.from({ length: 30 }, () => 'Esta es una frase de prueba con nueve palabras.').join('\n'));
  assert.ok(long.warnings.some((w) => /recorta/.test(w)));
  const own = prepareScript('Nueve de cada diez lo hacen mal.\nEnvíaselo a tu socio.');
  assert.equal(own.lines.at(-1), 'Envíaselo a tu socio.');
  assert.equal(isAd('Hazme un anuncio para Network marketing'), true);
  assert.equal(isAd('Por qué ahorrar no te hace rico'), false);
});

test('plan: una escena por frase, la primera nunca «sigue», sonidos repartidos', () => {
  const lines = Array.from({ length: 10 }, (_, i) => `frase número ${i + 1} con palabras`);
  const plan = normalizePlan({
    escenas: [
      { frase: 1, clave: 'x', pieza: 'sigue', sonido: { categoria: 'pop' } },
      ...Array.from({ length: 9 }, (_, i) => ({ frase: i + 2, clave: 'y', pieza: i % 2 ? 'sigue' : 'inventada', sonido: { categoria: i % 2 ? 'golpe' : 'pop' } })),
      { frase: 99, clave: 'z', pieza: 'cifra' },
    ] as never,
    ganchos: ['uno dos tres cuatro', 'corto'],
  }, lines);
  assert.equal(plan.escenas.length, 10);
  assert.equal(plan.escenas[0].pieza, 'titular');
  assert.equal(plan.escenas[1].pieza, 'titular'); // pieza desconocida → titular
  const sounds = plan.escenas.map((s) => !!s.sonido);
  assert.equal(sounds.filter(Boolean).length, 5);
  assert.ok(sounds.slice(5).some(Boolean), 'no se quitan todos los del final');
  assert.deepEqual(plan.ganchos, ['uno dos tres cuatro']);
});

test('10 variantes: 2 claras, cambian al menos 3 cosas entre seguidas', () => {
  const v = animVariants(10, { gender: 'mujer', hooks: 3 });
  assert.equal(v.filter((x) => x.paleta !== 'neon').length, 2);
  assert.ok(v.every((x) => x.voz.startsWith('mujer-')));
  for (let i = 1; i < v.length; i++) {
    const a = v[i - 1];
    const b = v[i];
    const diff = (['paleta', 'subtitulos', 'final', 'gancho', 'musica', 'voz', 'velocidad'] as const).filter((k) => a[k] !== b[k]).length;
    assert.ok(diff >= 3, `variante ${i}: ${diff}`);
  }
  const own = animVariants(10, { voice: 'propia:12345678-1234-1234-1234-123456789012' });
  assert.ok(own.every((x) => x.voz.startsWith('propia:')));
  assert.deepEqual(scriptFor(['a', 'b'], { escenas: [], ganchos: ['Nueve de cada 10 fallan'] }, { gancho: 1 }), ['Nueve de cada diez fallan', 'b']);
  assert.deepEqual(scriptFor(['a', 'b'], null, { gancho: 2 }), ['a', 'b']);
});
