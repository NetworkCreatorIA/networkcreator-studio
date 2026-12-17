import { createClient } from '@/utils/supabase/server';
import Nav from '@/app/Nav';
import AutoRefresh from '@/app/AutoRefresh';
import { VOICES, DEFAULT_VOICE, OWN_PREFIX } from '@/lib/voices';
import VoicesClient, { type TestRow, type OwnRow } from './VoicesClient';

const BUCKET = 'studio-clips';

export default async function VocesPage() {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims!.claims.sub as string;
  const [{ data: profile }, { data: tests }, { data: own }] = await Promise.all([
    supabase.from('studio_profiles').select('plan, default_voice').eq('user_id', userId).maybeSingle(),
    supabase
      .from('studio_voiceovers')
      .select('id, voice, lines, status, audio_path, error, timings, created_at')
      .eq('purpose', 'prueba')
      .order('created_at', { ascending: false })
      .limit(5),
    supabase.from('studio_voices').select('id, name, status, error, created_at').order('created_at', { ascending: false }).limit(5),
  ]);

  const paths = (tests ?? []).map((t) => t.audio_path).filter(Boolean) as string[];
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600);
    for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }
  const testRows: TestRow[] = (tests ?? []).map((t) => ({
    id: t.id,
    voice: t.voice,
    text: (t.lines as string[]).join(' '),
    status: t.status,
    url: t.audio_path ? signed.get(t.audio_path) ?? null : null,
    error: t.error,
    unclear: Array.isArray(t.timings?.qc?.bad) ? t.timings.qc.bad.length : 0,
  }));
  const ownRows: OwnRow[] = (own ?? []).map((v) => ({ id: `${OWN_PREFIX}${v.id}`, name: v.name, status: v.status, error: v.error }));
  const busy = testRows.some((t) => t.status === 'queued' || t.status === 'running') || ownRows.some((v) => v.status === 'queued' || v.status === 'running');

  return (
    <main className="wrap">
      <Nav active="perfil" />
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">Vídeos animados</span>
        <h1 style={{ fontSize: 28 }}>Voces en off</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Elige la voz que leerá tus speeches. Escúchalas, pruébalas con tu propio texto y marca tu favorita.
        </p>
      </header>
      <AutoRefresh active={busy} label="Generando la voz…" />
      <VoicesClient
        userId={userId}
        voices={VOICES.map((v) => ({ id: v.id, label: v.label, gender: v.gender, accent: v.accent }))}
        current={profile?.default_voice ?? DEFAULT_VOICE.hombre}
        tests={testRows}
        own={ownRows}
        premium={process.env.STUDIO_PREMIUM_VOICES === 'on'}
        isPro={profile?.plan === 'pro'}
      />
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>
        Nunca copiamos voces de personas reales: solo voces de catálogo o la tuya, con tu permiso. <a href="/creditos">Créditos</a>
      </p>
    </main>
  );
}
