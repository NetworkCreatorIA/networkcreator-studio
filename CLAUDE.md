# Reglas del producto (no negociables)

- Clip de fondo (`broll`): el audio original se elimina SIEMPRE. Solo suena la música
  (o va mudo, con pista de silencio, si lleva audio en tendencia).
- Clip hablando (`talking`): se mantiene la voz. Si hay música, baja y con ducking.
- Audio en tendencia (`radar_tendencias`): nunca se descarga ni entra en el vídeo; el usuario lo
  añade en Instagram. El reel que lo lleva sale SIN música de la librería. De los 10, 5 lo llevan
  y 5 van con nuestra música (`params.audio_grupo` para compararlos).
- Cada publicación lleva exactamente 5 hashtags (`lib/hashtags.ts`). No 3, no 30.
- Música: solo de la librería con licencia. Nunca audio de otros creadores.
- Frases: se copia el FORMATO en tendencia, nunca el texto literal de otro creador.
- Salida de vídeo: 1080x1920, H.264, AAC 48 kHz, 30 fps.

# Técnica

- Mismo Supabase que NetworkCreator: todo con prefijo `studio_`, RLS por `user_id`.
  No tocar tablas de la app antigua (`app_state`, etc.).
- `plan` y `daily_limit` solo los cambia el servidor (webhook de Hotmart). Stripe no: el negocio está en Andorra.
- Modelo de IA configurable con `STUDIO_MODEL`.
- Paleta: #08081e, #7b5cff / #8b7cf6, #8fd0ff. Fuentes: Space Grotesk, Inter, Space Mono.
- Antes de subir: `npm test`, `npm run typecheck`, `npm run build`.
