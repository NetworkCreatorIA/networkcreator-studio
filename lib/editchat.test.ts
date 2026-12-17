import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyVariantEdit, applyAnimEdit, shareStyle, shareAnimStyle } from './editchat.ts';

test('applyVariantEdit: cambia lo válido y dice qué', () => {
  const r = applyVariantEdit({ phrase: 'Hola mundo bonito', keyword: 'mundo', music: 'chill' }, { tamano_texto: 2, musica: 'epica', letra: 'no-existe', color_texto: 'crema' }, 'broll');
  assert.equal(r.params.text_scale, 1.3);
  assert.equal(r.params.music, 'epica');
  assert.equal(r.params.font, undefined);
  assert.equal(r.params.ink, 'crema');
  assert.deepEqual(r.changed, ['color del texto', 'tamaño del texto', 'música']);
  assert.equal(r.params.edited, true);
});

test('applyVariantEdit: con audio en tendencia no se pone música; hablando no hay tamaño ni posición', () => {
  const t = applyVariantEdit({ trend_audio: { nombre: 'x' } }, { musica: 'epica' }, 'broll');
  assert.deepEqual(t.changed, []);
  const h = applyVariantEdit({}, { tamano_texto: 1.2, posicion: 'arriba', subtitulos: 'amarillo' }, 'talking');
  assert.deepEqual(h.changed, ['subtítulos']);
});

test('applyVariantEdit: frase nueva quita la palabra destacada si ya no está; duración y cortes al patrón', () => {
  const r = applyVariantEdit({ phrase: 'Uno dos', keyword: 'dos', patron: { transition: 'negro' } }, { frase: 'Tres cuatro cinco', duracion_s: 200, corte_cada_s: 0.1 }, 'broll', { montage: true });
  assert.equal(r.params.keyword, null);
  assert.deepEqual(r.params.patron, { transition: 'negro', target_s: 60, cut_every_s: 0.5 });
  const sin = applyVariantEdit({}, { corte_cada_s: 2 }, 'broll', { montage: false });
  assert.deepEqual(sin.changed, []);
});

test('applyVariantEdit: posición auto quita la elegida; nada igual = nada cambiado', () => {
  assert.deepEqual(applyVariantEdit({ position: 'arriba' }, { posicion: 'auto' }, 'broll').params, { edited: true });
  assert.deepEqual(applyVariantEdit({ music: 'chill' }, { musica: 'chill' }, 'broll').changed, []);
});

test('shareStyle: copia el estilo, no la frase', () => {
  assert.deepEqual(shareStyle({ font: 'serif', phrase: 'a', text_scale: 1.2 }, { phrase: 'b' }), { phrase: 'b', font: 'serif', text_scale: 1.2 });
  assert.deepEqual(shareAnimStyle({ paleta: 'crema', voz: 'x' }, { voz: 'y' }), { voz: 'y', paleta: 'crema' });
});

test('applyAnimEdit: guion y voz obligan a regrabar; colores no', () => {
  const a = { script: ['a b c d', 'e f g h', 'i j k l'], voice: 'hombre-dave', speed: 1.05, variant: { paleta: 'neon' } };
  const ok = (v: string) => v.startsWith('mujer') || v.startsWith('hombre');
  const c = applyAnimEdit(a, { paleta: 'crema' }, ok);
  assert.deepEqual([c.changed, c.newVoice, c.newPlan], [['colores'], false, false]);
  const g = applyAnimEdit(a, { guion: ['x y z w', 'e f g h', 'i j k l'], voz: 'mujer-dora', velocidad_voz: 5 }, ok);
  assert.deepEqual(g.changed, ['guion', 'voz', 'velocidad de la voz']);
  assert.equal(g.state.speed, 1.2);
  assert.equal(g.newPlan, true);
  assert.deepEqual(applyAnimEdit(a, { voz: 'robot' }, ok).changed, []);
});
