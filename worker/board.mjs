// Formato C · «tablero vivo» (Kit 03): un solo tablero a pantalla completa que
// evoluciona con la voz. Motor propio (sin GSAP ni CDN): la página tiene una lista
// de tweens y window.seek(t) pinta el estado exacto de cada fotograma; se hace una
// captura por fotograma y FFmpeg las une.
//
// boardHtml(plan, timings, opts) es puro: se puede probar sin navegador.

import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PALETTES } from '../lib/animation.ts';
import { launch } from './scenes.mjs';
import { run } from './render.mjs';

export const BOARD_FPS = 30;
const W = 1080;
const H = 1920;
const CAP_Y = 250;

const norm = (s) => String(s ?? '').toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ñ]/g, '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const up = (s, n = 24) => esc(String(s ?? '').toLocaleUpperCase('es').slice(0, n));
const num = (x, d = 0) => (Number.isFinite(Number(x)) ? Number(x) : d);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const r3 = (x) => +x.toFixed(3);

/** Segundo en que se dice `word` en la frase (índice desde 0), o null. */
export function wordTime(timings, li, word, which = 's') {
  const w = norm(word);
  if (!w) return null;
  const words = timings.lines[li]?.words ?? [];
  const hit = words.find((x) => norm(x.w) === w) ?? words.find((x) => norm(x.w).startsWith(w) || w.startsWith(norm(x.w)) && norm(x.w).length >= 4);
  return hit ? hit[which] : null;
}

/** Índice de la palabra clave de una frase (la primera que coincide; si no, el número o la más larga). */
export function keywordIndex(words, clave) {
  const k = norm(clave);
  let i = k ? words.findIndex((x) => norm(x.w) === k) : -1;
  if (i < 0 && k) i = words.findIndex((x) => norm(x.w).startsWith(k));
  if (i < 0) {
    let best = -1;
    words.forEach((x, j) => {
      if (best < 0 || norm(x.w).length > norm(words[best].w).length) best = j;
    });
    i = best;
  }
  return i;
}

// --- Piezas -----------------------------------------------------------------------

