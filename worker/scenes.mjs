// Escenas animadas (lib/scenes.ts) pintadas con Chromium: una tarjeta por
// escena, fotograma a fotograma, con fondo transparente. Después FFmpeg las
// pone encima del vídeo (render.mjs). El navegador se cierra antes de montar,
// así Chromium y FFmpeg nunca ocupan memoria a la vez.
//
// La animación es nuestra (sin librerías): cada fotograma llama a seek(t) y la
// página pone cada elemento donde toca en ese instante. Determinista.

import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fontSet } from '../lib/fonts.ts';

export const SCENE_FPS = 30;
/** Centro vertical de la tarjeta: bajo los subtítulos y sobre la interfaz de Instagram. */
export const SCENE_Y = 1395;
export const SCENE_MAX_H = 290;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const up = (s) => String(s ?? '').toLocaleUpperCase('es');

export const SCENE_THEMES = {
  oscura: { bg: 'rgba(14,13,18,0.90)', ink: '#ffffff', soft: 'rgba(255,255,255,0.55)', line: 'rgba(255,255,255,0.14)', off: 'rgba(255,255,255,0.10)' },
  clara: { bg: 'rgba(247,244,238,0.96)', ink: '#121212', soft: 'rgba(18,18,18,0.55)', line: 'rgba(18,18,18,0.12)', off: 'rgba(18,18,18,0.08)' },
};

const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const CHECK = (cls = '') => `<svg class="ck ${cls}" viewBox="0 0 24 24"><path d="M5 12.5l4.2 4.2L19 7" pathLength="1"/></svg>`;

/** El contenido de cada tipo. data-in = segundo (desde que entra la tarjeta) en que aparece; data-a = animación. */
function body(scene) {
  const p = scene.props ?? {};
  const label = p.label ? `<div class="label" data-in="0.15" data-a="rise">${esc(up(p.label))}</div>` : '';
  switch (scene.type) {
    case 'semana': {
      const n = Math.max(1, Math.min(7, p.days ?? 7));
      return label + `<div class="row">${DAYS.map((d, i) => `<div class="day${i < n ? ' on' : ''}" data-in="${(0.3 + i * 0.13).toFixed(2)}" data-a="${i < n ? 'tick' : 'rise'}"><span>${d}</span>${i < n ? CHECK() : ''}</div>`).join('')}</div>`;
    }
    case 'fechas':
      return label + `<div class="row">${(p.items ?? []).map((t, i) => `<div class="pill" data-in="${(0.2 + i * 0.32).toFixed(2)}" data-a="pop">${esc(up(t))}</div>`).join('')}</div>`;
    case 'contador':
      return `<div class="big" data-in="0.1" data-a="count" data-from="${Number(p.from ?? 0)}" data-to="${Number(p.to)}" data-pre="${esc(p.prefix ?? '')}" data-suf="${esc(up(p.suffix ?? ''))}">${esc(p.prefix ?? '')}0${esc(up(p.suffix ?? ''))}</div>` + label.replace('0.15', '0.35');
    case 'cifra':
      return `<div class="big" data-in="0.08" data-a="stamp">${esc(up(p.value))}</div>` + label.replace('0.15', '0.4');
    case 'lista':
      return label + `<div class="list">${(p.items ?? []).map((t, i) => `<div class="item" data-in="${(0.2 + i * 0.38).toFixed(2)}" data-a="rise"><div class="box" data-in="${(0.45 + i * 0.38).toFixed(2)}" data-a="tick">${CHECK()}</div><span>${esc(up(t))}</span></div>`).join('')}</div>`;
    case 'versus':
      return `<div class="vs"><div class="col" data-in="0.15" data-a="rise"><div class="tag">${esc(up(p.leftLabel ?? 'ANTES'))}</div><div class="val">${esc(up(p.left))}</div></div>` +
        `<div class="sep" data-in="0.45" data-a="grow"></div>` +
        `<div class="col hot" data-in="0.6" data-a="pop"><div class="tag">${esc(up(p.rightLabel ?? 'AHORA'))}</div><div class="val">${esc(up(p.right))}</div></div></div>`;
    case 'cita':
      return `<div class="quote" data-in="0.1" data-a="rise"><span class="qm">“</span>${esc(p.text)}</div>`;
    case 'aviso':
      return `<div class="note"><div class="icon" data-in="0.05" data-a="pop">${esc(up((p.app ?? 'N')[0]))}</div><div class="nt">` +
        `<div class="meta"><span>${esc(up(p.app ?? ''))}</span><span>AHORA</span></div>` +
        `<div class="title">${esc(p.title ?? '')}</div>${p.text ? `<div class="text">${esc(p.text)}</div>` : ''}</div></div>`;
    case 'progreso':
      return label + `<div class="bar"><div class="fill" data-in="0.25" data-a="bar" data-to="${Number(p.to)}"></div></div>` +
        `<div class="pct" data-in="0.25" data-a="count" data-from="0" data-to="${Number(p.to)}" data-suf="%">0%</div>`;
    default:
      throw new Error(`escena desconocida: ${scene.type}`);
  }
}

