'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ACCENT_HEX, INK_HEX, ANCHOR_Y, BAND_H, FONT_KEYS, HOOK_TOP, OUT_W, OUT_H, SUB_SIZE, SUB_Y, SUB_Y_BAND, bigSize, cssSize, fontSet, layoutText, resolveLayout, upper,
  type AccentKey, type Face, type FontKey, type InkKey, type LayoutKey, type PreviewLine,
} from '@/lib/look';

// libass mide el tamaño por la altura total de la fuente, no por el "em" como
// el navegador: los factores de cada letra están en lib/fonts.ts (cssSize).
const css = (f: Face): React.CSSProperties => ({ fontFamily: f.css, fontWeight: f.weight, fontStyle: f.italic ? 'italic' : undefined });

/** Muestra de cada letra para los botones. */
export const FONT_SAMPLE = Object.fromEntries(FONT_KEYS.map((k) => {
  const set = fontSet(k);
  return [k, set.serifOnly ? { ...css(set.serifKey) } : css(set.big)];
})) as Record<FontKey, React.CSSProperties>;

/**
 * El vídeo original con el texto encima, dibujado como lo hará el worker
 * (mismas fuentes, líneas y posiciones) para ver los cambios al momento.
 */
export default function TextPreview({
  clipUrl, kind, text, keyword, layout, position, accent, ink, font, subSample,
}: {
  /** null: la del vídeo tal como está (Montserrat o serif según maquetación). */
  font: FontKey | null;
  clipUrl: string | null;
  kind: 'broll' | 'talking';
  text: string;
  keyword: string | null;
  layout: LayoutKey | 'caja';
  position: keyof typeof ANCHOR_Y;
  accent: AccentKey;
  ink: InkKey;
  subSample: string | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.2);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / OUT_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const a = ACCENT_HEX[accent];
  const c = INK_HEX[ink];
  const dark = ink === 'negro';
  const halo = dark ? '0 0 6px rgba(255,255,255,.75), 0 0 2px rgba(255,255,255,.9)' : '0 0 6px rgba(0,0,0,.55), 0 3px 6px rgba(0,0,0,.45)';
  const set = fontSet(font ?? 'gruesa');
  const FONT: Record<PreviewLine['kind'], Face> = { small: set.small, link: set.link, big: set.big, serif: set.serif, band: set.small, list: set.small };
  const caps = (l: PreviewLine, t: string) => upper(t, l.kind !== 'serif' && (set.allCaps || (l.kind === 'big' && set.caps)));
  const final = resolveLayout(layout, font);
  const hookLayout: LayoutKey = kind === 'talking' ? (final === 'franja' || final === 'serif' ? final : 'titular') : final;
  const lines = kind === 'talking'
    ? layoutText({ text, keyword, layout: hookLayout, anchorY: HOOK_TOP, top: true, scale: 0.8 })
    : layoutText({ text, keyword, layout: final, anchorY: ANCHOR_Y[position] });
  // Formato B: el vídeo baja y arriba queda la franja negra.
  const band = lines[0]?.kind === 'band';
  const subY = band ? SUB_Y_BAND : SUB_Y;

  // Una frase de subtítulo de ejemplo (vídeos hablando): pequeño + última palabra grande.
  // Con la letra «palabra a palabra» sale una sola palabra cada vez.
  const sub0 = kind === 'talking' && subSample ? subSample.toLocaleLowerCase('es').split(' ').filter(Boolean).slice(0, 6) : [];
  const perWord = Boolean(set.perWord) && sub0.length > 0;
  const sub = perWord ? [] : sub0;
  const one = perWord ? sub0[sub0.length - 1] : null;
  const oneSize = one ? Math.min(100, bigSize(one, 100, 70)) : 0;
  const subBig = sub.length > 1 ? sub[sub.length - 1] : null;
  const subBigSize = subBig ? bigSize(subBig, 150, 96) : 0;

  const lineStyle = (l: PreviewLine): React.CSSProperties => ({
    position: 'absolute', left: 0, width: OUT_W, top: l.y - l.lh / 2, height: l.lh, lineHeight: `${l.lh}px`,
    textAlign: 'center', whiteSpace: 'nowrap', fontSize: cssSize(l.size, FONT[l.kind]), ...css(FONT[l.kind]),
    // En la franja el fondo es negro: texto claro y sin halo.
    color: l.kind === 'band' && dark ? '#FFFFFF' : c, textShadow: l.kind === 'band' ? 'none' : halo,
  });

  return (
    <div ref={box} style={{ position: 'relative', width: '100%', aspectRatio: '9 / 16', borderRadius: 16, overflow: 'hidden', background: '#000' }}>
      {clipUrl && (
        <div style={{ position: 'absolute', left: 0, right: 0, top: band ? `${(BAND_H / OUT_H) * 100}%` : 0, height: '100%', overflow: 'hidden' }}>
          <video src={clipUrl} autoPlay muted loop playsInline style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top' }} />
        </div>
      )}
      <div aria-hidden style={{ position: 'absolute', left: 0, top: 0, width: OUT_W, height: OUT_H, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        {band && <div style={{ position: 'absolute', left: 0, top: 0, width: OUT_W, height: BAND_H, background: '#000' }} />}
        {lines.map((l, i) => (
          <div key={i} style={lineStyle(l)}>
            {l.parts.map((p, j) => (
              <span key={j}>
                {j > 0 && ' '}
                {p.key ? (
                  <span style={{ color: a, ...(l.kind === 'serif' ? css(set.serifKey) : {}), textShadow: l.kind === 'band' ? 'none' : l.kind === 'list' ? halo : `0 0 18px ${a}99, ${halo}` }}>{caps(l, p.text)}</span>
                ) : caps(l, p.text)}
              </span>
            ))}
          </div>
        ))}
        {one && (
          <div style={{ position: 'absolute', left: 0, width: OUT_W, top: subY - oneSize / 2, textAlign: 'center', fontSize: cssSize(oneSize, set.small),
            lineHeight: `${oneSize}px`, ...css(set.small), color: a, textShadow: halo }}>
            {one}
          </div>
        )}
        {sub.length > 0 && (
          <>
            <div style={{ position: 'absolute', left: 0, width: OUT_W, top: subY - SUB_SIZE / 2, textAlign: 'center', fontSize: cssSize(SUB_SIZE, set.small),
              lineHeight: `${SUB_SIZE}px`, ...css(set.small), color: c, textShadow: halo }}>
              {upper((subBig ? sub.slice(0, -1) : sub).join(' '), set.allCaps)}
            </div>
            {subBig && (
              <div style={{ position: 'absolute', left: 0, width: OUT_W, top: subY + SUB_SIZE / 2 + 8, textAlign: 'center', fontSize: cssSize(subBigSize, set.big),
                lineHeight: `${subBigSize}px`, ...css(set.big), color: a, textShadow: `0 0 18px ${a}99, ${halo}` }}>
                {upper(subBig, set.caps)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