function pieceBuilders(P) {
  const glow = (c, r = 26, a = '66') => (P.glow ? `0 0 ${r}px ${c}${a}` : 'none');
  const colOf = (c, d = 'bad') => ({ rosa: P.bad, verde: P.good, amarillo: P.key, rojo: P.bad })[String(c ?? '').toLowerCase()] ?? P[d];
  const pill = (id, txt, c, x, y, w) =>
    `<div class="pill" id="${id}" style="left:${x}px;top:${y}px;width:${w}px;border-color:${c};color:${c};background:${c}1a;box-shadow:${glow(c, 22, '55')}">${txt}</div>`;

  return {
    personas(c) {
      const total = clamp(Math.round(num(c.d.total, 10)), 4, 20);
      const marked = clamp(Math.round(num(c.d.marcadas, Math.round(total * 0.9))), 0, total);
      const color = colOf(c.d.color, 'bad');
      const cols = 5;
      const rows = Math.ceil(total / cols);
      const top = 1010 - rows * 125;
      let h = '';
      for (let i = 0; i < total; i++) {
        const x = 170 + (i % cols) * 185 - 55;
        const y = top + Math.floor(i / cols) * 250;
        h += `<div class="per" style="left:${x}px;top:${y}px"><div class="hd" id="${c.p}h${i}"></div><div class="bd" id="${c.p}b${i}"></div></div>`;
      }
      for (let i = 0; i < marked; i++) {
        const t = c.tk + i * 0.06;
        c.set(`${c.p}h${i}`, t, { bg: color, sh: color, o: 1 });
        c.set(`${c.p}b${i}`, t, { bc: color, sh: color, o: 1 });
      }
      for (let i = 0; i < total; i++) {
        c.init(`${c.p}h${i}`, { o: 1 });
        c.init(`${c.p}b${i}`, { o: 1 });
      }
      if (c.d.etiqueta) {
        h += pill(`${c.p}pl`, up(c.d.etiqueta), color, 240, top + rows * 250 + 20, 600);
        c.pop(`${c.p}pl`, c.tk + marked * 0.06 + 0.1);
      }
      return h;
    },

    reloj(c) {
      const color = colOf(c.d.color, 'bad');
      const stop = c.actions.find((a) => /parar|corta|para/.test(a.accion ?? ''))?.t ?? null;
      const runEnd = stop ?? c.end;
      c.tw(`${c.p}hand`, c.t0, runEnd - c.t0, { r: 0 }, { r: 240 * ((runEnd - c.t0) / Math.max(1, c.end - c.t0)) }, 'lin');
      c.tw(`${c.p}sal`, c.t0, runEnd - c.t0, { sx: 0 }, { sx: 0.7 }, 'lin');
      let h = `<div class="card" style="left:110px;top:640px;width:860px;height:420px;border-color:${color};box-shadow:${glow(color, 40, '40')}">
  <div class="mono" style="left:36px;top:30px">${up(c.d.etiqueta || 'TIEMPO', 18)}</div>
  <div class="clock" style="left:60px;top:120px;border-color:${color};box-shadow:${glow(color, 24)}"><div class="hand" id="${c.p}hand"></div>
   <div class="pause" id="${c.p}pz" style="color:${color}">II</div></div>
  <div class="mono" style="left:330px;top:160px">SUELDO</div>
  <div class="bar" style="left:330px;top:210px;width:480px"><div class="fill" id="${c.p}sal" style="background:${color};box-shadow:${glow(color, 20, '')}"></div></div>
 </div>`;
      if (stop) {
        c.pop(`${c.p}pz`, stop, 0.3);
        c.shake(stop + 0.05);
        h += `<svg class="abs" width="1080" height="1920"><path id="${c.p}fall" d="M150 1250 C 380 1180, 520 1150, 600 1150 C 700 1150, 760 1330, 930 1380" pathLength="1" class="ln" stroke="${color}"/></svg>`;
        c.draw(`${c.p}fall`, stop + 0.1, 0.8);
      }
      return h;
    },

    anillo(c) {
      const color = colOf(c.d.color, 'bad');
      const from = num(c.d.desde, 0);
      const to = num(c.d.hasta, 24);
      const unit = up(c.d.unidad ?? 'h', 6);
      const tEnd = Math.max(c.tk + 0.5, c.t0 + 0.8);
      c.tw(`${c.p}ring`, c.t0, tEnd - c.t0, { dash: 1 }, { dash: 0 }, 'in');
      c.tw(`${c.p}num`, c.t0, tEnd - c.t0, { n: from, o: 1 }, { n: to }, 'in');
      c.pop(`${c.p}tope`, tEnd);
      return `<svg class="abs" width="1080" height="1920">
  <circle cx="540" cy="960" r="270" stroke="${P.track}" stroke-width="34" fill="none"/>
  <circle id="${c.p}ring" cx="540" cy="960" r="270" stroke="${color}" stroke-width="34" fill="none" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" stroke-linecap="round" transform="rotate(-90 540 960)"/></svg>
 <div class="num" id="${c.p}num" data-pad="${String(Math.round(to)).length}" data-suf=" ${unit}" style="top:880px">${from}</div>
 ${pill(`${c.p}tope`, up(c.d.etiqueta || 'TOPE', 14), color, 380, 1290, 320)}`;
    },

    titular(c) {
      const color = colOf(c.d.color, 'good');
      const text = up(c.d.texto || c.clave || '', 28);
      const size = text.length > 16 ? 86 : text.length > 9 ? 104 : 130;
      c.tw(`${c.p}sw`, c.t0, 0.7, { x: -1300, o: 1 }, { x: 1300 }, 'io');
      c.tw(`${c.p}tt`, Math.max(c.t0 + 0.1, c.tk - 0.1), 0.6, { o: 0, sc: 1.3, b: 14 }, { o: 1, sc: 1, b: 0 }, 'out');
      let h = `<div class="sweep" id="${c.p}sw" style="background:linear-gradient(90deg,transparent,${color}33,transparent)"></div>
 <div class="head" id="${c.p}tt" style="font-size:${size}px;color:${color};text-shadow:${P.glow ? `0 0 34px ${color}aa` : 'none'}">${text.replace(/ /g, '<br>')}</div>`;
      if (c.d.etiqueta) {
        h += pill(`${c.p}pl`, up(c.d.etiqueta), color, 290, 1240, 500);
        c.pop(`${c.p}pl`, c.tk + 0.5);
      }
      return h;
    },

    arbol(c) {
      const levels = clamp(Math.round(num(c.d.niveles, 4)), 2, 4);
      const ys = [640, 820, 1000, 1170, 1320];
      const lv = [[540]];
      for (let L = 1; L <= levels; L++) {
        const n = 2 ** L;
        const span = Math.min(880, 200 * n);
        lv.push(Array.from({ length: n }, (_, j) => 540 - span / 2 + (span / (n - 1 || 1)) * j));
      }
      let svg = '';
      let nodes = '';
      let tags = '';
      const tStep = Math.max(0.35, (c.end - 0.5 - c.tk) / levels);
      c.pop(`${c.p}tu`, c.t0, 0.45);
      for (let L = 1; L <= levels; L++) {
        const t = c.tk + (L - 1) * tStep;
        const rr = [0, 34, 28, 20, 13][L];
        lv[L].forEach((x, j) => {
          const px = lv[L - 1][j >> 1];
          svg += `<path id="${c.p}e${L}_${j}" d="M${px} ${ys[L - 1]} L${x} ${ys[L]}" pathLength="1" class="edge" stroke="${P.good}"/>`;
          nodes += `<div class="node" id="${c.p}n${L}_${j}" style="left:${x - rr}px;top:${ys[L] - rr}px;width:${2 * rr}px;height:${2 * rr}px;border-color:${P.good};box-shadow:${glow(P.good, 18, 'aa')}"></div>`;
          c.draw(`${c.p}e${L}_${j}`, t - 0.15 + j * 0.012, 0.3);
          c.pop(`${c.p}n${L}_${j}`, t + 0.08 + j * 0.015, 0.32);
        });
        tags += `<div class="tag" id="${c.p}tg${L}" style="top:${ys[L] - 22}px;border-color:${P.key};color:${P.key}">+${2 ** L}</div>`;
        c.show(`${c.p}tg${L}`, t + 0.1, 0.3, 0);
      }
      return `<svg class="abs" width="1080" height="1920">${svg}</svg>${nodes}${tags}
 <div class="tu" id="${c.p}tu" style="left:480px;top:${ys[0] - 60}px">TÚ</div>`;
    },

    curvas(c) {
      const tGood = Math.max(c.tk, c.t0 + (c.end - c.t0) * 0.45);
      c.draw(`${c.p}cb`, c.t0 + 0.15, 0.9);
      c.pop(`${c.p}pb`, c.t0 + 0.95);
      c.draw(`${c.p}cg`, tGood - 0.2, 1.1, 'in');
      c.pop(`${c.p}pg`, tGood + 0.9);
      return `<div class="card" style="left:90px;top:600px;width:900px;height:820px;border-color:${P.muted}">
  <div class="mono" style="left:30px;top:24px">INGRESOS</div><div class="mono" style="right:30px;bottom:20px">TIEMPO →</div>
  <svg width="900" height="820" class="abs"><path d="M70 740 L860 740 M70 740 L70 90" stroke="${P.muted}" stroke-width="3" fill="none"/>
   <path id="${c.p}cb" d="M70 740 C 220 520, 400 420, 840 400" pathLength="1" class="ln" stroke="${P.bad}"/>
   <path id="${c.p}cg" d="M70 740 C 450 735, 640 620, 840 130" pathLength="1" class="ln" stroke="${P.good}"/></svg>
  ${pill(`${c.p}pb`, up(c.d.mala || 'HORAS', 12), P.bad, 640, 440, 230)}
  ${pill(`${c.p}pg`, up(c.d.buena || 'ACTIVO', 12), P.good, 620, 60, 250)}
 </div>`;
    },

    barras(c) {
      const items = (Array.isArray(c.d.items) ? c.d.items : []).slice(0, 4);
      if (!items.length) items.push({ etiqueta: c.clave || 'TOTAL', valor: 80, color: 'rosa' });
      const step = Math.min(0.6, Math.max(0.2, (c.end - c.tk - 0.6) / items.length));
      const top = 980 - items.length * 75;
      return items
        .map((it, i) => {
          const color = colOf(it?.color, i % 2 ? 'good' : 'bad');
          const y = top + i * 150;
          c.show(`${c.p}r${i}`, c.t0 + i * 0.08, 0.3, 20);
          c.tw(`${c.p}f${i}`, c.tk + i * step, 0.7, { sx: 0, o: 1 }, { sx: clamp(num(it?.valor, 60), 5, 100) / 100 }, 'out');
          return `<div class="row" id="${c.p}r${i}" style="top:${y}px"><div class="mono" style="left:0;top:0">${up(it?.etiqueta, 22)}</div>
   <div class="bar" style="left:0;top:46px;width:800px"><div class="fill" id="${c.p}f${i}" style="background:${color};box-shadow:${glow(color, 20, '')}"></div></div></div>`;
        })
        .join('');
    },

    cita(c) {
      c.tw(`${c.p}bk`, c.t0, 0.5, { o: 0, sc: 0.6, r: -8 }, { o: 1, sc: 1, r: -3 }, 'back');
      c.draw(`${c.p}ul`, c.tk, 0.5);
      return `<div class="book" id="${c.p}bk" style="border-color:${P.key};box-shadow:${glow(P.key, 40, '44')}">
  <div class="btitle">${up(c.d.titulo || c.clave, 40)}</div>
  <svg width="520" height="20" class="abs" style="left:60px;top:470px"><path id="${c.p}ul" d="M0 10 L520 10" pathLength="1" class="ln" stroke="${P.key}"/></svg>
  <div class="bauthor">${up(c.d.autor || '', 30)}</div></div>`;
    },

    cifra(c) {
      const color = colOf(c.d.color, 'good');
      const to = num(c.d.valor, 100);
      c.tw(`${c.p}n`, c.t0, Math.max(0.6, c.tk + 0.4 - c.t0), { n: 0, o: 1, sc: 0.8 }, { n: to, sc: 1 }, 'out');
      let h = `<div class="num big" id="${c.p}n" data-pre="${esc(c.d.prefijo ?? '')}" data-suf="${esc(c.d.sufijo ?? '')}" data-sep="1"
  style="top:840px;color:${color};text-shadow:${P.glow ? `0 0 40px ${color}99` : 'none'}">0</div>`;
      if (c.d.etiqueta) {
        h += pill(`${c.p}pl`, up(c.d.etiqueta), color, 290, 1110, 500);
        c.pop(`${c.p}pl`, c.tk + 0.45);
      }
      return h;
    },

    cuadricula(c) {
      const letras = (Array.isArray(c.d.letras) ? c.d.letras : ['E', 'A', 'D', 'I']).slice(0, 4);
      const colores = Array.isArray(c.d.colores) ? c.d.colores : [];
      return letras
        .map((l, i) => {
          const x = 150 + (i % 2) * 400;
          const y = 640 + Math.floor(i / 2) * 400;
          const col = colores[i] ? colOf(colores[i]) : null;
          c.pop(`${c.p}q${i}`, c.t0 + i * 0.12, 0.35);
          if (col) c.set(`${c.p}q${i}`, c.tk + i * 0.08, { bc: col, col, sh: col });
          return `<div class="cell" id="${c.p}q${i}" style="left:${x}px;top:${y}px">${up(l, 2)}</div>`;
        })
        .join('');
    },

    tu(c) {
      let h = '';
      for (let i = 0; i < 4; i++) h += `<div class="slot" style="left:${120 + i * 220}px;top:900px"></div>`;
      c.pop(`${c.p}tu`, c.t0, 0.4);
      c.tw(`${c.p}tu`, c.tk, 0.6, {}, { x: 660 }, 'out');
      // La ficha solo cabe «TÚ» (3 letras); un texto más largo va en una etiqueta debajo.
      const txt = String(c.d.texto ?? '').trim();
      const short = txt && txt.length <= 3 ? up(txt, 3) : 'TÚ';
      if (txt.length > 3) {
        h += pill(`${c.p}lb`, up(txt, 22), P.key, 240, 1140, 600);
        c.pop(`${c.p}lb`, c.tk + 0.5);
      }
      return `${h}<div class="tu" id="${c.p}tu" style="left:150px;top:920px">${short}</div>`;
    },

    avion(c) {
      const tIn = c.tk;
      c.tw(`${c.p}pl`, tIn, 0.6, { x: -260, y: 60, o: 0, r: -20 }, { x: 0, y: 0, o: 1, r: 0 }, 'out');
      c.tw(`${c.p}pl`, Math.max(tIn + 0.9, c.end - 0.9), 0.7, {}, { x: 520, y: -420, o: 0 }, 'in');
      c.pop(`${c.p}cta`, tIn + 0.25);
      c.pop(`${c.p}tu`, c.t0, 0.4);
      return `<div class="tu" id="${c.p}tu" style="left:300px;top:840px">TÚ</div>
 <svg id="${c.p}pl" class="abs" width="190" height="190" viewBox="0 0 24 24" style="left:640px;top:800px"><path d="M2 11 L22 3 L15 21 L11 13 Z" fill="none" stroke="${P.good}" stroke-width="1.4" stroke-linejoin="round"/><path d="M11 13 L22 3" stroke="${P.good}" stroke-width="1.4"/></svg>
 ${pill(`${c.p}cta`, up(c.d.texto || 'ENVÍASELO A ALGUIEN', 26), P.good, 190, 1130, 700)}`;
    },

    lista(c) {
      const items = (Array.isArray(c.d.items) ? c.d.items : [c.clave]).filter(Boolean).slice(0, 4);
      const color = colOf(c.d.color, 'good');
      const step = Math.min(0.7, Math.max(0.25, (c.end - c.tk - 0.4) / Math.max(1, items.length)));
      const top = 980 - items.length * 70;
      return items
        .map((it, i) => {
          c.pop(`${c.p}i${i}`, c.tk + i * step);
          return pill(`${c.p}i${i}`, up(it, 22), color, 140, top + i * 140, 800);
        })
        .join('');
    },

    versus(c) {
      c.tw(`${c.p}l`, c.t0, 0.45, { x: -500, o: 0 }, { x: 0, o: 1 }, 'out');
      c.tw(`${c.p}r`, Math.max(c.t0 + 0.4, c.tk), 0.45, { x: 500, o: 0 }, { x: 0, o: 1 }, 'out');
      c.pop(`${c.p}vs`, Math.max(c.t0 + 0.5, c.tk) + 0.2);
      const card = (id, x, txt, col) =>
        `<div class="card vs" id="${id}" style="left:${x}px;top:760px;width:400px;height:420px;border-color:${col};color:${col};box-shadow:${glow(col, 40, '40')}">${up(txt, 14)}</div>`;
      return `${card(`${c.p}l`, 70, c.d.izq || 'ANTES', P.bad)}${card(`${c.p}r`, 610, c.d.der || 'DESPUÉS', P.good)}
 <div class="vsl" id="${c.p}vs" style="color:${P.key}">VS</div>`;
    },
  };
}

