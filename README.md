# Network Creator Studio

El usuario sube clips en bloque (de fondo o hablando). Studio saca 10 variantes
por clip (frase en tendencia, música con licencia, color, ritmo) y publica
Trial Reels cada día. Los que ganan pasan a su perfil.

**1 clip = 1 día = 10 vídeos** (plan Básico, 10 al día).

## Piezas

| Carpeta | Qué es | Dónde corre |
|---|---|---|
| `app/` | Web (Next.js 14): login, Inicio (proyectos), Calendario, Estadísticas, Perfil | Vercel |
| `lib/` | Lógica compartida: planes, hashtags (siempre 5), frases con Claude | Vercel |
| `worker/` | Render con FFmpeg: coge trabajos de `studio_jobs` | Servidor propio |
| `supabase/migrations/` | Tablas `studio_*`, bucket `studio-clips` y seguridad (RLS) | Supabase |

Usa **el mismo proyecto de Supabase que NetworkCreator**: los clientes entran
con su cuenta de siempre. Todas las tablas nuevas llevan el prefijo `studio_`.

## Estado (fase 1)

- [x] Login con la cuenta de Network Creator
- [x] Biblioteca: subir clips de fondo / hablando / mezclados, previsión de días
- [x] Esquema de base de datos (aplicado en Supabase)
- [x] Motor de render probado: quita el audio de los clips de fondo, frase, color, ritmo, música
- [x] Frases + título + 5 hashtags con Claude
- [x] Clasificación automática de clips mezclados (Silero VAD; si duda, pregunta al usuario)
- [x] Variantes: 10 por clip, lo más distintas posible (color, música, ritmo, frase)
- [x] Hoy: reparte el límite diario entre las 9:00 y las 21:00 (Madrid), alternando clips
- [x] Subtítulos automáticos en vídeos hablando (whisper.cpp local; palabra activa resaltada)
- [x] Perfil de contenido (descripción de 30+ palabras, temáticas, tono): base de todo lo que genera la IA
- [x] "Necesito ideas": 5 ganchos + guion por tanda (máx. 20 al día) → grabar → subir → subtítulos
- [x] Editor de subtítulos (se transcribe al subir; se corrige antes de generar)
- [x] Webhook de Hotmart `/api/hotmart`: activa Básico/Pro, quita el plan con reembolso/contracargo/cancelación,
      ignora los productos de la app antigua y guarda las compras de quien aún no tiene cuenta
- [x] Fotos y logo dentro del Reel, en el segundo que elija el usuario (centro / arriba / esquina, 3 tamaños)
- [x] Registro, recuperar contraseña y nueva contraseña (misma cuenta que Network Creator)
- [ ] Conectar Instagram para estudiar sus Reels (pendiente de la aprobación de Meta)
- [ ] Librería de música con licencia (el worker la lee de `STUDIO_MUSIC_DIR/<estilo>/`)
- [ ] Publicación automática en Instagram (fase 2)

## Puesta en marcha

Lista completa para dejarlo en producción: [docs/PUESTA_EN_MARCHA.md](docs/PUESTA_EN_MARCHA.md).

1. La migración `supabase/migrations/0001_studio.sql` ya está aplicada.
2. Copiar `.env.example` a `.env.local` y rellenarlo.
3. `npm install`, luego `npm run dev`.
4. Worker (necesita `ffmpeg`): `npm run worker`.
5. En un servidor, mejor con Docker (ver "Worker en un servidor" abajo).
6. Subtítulos sin Docker: compilar [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (`whisper-cli`) y bajar un
   modelo multilingüe (`ggml-small.bin` recomendado para español; `base` se queda corto).
   Variables del worker: `STUDIO_WHISPER_BIN` y `STUDIO_WHISPER_MODEL`. Cada clip se transcribe
   una sola vez y se guarda en `studio_clips.transcript`.

## Tests

```bash
npm test          # hashtags, planes y render real con FFmpeg
npm run typecheck
```

## Worker en un servidor (Docker)

La imagen lleva todo dentro: Node 22, FFmpeg con libass, la fuente Inter, whisper.cpp
(v1.9.6) con el modelo `small` y el modelo de voz Silero. Vale cualquier VPS x86 con
Docker. Para empezar va bien uno de 4 vCPU y 8 GB.

```bash
git clone https://github.com/NetworkCreatorIA/networkcreator-studio && cd networkcreator-studio/worker
cp .env.example .env          # pon SUPABASE_SERVICE_ROLE_KEY
mkdir -p music/energetica music/chill music/epica music/lofi   # SOLO música con licencia
docker compose up -d --build  # la primera vez tarda (compila whisper y baja el modelo)
docker compose logs -f        # "Worker de Studio en marcha (…)"
```

- Actualizar: `git pull && docker compose up -d --build`. Al parar, el worker acaba el vídeo que
  está haciendo antes de salir (hasta 15 min). Si se cae a mitad, el trabajo se recoge solo a los 30 min.
- `STUDIO_CONCURRENCY`: vídeos a la vez (más o menos 1 por cada 2 núcleos).
- Servidor ARM: `docker compose build --build-arg WHISPER_CPU_FLAGS=-DGGML_NATIVE=OFF`.
- Probar la imagen: `docker build -f worker/Dockerfile --target test .` (desde la raíz) pasa los tests dentro.

Tiempos medidos en 4 vCPU, para un clip de 17 s: transcribir unos 9 s (una vez por clip),
render de vídeo hablando unos 20 s y render de clip de fondo unos 5 s por variante.
