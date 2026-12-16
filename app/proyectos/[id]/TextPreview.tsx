'use client';

import { useEffect, useRef, useState } from 'react';
import {
  ACCENT_HEX, INK_HEX, ANCHOR_Y, FONT_K, HOOK_TOP, OUT_W, OUT_H, SUB_SIZE, SUB_Y, bigSize, previewLines, resolveLayout,
  type AccentKey, type FontKey, type InkKey, type LayoutKey, type PreviewLine,
} from '@/lib/look';

// libass mide el tamaño por la altura total de la fuente (ascendente +
// descendente de Windows), no por el "em" como el navegador: em = tamaño × em/altura.
type Face = { family: string; weight: number; em: number };
const SMALL: Face = { family: 'Inter, sans-serif', weight: 600, em: 2048 / 2478 };
const SERIF: Face = { family: "'NC Serif', 'Instrument Serif', serif", weight: 400, em: 1000 / 1300 };
/** Letra de titulares y palabra grande; em ya incluye la compensación k del worker. */
const DISPLAY: Record<FontKey, Face> = {
  gruesa: { family: "'NC Montserrat', Montserrat, sans-serif", weight: 800, em: 1000 / 1379 },
  elegante: { family: "'NC Montserrat', Montserrat, sans-serif", weight: 800, em: 1000 / 1379 },
  impacto: { family: "'NC Anton', Anton, sans-serif", weight: 400, em: (2048 / 3550) * FONT_K.impacto },
  limpia: { family: "'NC Inter', Inter, sans-serif", weight: 800, em: (2048 / 2478) * FONT_K.limpia },
};
/** Muestra de cada letra para los botones. */
export const FONT_SAMPLE: Record<FontKey, React.CSSProperties> = {
  gruesa: { fontFamily: DISPLAY.gruesa.family, fontWeight: 800 },
  impacto: { fontFamily: DISPLAY.impacto.family, fontWeight: 400 },
  limpia: { fontFamily: DISPLAY.limpia.family, fontWeight: 800 },
  elegante: { fontFamily: SERIF.family, fontWeight: 400, fontStyle: 'italic' },
};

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
  layout: LayoutKey;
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
  const face = DISPLAY[font ?? 'gruesa'];
  const FONT: Record<PreviewLine['font'], Face> = { small: SMALL, big: face, serif: SERIF, box: face };
  const final = resolveLayout(layout, font);
  const hookLayout: LayoutKey = kind === 'talking' ? (final === 'caja' || final === 'serif' ? final : 'titular') : final;
  const lines = kind === 'talking'
    ? previewLines({ text, keyword, layout: hookLayout, anchorY: HOOK_TOP, top: true, scale: 0.8, font: font ?? undefined })
    : previewLines({ text, keyword, layout: final, anchorY: ANCHOR_Y[position], font: font ?? undefined });

  // Una frase de subtítulo de ejemplo (vídeos hablando): pequeño + última palabra grande.
  const sub = kind === 'talking' && subSample ? subSample.toLocaleLowerCase('es').split(' ').filter(Boolean).slice(0, 6) : [];
  const subBig = sub.length > 1 ? sub[sub.length - 1] : null;
  const subBigSize = subBig ? bigSize(subBig, 150, 96) : 0;

  const lineStyle = (l: PreviewLine): React.CSSProperties => ({
    position: 'absolute', left: 0, width: OUT_W, top: l.y - l.lh / 2, height: l.lh, lineHeight: `${l.lh}px`,
    textAlign: 'center', whiteSpace: 'nowrap', fontSize: l.size * FONT[l.font].em, fontFamily: FONT[l.font].family, fontWeight: FONT[l.font].weight,
    color: c, textShadow: halo,
  });

  return (
    <div ref={box} style={{ position: 'relative', width: '100%', aspectRatio: '9 / 16', borderRadius: 16, overflow: 'hidden', background: '#000' }}>
      {clipUrl && (
        <video src={clipUrl} autoPlay muted loop playsInline style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
      )}
      <div aria-hidden style={{ position: 'absolute', left: 0, top: 0, width: OUT_W, height: OUT_H, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        {lines.map((l, i) =>
          l.font === 'box' ? (
            <div key={i} style={{ ...lineStyle(l), textShadow: 'none' }}>
              {/* Caja de libass: el texto + 16 px por cada lado (BorderStyle 3, Outline 16). */}
              <span style={{ display: 'inline-block', background: a, color: '#08081e', padding: '0 16px', height: l.size * FONT_K[font ?? 'gruesa'] + 32,
                lineHeight: `${l.size * FONT_K[font ?? 'gruesa'] + 32}px`, verticalAlign: 'middle' }}>{l.parts[0].text}</span>
            </div>
          ) : (
            <div key={i} style={lineStyle(l)}>
              {l.parts.map((p, j) => (
                <span key={j}>
                  {j > 0 && ' '}
                  {p.key ? (
                    <span style={{ color: a, fontStyle: l.font === 'serif' ? 'italic' : undefined, textShadow: `0 0 18px ${a}99, ${halo}` }}>{p.text}</span>
                  ) : p.text}
                </span>
              ))}
            </div>
          ),
        )}
        {sub.length > 0 && (
          <>
            <div style={{ position: 'absolute', left: 0, width: OUT_W, top: SUB_Y - SUB_SIZE / 2, textAlign: 'center', fontSize: SUB_SIZE * FONT.small.em,
              lineHeight: `${SUB_SIZE}px`, fontFamily: FONT.small.family, fontWeight: 600, color: c, textShadow: halo }}>
              {(subBig ? sub.slice(0, -1) : sub).join(' ')}
            </div>
            {subBig && (
              <div style={{ position: 'absolute', left: 0, width: OUT_W, top: SUB_Y + SUB_SIZE / 2 + 8, textAlign: 'center', fontSize: subBigSize * FONT.big.em,
                lineHeight: `${subBigSize}px`, fontFamily: FONT.big.family, fontWeight: FONT.big.weight, color: a, textShadow: `0 0 18px ${a}99, ${halo}` }}>
                {subBig}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