// --- Página -----------------------------------------------------------------------

/**
 * Grupos del tablero: una pieza y las frases «sigue» que la continúan, con su tramo
 * [t0, end] en segundos. Lo usan el tablero y el worker (para saber cuánto dura cada
 * escena real).
 */
export function boardGroups(plan, timings) {
  const lines = timings.lines;
  const D = r3(Number(timings.duration) || (lines.at(-1)?.e ?? 1) + 1);
  const groups = [];
  for (const sc of plan.escenas) {
    const li = sc.frase - 1;
    if (!lines[li]) continue;
    if (sc.pieza === 'sigue' && groups.length) groups.at(-1).scenes.push(sc);
    else groups.push({ scenes: [sc] });
  }
  groups.forEach((g, gi) => {
    const li = g.scenes[0].frase - 1;
    g.t0 = gi === 0 ? -0.35 : lines[li].s - 0.15;
    const next = groups[gi + 1];
    g.end = next ? lines[next.scenes[0].frase - 1].s - 0.15 : D;
  });
  return groups;
}

/** Escenas reales que pide el plan: { gi, buscar, prompt, dur } (dur en segundos). */
export function realScenes(plan, timings) {
  return boardGroups(plan, timings)
    .map((g, gi) => ({ g, gi }))
    .filter(({ g }) => g.scenes[0].pieza === 'escena' && g.scenes[0].detalle?.buscar)
    .map(({ g, gi }) => ({
      gi,
      buscar: String(g.scenes[0].detalle.buscar),
      prompt: String(g.scenes[0].detalle.prompt || g.scenes[0].detalle.buscar),
      continua: g.scenes[0].detalle.continua === true,
      marcas: Array.isArray(g.scenes[0].detalle.marcas) ? g.scenes[0].detalle.marcas.slice(0, 2) : [],
      line: g.scenes.map((sc) => timings.lines[sc.frase - 1]?.text ?? '').join(' ').trim(),
      dur: r3(Math.max(0.5, g.end - Math.max(0, g.t0)) + 0.2),
    }));
}

