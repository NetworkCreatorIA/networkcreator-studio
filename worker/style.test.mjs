import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  BAND_H, ACCENTS, INKS, DISPLAY_FONTS, FONT_KEYS, FONT_SETS, autoFont, resolveLayout, stylesFor, assColor, brollAss, talkingAss, textEvents, keywordIndex, pickKeyword, planKeywords, bigSize, zoomExpr, lookFor, LAYOUTS,
} from './style.mjs';
import { chunkWords } from './subtitles.mjs';
import { renderVariant, run } from './render.mjs';

const W = (text, start, end) => ({ text, start, end });
const dialogues = (ass) => ass.split('\n').filter((l) => l.startsWith('Dialogue:'));

test('assColor: #RRGGBB → &H00BBGGRR&', () => {
  assert.equal(assColor('#FCEB0D'), '&H000DEBFC&');
  assert.throws(() => assColor('amarillo'));
});

test('palabra clave: la que diga la IA si está; si no, la más larga con significado', () => {
  const w = 'Nadie te dice que la constancia gana'.split(' ');
  assert.equal(keywordIndex(w, 'constancia'), 5);
  assert.equal(keywordIndex(w, 'CONSTANCIA.'), 5);
  assert.equal(keywordIndex(w, 'inventada'), 5); // no está: la elige sola
  assert.equal(pickKeyword(['de', 'la', 'que']), -1);
});

test('la palabra grande nunca pasa de 900 px', () => {
  assert.ok(bigSize('extraordinariamente') * 19 * 0.68 <= 900 || bigSize('extraordinariamente') === 96);
  assert.equal(bigSize('sí', 160), 160);
});

test('texto de fondo: 1080x1920, acento en la palabra clave y sin etiquetas inyectadas', () => {
  const ass = brollAss({ text: 'Nadie habla de {\\pos(0,0)}esto', keyword: 'habla', accent: ACCENTS.amarillo, layout: 'bloque', durationS: 5 });
  assert.match(ass, /PlayResX: 1080/);
  assert.match(ass, /PlayResY: 1920/);
  assert.ok(!ass.includes('\\pos(0,0)'), 'el texto ha colado una etiqueta ASS');
  const big = dialogues(ass).filter((l) => l.includes(',Big,'));
  assert.equal(big.length, 2); // brillo + palabra
  assert.ok(big.every((l) => l.endsWith('}HABLA') && l.includes('&H000DEBFC&')));
});

test('todas las maquetaciones generan texto y duran todo el vídeo', () => {
  for (const layout of LAYOUTS) {
    const ev = textEvents({ text: 'El error que frena tu cuenta', keyword: 'error', layout, start: 0, end: 7, anchorY: 860 });
    assert.ok(ev.length > 0, layout);
    assert.ok(ev.every((l) => l.includes('0:00:00.00,0:00:07.00')), layout);
  }
  assert.throws(() => textEvents({ text: 'x', layout: 'raro', start: 0, end: 1, anchorY: 0 }));
});

test('nada en mayúsculas sostenidas', () => {
  const ev = textEvents({ text: 'ESTO ES CLAVE', layout: 'serif', start: 0, end: 2, anchorY: 800 });
  assert.equal(ev.map((l) => l.replace(/^Dialogue:[^{]*/, '').replace(/\{[^}]*\}/g, '')).join(' '), 'esto ES clave'); // "ES" (2 letras) se queda
});

test('sin caja maciza: la "caja" antigua sale como franja negra arriba (formato B)', () => {
  const ass = brollAss({ text: 'Tu rutina\ndecide tu año', keyword: 'año', layout: 'caja', durationS: 4 });
  assert.doesNotMatch(ass, /,3,16,/);
  const band = ass.split('\n').filter((l) => l.startsWith('Dialogue: 1'));
  assert.equal(band.length, 2); // cortado por el sentido: "Tu rutina" / "decide tu año"
  assert.ok(band.every((l) => l.includes(',Band,')));
  assert.match(band[1], /DECIDE TU \{\\1c&H000DEBFC&\}AÑO/);
});

