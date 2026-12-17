import { VOICES, VOICE_CREDITS } from '@/lib/voices';

export const metadata = { title: 'Créditos · Network Creator Studio' };

const FONTS = [
  'Montserrat', 'Inter', 'TikTok Sans', 'Poppins', 'Anton', 'Instrument Serif', 'Playfair Display', 'DM Sans', 'Plus Jakarta Sans',
  'League Spartan', 'Archivo Black', 'Bricolage Grotesque', 'Outfit', 'Manrope', 'Space Grotesk', 'Sora', 'Oswald', 'Space Mono',
  'DM Serif Display', 'Fraunces', 'Cormorant Garamond', 'EB Garamond', 'Bodoni Moda', 'Syne', 'Unbounded',
];

export default function CreditosPage() {
  return (
    <main className="wrap">
      <header style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        <span className="eyebrow">Network Creator Studio</span>
        <h1 style={{ fontSize: 28 }}>Créditos</h1>
      </header>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h2 style={{ fontSize: 17, margin: 0 }}>Voces en off</h2>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.6 }}>
          {VOICES.map((v) => (
            <li key={v.id}>{v.label} ({v.accent}) · motor {v.engine === 'kokoro' ? 'Kokoro (Apache-2.0)' : 'Piper'} · {v.license}</li>
          ))}
        </ul>
        {VOICE_CREDITS.map((c) => (
          <p key={c.voice} className="muted" style={{ margin: 0, fontSize: 13 }}>{c.voice}: {c.text}</p>
        ))}
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          Las voces se generan en nuestros servidores con Kokoro, Piper (GPL-3.0) y espeak-ng (GPL-3.0). No copiamos voces de personas
          reales: «mi propia voz» solo clona la voz del propio usuario, con su permiso, mediante ElevenLabs.
        </p>
      </section>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h2 style={{ fontSize: 17, margin: 0 }}>Tipografías</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>{FONTS.join(', ')}. Todas con licencia SIL Open Font License 1.1.</p>
      </section>

      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <h2 style={{ fontSize: 17, margin: 0 }}>Sonidos y música</h2>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Efectos de sonido de dominio público (CC0, vía Freesound) y de Pixabay (licencia de contenido de Pixabay), usados solo dentro de
          los vídeos. Música de nuestra librería con licencia.
        </p>
      </section>
    </main>
  );
}