/**
 * HTML del tablero. plan: lib/animation.ts ScenePlan (normalizado); timings: los de
 * la voz { duration, lines: [{ s, e, words: [{ w, s, e }] }] }.
 * opts: { paleta, subtitulos: 'karaoke'|'palabra', final: 'bucle'|'frase', reales }.
 * reales: { [grupo]: { kind: 'video', base, frames } | { kind: 'img', src } } (rutas relativas
 * a la carpeta del render; los resuelve stock.mjs). Sin entrada, la «escena» es un titular.
 * Devuelve { html, duration, events } (events = momentos con sonido pedido).
 */
export function boardHtml(plan, timings, { paleta = 'neon', subtitulos = 'karaoke', final = 'bucle', reales = {} } = {}) {
  const P = PALETTES[paleta] ?? PALETTES.neon;
  const D = r3(Number(timings.duration) || (timings.lines.at(-1)?.e ?? 1) + 1);
  const lines = timings.lines;
  const T = [];
  const INIT = {};
  const tw = (s, t, d, f, to, e = 'out') => T.push({ s, t: r3(t), d: r3(Math.max(0, d)), f, to, e });
  const api = {
    tw,
    set: (s, t, props) => tw(s, t, 0, {}, props, 'lin'),
    init: (s, props) => (INIT[s] = { ...(INIT[s] ?? {}), ...props }),
    show: (s, t, d = 0.35, y = 24) => tw(s, t, d, { o: 0, y }, { o: 1, y: 0 }, 'out'),
    hide: (s, t, d = 0.3) => tw(s, t, d, {}, { o: 0 }, 'in'),
    pop: (s, t, d = 0.38) => tw(s, t, d, { o: 0, sc: 0.4 }, { o: 1, sc: 1 }, 'back'),
    draw: (s, t, d = 0.6, e = 'out') => tw(s, t, d, { dash: 1, o: 1 }, { dash: 0 }, e),
    shake: (t) => {
      for (let k = 0; k < 6; k++) tw('cam', t + k * 0.05, 0.05, {}, { x: k % 2 ? 12 : -12 }, 'lin');
      tw('cam', t + 0.3, 0.05, {}, { x: 0 }, 'lin');
    },
  };
  const B = pieceBuilders(P);
  const events = [];

  const groups = boardGroups(plan, timings);
  let html = '';
  let realHtml = '';
  const REAL = [];
  groups.forEach((g, gi) => {
    const first = g.scenes[0];
    const li = first.frase - 1;
    const { t0, end } = g;
    const next = groups[gi + 1];
    const tWord = wordTime(timings, li, first.en_palabra) ?? lines[li].s + 0.05;
    const tk = clamp(tWord, Math.max(0, t0 + 0.15), lines[li].s + 0.8);
    const actions = g.scenes.slice(1).map((sc) => ({
      accion: sc.accion,
      t: wordTime(timings, sc.frase - 1, sc.en_palabra) ?? lines[sc.frase - 1].s + 0.1,
      detalle: sc.detalle,
    }));
    const p = `g${gi}`;
    const real = first.pieza === 'escena' ? reales[gi] : null;
    let inner;
    if (real) {
      // Escena real: vídeo (fotogramas) o foto con zoom lento a pantalla completa, bajo los
      // subtítulos y con un degradado del color del tablero para que se lean.
      const rid = `${p}real`;
      const media = real.kind === 'video'
        ? `<img class="rimg" id="${rid}m" alt="">`
        : `<img class="rimg" id="${rid}m" alt="" src="${esc(real.src)}">`;
      // Marcas: flecha + rótulo que señalan el detalle fino (x, y de 0 a 1 sobre la imagen, que
      // ocupa la pantalla entera). Entran una tras otra cuando ya se ve la escena.
      const marcas = (Array.isArray(real.marcas) ? real.marcas : [])
        .filter((m) => m && m.texto && Number.isFinite(Number(m.x)) && Number.isFinite(Number(m.y))).slice(0, 2);
      let marks = '';
      marcas.forEach((m, k) => {
        const X = Math.round(clamp(Number(m.x), 0.06, 0.94) * W);
        const Y = Math.round(clamp(Number(m.y), 0.12, 0.88) * H);
        const above = Y > H * 0.55;
        const LY = Math.round(clamp(above ? Y - 330 : Y + 330, 420, 1380)); // por encima de la etiqueta (1500)
        const LX = Math.round(clamp(X, 250, W - 250));
        const fromY = above ? LY + 44 : LY - 44;
        const dx = X - LX;
        const dy = Y - fromY;
        const len = Math.hypot(dx, dy) || 1;
        const toX = Math.round(X - (dx / len) * 62);
        const toY = Math.round(Y - (dy / len) * 62);
        const ang = Math.atan2(toY - fromY, toX - LX);
        const head = (a) => `${Math.round(toX - 34 * Math.cos(ang + a))} ${Math.round(toY - 34 * Math.sin(ang + a))}`;
        const id = `${rid}k${k}`;
        marks += `<svg class="abs" width="${W}" height="${H}" style="left:0;top:0">`
          + `<circle id="${id}c" cx="${X}" cy="${Y}" r="52" pathLength="1" class="ln" stroke="${P.key}" transform="rotate(-90 ${X} ${Y})"/>`
          + `<path id="${id}l" d="M${LX} ${fromY} L${toX} ${toY} M${head(0.5)} L${toX} ${toY} L${head(-0.5)}" pathLength="1" class="ln" stroke="${P.key}"/></svg>`
          + `<div class="pill" id="${id}p" style="left:${LX - 230}px;top:${LY - 44}px;width:460px;border-color:${P.key};color:${P.key};background:${P.bg}d9">${up(m.texto, 22)}</div>`;
        const t = Math.max(0, t0) + 0.6 + k * 0.8;
        api.draw(`${id}c`, t, 0.45);
        api.draw(`${id}l`, t + 0.25, 0.4);
        api.pop(`${id}p`, t + 0.45);
      });
      realHtml += `<div class="real" id="${rid}">${media}<div class="rfade"></div>${marks}</div>`;
      tw(rid, Math.max(0, t0), gi === 0 ? 0 : 0.35, { o: 0 }, { o: 1 }, 'out');
      if (next) tw(rid, end - 0.3, 0.3, {}, { o: 0 }, 'in');
      if (real.kind === 'video') REAL.push({ id: `${rid}m`, t0: r3(Math.max(0, t0)), t1: r3(end + 0.1), n: real.frames, base: real.base });
      // Zoom lento; casi nada si lleva marcas, para que las flechas sigan apuntando al sitio.
      else tw(`${rid}m`, Math.max(0, t0), Math.max(0.5, end - Math.max(0, t0)), { sc: 1 }, { sc: marcas.length ? 1.03 : 1.12 }, 'lin');
      const et = first.detalle?.etiqueta;
      inner = et ? `<div class="pill" id="${p}et" style="left:190px;top:1500px;width:700px;border-color:${P.key};color:${P.key};background:${P.bg}cc">${up(et, 24)}</div>` : '';
      if (et) api.pop(`${p}et`, tk);
    } else {
      const build = first.pieza === 'escena' ? B.titular : B[first.pieza] ?? B.titular;
      const d = first.pieza === 'escena' ? { texto: first.detalle?.etiqueta || first.clave } : first.detalle ?? {};
      inner = build({ ...api, p, t0, tk, end, actions, d, clave: first.clave });
    }
    // Acciones genéricas de «sigue»: resaltar (latido), subir.
    for (const a of actions) {
      if (/subir/.test(a.accion ?? '')) tw(p, a.t, 0.5, {}, { y: -80, sc: 0.9 }, 'io');
      else if (!/parar|corta|para/.test(a.accion ?? '') || first.pieza !== 'reloj') {
        tw(p, a.t, 0.12, {}, { sc: 1.05 }, 'out');
        tw(p, a.t + 0.12, 0.2, {}, { sc: 1 }, 'out');
      }
      if (a.detalle?.etiqueta) {
        html += `<div class="pill" id="${p}a${actions.indexOf(a)}" style="left:240px;top:1460px;width:600px;border-color:${P.key};color:${P.key}">${up(a.detalle.etiqueta)}</div>`;
        api.pop(`${p}a${actions.indexOf(a)}`, a.t + 0.1);
        if (next) api.hide(`${p}a${actions.indexOf(a)}`, end - 0.3);
      }
    }
    html += `<div class="sc" id="${p}">${inner}</div>`;
    tw(p, t0, 0.3, { o: 0, y: 30 }, { o: 1, y: 0 }, 'out');
    if (next) tw(p, end - 0.3, 0.3, {}, { o: 0, sc: 0.86, y: -60 }, 'in');
    // Rótulo de sección.
    if (first.rotulo) {
      html += `<div class="lab" id="${p}lab">${up(first.rotulo, 36)}</div>`;
      api.show(`${p}lab`, Math.max(-0.2, t0), 0.3, 10);
      if (next) api.hide(`${p}lab`, end - 0.25, 0.2);
    }
    // Cámara: empuje lento durante la idea y vuelta al empezar la siguiente.
    tw('cam', Math.max(0, t0 + 0.3), Math.max(0.3, end - t0 - 0.6), { sc: 1 }, { sc: 1.05 }, 'io');
    if (next) tw('cam', end - 0.3, 0.4, {}, { sc: 1 }, 'out');
    // Sonidos pedidos por el plan (los elige y mezcla el worker).
    for (const sc of g.scenes) {
      if (!sc.sonido?.categoria) continue;
      const t = wordTime(timings, sc.frase - 1, sc.sonido.en_palabra ?? sc.en_palabra) ?? (sc === first ? tk : lines[sc.frase - 1].s);
      events.push({ cat: sc.sonido.categoria, at: r3(Math.max(0.05, t - 0.03)), why: `frase ${sc.frase}` });
    }
  });

  // Monedas/partículas: solo en el gancho y en el CTA.
  let coins = '';
  for (let i = 0; i < 9; i++) {
    const x = 40 + ((i * 211 + 70) % 960);
    const y = 560 + ((i * 337) % 1000);
    const s = 34 + ((i * 13) % 30);
    coins += `<div class="coin" id="coin${i}" style="left:${x}px;top:${y}px;width:${s}px;height:${s}px;font-size:${Math.round(s * 0.55)}px"></div>`;
    tw(`coin${i}`, 0, D, { y: 0, r: -20 + ((i * 7) % 40), o: 0.5 + (i % 3) * 0.2 }, { y: -60 - ((i * 29) % 80), r: 20 - ((i * 5) % 40) }, 'lin');
  }
  const ctaS = lines.at(-1)?.s ?? D;
  tw('coins', 0, 0, { o: 0.55 }, { o: 0.55 }, 'lin');
  if (lines[1]) tw('coins', lines[1].s - 0.3, 0.6, {}, { o: 0 }, 'lin');
  tw('coins', ctaS, 0.6, {}, { o: 0.55 }, 'lin');

  // Subtítulos.
  let caps = '';
  lines.forEach((l, i) => {
    const words = l.words?.length ? l.words : [{ w: l.text, s: l.s, e: l.e }];
    const sc = plan.escenas.find((x) => x.frase === i + 1);
    const k = keywordIndex(words, sc?.clave);
    const nextS = lines[i + 1] ? lines[i + 1].s - 0.08 : D - 0.5;
    if (subtitulos === 'palabra') {
      words.forEach((w, j) => {
        const id = `w${i}_${j}`;
        const endW = words[j + 1] ? words[j + 1].s - 0.02 : Math.min(nextS, w.e + 0.4);
        caps += `<div class="pw" id="${id}"><span class="wd${j === k ? ' kw' : ''}">${esc(w.w)}</span></div>`;
        tw(id, w.s - 0.03, 0.1, { o: 0, sc: 0.85 }, { o: 1, sc: 1 }, 'out');
        tw(id, endW, 0, {}, { o: 0 }, 'lin');
      });
    } else {
      const spans = words.map((w, j) => `<span class="wd${j === k ? ' kw' : ''}" id="w${i}_${j}">${esc(w.w)}</span>`).join(' ');
      caps += `<div class="cl" id="cl${i}">${spans}</div>`;
      tw(`cl${i}`, l.s - 0.05, 0, { o: 0 }, { o: 1 }, 'lin');
      tw(`cl${i}`, nextS, 0, {}, { o: 0 }, 'lin');
      words.forEach((w, j) => {
        tw(`w${i}_${j}`, w.s - 0.04, 0.16, { o: 0, y: 10 }, { o: 1, y: 0 }, 'out');
        if (words[j + 1] && j !== k) tw(`w${i}_${j}`, words[j + 1].s, 0, {}, { col: P.said }, 'lin');
      });
    }
  });

  // Final en bucle: el último medio segundo funde con el primer fotograma (lo pone el render).
  if (final === 'bucle') tw('loop', D - 0.45, 0.45, { o: 0 }, { o: 1 }, 'io');

  // Estado inicial de cada elemento (como fromTo de GSAP): lo que diga su primer tween.
  T.sort((a, b) => a.t - b.t);
  const base = {};
  for (const x of T) {
    const b = (base[x.s] ??= {});
    for (const [key, v] of Object.entries(x.f ?? {})) if (!(key in b)) b[key] = v;
    if (!('o' in b) && 'o' in (x.to ?? {})) b.o = x.to.o > 0 ? 0 : 1;
    if (!('o' in b)) b.o = 1;
  }
  for (const [id, props] of Object.entries(INIT)) base[id] = { ...(base[id] ?? {}), ...props };
  base.cam = { ...(base.cam ?? {}), o: 1 };

  const glowCss = (c, r, a) => (P.glow ? `box-shadow:0 0 ${r}px ${c}${a};` : '');
  const css = `
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden;background:${P.bg}}
#root{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:radial-gradient(ellipse at 50% 45%,${P.bg2} 0%,${P.bg} 70%)}
#grid{position:absolute;inset:0;background-image:linear-gradient(${P.grid} 1px,transparent 1px),linear-gradient(90deg,${P.grid} 1px,transparent 1px);background-size:54px 54px}
.abs{position:absolute;left:0;top:0}
#coins{position:absolute;inset:0}
.coin{position:absolute;border-radius:50%;border:3px solid #E9B634;color:#E9B634;font-family:'Space Mono',monospace;font-weight:700;display:flex;align-items:center;justify-content:center;${glowCss('#E9B634', 14, '44')}}
.coin::after{content:'$'}
#cam{position:absolute;inset:0;transform-origin:50% 48%}
#reals{position:absolute;inset:0}
.real{position:absolute;inset:0;overflow:hidden}
.rimg{position:absolute;inset:0;width:${W}px;height:${H}px;object-fit:cover;transform-origin:50% 50%}
.rfade{position:absolute;inset:0;background:linear-gradient(180deg,${P.bg}f0 0%,${P.bg}b3 22%,${P.bg}00 45%,${P.bg}00 70%,${P.bg}cc 100%)}
.sc{position:absolute;inset:0;transform-origin:50% 50%}
.lab{position:absolute;left:0;right:0;top:530px;text-align:center;font-family:'Space Mono',monospace;font-weight:700;font-size:25px;letter-spacing:.2em;color:${P.label}}
.mono{position:absolute;font-family:'Space Mono',monospace;font-weight:700;font-size:25px;letter-spacing:.14em;color:${P.said}}
.per{position:absolute;width:110px;height:170px}
.hd{position:absolute;left:30px;top:0;width:50px;height:50px;border-radius:50%;background:${P.muted}}
.bd{position:absolute;left:10px;top:62px;width:90px;height:100px;border-radius:45px 45px 14px 14px;border:5px solid ${P.muted}}
.card{position:absolute;border:3px solid;border-radius:22px;background:${P.card}}
.card.vs{display:flex;align-items:center;justify-content:center;text-align:center;font-family:'Space Mono',monospace;font-weight:700;font-size:44px;letter-spacing:.08em;padding:20px}
.vsl{position:absolute;left:0;right:0;top:920px;text-align:center;font-family:'Space Mono',monospace;font-weight:700;font-size:64px}
.clock{position:absolute;width:220px;height:220px;border-radius:50%;border:5px solid}
.hand{position:absolute;left:107px;top:28px;width:6px;height:84px;background:${P.ink};border-radius:3px;transform-origin:50% 100%}
.pause{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:'Space Mono',monospace;font-weight:700;font-size:80px;background:${P.bg}ee;border-radius:50%}
.bar{position:absolute;height:30px;border-radius:15px;background:${P.track};overflow:hidden}
.fill{width:100%;height:100%;border-radius:15px;transform-origin:0 50%}
.row{position:absolute;left:140px;width:800px;height:90px}
.pill{position:absolute;height:62px;border-radius:12px;border:3px solid;display:flex;align-items:center;justify-content:center;font-family:'Space Mono',monospace;font-weight:700;font-size:28px;letter-spacing:.12em;text-align:center}
.ln{fill:none;stroke-width:9;stroke-linecap:round;stroke-dasharray:1;stroke-dashoffset:1}
.edge{fill:none;stroke-width:4;stroke-dasharray:1;stroke-dashoffset:1;opacity:.8}
.num{position:absolute;left:0;right:0;text-align:center;font-family:'Space Mono',monospace;font-weight:700;font-size:130px;color:${P.ink}}
.num.big{font-size:150px}
.sweep{position:absolute;top:0;bottom:0;width:900px}
.head{position:absolute;left:0;right:0;top:760px;text-align:center;font-family:'Space Mono',monospace;font-weight:700;line-height:1.08}
.node{position:absolute;border-radius:50%;border:4px solid;background:${P.bg}}
.tag{position:absolute;left:14px;width:76px;height:44px;border:2px solid;border-radius:8px;font-family:'Space Mono',monospace;font-weight:700;font-size:22px;display:flex;align-items:center;justify-content:center}
.tu{position:absolute;width:120px;height:120px;border-radius:50%;border:5px solid ${P.key};color:${P.key};background:${P.bg};font-family:'Space Mono',monospace;font-weight:700;font-size:40px;display:flex;align-items:center;justify-content:center;${glowCss(P.key, 34, 'aa')}}
.slot{position:absolute;width:180px;height:160px;border:3px dashed ${P.muted};border-radius:20px}
.cell{position:absolute;width:380px;height:380px;border:4px solid ${P.muted};border-radius:26px;display:flex;align-items:center;justify-content:center;font-family:'Space Mono',monospace;font-weight:700;font-size:170px;color:${P.ink}}
.book{position:absolute;left:250px;top:620px;width:580px;height:760px;border:4px solid;border-radius:14px 26px 26px 14px;background:${P.card};padding:70px 50px}
.btitle{font-family:'Space Mono',monospace;font-weight:700;font-size:52px;line-height:1.15;color:${P.ink};letter-spacing:.04em}
.bauthor{position:absolute;left:50px;right:50px;bottom:60px;font-family:'Space Mono',monospace;font-size:28px;letter-spacing:.14em;color:${P.said}}
#caps{position:absolute;left:90px;right:90px;top:${CAP_Y}px}
.cl{position:absolute;left:0;right:0;top:0;text-align:center;font-family:Inter,sans-serif;font-weight:600;font-size:54px;line-height:1.26;color:${P.ink}}
.wd{display:inline-block}
.wd.kw{font-weight:700;outline:4px solid ${P.key};outline-offset:4px;border-radius:6px;padding:0 6px;color:${P.keyText}}
.pw{position:absolute;left:0;right:0;top:40px;text-align:center;font-family:Inter,sans-serif;font-weight:800;font-size:96px;color:${P.ink}}
#loop{position:absolute;inset:0;width:${W}px;height:${H}px}${realHtml ? `
#caps .cl,#caps .pw{text-shadow:0 2px 14px ${P.bg},0 0 4px ${P.bg}}` : ''}`;

  const runtime = `
const T=${JSON.stringify(T)};
const BASE=${JSON.stringify(base)};
const D=${D};
const REAL=${JSON.stringify(REAL)};
const pend=[];
const els={};for(const id in BASE){els[id]=document.getElementById(id);}
const E={lin:p=>p,out:p=>1-Math.pow(1-p,3),in:p=>p*p,io:p=>-(Math.cos(Math.PI*p)-1)/2,back:p=>{const c1=2.2,c3=c1+1;return 1+c3*Math.pow(p-1,3)+c1*Math.pow(p-1,2)}};
const DEF={o:1,x:0,y:0,sc:1,sx:1,sy:1,r:0,b:0};
const fmt=(el,n)=>{const pad=+(el.dataset.pad||0);let s=String(Math.round(n));if(el.dataset.sep)s=s.replace(/\\B(?=(\\d{3})+(?!\\d))/g,'.');if(pad)s=s.padStart(pad,'0');return (el.dataset.pre||'')+s+(el.dataset.suf||'');};
window.seek=function(t){
  for(const r of REAL){
    const el=document.getElementById(r.id);if(!el||t<r.t0-0.4||t>r.t1)continue;
    const i=Math.max(0,Math.min(r.n-1,Math.floor((t-r.t0)*30)));
    const src=r.base+String(i).padStart(5,'0')+'.jpg';
    if(el.dataset.f!==src){el.dataset.f=src;el.src=src;pend.push(el);}
  }
  const st={};
  for(const id in BASE)st[id]=Object.assign({},DEF,BASE[id]);
  for(const w of T){
    if(t<w.t)break;
    const s=st[w.s]||(st[w.s]=Object.assign({},DEF));
    const p=w.d>0?Math.min(1,(t-w.t)/w.d):1;const k=(E[w.e]||E.out)(p);
    for(const key in w.to){
      const b=w.to[key];
      if(typeof b==='number'){const a=(w.f&&key in w.f)?w.f[key]:(s[key]??DEF[key]??0);s[key]=a+(b-a)*k;}
      else s[key]=b;
    }
    for(const key in w.f){if(!(key in w.to))s[key]=w.f[key];}
  }
  for(const id in st){
    const el=els[id]||(els[id]=document.getElementById(id));if(!el)continue;const s=st[id];
    el.style.opacity=Math.max(0,Math.min(1,s.o));
    el.style.transform='translate('+s.x+'px,'+s.y+'px) rotate('+s.r+'deg) scale('+(s.sc*s.sx)+','+(s.sc*s.sy)+')';
    el.style.filter=s.b>0.05?'blur('+s.b+'px)':'';
    if(s.dash!==undefined)el.style.strokeDashoffset=s.dash;
    if(s.n!==undefined)el.textContent=fmt(el,s.n);
    if(s.bg)el.style.background=s.bg;
    if(s.bc)el.style.borderColor=s.bc;
    if(s.col)el.style.color=s.col;
    if(s.sh)el.style.boxShadow=${P.glow ? "'0 0 26px '+s.sh" : "'none'"};
  }
};
window.settle=async function(){const l=pend.splice(0);await Promise.all(l.map(e=>e.decode().catch(()=>{})));};`;

  const page = `<!doctype html><html lang="es"><head><meta charset="UTF-8"><style>${css}</style></head><body>
<div id="root"><div id="grid"></div><div id="coins">${coins}</div>
<div id="reals">${realHtml}</div>
<div id="cam">${html}</div>
<div id="caps">${caps}</div>
<img id="loop" alt="">
</div><script>${runtime}</script></body></html>`;
  return { html: page, duration: D, events, tweens: T.length, loop: final === 'bucle', reales: (realHtml.match(/class="real"/g) ?? []).length };
}

