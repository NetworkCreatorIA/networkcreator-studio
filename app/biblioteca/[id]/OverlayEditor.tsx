'use client';

import { useSafeTransition } from '@/app/useSafeTransition';
import { useRef, useState } from 'react';
import { createClient } from '@/utils/supabase/client';
import { OVERLAY_POSITIONS, OVERLAY_SIZES, MAX_OVERLAYS, type Overlay } from '@/lib/overlays';
import { registerAsset, saveOverlays } from './actions';
import { useClipVideo } from './ClipVideo';

export type Asset = { id: string; url: string | null; file_name: string | null; is_logo: boolean };

const POS_LABEL = { centro: 'Centro', arriba: 'Arriba', esquina: 'Esquina (logo)' } as const;
const SIZE_LABEL = { pequeno: 'Pequeña', mediano: 'Mediana', grande: 'Grande' } as const;
const MAX_IMG = 10 * 1024 * 1024;

export default function OverlayEditor(props: {
  clipId: string; userId: string; durationS: number | null; assets: Asset[]; initial: Overlay[];
}) {
  const video = useClipVideo();
  const fileInput = useRef<HTMLInputElement>(null);
  const [assets, setAssets] = useState(props.assets);
  const [rows, setRows] = useState<Overlay[]>(props.initial);
  const [uploadAsLogo, setUploadAsLogo] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useSafeTransition();
  const [uploading, setUploading] = useState(false);
  const max = props.durationS ?? 600;

  const set = (i: number, patch: Partial<Overlay>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = (asset_id: string, logo = false) => {
    const t = video.now();
    setRows([
      ...rows,
      logo
        ? { asset_id, start_s: 0, end_s: max, position: 'esquina', size: 'pequeno' }
        : { asset_id, start_s: t, end_s: Math.min(max, t + 3), position: 'centro', size: 'mediano' },
    ]);
  };

  async function upload(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setMsg({ ok: false, text: 'Sube una imagen PNG, JPG o WebP.' });
    if (file.size > MAX_IMG) return setMsg({ ok: false, text: 'La imagen pesa más de 10 MB.' });
    setUploading(true);
    setMsg(null);
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${props.userId}/assets/${crypto.randomUUID()}.${ext}`;
    const up = await createClient().storage.from('studio-clips').upload(path, file, { contentType: file.type });
    if (up.error) {
      setUploading(false);
      return setMsg({ ok: false, text: 'No se ha podido subir la imagen.' });
    }
    const r = await registerAsset({ path, fileName: file.name, isLogo: uploadAsLogo });
    setUploading(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setAssets([{ id: r.id, url: URL.createObjectURL(file), file_name: file.name, is_logo: uploadAsLogo }, ...assets]);
    if (rows.length < MAX_OVERLAYS) add(r.id, uploadAsLogo);
    if (fileInput.current) fileInput.current.value = '';
  }

  const save = () =>
    start(async () => {
      const r = await saveOverlays(props.clipId, rows);
      if (!r.ok) return setMsg({ ok: false, text: r.error });
      setRows(r.overlays);
      setMsg({ ok: true, text: 'Guardado. Las variantes nuevas de este clip llevarán estas imágenes.' });
    });

  const thumb = (id: string) => assets.find((a) => a.id === id);
  const num = { minHeight: 36, width: 76, fontFamily: 'Space Mono, monospace', fontSize: 13 } as const;

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <h2 style={{ fontSize: 18 }}>Fotos y logo</h2>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        Pon una foto de tu producto, de tu empresa o tu logo justo en el momento que quieras. Pausa el vídeo donde quieras que salga y añádela.
      </p>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <button type="button" className="btn" disabled={uploading} onClick={() => { setUploadAsLogo(false); fileInput.current?.click(); }}>
          {uploading && !uploadAsLogo ? 'Subiendo…' : 'Subir foto'}
        </button>
        <button type="button" className="btn" disabled={uploading} onClick={() => { setUploadAsLogo(true); fileInput.current?.click(); }}>
          {uploading && uploadAsLogo ? 'Subiendo…' : 'Subir logo'}
        </button>
        <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => upload(e.target.files)} />
      </div>

      {assets.length > 0 && (
        <div aria-label="Tus imágenes" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
          {assets.map((a) => (
            <button key={a.id} type="button" title={`Añadir ${a.file_name ?? 'imagen'} en el segundo actual`}
              disabled={rows.length >= MAX_OVERLAYS} onClick={() => add(a.id, a.is_logo)}
              style={{ flex: 'none', width: 64, height: 64, borderRadius: 10, border: '1px solid rgba(255,255,255,.15)', padding: 0, background: '#000', cursor: 'pointer', overflow: 'hidden' }}>
              {a.url ? <img src={a.url} alt={a.file_name ?? 'imagen'} style={{ width: '100%', height: '100%', objectFit: 'contain' }} /> : null}
            </button>
          ))}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Este vídeo aún no lleva imágenes.</p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {rows.map((r, i) => (
            <li key={i} className="card" style={{ padding: 10, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              {thumb(r.asset_id)?.url && (
                <img src={thumb(r.asset_id)!.url!} alt="" style={{ width: 40, height: 40, objectFit: 'contain', borderRadius: 6, background: '#000' }} />
              )}
              <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 13 }}>
                De
                <input className="input" type="number" min={0} max={max} step={0.1} value={r.start_s} style={num}
                  onChange={(e) => set(i, { start_s: Number(e.target.value) })} />
              </label>
              <label style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 13 }}>
                a
                <input className="input" type="number" min={0} max={max} step={0.1} value={r.end_s} style={num}
                  onChange={(e) => set(i, { end_s: Number(e.target.value) })} />
                s
              </label>
              <button type="button" className="btn" style={{ minHeight: 36, fontSize: 12 }} onClick={() => set(i, { start_s: video.now() })}>Empieza aquí</button>
              <button type="button" className="btn" style={{ minHeight: 36, fontSize: 12 }} onClick={() => set(i, { end_s: video.now() })}>Acaba aquí</button>
              <select className="input" value={r.position} aria-label="Posición" style={{ minHeight: 36, width: 'auto' }}
                onChange={(e) => set(i, { position: e.target.value as Overlay['position'] })}>
                {OVERLAY_POSITIONS.map((p) => <option key={p} value={p}>{POS_LABEL[p]}</option>)}
              </select>
              <select className="input" value={r.size} aria-label="Tamaño" style={{ minHeight: 36, width: 'auto' }}
                onChange={(e) => set(i, { size: e.target.value as Overlay['size'] })}>
                {OVERLAY_SIZES.map((s) => <option key={s} value={s}>{SIZE_LABEL[s]}</option>)}
              </select>
              <button type="button" className="btn" style={{ minHeight: 36, fontSize: 12 }} onClick={() => video.seek(r.start_s)}>Ver</button>
              <button type="button" className="btn" style={{ minHeight: 36, fontSize: 12 }} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Quitar</button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" className="btn btn-primary" disabled={pending} onClick={save}>
        {pending ? 'Guardando…' : 'Guardar fotos'}
      </button>
      {msg && <p role="status" style={{ margin: 0, fontSize: 13, color: msg.ok ? '#8fd0ff' : '#ff8a8a' }}>{msg.text}</p>}
    </section>
  );
}
