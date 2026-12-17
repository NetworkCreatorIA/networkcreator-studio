import { test } from 'node:test';
import assert from 'node:assert/strict';
import { currentTrends, trendSince, trendsForPrompt, trendFormats, trendAudios, audiosForVariants, dropLabel, isTrendAudio, type Trend } from './trends.ts';

let n = 0;
const t = (o: Partial<Trend>): Trend => ({
  id: `t${++n}`, fecha: '2026-12-17', tipo: 'gancho', texto: 'Nadie te dice que…', ejemplo: null, cuenta_origen: '@cuenta',
  multiplo_visitas: 3, num_reels: 5, estado: 'subiendo', audio_nombre: null, audio_url: null, audio_drop_s: null, ...o,
});

test('ventana de 14 días con hoy incluido', () => {
  assert.equal(trendSince('2026-12-17'), '2026-12-04');
  assert.equal(trendSince('2026-03-01'), '2026-02-16');
});

test('vigentes: fuera las obsoletas, las viejas y las futuras; orden por estado y fuerza; sin repetidas', () => {
  const rows = [
    t({ texto: 'vieja', fecha: '2026-12-03' }),
    t({ texto: 'obsoleta', estado: 'obsoleto' }),
    t({ texto: 'futura', fecha: '2026-12-18' }),
    t({ texto: 'bajando', estado: 'bajando', multiplo_visitas: 50 }),
    t({ texto: 'pico', estado: 'en_pico', multiplo_visitas: 2 }),
    t({ texto: 'sube fuerte', multiplo_visitas: 9 }),
    t({ texto: 'Sube fuerte', fecha: '2026-12-10', multiplo_visitas: 20 }),
    t({ texto: 'límite', fecha: '2026-12-04', multiplo_visitas: 1 }),
  ];
  const got = currentTrends(rows, '2026-12-17');
  assert.deepEqual(got.map((x) => x.texto), ['pico', 'sube fuerte', 'límite', 'bajando']);
  assert.equal(got[1].fecha, '2026-12-17'); // de las repetidas, la más reciente
});

test('bloque del prompt: estructura sí, texto no, y sin audios', () => {
  const s = trendsForPrompt([
    t({ texto: 'Lista de 3 errores', ejemplo: '3 errores que cometí con 20 años' }),
    t({ tipo: 'audio', texto: 'canción', audio_nombre: 'Canción X' }),
  ]);
  assert.match(s, /Lista de 3 errores/);
  assert.match(s, /no lo copies/);
  assert.match(s, /nunca el texto/);
  assert.doesNotMatch(s, /canción/i);
  assert.equal(trendsForPrompt([t({ tipo: 'audio', audio_nombre: 'X' })]), '');
});

test('formatos del radar: solo ganchos y formatos, sin repetir', () => {
  assert.deepEqual(trendFormats([t({ texto: 'A' }), t({ tipo: 'formato', texto: 'B' }), t({ tipo: 'idea', texto: 'C' }), t({ texto: 'A' })]), ['A', 'B']);
});

test('audios: se reparten entre los más fuertes y nunca se inventa uno', () => {
  const audios = trendAudios([
    t({ tipo: 'audio', texto: 'a', audio_nombre: 'Uno', audio_url: 'https://instagram.com/reels/audio/1', audio_drop_s: 12 }),
    t({ tipo: 'audio', texto: 'b', audio_nombre: 'Dos', audio_url: 'javascript:alert(1)' }),
    t({ tipo: 'audio', texto: 'c', audio_nombre: 'Tres' }),
    t({ tipo: 'gancho', texto: 'd' }),
  ]);
  assert.deepEqual(audios.map((a) => a.nombre), ['Uno', 'Dos', 'Tres']);
  assert.equal(audios[1].url, null);
  const plan = audiosForVariants(audios, 10);
  // 5 con audio en tendencia (los pares) y 5 con la música de la app.
  assert.deepEqual(plan.map((a) => a?.nombre ?? null), ['Uno', null, 'Dos', null, 'Tres', null, 'Uno', null, 'Dos', null]);
  assert.equal(audiosForVariants(audios.slice(0, 1), 10).filter(Boolean).length, 5);
  assert.deepEqual(audiosForVariants([], 3), [null, null, null]);
  assert.ok(isTrendAudio(audios[0]));
  assert.ok(!isTrendAudio({ nombre: '' }) && !isTrendAudio(null));
});

test('segundo del drop en m:ss', () => {
  assert.equal(dropLabel(12), '0:12');
  assert.equal(dropLabel(75.6), '1:15');
  assert.equal(dropLabel(null), null);
});

test('compases: los del radar o, si no vienen, con el BPM alineados al golpe', async () => {
  const { barTimes } = await import('./trends.ts');
  assert.deepEqual(barTimes({ compases_s: [5.53, 1.25, 3.39, 3.39], bpm: 112, drop_s: 3.39 }), [1.25, 3.39, 5.53]);
  const b = barTimes({ compases_s: null, bpm: 112, drop_s: 3.39 }, 10); // compás = 4 × 60 / 112 ≈ 2,143 s
  assert.deepEqual(b, [1.247, 3.39, 5.533, 7.676, 9.819]);
  assert.deepEqual(barTimes({ compases_s: null, bpm: null, drop_s: 3.39 }), []);
  const [a] = trendAudios([t({ tipo: 'audio', texto: 'x', audio_nombre: 'X', audio_drop_s: 3.39, audio_inicio_s: 6.98, audio_bpm: 112 })]);
  assert.equal(a.inicio_s, 6.98);
  assert.equal(a.compases_s?.[1], 3.39);
});

test('segundo de la canción redondeado como en Instagram', async () => {
  const { songLabel } = await import('./trends.ts');
  assert.equal(songLabel(6.98), '0:07');
  assert.equal(songLabel(65.2), '1:05');
  assert.equal(songLabel(null), null);
});
