import { createClient } from '@/utils/supabase/server';
import { localDate, DEFAULT_TZ, localToUtc } from '@/lib/schedule';
import { cheer, coveredStreak, perDay, type VideoRow } from '@/lib/progress';
import Nav from '@/app/Nav';
import BarChart from './BarChart';

export default async function EstadisticasPage() {
  const supabase = await createClient();
  const [{ data: rows }, { count: clips }, { data: profile }] = await Promise.all([
    supabase.from('studio_variants').select('created_at, status, scheduled_for').order('created_at', { ascending: false }).limit(5000),
    supabase.from('studio_clips').select('id', { count: 'exact', head: true }).is('take_of', null),
    supabase.from('studio_profiles').select('instagram_handle').maybeSingle(),
  ]);
  const all = (rows ?? []) as VideoRow[];
  const today = localDate(new Date());
  const days = perDay(all, today, 30);
  const sum = (a: { count: number }[]) => a.reduce((n, d) => n + d.count, 0);
  const total = sum(days);
  const week = sum(days.slice(-7));
  const prevWeek = sum(days.slice(-14, -7));
  const now = Date.now();
  const upcoming = all.filter((r) => r.scheduled_for && new Date(r.scheduled_for).getTime() > now).length;
  const streak = coveredStreak(all, today);
  const msg = cheer({ week, prevWeek, total: all.filter((r) => r.status !== 'failed').length, streak });
  const label = (d: string) =>
    new Intl.DateTimeFormat('es-ES', { timeZone: DEFAULT_TZ, day: 'numeric', month: 'short' }).format(localToUtc(d, 12 * 60));

  return (
    <main className="wrap">
      <Nav active="estadisticas" />
      <h1 style={{ fontSize: 28 }}>Estadísticas</h1>

      <section className="card" style={{ background: 'linear-gradient(120deg, rgba(123,92,255,.28), rgba(143,208,255,.14))', borderColor: 'var(--border-strong)' }}>
        <p style={{ margin: 0, fontFamily: 'Space Grotesk, sans-serif', fontWeight: 700, fontSize: 22 }}>{msg.title}</p>
        <p style={{ margin: '6px 0 0', fontSize: 14, color: 'var(--text-2)' }}>{msg.text}</p>
      </section>

      <section aria-label="Tus números" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        <Tile label="Vídeos en 30 días" value={total} />
        <Tile label="Programados por salir" value={upcoming} />
        <Tile label="Días seguidos cubiertos" value={streak} />
        <Tile label="Clips subidos" value={clips ?? 0} />
      </section>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 style={{ fontSize: 17 }}>Vídeos creados por día</h2>
          <span className="muted" style={{ fontSize: 12 }}>30 días</span>
        </div>
        <BarChart data={days} labels={days.map((d) => label(d.date))} />
      </section>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ fontSize: 17 }}>Instagram</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
          <Tile label="Visualizaciones" value="—" small />
          <Tile label="Espectadores" value="—" small />
          <Tile label="Seguidores" value="—" small />
        </div>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Cuando conectes tu Instagram{profile?.instagram_handle ? ` (@${profile.instagram_handle})` : ''} verás aquí tus visualizaciones,
          qué vídeos funcionan mejor y te avisaremos de cada récord. Estamos esperando la aprobación de Meta.
        </p>
      </section>
    </main>
  );
}

function Tile({ label, value, small }: { label: string; value: number | string; small?: boolean }) {
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: small ? 12 : 16 }}>
      <span className="muted" style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
      <span style={{ fontFamily: 'Space Grotesk, sans-serif', fontWeight: 700, fontSize: small ? 22 : 30 }}>
        {typeof value === 'number' ? new Intl.NumberFormat('es-ES').format(value) : value}
      </span>
    </div>
  );
}