test('titular (formato A): frase pequeña, enlace en cursiva y palabra enorme', () => {
  const ev = textEvents({ text: 'Lo que nadie te cuenta del éxito', keyword: 'éxito', layout: 'titular', start: 0, end: 3, anchorY: 860 });
  const main = ev.filter((l) => l.startsWith('Dialogue: 1'));
  assert.ok(main.some((l) => l.includes(',Link,') && l.endsWith('DEL')));
  const sizes = main.map((l) => Number(/\\fs(\d+)/.exec(l)[1]));
  assert.ok(Math.max(...sizes) > 2.5 * Math.min(...sizes));
});

test('subtítulos: en mayúsculas, a la altura del pecho y palabra grande solo al final de la frase', () => {
  const words = ['Hoy', 'quiero', 'contaros', 'algo', 'importante', 'sobre', 'Instagram'].map((t, i) => W(t, i * 0.5, i * 0.5 + 0.45));
  const chunks = chunkWords(words);
  const keys = planKeywords(chunks);
  chunks.forEach((c, i) => assert.ok(keys[i] === -1 || keys[i] === c.words.length - 1));
  const ass = talkingAss({ chunks, accent: ACCENTS.dorado });
  const lines = dialogues(ass);
  assert.ok(lines.some((l) => l.includes(',Small,') && /\\move\(540,1070,540,1060/.test(l)));
  assert.ok(lines.filter((l) => l.includes(',Small,')).every((l) => !/[a-záéíóú]/.test(l.slice(l.lastIndexOf('}') + 1))));
  assert.ok(lines.some((l) => l.includes(',Big,') && l.includes('&H0059D4F0&')));
});

test('vídeo hablando: el gancho sale arriba los primeros segundos', () => {
  const ass = talkingAss({ chunks: [], hook: 'Nadie habla de esto', hookKeyword: 'habla', hookS: 3 });
  const lines = dialogues(ass);
  assert.ok(lines.length > 0);
  assert.ok(lines.every((l) => l.includes('0:00:00.00,0:00:03.00') && l.includes('\\fad(0,200)')));
});

test('zoom: hablando entra con empujón y salta; fondo según el movimiento', () => {
  const chunks = Array.from({ length: 10 }, (_, i) => ({ start: i, end: i + 0.9, words: [] }));
  const z = zoomExpr({ kind: 'talking', chunks });
  assert.match(z, /^min\(1.12,1\+0.08\*pow/);
  assert.match(z, /between\(t,2.00,3.90\)/);
  assert.equal(zoomExpr({ kind: 'broll', motion: 'golpe', durationS: 5 }), '1+0.12*pow(max(0,1-t/0.6),2)');
  assert.equal(zoomExpr({ kind: 'broll', motion: 'acercar', durationS: 5 }), '1+0.08*min(1,t/5)');
});

test('lookFor: usa lo que trae la variante y, si es antigua, uno estable', () => {
  const nuevo = lookFor('v1', { accent: 'arena', layout: 'caja', position: 'abajo', motion: 'golpe', start: 0.15 }, 'broll');
  const { font, autoFont: auto, ...resto } = nuevo;
  assert.deepEqual(resto, { accent: ACCENTS.arena, ink: INKS.blanco, layout: 'franja', position: 'abajo', motion: 'golpe', startFrac: 0.15 });
  assert.ok(FONT_KEYS.includes(font) && auto === true);
  assert.equal(lookFor('v1', { font: 'negra' }, 'broll').autoFont, false);
  assert.deepEqual(lookFor('abc', {}, 'broll'), lookFor('abc', {}, 'broll'));
  // Sin posición a mano: null, y el worker la elige mirando el clip.
  assert.equal(lookFor('abc', {}, 'broll').position, null);
  assert.equal(lookFor('abc', { position: 'lado' }, 'broll').position, null);
  assert.equal(lookFor('abc', { subs: 'marca' }, 'talking').accent, ACCENTS.dorado);
  // Lo que elige el usuario manda sobre el estilo de subtítulo.
  const mio = lookFor('abc', { subs: 'marca', accent: 'rosa', ink: 'crema' }, 'talking');
  assert.equal(mio.accent, ACCENTS.rosa);
  assert.equal(mio.ink, INKS.crema);
  assert.equal(lookFor('abc', { accent: 'constructor', ink: '__proto__' }, 'broll').ink, INKS.blanco);
  assert.ok(Object.values(ACCENTS).includes(lookFor('abc', { accent: 'constructor' }, 'broll').accent));
});

test('letra elegida: titulares en esa fuente, Anton compensada y elegante = serif', () => {
  assert.equal(resolveLayout('serif', 'impacto'), 'titular');
  assert.equal(resolveLayout('caja', 'elegante'), 'serif');
  assert.equal(resolveLayout('serif', undefined), 'serif');
  assert.equal(lookFor('v1', { layout: 'serif', font: 'limpia' }, 'broll').layout, 'titular');
  assert.equal(lookFor('v1', { layout: 'bloque', font: 'elegante' }, 'broll').layout, 'serif');
  assert.equal(lookFor('v1', { font: 'comic sans' }, 'broll').font, lookFor('v1', {}, 'broll').font);
  assert.match(stylesFor(INKS.blanco, 'impacto').join('\n'), /Style: Big,Anton,140,.*?,400,/);
  assert.match(stylesFor(INKS.blanco, 'limpia').join('\n'), /Style: Big,DM Sans,140,.*?,800,/);
  const gruesa = brollAss({ text: 'Nadie te dice que la constancia gana', layout: 'titular', durationS: 4 });
  const anton = brollAss({ text: 'Nadie te dice que la constancia gana', layout: 'titular', font: 'impacto', durationS: 4 });
  const fs = (ass) => Number(/Dialogue: 1,[^\n]*?,Big,[^\n]*?\\fs(\d+)/.exec(ass)[1]);
  assert.equal(fs(anton), Math.round(fs(gruesa) * DISPLAY_FONTS.impacto.k));
});

test('tinta: el resto del texto sale en el color elegido; en negro, con halo claro', () => {
  const crema = brollAss({ text: 'Nadie te dice que la constancia gana', accent: ACCENTS.rosa, ink: INKS.crema, layout: 'serif', durationS: 5 });
  assert.match(crema, /Style: Small,Inter,60,&H00DCEEF6&/);
  assert.match(crema, /\\1c&H00DCEEF6&/); // tras la palabra clave vuelve a la tinta
  assert.match(crema, /\\1c&H00B67AFF&/); // rosa en la palabra clave
  assert.doesNotMatch(crema, /1c&HFFFFFF&/);
  const negro = talkingAss({ chunks: [], ink: INKS.negro, hook: 'Tres errores al empezar', hookLayout: 'serif' });
  assert.match(negro, /Style: Serif,Instrument Serif,120,&H00111111&,&H00111111&,&H60FFFFFF/);
});

// ---- Render real: el texto sale quemado y con las fuentes buenas ----------

let dir;
const f = (n) => path.join(dir, n);

before(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'studio-style-'));
  await run('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=black:size=1080x1920:rate=30:duration=3',
    '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3',
    '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f('negro.mp4')]);
});
after(() => rm(dir, { recursive: true, force: true }));