/** Página de una escena: 1080 de ancho, tarjeta centrada, fondo transparente. */
export function sceneHtml(scene, { accent = '#FCEB0D', font, theme = 'oscura', durationS }) {
  const set = fontSet(font);
  const big = set.big;
  const small = set.small;
  const serif = set.serif;
  const th = SCENE_THEMES[theme] ?? SCENE_THEMES.oscura;
  const dur = durationS ?? scene.end - scene.start;
  const notif = scene.type === 'aviso';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:${SCENE_MAX_H + 200}px;background:transparent;overflow:hidden}
#stage{position:absolute;left:0;right:0;top:100px;height:${SCENE_MAX_H}px;display:flex;align-items:center;justify-content:center}
#card{max-width:920px;max-height:${SCENE_MAX_H}px;padding:30px 44px;border-radius:${notif ? 34 : 38}px;background:${th.bg};color:${th.ink};
  box-shadow:0 18px 50px rgba(0,0,0,.35);display:flex;flex-direction:column;align-items:center;gap:18px;
  font-family:'${small.family}',sans-serif;font-weight:${small.weight};will-change:transform,opacity}
.label{font-size:30px;letter-spacing:.06em;color:${th.soft}}
.row{display:flex;gap:16px}
.day{position:relative;width:96px;height:96px;border-radius:50%;background:${th.off};display:flex;align-items:center;justify-content:center;
  font-family:'${big.family}',sans-serif;font-weight:${big.weight};font-size:40px;color:${th.soft}}
