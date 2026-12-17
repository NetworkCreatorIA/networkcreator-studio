import Nav from '@/app/Nav';
import { requireAdmin } from '@/utils/admin';
import { createAdminClient } from '@/utils/supabase/admin';
import { MUSIC_STYLES } from '@/lib/variants';
import TrackUploader from './TrackUploader';
import TrackRow from './TrackRow';
import GrantAccess from './GrantAccess';
import RadarPatterns from './RadarPatterns';
import { loadPatterns } from '@/lib/patterns-db';
import { radarFreshness } from '@/lib/knowledge';
import { localDate } from '@/lib/schedule';

const STYLE_LABEL: Record<string, string> = {
  energetica: 'Energética (gancho)',
  epica: 'Épica (autoridad, éxito)',
  chill: 'Chill (reflexivo)',
  lofi: 'Lo-fi (tranquilo, tecnología)',
};

export default async function AdminPage() {
  await requireAdmin('page');
  const admin = createAdminClient();
  const { data: tracks } = await admin
    .from('studio_tracks')
    .select('id, style, title, storage_path, active, source_name')
    .order('created_at', { ascending: false });
  const list = tracks ?? [];
  const [patterns, t, p, k] = await Promise.all([
    loadPatterns(admin),
    admin.from('radar_tendencias').select('fecha').order('fecha', { ascending: false }).limit(1).maybeSingle(),
    admin.from('radar_patrones_edicion').select('semana').order('semana', { ascending: false }).limit(1).maybeSingle(),
    admin.from('radar_conocimiento').select('fecha').order('fecha', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const fresh = radarFreshness(
    { tendencias: t.data?.fecha ?? null, patrones: p.data?.semana ?? null, conocimiento: k.data?.fecha ?? null },
    localDate(new Date()),
  );
  const ago = (d: number | null) => (d === null ? 'nunca' : d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`);
  const styleOptions = MUSIC_STYLES.map((s) => ({ id: s, label: STYLE_LABEL[s] }));
  const signed = new Map<string, string>();
  if (list.length) {
    const { data } = await admin.storage.from('studio-music').createSignedUrls(list.map((t) => t.storage_path), 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }

  return (
    <main className="wrap">
      <Nav active="admin" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">Equipo</span>
        <h1 style={{ fontSize: 28 }}>Música y accesos</h1>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Esta música la usan todas las variantes. Cada vídeo coge al azar una pista activa del estilo que toque.
        </p>
      </header>

      <GrantAccess />

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
        <strong style={{ fontSize: 14, color: fresh.late ? '#F0D459' : '#7CF29A' }}>
          {fresh.late ? '⚠ El radar no está al día' : '✓ Radar al día'}
        </strong>
        <span>Tendencias: {ago(fresh.tendencias)} · Conocimiento: {ago(fresh.conocimiento)} · Patrones de edición: {ago(fresh.patrones)}</span>
        <span className="muted" style={{ fontSize: 12 }}>
          Lo sube cada mañana la tarea «radar-tendencias-reels» del Mac de Marc (los patrones, los domingos). Si el Mac estuvo apagado, se pone al día al abrir Claude.
        </span>
      </section>

      <RadarPatterns patterns={patterns} />

      <TrackUploader styles={styleOptions} />
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>
        Las canciones de la carpeta del Mac se suben solas (scripts/mac, ver docs/PILOTO.md).
      </p>

      {MUSIC_STYLES.map((style) => {
        const rows = list.filter((t) => t.style === style);
        const active = rows.filter((t) => t.active).length;
        return (
          <section key={style} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ fontSize: 18 }}>
              {STYLE_LABEL[style]}{' '}
              <span className="muted" style={{ fontSize: 13, fontWeight: 400 }}>
                {active} activa{active === 1 ? '' : 's'}
                {active === 0 && ' · sin pistas, se usará otro estilo'}
              </span>
            </h2>
            {rows.length > 0 && (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {rows.map((t) => (
                  <TrackRow key={t.id} id={t.id} title={t.title} active={t.active} url={signed.get(t.storage_path) ?? null}
                    style={t.style} styles={styleOptions} synced={!!t.source_name} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </main>
  );
}