// Brillo medio (0-255) de una franja horizontal en el segundo 1.
async function bandLuma(file, y, h = 300) {
  const { err } = await run('ffmpeg', ['-hide_banner', '-ss', '1', '-i', file, '-frames:v', '1',
    '-vf', `crop=1080:${h}:0:${y},signalstats,metadata=print:key=lavfi.signalstats.YAVG`, '-f', 'null', '-']);
  return Number(err.match(/YAVG=([\d.]+)/)[1]);
}

test('vídeo hablando: subtítulos y palabra grande quemados en la franja del pecho', async () => {
  const chunks = chunkWords([W('esto', 0, 0.5), W('es', 0.5, 0.8), W('importante', 0.8, 3)]);
  const ass = talkingAss({ chunks, accent: ACCENTS.amarillo });
  await renderVariant({ input: f('negro.mp4'), output: f('con.mp4'), kind: 'talking', textAss: () => ass });
  await renderVariant({ input: f('negro.mp4'), output: f('sin.mp4'), kind: 'talking' });
  const con = await bandLuma(f('con.mp4'), 1000);
  const sin = await bandLuma(f('sin.mp4'), 1000);
  assert.ok(sin < 20, `sin texto debería ser negro (${sin})`);
  assert.ok(con > sin + 8, `no se ven los subtítulos (${con} vs ${sin})`);
});