.day.on .fillc{position:absolute;inset:0;border-radius:50%;background:${accent}}
.day .ck{position:absolute;width:56px;height:56px}
.ck path{fill:none;stroke:#111;stroke-width:3.2;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1}
.pill{padding:16px 30px;border-radius:22px;border:3px solid ${th.line};font-family:'${big.family}',sans-serif;font-weight:${big.weight};font-size:60px;letter-spacing:.01em}
.big{font-family:'${big.family}',sans-serif;font-weight:${big.weight};font-size:${Math.round(132 * big.k)}px;line-height:1;color:${accent};white-space:nowrap;
  text-shadow:0 0 28px ${accent}55}
.list{display:flex;flex-direction:column;gap:14px;align-self:stretch}
.item{display:flex;align-items:center;gap:20px;font-size:40px}
.box{position:relative;flex:none;width:52px;height:52px;border-radius:14px;background:${th.off};display:flex;align-items:center;justify-content:center}
.box .fillc{position:absolute;inset:0;border-radius:14px;background:${accent}}
.box .ck{position:relative;width:36px;height:36px}
.vs{display:flex;align-items:stretch;gap:34px}
.col{display:flex;flex-direction:column;align-items:center;gap:8px;min-width:240px}
.col .tag{font-size:28px;letter-spacing:.08em;color:${th.soft}}
.col .val{font-family:'${big.family}',sans-serif;font-weight:${big.weight};font-size:${Math.round(64 * big.k)}px;white-space:nowrap}
.col.hot .val{color:${accent}}
.sep{width:4px;border-radius:2px;background:${th.line};transform-origin:50% 50%}
.quote{font-family:'${serif.family}',serif;font-weight:${serif.weight};font-style:italic;font-size:${Math.round(50 * serif.k)}px;line-height:1.18;text-align:center;max-width:820px}
.quote .qm{color:${accent};font-size:1.5em;line-height:0;vertical-align:-.3em;margin-right:6px}
.note{display:flex;gap:22px;align-items:center;width:820px}
.icon{flex:none;width:92px;height:92px;border-radius:24px;background:${accent};color:#111;display:flex;align-items:center;justify-content:center;
  font-family:'${big.family}',sans-serif;font-weight:${big.weight};font-size:50px}
.nt{display:flex;flex-direction:column;gap:6px;min-width:0;flex:1}
.meta{display:flex;justify-content:space-between;font-size:24px;letter-spacing:.06em;color:${th.soft}}
.title{font-family:'${big.family}',sans-serif;font-weight:${big.weight};font-size:38px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.text{font-size:30px;color:${th.soft};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar{width:780px;height:34px;border-radius:17px;background:${th.off};overflow:hidden}
.fill{height:100%;width:0;border-radius:17px;background:${accent};box-shadow:0 0 20px ${accent}88}
.pct{font-family:'${big.family}',sans-serif;font-weight:${big.weight};font-size:${Math.round(70 * big.k)}px;color:${accent};line-height:1}
</style></head><body><div id="stage"><div id="card">${body(scene)}</div></div><script>
(()=>{
const DUR=${dur.toFixed(3)}, NOTIF=${notif};
const cl=(x)=>Math.max(0,Math.min(1,x));
const out3=(p)=>1-Math.pow(1-cl(p),3);
const outExpo=(p)=>{p=cl(p);return p>=1?1:1-Math.pow(2,-10*p)};
const spring=(p)=>{if(p<=0)return 0;if(p>=1.6)return 1;return 1-Math.exp(-5.5*p)*Math.cos(8.5*p)};
const fmt=(n,big)=>{const r=String(Math.round(Math.abs(n)));return (n<0?'-':'')+(big?r.replace(/\B(?=(\d{3})+(?!\d))/g,'.'):r)};
document.querySelectorAll('.day.on,.box').forEach((el)=>{const f=document.createElement('div');f.className='fillc';el.prepend(f)});
const els=[...document.querySelectorAll('[data-a]')].map((el)=>({el,a:el.dataset.a,at:+el.dataset.in||0,d:el.dataset}));
// Los contadores guardan desde el principio el ancho del número final: la tarjeta no baila.
for(const e of els)if(e.a==='count'){const big=Math.max(Math.abs(+e.d.from||0),Math.abs(+e.d.to||0))>=1000;e.big=big;
  e.el.textContent=(e.d.pre||'')+fmt(+e.d.to||0,big)+(e.d.suf||'');e.el.style.minWidth=Math.ceil(e.el.getBoundingClientRect().width)+'px';e.el.style.textAlign='center'}
const card=document.getElementById('card');
window.seek=(t)=>{
  // Tarjeta: entra con rebote suave (o baja desde arriba si es una notificación) y se va en 0,25 s.
  const pin=t/0.5, s=spring(pin*1.6), o=out3(t/0.25), exit=out3((t-(DUR-0.25))/0.25);
  const y=NOTIF?(-70*(1-s)):(46*(1-s)), sc=NOTIF?1:(0.93+0.07*s);
  card.style.opacity=String(o*(1-exit));
  card.style.transform='translateY('+(y-14*exit).toFixed(2)+'px) scale('+sc.toFixed(4)+')';
  for(const e of els){
    const u=t-e.at, st=e.el.style;
    if(e.a==='rise'){st.opacity=String(out3(u/0.3));st.transform='translateY('+(18*(1-out3(u/0.35))).toFixed(2)+'px)'}
    else if(e.a==='pop'){const k=spring(u/0.5*1.6);st.opacity=String(out3(u/0.15));st.transform='scale('+(0.6+0.4*k).toFixed(4)+')'}
    else if(e.a==='stamp'){const k=spring(u/0.45*1.6);st.opacity=String(out3(u/0.12));st.transform='scale('+(1.45-0.45*k).toFixed(4)+')'}
    else if(e.a==='grow'){st.transform='scaleY('+out3(u/0.3).toFixed(4)+')'}
    else if(e.a==='tick'){
      const f=e.el.querySelector('.fillc'), p=e.el.querySelector('path'), k=spring(u/0.4*1.6);
      st.opacity='1';
      if(f){f.style.opacity=String(out3(u/0.12));f.style.transform='scale('+(0.5+0.5*k).toFixed(4)+')'}
      if(p)p.style.strokeDashoffset=String(1-out3((u-0.06)/0.22));
      const sp=e.el.querySelector('span'); if(sp&&e.el.classList.contains('day'))sp.style.opacity=String(1-out3(u/0.15));
    }
    else if(e.a==='count'){const from=+e.d.from||0,to=+e.d.to||0,k=outExpo(u/1.1);st.opacity=String(out3(u/0.12));
      e.el.textContent=(e.d.pre||'')+fmt(from+(to-from)*k,e.big)+(e.d.suf||'')}
    else if(e.a==='bar'){st.width=(+e.d.to*out3(u/1.0)).toFixed(2)+'%'}
  }
};
window.seek(0);
})();
</script></body></html>`;
}

/** Tema de las tarjetas de un vídeo: oscura casi siempre; clara 1 de cada 3. */
export const sceneTheme = (h) => (h % 3 === 2 ? 'clara' : 'oscura');

let pw = null;
export async function launch() {
  pw ??= await import('playwright-core');
  return pw.chromium.launch({
    // En la imagen: el «headless shell» de Playwright (Dockerfile). En local se puede apuntar a otro.
    executablePath: process.env.STUDIO_CHROMIUM || undefined,
    // Ligero: sin GPU, sin extensiones, un solo proceso de render y poca memoria para JS.
    args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--font-render-hinting=none', '--disable-lcd-text',
      '--disable-extensions', '--renderer-process-limit=1', '--no-zygote', '--disable-background-networking',
      '--disable-features=Translate,MediaRouter,OptimizationHints', '--js-flags=--max-old-space-size=96'],
  });
}

/**
 * Pinta las escenas en PNG con transparencia (una carpeta por escena) y devuelve
 * cómo ponerlas: [{ pattern, start, end, y }] (y = borde superior en el vídeo).
 */
export async function renderScenes(scenes, { dir, accent, font, theme = 'oscura', centerY = SCENE_Y, fps = SCENE_FPS }) {
  if (!scenes.length) return [];
  const browser = await launch();
  const out = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: SCENE_MAX_H + 200 }, deviceScaleFactor: 1 });
    for (const [i, scene] of scenes.entries()) {
      const durationS = +(scene.end - scene.start).toFixed(3);
      await page.setContent(sceneHtml(scene, { accent, font, theme, durationS }));
      await page.evaluate(() => document.fonts.ready);
      // Recorte: la tarjeta (en su tamaño final) + margen para la sombra y el rebote.
      await page.evaluate((t) => window.seek(t), Math.min(1.5, durationS / 2));
      const box = await page.evaluate(() => {
        const r = document.getElementById('card').getBoundingClientRect();
        return { top: r.top, height: r.height };
      });
      const top = Math.max(0, Math.floor((box.top - 70) / 2) * 2);
      const height = Math.min(SCENE_MAX_H + 200 - top, Math.ceil((box.height + 140) / 2) * 2);
      const sdir = path.join(dir, `scene${i}`);
      await mkdir(sdir, { recursive: true });
      const frames = Math.max(1, Math.round(durationS * fps));
      for (let f = 0; f < frames; f++) {
        await page.evaluate((t) => window.seek(t), f / fps);
        await page.screenshot({ path: path.join(sdir, `${String(f).padStart(4, '0')}.png`), clip: { x: 0, y: top, width: 1080, height }, omitBackground: true });
      }
      // Dónde cae en el vídeo: el centro de la tarjeta en centerY.
      const cardMid = box.top + box.height / 2 - top;
      out.push({ pattern: path.join(sdir, '%04d.png'), start: scene.start, end: +(scene.start + frames / fps).toFixed(3), y: Math.round(centerY - cardMid), type: scene.type });
    }
  } finally {
    await browser.close();
  }
  return out;
}
