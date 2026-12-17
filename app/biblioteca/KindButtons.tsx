'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { setClipKind } from './actions';

// Para clips dudosos: el usuario decide con un toque.
export default function KindButtons({ clipId }: { clipId: string }) {
  const [pending, start] = useSafeTransition();
  const style = { minHeight: 36, padding: '0 10px', fontSize: 12 } as const;
  return (
    <span style={{ display: 'flex', gap: 6, flex: 'none' }}>
      <button type="button" className="btn" style={style} disabled={pending} onClick={() => start(() => setClipKind(clipId, 'broll'))}>
        De fondo
      </button>
      <button type="button" className="btn" style={style} disabled={pending} onClick={() => start(() => setClipKind(clipId, 'talking'))}>
        Hablando
      </button>
    </span>
  );
}