test('fuentes: Montserrat ExtraBold y Inter SemiBold están disponibles para libass', async () => {
  const { out } = await run('fc-match', ['--format=%{family[0]}|%{weight}', 'Inter:weight=180']);
  assert.match(out, /^Inter\|180/, `Inter SemiBold no está instalada: ${out}`);
  // Montserrat va en worker/fonts (fontsdir de libass); aquí comprobamos que el fichero está.
  const { out: m } = await run('fc-scan', ['--format', '%{family[0]}|%{weight}', new URL('./fonts/Montserrat-ExtraBold.ttf', import.meta.url).pathname]);
  assert.equal(m, 'Montserrat|205');
});

test('formato B: el vídeo baja y arriba queda una franja negra con el título', async () => {
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=white:size=1080x1920:rate=30:duration=3',
    '-f', 'lavfi', '-i', 'sine=frequency=300:duration=3', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', f('blanco.mp4')]);
  await renderVariant({ input: f('blanco.mp4'), output: f('franja.mp4'), kind: 'talking', band: BAND_H });
  assert.ok((await bandLuma(f('franja.mp4'), 0, BAND_H)) < 20, 'arriba debería quedar negro');
  assert.ok((await bandLuma(f('franja.mp4'), BAND_H + 20, 400)) > 200, 'debajo sigue el vídeo');
});

test('fuentes: Inter cursiva (palabra de enlace del formato A) está disponible', async () => {
  const { out } = await run('fc-match', ['--format=%{family[0]}|%{slant}', 'Inter:italic']);
  assert.match(out, /^Inter\|(100|110)/, `falta Inter cursiva: ${out}`);
});

test('gancho hablando: arriba si cabe sobre el pelo; si no, al pecho y los subtítulos esperan', async () => {
  const { hookPlacement } = await import('./style.mjs');
  const text = 'Lo que nadie te cuenta del éxito';
  assert.equal(hookPlacement({ text, keyword: 'éxito', face: null }).chest, false);
  const low = hookPlacement({ text, keyword: 'éxito', face: { top: 900, bottom: 1400 } });
  assert.equal(low.chest, false);
  const high = hookPlacement({ text, keyword: 'éxito', face: { top: 180, bottom: 940 } });
  assert.equal(high.chest, true);
  assert.ok(high.anchorY > 940);
  const chunks = [
    { start: 0.2, end: 1.0, words: [{ text: 'hola' }] },
    { start: 1.0, end: 3.6, words: [{ text: 'qué' }, { text: 'tal' }] },
    { start: 3.6, end: 5, words: [{ text: 'vamos' }] },
  ];
  const ass = talkingAss({ chunks, hook: text, hookKeyword: 'éxito', hookS: 3, face: { top: 180, bottom: 940 } });
  const starts = ass.split('\n').filter((l) => l.startsWith('Dialogue')).map((l) => l.split(',')[1]);
  assert.ok(!starts.includes('0:00:00.20'));
  assert.ok(starts.includes('0:00:03.00'));
});