/**
 * Pinta el tablero: un JPEG por fotograma (sin navegador y FFmpeg a la vez, por memoria)
 * y luego un MP4 mudo 1080x1920 a 30 fps. Devuelve la ruta del vídeo.
 */
export async function renderBoard(board, { dir, fps = BOARD_FPS, onProgress } = {}) {
  const loop = board.loop === true; // la imagen del bucle solo existe si el tablero la anima
  await mkdir(path.join(dir, 'frames'), { recursive: true });
  const htmlFile = path.join(dir, 'board.html');
  await writeFile(htmlFile, board.html);
  const frames = Math.ceil(board.duration * fps);
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await page.goto(`file://${htmlFile}`);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(async () => { window.seek(0); await window.settle(); });
    const first = await page.screenshot({ type: 'jpeg', quality: 90 });
    if (loop) await page.evaluate((src) => (document.getElementById('loop').src = src), `data:image/jpeg;base64,${first.toString('base64')}`);
    for (let f = 0; f < frames; f++) {
      await page.evaluate(async (t) => { window.seek(t); await window.settle(); }, f / fps);
      await page.screenshot({ path: path.join(dir, 'frames', `${String(f).padStart(5, '0')}.jpg`), type: 'jpeg', quality: 90 });
      if (onProgress && f % 15 === 0) onProgress(f / frames);
    }
  } finally {
    await browser.close();
  }
  const out = path.join(dir, 'board.mp4');
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', String(fps), '-i', path.join(dir, 'frames', '%05d.jpg'),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-threads', '2', '-r', String(fps), '-movflags', '+faststart', out]);
  return out;
}
