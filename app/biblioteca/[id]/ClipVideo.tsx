'use client';

import { createContext, useContext, useRef, type ReactNode } from 'react';

// El vídeo del clip y su reloj, compartido por el editor de subtítulos y el de fotos.
type Ctl = { now: () => number; seek: (t: number) => void };
const VideoCtx = createContext<Ctl>({ now: () => 0, seek: () => {} });
export const useClipVideo = () => useContext(VideoCtx);

export default function ClipVideo({ url, children }: { url: string | null; children: ReactNode }) {
  const ref = useRef<HTMLVideoElement>(null);
  const ctl: Ctl = {
    now: () => Math.round((ref.current?.currentTime ?? 0) * 10) / 10,
    seek: (t) => {
      if (!ref.current) return;
      ref.current.currentTime = t;
      void ref.current.play();
    },
  };
  return (
    <VideoCtx.Provider value={ctl}>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', alignItems: 'start' }}>
        {url && (
          <video ref={ref} src={url} controls playsInline preload="metadata"
            style={{ width: '100%', maxWidth: 320, aspectRatio: '9 / 16', borderRadius: 12, background: '#000', position: 'sticky', top: 16 }} />
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>{children}</div>
      </div>
    </VideoCtx.Provider>
  );
}