test('letras de la guía: rotan entre vídeos y cada una se pinta como dice', () => {
  // Sin letra elegida: varias distintas en un lote de 10, y la serif solo con la maquetación serif.
  const seen = new Set();
  for (let i = 0; i < 10; i++) seen.add(lookFor(`v${i}`, { layout: 'bloque' }, 'broll').font);
  assert.ok(seen.size >= 3, [...seen].join(','));
  for (let h = 0; h < 200; h++) {
    const f = autoFont({ h, kind: 'broll', layout: 'titular', words: 8 });
    assert.ok(!['elegante', 'editorial', 'fuerte', 'calida', 'cita', 'libro'].includes(f));
    assert.ok(['elegante', 'editorial', 'fuerte', 'calida', 'cita', 'libro'].includes(autoFont({ h, kind: 'talking', layout: 'serif' })));
  }
  // Las 7 de siempre ≈ 80 %; cada alternativa, menos de 1 de cada 20.
  const counts = {};
  for (let h = 0; h < 1000; h++) { const f = autoFont({ h, kind: 'broll', layout: 'bloque' }); counts[f] = (counts[f] ?? 0) + 1; }
  const classic = ['gruesa', 'negra', 'nativa', 'redonda', 'impacto', 'display'].reduce((n, k) => n + (counts[k] ?? 0), 0);
  assert.ok(classic >= 750 && classic <= 850, String(classic));
  for (const k of ['limpia', 'premium', 'espartana', 'contundente', 'moderna', 'cifras', 'tecno', 'pantalla', 'condensada', 'lujo', 'atrevida', 'ancha']) {
    assert.ok((counts[k] ?? 0) > 0 && counts[k] < 50, `${k}: ${counts[k]}`);
  }
  // Máximo 2 familias por vídeo (sin contar la serif, que solo sale con su maquetación).
  for (const [k, s] of Object.entries(FONT_SETS)) {
    const fams = new Set(s.serifOnly ? [s.small.family, s.serif.family, s.serifKey.family] : [s.small.family, s.big.family, s.link.family]);
    if (k !== 'display') assert.ok(fams.size <= 2, `${k}: ${[...fams]}`);
  }
  // Negra: Montserrat Black y la palabra grande en mayúsculas.
  const negra = brollAss({ text: 'Nadie te dice que la constancia gana', layout: 'titular', font: 'negra', durationS: 4 });
  assert.match(negra, /Style: Big,Montserrat,140,.*?,900,/);
  assert.match(negra, /CONSTANCIA/);
  assert.match(negra, /nadie te dice/i);
  // Editorial: Playfair, la clave en Bold Italic.
  const ed = brollAss({ text: 'Tu rutina decide tu año', layout: 'serif', font: 'editorial', durationS: 4 });
  assert.match(ed, /Style: Serif,Playfair Display,120,.*?,500,0,0,0,107,107,/);
  assert.match(ed, /\\i1\\b700\\1c/);
  // Limpia: DM Sans; el enlace, en la misma letra en cursiva (2 familias).
  const limpia = stylesFor(INKS.blanco, 'limpia').join('\n');
  assert.match(limpia, /Style: Small,DM Sans,60,.*?,600,0,0,0,109,109,/);
  assert.match(limpia, /Style: Link,DM Sans,60,.*?,600,1,/);
  // Nativa: TikTok Sans en los subtítulos.
  assert.match(stylesFor(INKS.blanco, 'nativa').join('\n'), /Style: Small,TikTok Sans,60,.*?,600,0,/);
  // Cita: Cormorant en cursiva también fuera de la clave.
  const cita = brollAss({ text: 'Tu rutina decide tu año', layout: 'serif', font: 'cita', durationS: 4 });
  assert.match(cita, /Style: Serif,Cormorant Garamond,120,.*?,600,1,/);
  assert.doesNotMatch(cita.split('[Events]')[1], /\\i0/);
});

test('redonda: en los vídeos hablando, los subtítulos salen palabra a palabra', () => {
  const chunks = [{ start: 0.5, end: 1.6, words: [{ start: 0.5, end: 0.8, text: 'esto' }, { start: 0.8, end: 1.1, text: 'lo' }, { start: 1.1, end: 1.6, text: 'cambia' }] }];
  const ass = talkingAss({ chunks, font: 'redonda' });
  const ev = ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
  assert.equal(ev.length, 3);
  assert.match(ev[0], /^Dialogue: 1,0:00:00.50,0:00:00.80,Small,/);
  assert.match(ev[2], /\\1c&H000DEBFC&.*CAMBIA$/);
  assert.match(ass, /Style: Small,Poppins,60,.*?,600,0,0,0,143,143,/);
});

test('saltos de zoom con ritmo de patrón: uno cada X s como poco, al empezar una frase', async () => {
  const { zoomWindows } = await import('./style.mjs');
  const chunks = Array.from({ length: 20 }, (_, i) => ({ start: i * 0.8, end: i * 0.8 + 0.7 }));
  const w = zoomWindows(chunks, 2);
  assert.ok(w.length >= 5);
  for (let i = 1; i < w.length; i++) assert.ok(w[i][0] - w[i - 1][0] >= 2 - 1e-9);
  assert.ok(w[0][0] >= 1.2);
});

test('hablado con audio en tendencia: saltos de zoom en los compases', async () => {
  const { beatWindows, zoomExpr } = await import('./style.mjs');
  assert.deepEqual(beatWindows([1.247, 3.39, 5.533], 6), [[1.247, 2.447], [3.39, 4.59], [5.533, 6]]);
  assert.match(zoomExpr({ kind: 'broll', durationS: 8, punches: [3.39] }), /gte\(t,3\.390\)/);
});
